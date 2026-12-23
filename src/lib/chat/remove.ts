import { getDb } from "@/lib/server/env";
import { deleteAsset } from "@/lib/server/storage";
import { deleteConversation, requireConversation } from "./db";
import { runningIn, stopTurn } from "./rooms";

const DAY = 86_400_000;

/** Deletes files of temporary chats. One that cannot be deleted now is left for the next cleanup. */
async function deleteFiles(rows: { id: string; user_id: string }[]): Promise<void> {
  for (const row of rows) {
    await deleteAsset(row.user_id, row.id).catch((error) => console.error("A temporary file was not deleted", error));
  }
}

/** Stops what is running in a chat and deletes it. The files of a temporary chat go too. */
export async function removeChat(userId: string, id: string): Promise<void> {
  const chat = await requireConversation(userId, id);
  const run = await runningIn(id);
  if (run) await stopTurn(userId, run);
  if (chat.temporary) {
    const { results } = await (await getDb())
      .prepare("SELECT id, user_id FROM assets WHERE conversation_id = ? AND user_id = ? AND temporary = 1")
      .bind(id, userId)
      .all<{ id: string; user_id: string }>();
    await deleteFiles(results);
  }
  await deleteConversation(userId, id);
}

/** Ends temporary chats that nobody closed, a day after their last message. */
export async function sweepTemporary(now = Date.now()): Promise<number> {
  const db = await getDb();
  const chats = await db
    .prepare(
      "SELECT id, user_id FROM conversations WHERE temporary = 1 AND updated_at < ? ORDER BY updated_at LIMIT 20",
    )
    .bind(now - DAY)
    .all<{ id: string; user_id: string }>();
  for (const chat of chats.results) await removeChat(chat.user_id, chat.id);
  const files = await db
    .prepare(
      `SELECT id, user_id FROM assets WHERE temporary = 1 AND conversation_id IS NULL AND created_at < ?
        ORDER BY created_at LIMIT 20`,
    )
    .bind(now - DAY)
    .all<{ id: string; user_id: string }>();
  await deleteFiles(files.results);
  return chats.results.length;
}

/** Deletes every chat of a person, archived ones too. Files in the library, projects and memories stay. */
export async function removeAllChats(userId: string): Promise<number> {
  const db = await getDb();
  // These need more than their rows deleted: something to stop, or files that go with them.
  const { results } = await db
    .prepare(
      `SELECT id FROM conversations c WHERE user_id = ?
         AND (temporary = 1 OR EXISTS (SELECT 1 FROM runs r WHERE r.conversation_id = c.id AND r.status = 'running'))`,
    )
    .bind(userId)
    .all<{ id: string }>();
  for (const { id } of results) await removeChat(userId, id);
  // In the same order as deleteConversation, for the same reasons.
  const [, rest] = await db.batch([
    db
      .prepare("DELETE FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE user_id = ?)")
      .bind(userId),
    db.prepare("DELETE FROM conversations WHERE user_id = ?").bind(userId),
    db.prepare("UPDATE research_runs SET question = '', title = '' WHERE user_id = ?").bind(userId),
  ]);
  return results.length + rest.meta.changes;
}
