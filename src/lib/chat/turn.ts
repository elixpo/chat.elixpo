import { getCloudflareContext } from "@opennextjs/cloudflare";
import { nanoid } from "nanoid";
import { buildHistory, systemPrompt } from "@/lib/agent/context";
import { type AgentEvent, applyEvent, type FinishReason, type Part, partsToText } from "@/lib/agent/events";
import { runTurn } from "@/lib/agent/harness";
import { complete, ProviderError, withFallback } from "@/lib/agent/pollinations";
import { learnUrls, type ToolContext } from "@/lib/agent/tools";
import type { SessionUser } from "@/lib/auth/session";
import { getPlan, recordUsage, requireCredits } from "@/lib/billing/usage";
import { connectorPrompt, connectorTools } from "@/lib/connectors";
import { CHAT_MODELS, type Effort, type Focus, PACKS, type PackId } from "@/lib/models/packs";
import { modelsForPack } from "@/lib/models/registry";
import { getDb } from "@/lib/server/env";
import { HttpError } from "@/lib/server/http";
import { type AssetRow, assetRef, getAssets, readMedia, toDataUri } from "@/lib/server/storage";
import { activeSkills } from "@/lib/skills/store";
import { skillsForTurn } from "@/lib/skills/tools";
import type { SkillRef } from "@/lib/skills/types";
import {
  type Conversation,
  createConversation,
  getMessages,
  parseParts,
  requireConversation,
  requireProject,
  saveMessage,
  truncateFrom,
} from "./db";
import { parsePreferences } from "./preferences";

export interface TurnRequest {
  conversationId?: string;
  projectId?: string;
  pack: PackId;
  /** A model picked by name. It must be in CHAT_MODELS. */
  model?: string;
  effort?: Effort;
  focus?: Focus;
  text: string;
  attachments: string[];
  /** The id of a skill to follow for this message. It must be switched on. */
  skill?: string;
  /** Replace this user message and everything after it. */
  editMessageId?: string;
  /** Answer the last user message again. */
  regenerate?: boolean;
}

export const shorten = (value: string) => {
  const line = value.replace(/\s+/g, " ").trim();
  return line.length > 60 ? `${line.slice(0, 57)}...` : line || "New chat";
};

