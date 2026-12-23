import { listConversations } from "@/lib/chat/db";
import { removeAllChats } from "@/lib/chat/remove";
import { json, withUser } from "@/lib/server/http";

export const GET = withUser(async (request, user) => {
  const query = new URL(request.url).searchParams;
  return json({
    chats: await listConversations(user.id, {
      archived: query.get("archived") === "1",
      projectId: query.get("project") ?? undefined,
    }),
  });
});

/** Deletes all chats. */
export const DELETE = withUser(async (_request, user) => json({ deleted: await removeAllChats(user.id) }));
