import { nanoid } from "nanoid";
import type { ResearchPlan } from "@/lib/agent/events";
import { type ChatMessage, complete, withFallback } from "@/lib/agent/pollinations";
import type { Plan } from "@/lib/billing/plans";
import { recordUsage, requireCredits } from "@/lib/billing/usage";
import { getMessages, parseParts } from "@/lib/chat/db";
import type { CatalogModel } from "@/lib/models/catalog";
import type { PackId } from "@/lib/models/packs";
import { modelsForPack, modelsForTask } from "@/lib/models/registry";
import { getDb } from "@/lib/server/env";
import { HttpError } from "@/lib/server/http";
import { mostFor, replyJson } from "./budget";
import { CHECK, GAPS, PAGE_CHARS, READ, SEARCH, WRITE } from "./run";

/** How far a run may pass the number on the card. Stated there too. */
export const MARGIN = 0.1;
const today = () => new Date().toISOString().slice(0, 10);

export interface ResearchModels {
  search: CatalogModel[];
  reader: CatalogModel[];
  writer: CatalogModel[];
}

const priceOf = (models: ResearchModels, plan: Plan) => {
  const { pages, rounds } = plan.research;
  const reader = models.reader[0];
  const search = mostFor(models.search[0], 1500, SEARCH.output);
  const page = mostFor(reader, PAGE_CHARS + 1500, READ.output) + mostFor(reader, PAGE_CHARS + 3000, CHECK.output);
  const write = mostFor(models.writer[0], WRITE.notes, WRITE.output);
  return {
    base: write + pages * page + rounds * mostFor(reader, 12_000, GAPS.output),
    // Later rounds may ask about half as many questions again.
    perQuestion: search + Math.ceil((rounds * search) / 2),
  };
};

/** Picks the models. The chosen pack writes the report unless that alone would take most of a day's credits. */
export async function researchModels(pack: PackId, plan: Plan, preferred?: string): Promise<ResearchModels> {
  const [search, reader, chosen] = await Promise.all([
    modelsForTask("search"),
    modelsForPack("balanced"),
    modelsForPack(pack, preferred),
  ]);
  if (!search.length || !reader.length) throw new HttpError(503, "Research is not available right now.", "no_model");
  const models = { search, reader, writer: chosen.length ? chosen : reader };
  const cost = priceOf(models, plan);
  return cost.base + cost.perQuestion * plan.research.questions > plan.dailyCredits / 2
    ? { ...models, writer: reader }
    : models;
}

export const estimate = (cost: { base: number; perQuestion: number }, questions: number) =>
  cost.base + cost.perQuestion * questions;
const ceilingOf = (credits: number) => Math.ceil(credits * (1 + MARGIN));

const cleanLines = (value: unknown, max: number) =>
  (Array.isArray(value) ? value : [])
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.replace(/\s+/g, " ").trim().slice(0, 300))
    .filter(Boolean)
    .slice(0, max);

const USED =
  "(SELECT COUNT(*) FROM research_runs WHERE user_id = ?1 AND day = ?2 AND status IN ('running', 'done', 'stopped'))";
const usedUp = (plan: Plan) =>
  new HttpError(
    402,
    plan.research.perDay === 1
      ? "Your plan includes one research report a day, and today's is used. Ask without Research for a quick search."
      : `Your plan includes ${plan.research.perDay} research reports a day, and today's are used.`,
    plan.id === "max" ? "research_limit" : "upgrade_required",
  );

/** Writes the plan that is shown before anything is spent on searching. */
export async function makePlan(input: {
  userId: string;
  conversationId: string;
  runId: string;
  plan: Plan;
  pack: PackId;
  model?: string;
  question: string;
  history: ChatMessage[];
  signal: AbortSignal;
  addCredits: (credits: number) => void;
}): Promise<ResearchPlan> {
  const db = await getDb();
  const { research } = input.plan;
  const used = await db.prepare(`SELECT ${USED} AS n`).bind(input.userId, today()).first<{ n: number }>();
  if ((used?.n ?? 0) >= research.perDay) throw usedUp(input.plan);
  await requireCredits(input.userId, input.plan);
  const models = await researchModels(input.pack, input.plan, input.model);

  const earlier = input.history
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map(
      (m) =>
        `${m.role}: ${typeof m.content === "string" ? m.content : JSON.stringify(m.content?.filter((p) => p.type === "text"))}`,
    )
    .join("\n\n")
    .slice(-12_000);
  const { model, value } = await withFallback(models.reader, (m) =>
    complete(
      m,
      [
        {
          role: "system",
          content:
            `Plan a web research report. Today is ${today()}. Split the request into at most ${research.questions} questions that a web search can answer, ` +
            "each complete in itself and none overlapping. Write in the language of the request. " +
            "Ask one clarifying question only if the request cannot be researched without the answer; otherwise leave it empty. " +
            'Reply with JSON only: {"title": "...", "questions": ["..."], "clarify": ""}',
        },
        { role: "user", content: `Chat so far:\n${earlier}\n\nRequest to plan:\n${input.question.slice(0, 8000)}` },
      ],
      input.signal,
    ),
  );
  input.addCredits(
    await recordUsage({ userId: input.userId, kind: "text", model, usage: value.usage, runId: input.runId }),
  );
  const reply = replyJson(value.text);
  const questions = cleanLines(reply?.questions, research.questions);
  const [title = "Research report"] = cleanLines([reply?.title], 1);
  const [ask] = cleanLines([reply?.clarify], 1);
  const plan: ResearchPlan = {
    id: nanoid(),
    title: title.slice(0, 120),
    // An unusable reply still leaves something to edit.
    questions: questions.length ? questions : [input.question.replace(/\s+/g, " ").slice(0, 300)],
    ...(ask ? { ask } : {}),
    state: "waiting",
    max: { questions: research.questions, pages: research.pages },
    cost: priceOf(models, input.plan),
    margin: MARGIN,
  };
  await db
    .prepare(
      `INSERT INTO research_runs (id, user_id, conversation_id, question, title, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'planned', ?)`,
    )
    .bind(plan.id, input.userId, input.conversationId, input.question.slice(0, 8000), plan.title, Date.now())
    .run();
  return plan;
}

