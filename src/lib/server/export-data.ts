import type { SessionUser } from "@/lib/auth/session";
import { getDb } from "@/lib/server/env";

/** Columns that hold JSON. They are put in the file as what they are, not as text. */
const JSON_COLUMNS = new Set(["parts", "attachments", "preferences", "files", "days", "metadata"]);

function readable(row: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => {
      if (!JSON_COLUMNS.has(key) || typeof value !== "string") return [key, value];
      try {
        return [key, JSON.parse(value)];
      } catch {
        return [key, value];
      }
    }),
  );
}

/**
 * What is in the file. Every query names its columns, so a key or a token can
 * never slip in with a new column. `?1` is the person, `?2` and `?3` the page.
 */
const LISTS: [name: string, sql: string, page: number][] = [
  ["memories", "SELECT content, source, created_at FROM memories WHERE user_id = ?1 ORDER BY created_at", 500],
  [
    "projects",
    "SELECT id, name, description, instructions, created_at, updated_at FROM projects WHERE user_id = ?1 ORDER BY created_at, id",
    100,
  ],
  [
    "chats",
    `SELECT id, title, project_id, is_archived, is_pinned, is_shared, created_at, updated_at FROM conversations
      WHERE user_id = ?1 AND temporary = 0 ORDER BY created_at, id`,
    200,
  ],
  [
    "messages",
    `SELECT m.id, m.conversation_id AS chat_id, m.parent_id, m.role, m.content, m.parts, m.model, m.rating, m.created_at
       FROM messages m JOIN conversations c ON c.id = m.conversation_id
      WHERE c.user_id = ?1 AND c.temporary = 0 ORDER BY m.conversation_id, m.created_at, m.rowid`,
    50,
  ],
  [
    "artifacts",
    `SELECT a.id, a.conversation_id AS chat_id, a.title, a.kind, a.language, v.version, v.content, v.created_at
       FROM artifacts a JOIN artifact_versions v ON v.artifact_id = a.id
      WHERE a.user_id = ?1 ORDER BY a.id, v.version`,
    20,
  ],
  [
    "files",
    `SELECT id, name, kind, origin, mime, size, prompt, model, conversation_id AS chat_id, project_id, created_at,
        '/api/assets/' || id AS address
       FROM assets WHERE user_id = ?1 AND temporary = 0 ORDER BY created_at, id`,
    200,
  ],
  [
    "skills",
    `SELECT s.id, s.name, s.description, s.source_url, f.path, f.content FROM skills s
       JOIN skill_files f ON f.skill_id = s.id WHERE s.user_id = ?1 ORDER BY s.id, f.path`,
    20,
  ],
  [
    "tasks",
    `SELECT id, title, prompt, pack, repeat, time, zone, date, days, month_day, email, status, created_at
       FROM tasks WHERE user_id = ?1 ORDER BY created_at, id`,
    100,
  ],
  [
    "code_sessions",
    `SELECT id, title, source, repo, branch, files, patch, pushed_branch, pull_url, created_at, updated_at
       FROM code_sessions WHERE user_id = ?1 ORDER BY created_at, id`,
    10,
  ],
  [
    "code_requests",
    `SELECT id, session_id, request, parts, model, finish, credits, created_at FROM code_turns
      WHERE user_id = ?1 ORDER BY session_id, created_at`,
    10,
  ],
  [
    "published",
    "SELECT slug, title, version, views, created_at, updated_at FROM published WHERE user_id = ?1 ORDER BY created_at, slug",
    200,
  ],
  ["connected_apps", "SELECT kind, name, address, created_at FROM connectors WHERE user_id = ?1 ORDER BY id", 50],
  ["terminals", "SELECT name, created_at, used_at FROM devices WHERE user_id = ?1 ORDER BY id", 50],
  [
    "credit_use",
    "SELECT day, kind, model, credits, created_at FROM usage_ledger WHERE user_id = ?1 ORDER BY created_at, id",
    1000,
  ],
  [
    "credit_purchases",
    "SELECT credits, currency, amount, created_at FROM credit_purchases WHERE user_id = ?1 ORDER BY created_at, id",
    200,
  ],
];

/** Writes the file piece by piece, so a long history never has to fit in memory. */
async function* pieces(user: SessionUser): AsyncGenerator<string> {
  const db = await getDb();
  const settings = await db
    .prepare("SELECT custom_instructions, memory_enabled, preferences, created_at FROM users WHERE id = ?")
    .bind(user.id)
    .first<Record<string, unknown>>();
  const account = { name: user.displayName, username: user.username, email: user.email, ...readable(settings ?? {}) };
  yield `{\n"format": "elixpo-chat-export",\n"version": 1,\n"exported_at": ${Date.now()},\n"account": ${JSON.stringify(account)}`;
  for (const [name, sql, page] of LISTS) {
    yield `,\n"${name}": [`;
    for (let from = 0; ; from += page) {
      const { results } = await db
        .prepare(`${sql} LIMIT ?2 OFFSET ?3`)
        .bind(user.id, page, from)
        .all<Record<string, unknown>>();
      if (results.length) {
        yield (from ? ",\n" : "\n") + results.map((row) => JSON.stringify(readable(row))).join(",\n");
      }
      if (results.length < page) break;
    }
    yield "]";
  }
  yield "\n}\n";
}

export function exportStream(user: SessionUser): ReadableStream<Uint8Array> {
  const parts = pieces(user);
  const encoder = new TextEncoder();
  return new ReadableStream({
    async pull(sink) {
      try {
        const { done, value } = await parts.next();
        if (done) sink.close();
        else sink.enqueue(encoder.encode(value));
      } catch (error) {
        // The file ends early and does not parse, so it cannot pass for a whole one.
        console.error("Export failed", error);
        sink.error(error);
      }
    },
    async cancel() {
      await parts.return(undefined);
    },
  });
}
