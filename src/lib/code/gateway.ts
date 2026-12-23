import { getCloudflareContext } from "@opennextjs/cloudflare";
import { ProviderError, pollinations, withFallback } from "@/lib/agent/pollinations";
import { creditsFor, POLLEN_PER_CREDIT } from "@/lib/billing/plans";
import { getBalance, getPlan, recordUsage, requireCredits } from "@/lib/billing/usage";
import type { CatalogModel } from "@/lib/models/catalog";
import { CHAT_MODELS, PACKS, type PackId } from "@/lib/models/packs";
import { modelsForPack } from "@/lib/models/registry";
import { randomToken, sha256Hex } from "@/lib/server/crypto";
import { getDb } from "@/lib/server/env";
import { HttpError, rateLimit, retryHeader } from "@/lib/server/http";
import { type Device, findDevice, holdCredits, releaseCredits } from "./devices";
import { checkChoice } from "./sessions";

/**
 * The model gateway: an OpenAI-style endpoint for Crumb. The caller holds a key
 * of its own, good for one model, until a time and up to a number of credits.
 * The Pollinations key stays here. A Crumb that a person signed in on their own
 * computer (devices.ts) may use every model of their plan.
 */

export const GATEWAY_PATH = "/api/crumb/v1";
const MAX_BODY = 4 * 1024 * 1024;
/** What a reply is assumed to be before it is known. */
const EXPECTED_OUTPUT = 1500;
const MAX_OUTPUT = 32_000;

export interface GatewayToken {
  token_hash: string;
  user_id: string;
  session_id: string | null;
  run_id: string | null;
  model: string;
  pack: PackId;
  max_credits: number;
  used: number;
  expires_at: number;
  revoked_at: number | null;
}