/** Changes the card inside the saved message, so a reload shows what became of it. */
async function changeCard(conversationId: string, id: string, change: Partial<ResearchPlan>) {
  const db = await getDb();
  for (const row of await getMessages(conversationId)) {
    if (!row.parts?.includes(id)) continue;
    const parts = parseParts(row).map((part) =>
      part.type === "plan" && part.plan.id === id ? { ...part, plan: { ...part.plan, ...change } } : part,
    );
    await db.prepare("UPDATE messages SET parts = ? WHERE id = ?").bind(JSON.stringify(parts), row.id).run();
  }
}

export interface StartRequest {
  id: string;
  questions: unknown;
  answer: string;
}

export interface StartedRun {
  id: string;
  title: string;
  question: string;
  questions: string[];
  answer: string;
  ceiling: number;
  models: ResearchModels;
}

/** Starts a plan once. The day's count and the start are one statement, so two clicks cannot start two. */
export async function startPlan(
  userId: string,
  conversationId: string,
  request: StartRequest,
  choice: { plan: Plan; pack: PackId; model?: string },
): Promise<StartedRun> {
  const { plan } = choice;
  const questions = cleanLines(request.questions, plan.research.questions);
  if (!questions.length) throw new HttpError(400, "Keep at least one question.", "bad_request");
  const db = await getDb();
  const row = await db
    .prepare("SELECT question, title, status FROM research_runs WHERE id = ? AND user_id = ? AND conversation_id = ?")
    .bind(request.id, userId, conversationId)
    .first<{ question: string; title: string; status: string }>();
  if (!row) throw new HttpError(404, "That plan does not exist.", "not_found");
  const models = await researchModels(choice.pack, plan, choice.model);
  const credits = estimate(priceOf(models, plan), questions.length);
  const ceiling = ceilingOf(credits);
  await requireCredits(userId, plan, credits);
  const { meta } = await db
    .prepare(
      `UPDATE research_runs SET status = 'running', day = ?2, ceiling = ?3
        WHERE id = ?4 AND user_id = ?1 AND status = 'planned' AND ${USED} < ?5`,
    )
    .bind(userId, today(), ceiling, request.id, plan.research.perDay)
    .run();
  if (!meta.changes) {
    throw row.status === "planned" ? usedUp(plan) : new HttpError(409, "This plan was already started.", "started");
  }
  const answer = request.answer.slice(0, 1000);
  await changeCard(conversationId, request.id, { questions, answer: answer || undefined, state: "started" });
  return { id: request.id, title: row.title, question: row.question, questions, answer, ceiling, models };
}

/** Writes down how a run ended. One that produced nothing can be started again and does not count for the day. */
export async function endRun(conversationId: string, id: string, status: "done" | "stopped" | "failed", spent: number) {
  const failed = status === "failed";
  await (await getDb())
    .prepare(
      "UPDATE research_runs SET status = ?, spent = spent + ?, day = CASE WHEN ? THEN NULL ELSE day END WHERE id = ?",
    )
    .bind(failed ? "planned" : status, spent, failed ? 1 : 0, id)
    .run();
  if (failed) await changeCard(conversationId, id, { state: "waiting" });
}

export async function cancelPlan(userId: string, id: string) {
  const row = await (await getDb())
    .prepare(
      "UPDATE research_runs SET status = 'cancelled' WHERE id = ? AND user_id = ? AND status = 'planned' RETURNING conversation_id",
    )
    .bind(id, userId)
    .first<{ conversation_id: string }>();
  if (!row) throw new HttpError(409, "This plan was already started or cancelled.", "started");
  await changeCard(row.conversation_id, id, { state: "cancelled" });
}
