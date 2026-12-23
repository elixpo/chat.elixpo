import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { AgentEvent } from "@/lib/agent/events";
import { getTurn, requireSession } from "@/lib/code/sessions";
import { codeTurn } from "@/lib/code/turn";
import { HttpError, rateLimit, readJson, withUser } from "@/lib/server/http";

/**
 * Follows a turn as newline-delimited events. A stream that ends without a
 * `result` is asked for again: it opens with everything so far.
 */
export const POST = withUser<{ id: string }>(async (request, user, { id }) => {
  await requireSession(user.id, id);
  await rateLimit(`code-follow:${user.id}`, 90, 60);
  const { turn: turnId } = await readJson<{ turn?: unknown }>(request);
  const turn = typeof turnId === "string" ? await getTurn(turnId) : null;
  if (!turn || turn.session_id !== id) throw new HttpError(404, "That request was not found.", "not_found");

  const encoder = new TextEncoder();
  const controller = new AbortController();
  const { ctx } = await getCloudflareContext({ async: true });
  const stream = new ReadableStream<Uint8Array>({
    start(sink) {
      const emit = (event: AgentEvent) => {
        if (!controller.signal.aborted) sink.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      const done = codeTurn(turn.id, emit, { signal: controller.signal })
        .catch((error) => console.error("Following a code turn failed", error))
        .finally(() => {
          if (!controller.signal.aborted) sink.close();
        });
      // A sandbox being set up is finished also when the page has been closed.
      ctx.waitUntil(done);
    },
    cancel() {
      controller.abort();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
});
