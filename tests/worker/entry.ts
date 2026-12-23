// The Worker that turn-room.test.ts runs in workerd: the real object around a small app.
import { controllers } from "../../src/lib/chat/live";
import { turnRoom } from "../../worker/turn-room";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Streams numbered words, like POST /api/runs/<id>/start does. */
async function app(request: Request, env: CloudflareEnv): Promise<Response> {
  const run = new URL(request.url).pathname.split("/")[3];
  const stop = new AbortController();
  controllers().set(run, stop);
  const line = (event: object) => new TextEncoder().encode(`${JSON.stringify(event)}\n`);
  return new Response(
    new ReadableStream({
      async start(sink) {
        for (let n = 0; n < 40 && !stop.signal.aborted; n++) {
          sink.enqueue(line({ type: "text", text: `${n} ` }));
          // The work dies here without a last event.
          if (run === "dies" && n === 5) return sink.close();
          await wait(run === "long" ? 400 : 25);
        }
        const status = stop.signal.aborted ? "cancelled" : "completed";
        await env.DB.prepare("UPDATE runs SET status = ? WHERE id = ?").bind(status, run).run();
        sink.enqueue(line({ type: "result", message_id: "a", finish_reason: status }));
        sink.close();
      },
    }),
  );
}

export class TurnRoom extends turnRoom(app) {}

export default {
  async fetch(request: Request, env: CloudflareEnv) {
    const url = new URL(request.url);
    const [, run] = url.pathname.split("/");
    const room = env.TURNS!.get(env.TURNS!.idFromName(run));
    return room.fetch(`https://turn${url.pathname.slice(run.length + 1)}${url.search}`, { method: request.method });
  },
};