export async function writeTitle(userId: string, question: string, signal: AbortSignal): Promise<string> {
  try {
    const { model, value } = await withFallback(await modelsForPack("quick"), (m) =>
      complete(
        m,
        [
          {
            role: "system",
            content:
              "Write a title of 2 to 6 words for a chat that starts with this message. Reply with the title only.",
          },
          { role: "user", content: question.slice(0, 2000) },
        ],
        signal,
      ),
    );
    await recordUsage({ userId, kind: "text", model, usage: value.usage });
    return shorten(value.text.replace(/^["'\s]+|["'.\s]+$/g, "")) || shorten(question);
  } catch {
    return shorten(question);
  }
}

/** Checks the request, saves the user's message and streams the agent's turn. */
export async function startTurn(user: SessionUser, request: TurnRequest): Promise<Response> {
  const pack = PACKS[request.pack];
  const plan = await getPlan(user.id);
  if (!plan.packs.includes(pack.id)) {
    throw new HttpError(402, `The ${pack.name} pack needs a higher plan.`, "upgrade_required");
  }
  await requireCredits(user.id, plan);
  const choice = request.model ? CHAT_MODELS.find((m) => m.id === request.model) : undefined;
  if (request.model && !choice) throw new HttpError(400, "Choose a model from the list.", "bad_model");
  if (choice && !plan.packs.includes(choice.pack)) {
    throw new HttpError(402, `${choice.name} needs a higher plan.`, "upgrade_required");
  }
  const models = await modelsForPack(pack.id, choice?.id);
  if (!models.length) throw new HttpError(503, "No model in this pack is available right now.");

  const attachments = await getAssets(user.id, request.attachments);
  let skill: SkillRef | undefined;
  if (request.skill) {
    const projectId = request.conversationId
      ? (await requireConversation(user.id, request.conversationId)).project_id
      : (request.projectId ?? null);
    const found = (await activeSkills(user.id, projectId)).find((s) => s.id === request.skill);
    // An edited message may name a skill that has been switched off since. It is then sent without it.
    if (!found && !request.editMessageId) {
      throw new HttpError(400, "That skill is not switched on here.", "skill_off");
    }
    if (found) skill = { id: found.id, name: found.name };
  }
  const isNew = !request.conversationId;
  const conversation: Conversation = request.conversationId
    ? await requireConversation(user.id, request.conversationId)
    : await createConversation({
        userId: user.id,
        title: shorten(request.text || attachments[0]?.name || ""),
        model: pack.id,
        projectId: request.projectId,
      });

  if (request.regenerate) {
    const rows = await getMessages(conversation.id);
    const lastUser = rows.map((row) => row.role).lastIndexOf("user");
    if (lastUser === -1) throw new HttpError(400, "There is no message to answer again.");
    if (rows[lastUser + 1]) await truncateFrom(conversation.id, rows[lastUser + 1].id);
    const used = parseParts(rows[lastUser]).find((part) => part.type === "skill");
    if (used?.type === "skill") skill = used.skill;
  } else {
    if (request.editMessageId) await truncateFrom(conversation.id, request.editMessageId);
    const parts: Part[] = [
      ...(skill ? [{ type: "skill" as const, skill }] : []),
      ...attachments.map((row) => ({ type: "asset" as const, asset: assetRef(row) })),
      ...(request.text ? [{ type: "text" as const, text: request.text }] : []),
    ];
    await saveMessage({ conversationId: conversation.id, role: "user", content: request.text, parts });
  }

  const db = await getDb();
  const runId = nanoid();
  const controller = new AbortController();
  await db
    .prepare(
      "INSERT INTO runs (id, conversation_id, user_id, pack, model, status, started_at) VALUES (?, ?, ?, ?, ?, 'running', ?)",
    )
    .bind(runId, conversation.id, user.id, pack.id, models[0].id, Date.now())
    .run();

  const encoder = new TextEncoder();
  let parts: Part[] = [];
  let credits = 0;
  let push: (event: AgentEvent) => void = () => {};
  const emit = (event: AgentEvent) => {
    parts = applyEvent(parts, event);
    push(event);
  };

  const work = async () => {
    emit({ type: "started", conversation_id: conversation.id, run_id: runId, model: models[0].id, pack: pack.id });
    const title = isNew ? writeTitle(user.id, request.text, controller.signal) : null;
    const messageId = nanoid();
    let finish: FinishReason = "failed";
    let model = models[0].id;
    let failure: { reason: string; code: string } | null = null;
    let totals = { steps: 0, toolCalls: 0, inputTokens: 0, outputTokens: 0 };
    try {
      const [{ messages, knownUrls, memoryEnabled }, connected, skills] = await Promise.all([
        gather(user, conversation, request.focus),
        connectorTools(user.id),
        skillsForTurn(user.id, conversation.project_id, skill),
      ]);
      if (skills.prompt) messages[0] = { role: "system", content: `${messages[0].content}\n\n${skills.prompt}` };
      if (connected.names.length) {
        messages[0] = { role: "system", content: `${messages[0].content}\n\n${connectorPrompt(connected.names)}` };
      }
      const context: ToolContext = {
        userId: user.id,
        plan,
        conversationId: conversation.id,
        projectId: conversation.project_id,
        runId,
        signal: controller.signal,
        memoryEnabled,
        knownUrls,
        connected: [...connected.tools, ...skills.tools],
        addCredits: (n) => {
          credits += n;
        },
      };
      const summary = await runTurn({ pack, models, effort: request.effort, messages, context, emit });
      ({ finish, model } = summary);
      totals = summary;
    } catch (error) {
      if (controller.signal.aborted) finish = "cancelled";
      else {
        const known = error instanceof HttpError || error instanceof ProviderError;
        if (!known) console.error("Turn failed", error);
        failure = {
          reason: known ? (error as Error).message : "Something went wrong. Try again.",
          code: error instanceof HttpError ? error.code : "failed",
        };
      }
    }

    // A tool that was still running when the turn ended did not finish.
    parts = parts.map((part) =>
      part.type === "tool" && (part.state === "running" || part.state === "asking")
        ? { ...part, state: "failed", note: "Stopped", ask: undefined }
        : part,
    );
    const status = failure ? "failed" : finish === "cancelled" ? "cancelled" : "completed";
    if (parts.length) {
      await saveMessage({
        id: messageId,
        conversationId: conversation.id,
        role: "assistant",
        content: partsToText(parts),
        parts,
        model,
        status: status === "completed" ? "complete" : status,
      });
    }
    await db
      .prepare(
        `UPDATE runs SET status = ?, model = ?, steps = ?, tool_calls = ?, input_tokens = ?,
           output_tokens = ?, error = ?, finished_at = ? WHERE id = ?`,
      )
      .bind(
        status,
        model,
        totals.steps,
        totals.toolCalls,
        totals.inputTokens,
        totals.outputTokens,
        failure?.reason ?? null,
        Date.now(),
        runId,
      )
      .run();
    const newTitle = title ? await title : undefined;
    if (newTitle) {
      await db
        // A name the person gave the chat meanwhile is kept.
        .prepare("UPDATE conversations SET title = ? WHERE id = ? AND title = ?")
        .bind(newTitle, conversation.id, conversation.title)
        .run();
    }
    emit({ type: "usage", input_tokens: totals.inputTokens, output_tokens: totals.outputTokens, credits });
    if (failure) emit({ type: "failed", ...failure });
    emit({ type: "result", message_id: messageId, title: newTitle, finish_reason: finish });
  };

  const stream = new ReadableStream<Uint8Array>({
    start(sink) {
      push = (event) => sink.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      const done = work()
        .catch((error) => console.error("Could not save the turn", error))
        .finally(() => {
          push = () => {};
          try {
            sink.close();
          } catch {
            // The reader has already gone.
          }
        });
      // Lets a stopped turn finish saving after the browser disconnects.
      void getCloudflareContext({ async: true }).then(({ ctx }) => ctx.waitUntil(done));
    },
    cancel() {
      push = () => {};
      controller.abort();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function gather(user: SessionUser, conversation: Conversation, focus?: Focus) {
  const db = await getDb();
  const profile = await db
    .prepare("SELECT custom_instructions, memory_enabled, preferences FROM users WHERE id = ?")
    .bind(user.id)
    .first<{ custom_instructions: string | null; memory_enabled: number; preferences: string | null }>();
  const memoryEnabled = Boolean(profile?.memory_enabled ?? 1);
  const preferences = parsePreferences(profile?.preferences);
  const memories = memoryEnabled
    ? (
        await db
          .prepare("SELECT content FROM memories WHERE user_id = ? ORDER BY created_at DESC LIMIT 60")
          .bind(user.id)
          .all<{ content: string }>()
      ).results.map((row) => row.content)
    : [];
  const project = conversation.project_id ? await requireProject(user.id, conversation.project_id) : null;
  const projectFiles = project
    ? (
        await db
          .prepare(
            "SELECT * FROM assets WHERE project_id = ? AND user_id = ? AND origin = 'upload' ORDER BY created_at LIMIT 20",
          )
          .bind(project.id, user.id)
          .all<AssetRow>()
      ).results
    : [];

  const rows = await getMessages(conversation.id);
  const ids = new Set(
    rows.flatMap((row) =>
      row.role === "user" && row.parts
        ? (JSON.parse(row.parts) as Part[]).flatMap((p) => (p.type === "asset" ? [p.asset.id] : []))
        : [],
    ),
  );
  const assets = new Map<string, AssetRow>();
  // An attachment deleted from the library since is skipped, not an error.
  for (const id of ids) {
    const [row] = await getAssets(user.id, [id]).catch(() => []);
    if (row) assets.set(id, row);
  }
  const history = await buildHistory(rows, assets, async (row) => toDataUri(await readMedia(row)));

  const knownUrls = new Set<string>();
  // A reply that used a connected app may repeat an address from it, so those are not trusted.
  const usedApp = (parts: string | null) => /"name":"[a-z0-9_]+__/.test(parts ?? "");
  for (const row of rows) if (row.role === "user" || !usedApp(row.parts)) learnUrls(row.content, knownUrls);
  for (const row of rows) {
    if (!row.parts) continue;
    for (const part of JSON.parse(row.parts) as Part[]) {
      if (part.type === "tool") for (const source of part.sources ?? []) knownUrls.add(source.url);
    }
  }
  if (project) learnUrls(project.instructions, knownUrls);

  const system = systemPrompt({
    name: user.displayName,
    now: new Date(),
    preferences: { ...preferences, autoMemory: preferences.autoMemory && memoryEnabled },
    focus,
    customInstructions: profile?.custom_instructions ?? null,
    memories,
    project,
    projectFiles,
  });
  return { messages: [{ role: "system" as const, content: system }, ...history], knownUrls, memoryEnabled };
}
