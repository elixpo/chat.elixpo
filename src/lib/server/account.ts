import { getEnv } from "./env";

/** Erases everything held for a user: files first, then every row. */
export async function eraseUser(userId: string): Promise<void> {
  const env = await getEnv();
  let cursor: string | undefined;
  do {
    const page = await env.MEDIA.list({ prefix: `${userId}/`, cursor });
    if (page.objects.length) await env.MEDIA.delete(page.objects.map((o) => o.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  const byUser = (table: string) => env.DB.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(userId);
  await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE user_id = ?)",
    ).bind(userId),
    byUser("artifacts"),
    byUser("runs"),
    byUser("assets"),
    byUser("image_generations"),
    byUser("conversation_pins"),
    byUser("conversations"),
    byUser("projects"),
    byUser("memories"),
    byUser("usage_ledger"),
    byUser("entitlements"),
    byUser("auth_sessions"),
    env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId),
  ]);
}
