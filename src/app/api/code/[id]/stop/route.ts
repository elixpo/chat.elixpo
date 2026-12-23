import { getCloudflareContext } from "@opennextjs/cloudflare";
import { listTurns, requireSession } from "@/lib/code/sessions";
import { codeTurn, stopTurn } from "@/lib/code/turn";
import { withUser } from "@/lib/server/http";

export const POST = withUser<{ id: string }>(async (_request, user, { id }) => {
  await requireSession(user.id, id);
  const turn = (await listTurns(id)).find((item) => item.state !== "done");
  if (turn) {
    await stopTurn(turn);
    const { ctx } = await getCloudflareContext({ async: true });
    // Tidies up even when no page is open to see it.
    ctx.waitUntil(codeTurn(turn.id, () => {}, { looks: 8, wait: 2 }));
  }
  return new Response(null, { status: 202 });
});
