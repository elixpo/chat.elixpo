import type { AgentEvent } from "@/lib/agent/events";
import type { TurnSummary } from "@/lib/agent/harness";
import type { ChatMessage } from "@/lib/agent/pollinations";
import type { ToolContext } from "@/lib/agent/tools";
import type { PackId } from "@/lib/models/packs";
import { HttpError } from "@/lib/server/http";
import { endRun, makePlan, type StartedRun } from "./plan";
import { runResearch } from "./run";

const textOf = (message?: ChatMessage) =>
  typeof message?.content === "string"
    ? message.content
    : (message?.content ?? []).flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");

/** One turn of research: it shows a plan, or carries out one that was started. */
export async function researchTurn(input: {
  context: ToolContext;
  emit: (event: AgentEvent) => void;
  messages: ChatMessage[];
  pack: PackId;
  model?: string;
  run: StartedRun | null;
}): Promise<TurnSummary> {
  const { context, emit, run } = input;
  const summary: TurnSummary = {
    finish: "completed",
    model: run?.models.writer[0].id ?? input.model ?? "",
    steps: 1,
    toolCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
  };
  if (!run) {
    emit({ type: "progress", label: "Planning the research" });
    const last = input.messages.findLastIndex((m) => m.role === "user");
    const plan = await makePlan({
      userId: context.userId,
      conversationId: context.conversationId,
      runId: context.runId,
      plan: context.plan,
      pack: input.pack,
      model: input.model,
      question: textOf(input.messages[last]),
      history: input.messages.slice(1, last),
      signal: context.signal,
      addCredits: context.addCredits,
    });
    emit({ type: "plan", plan });
    return summary;
  }

  let spent = 0;
  let status: "done" | "stopped" | "failed" = "failed";
  try {
    const { made, cut } = await runResearch({
      userId: context.userId,
      conversationId: context.conversationId,
      runId: context.runId,
      plan: context.plan,
      run,
      signal: context.signal,
      emit,
      addCredits: (credits) => {
        spent += credits;
        context.addCredits(credits);
      },
    });
    if (!made) {
      throw new HttpError(
        502,
        cut
          ? "The credit limit was reached before a report could be written."
          : "No page with an answer could be read, so there is no report. Change the questions and start again.",
        "no_report",
      );
    }
    status = "done";
    return summary;
  } catch (error) {
    if (context.signal.aborted) status = "stopped";
    throw error;
  } finally {
    await endRun(context.conversationId, run.id, status, spent);
  }
}