/** Makes a key and returns it. This is the only time it can be read. */
export async function issueToken(input: {
  userId: string;
  sessionId?: string;
  runId?: string;
  model: string;
  pack: PackId;
  maxCredits: number;
  expiresAt: number;
}): Promise<string> {
  const token = `crumb_${randomToken()}`;
  await (await getDb())
    .prepare(
      `INSERT INTO gateway_tokens (token_hash, user_id, session_id, run_id, model, pack, max_credits, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      await sha256Hex(token),
      input.userId,
      input.sessionId ?? null,
      input.runId ?? null,
      input.model,
      input.pack,
      input.maxCredits,
      input.expiresAt,
      Date.now(),
    )
    .run();
  return token;
}

/** Ends the keys of a run. Says whether one of them had met its credit limit. */
export async function revokeTokens(runId: string): Promise<{ spent: boolean }> {
  const { results } = await (await getDb())
    .prepare(
      "UPDATE gateway_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE run_id = ? RETURNING used, max_credits",
    )
    .bind(Date.now(), runId)
    .all<{ used: number; max_credits: number }>();
  return { spent: results.some((row) => row.used >= row.max_credits) };
}

const refused = () => new HttpError(401, "This key is not valid any more.", "invalid_api_key");

async function hashOf(request: Request): Promise<string> {
  const given = /^Bearer (crumb_[\w-]{20,100})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!given) throw refused();
  return sha256Hex(given);
}

async function findToken(hash: string): Promise<GatewayToken | null> {
  const row = await (await getDb())
    .prepare("SELECT * FROM gateway_tokens WHERE token_hash = ?")
    .bind(hash)
    .first<GatewayToken>();
  if (row && (row.revoked_at !== null || row.expires_at <= Date.now())) throw refused();
  return row;
}

/** The terminal a request comes from. A key of a sandbox is refused: it is for its one model only. */
export async function requireDevice(request: Request): Promise<Device> {
  const device = await findDevice(await hashOf(request));
  if (!device) throw refused();
  return device;
}

/** The smallest known context of the models that may answer. */
const contextOf = (models: CatalogModel[]) => {
  const known = models.flatMap((model) => model.contextLength ?? []);
  return known.length ? Math.min(...known) : null;
};

const modelView = (id: string, name: string, models: CatalogModel[]) => ({
  id,
  object: "model",
  owned_by: "elixpo",
  name,
  context_window: contextOf(models),
  capabilities: {
    tools: models[0].tools,
    vision: models[0].input.includes("image"),
    reasoning: models[0].reasoning,
  },
});

/** The models the holder of a key may ask for. */
export async function listModels(request: Request) {
  const hash = await hashOf(request);
  const token = await findToken(hash);
  if (token) {
    const [model] = await modelsForPack(token.pack, token.model);
    return [
      model ? modelView(token.model, model.title, [model]) : { id: token.model, object: "model", owned_by: "elixpo" },
    ];
  }
  const device = await findDevice(hash);
  if (!device) throw refused();
  const plan = await getPlan(device.user_id);
  const packs = await Promise.all(
    plan.packs.map(async (pack) => ({ id: pack as string, name: PACKS[pack].name, models: await toolModels(pack) })),
  );
  const named = await Promise.all(
    CHAT_MODELS.filter((model) => plan.packs.includes(model.pack)).map(async ({ id, name, pack }) => {
      const [first] = await modelsForPack(pack, id);
      // Another one comes first when this one is not available now.
      return { id, name, models: first?.id === id && first.tools ? [first] : [] };
    }),
  );
  return [...packs, ...named]
    .filter(({ models }) => models.length)
    .map(({ id, name, models }) => modelView(id, name, models));
}

/** Crumb cannot work with a model that has no tools, so such a one never stands in either. */
const toolModels = async (pack: PackId, preferred?: string) =>
  (await modelsForPack(pack, preferred)).filter((model) => model.tools);

/** Whoever is calling: what they may use, and where credits are held for them. */
interface Caller {
  userId: string;
  runId?: string;
  plan: Awaited<ReturnType<typeof getPlan>>;
  models: CatalogModel[];
  /** Credits this key may still use, besides what the person has. */
  allowance: number;
  hold(credits: number, left: number): Promise<void>;
  settle(held: number, credits: number): Promise<void>;
}

async function tokenCaller(token: GatewayToken, model: string): Promise<Caller> {
  if (model !== token.model) throw new HttpError(403, "This key is for another model.", "model_not_allowed");
  const db = await getDb();
  return {
    userId: token.user_id,
    runId: token.run_id ?? undefined,
    plan: await getPlan(token.user_id),
    models: await modelsForPack(token.pack, token.model),
    allowance: token.max_credits - token.used,
    async hold(credits) {
      // Held before the call, so requests sent together cannot pass the limit together.
      const hold = await db
        .prepare("UPDATE gateway_tokens SET used = used + ?1 WHERE token_hash = ?2 AND used + ?1 <= max_credits")
        .bind(credits, token.token_hash)
        .run();
      if (hold.meta.changes) return;
      // Marks it as spent, so the reason for stopping can be told.
      await db
        .prepare("UPDATE gateway_tokens SET used = MAX(used, max_credits) WHERE token_hash = ?")
        .bind(token.token_hash)
        .run();
      throw new HttpError(402, "This request has used all the credits it was given.", "credit_limit");
    },
    async settle(held, credits) {
      await db
        .prepare("UPDATE gateway_tokens SET used = MAX(0, used + ?) WHERE token_hash = ?")
        .bind(credits - held, token.token_hash)
        .run();
    },
  };
}

async function deviceCaller(device: Device, model: string): Promise<Caller> {
  const plan = await getPlan(device.user_id);
  const choice = checkChoice(plan, Object.hasOwn(PACKS, model) ? { pack: model } : { model: model || "none" });
  return {
    userId: device.user_id,
    plan,
    models: await toolModels(choice.pack, choice.model || undefined),
    allowance: Number.POSITIVE_INFINITY,
    async hold(credits, left) {
      if (await holdCredits(device, credits, left)) return;
      throw new HttpError(
        402,
        "The credits you have left are set aside for calls that are still running.",
        "out_of_credits",
      );
    },
    settle: (held) => releaseCredits(device, held),
  };
}

const FIELDS = [
  "messages",
  "tools",
  "tool_choice",
  "parallel_tool_calls",
  "temperature",
  "top_p",
  "stop",
  "reasoning_effort",
  "response_format",
] as const;

async function readBody(request: Request): Promise<{ raw: Record<string, unknown>; size: number }> {
  const tooLarge = new HttpError(413, "The request is too large.", "too_large");
  if (Number(request.headers.get("content-length")) > MAX_BODY) throw tooLarge;
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let body = "";
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel().catch(() => {});
      throw tooLarge;
    }
    body += decoder.decode(value, { stream: true });
  }
  try {
    const raw = JSON.parse(body);
    if (raw && Array.isArray(raw.messages) && raw.messages.length) return { raw, size };
  } catch {
    // Said below.
  }
  throw new HttpError(400, "The request is not a chat completion.", "bad_request");
}

const bare = (model: unknown) => String(model ?? "").replace(/^exec\//, "");

interface Counted {
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
}
const countOf = (usage: any): Counted | null =>
  usage && typeof usage === "object"
    ? {
        inputTokens: Number(usage.prompt_tokens) || 0,
        cachedTokens: Number(usage.prompt_tokens_details?.cached_tokens) || 0,
        outputTokens: Number(usage.completion_tokens) || 0,
      }
    : null;

/** Answers POST /chat/completions for the holder of a key. */
export async function completions(request: Request): Promise<Response> {
  const hash = await hashOf(request);
  const token = await findToken(hash);
  const device = token ? null : await findDevice(hash);
  if (!token && !device) throw refused();
  await rateLimit(`gateway:${hash.slice(0, 24)}`, 120, 60);
  const { raw, size } = await readBody(request);
  const caller = token
    ? await tokenCaller(token, bare(raw.model))
    : await deviceCaller(device as Device, bare(raw.model));
  const { models, userId } = caller;
  if (!models.length) throw new HttpError(503, "No model is available right now.", "unavailable");

  const estimate = { inputTokens: Math.ceil(size / 4), outputTokens: EXPECTED_OUTPUT };
  const held = creditsFor(models[0], estimate);
  await requireCredits(userId, caller.plan, held);
  const { daily, extra } = await getBalance(userId, caller.plan);
  await caller.hold(held, daily + extra);

  let settled = false;
  const settle = async (model: CatalogModel | null, usage: Counted) => {
    if (settled) return;
    settled = true;
    const credits = model ? await recordUsage({ userId, kind: "text", model, usage, runId: caller.runId }) : 0;
    await caller.settle(held, credits);
  };

  // One long reply must not cost far more than what is left.
  const left = Math.min(caller.allowance, daily + extra);
  const spare = left - creditsFor(models[0], { inputTokens: estimate.inputTokens });
  const price = models[0].pricing.completionTextTokens || Number.POSITIVE_INFINITY;
  const asked = Number(raw.max_completion_tokens ?? raw.max_tokens) || MAX_OUTPUT;
  const affordable = Math.max(EXPECTED_OUTPUT, Math.floor((spare * POLLEN_PER_CREDIT) / price));

  const stream = raw.stream === true;
  const body = {
    max_tokens: Math.min(asked, affordable, MAX_OUTPUT),
    ...Object.fromEntries(FIELDS.flatMap((key) => (raw[key] === undefined ? [] : [[key, raw[key]]]))),
    ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}),
  };
  const upstream = new AbortController();
  let answered: { model: CatalogModel; value: Response };
  try {
    answered = await withFallback(models, (model) =>
      pollinations("/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: model.id, ...body }),
        signal: upstream.signal,
      }),
    );
  } catch (error) {
    await settle(null, { inputTokens: 0, cachedTokens: 0, outputTokens: 0 });
    throw error;
  }
  const { model, value: response } = answered;

  if (!stream) {
    const answer = (await response.json()) as any;
    await settle(
      model,
      countOf(answer?.usage) ?? {
        ...estimate,
        cachedTokens: 0,
        outputTokens: Math.ceil(JSON.stringify(answer).length / 4),
      },
    );
    return Response.json(answer);
  }

  let counted: Counted | null = null;
  let sent = 0;
  let rest = "";
  const decoder = new TextDecoder();
  const read = (chunk: Uint8Array) => {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
    rest = (lines.pop() ?? "").slice(-1_000_000);
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      sent += line.length;
      if (!line.includes('"usage"')) continue;
      try {
        counted = countOf(JSON.parse(line.slice(5)).usage) ?? counted;
      } catch {
        // Not a whole event. The estimate is used if no other comes.
      }
    }
  };
  // The events are mostly wrapping, so a letter of them is far less than a token.
  const finish = () =>
    settle(model, counted ?? { ...estimate, cachedTokens: 0, outputTokens: Math.ceil(sent / 40) }).catch((error) =>
      console.error("Could not charge a gateway call", error),
    );
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  const { ctx } = await getCloudflareContext({ async: true });
  return new Response(
    new ReadableStream<Uint8Array>({
      async pull(sink) {
        try {
          const { done, value } = await reader.read();
          if (value) {
            read(value);
            sink.enqueue(value);
          }
          if (done) {
            read(new TextEncoder().encode("\n"));
            await finish();
            sink.close();
          }
        } catch (error) {
          console.error("Gateway stream failed", error);
          await finish();
          sink.error(error);
        }
      },
      cancel() {
        upstream.abort();
        ctx.waitUntil(finish());
      },
    }),
    { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store" } },
  );
}

/**
 * The status for a failure of the model provider. A 401 or 402 from there is
 * about our key, not the caller's, who would sign out or stop over it.
 */
const upstreamStatus = (status: number) => ([400, 413, 422].includes(status) ? status : status >= 500 ? status : 502);

/** Errors in the shape OpenAI clients read. */
export function gatewayError(error: unknown): Response {
  const known = error instanceof HttpError || error instanceof ProviderError;
  if (!known) console.error("Gateway failed", error);
  const status = error instanceof HttpError ? error.status : known ? upstreamStatus(error.status) : 500;
  const code = error instanceof HttpError ? error.code : "upstream_error";
  const text = known ? error.message : "Something went wrong. Try again.";
  return Response.json(
    { error: { message: text, type: "elixpo_error", code } },
    { status, headers: error instanceof HttpError ? retryHeader(error) : {} },
  );
}
