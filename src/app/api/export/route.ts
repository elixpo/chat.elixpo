import { exportStream } from "@/lib/server/export-data";
import { rateLimit, withUser } from "@/lib/server/http";

/** Everything a person has here, as one JSON file. */
export const GET = withUser(async (_request, user) => {
  await rateLimit(`export-data:${user.id}`, 5, 3600);
  return new Response(exportStream(user), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="elixpo-chat-${new Date().toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "no-store",
    },
  });
});
