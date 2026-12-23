import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test } from "vitest";
import { GET as securityText } from "@/app/.well-known/security.txt/route";
import { GET as podcastFeed } from "@/app/(site)/podcast/feed.xml/route";
import { DELETE as removeAll } from "@/app/api/chats/route";
import { GET as download } from "@/app/api/export/route";
import { Failed } from "@/components/site/failed";
import { signIn, world } from "./setup";

beforeEach(async () => {
  await signIn("u1");
  await signIn("u2");
});
const none = { params: Promise.resolve({}) };
const request = (method: string, user = "u1") =>
  new Request("https://chat.test/api", { method, headers: { cookie: `elixpo_session=token-${user}` } });

function chat(id: string, user = "u1", change: Record<string, number> = {}) {
  world.sql
    .prepare(
      `INSERT INTO conversations (id, user_id, title, model, created_at, updated_at, temporary, is_archived)
       VALUES (?, ?, ?, 'quick', 1, 1, ?, ?)`,
    )
    .run(id, user, `Title ${id}`, change.temporary ?? 0, change.archived ?? 0);
  world.sql
    .prepare(
      "INSERT INTO messages (id, conversation_id, role, content, parts, created_at) VALUES (?, ?, 'user', ?, ?, 1)",
    )
    .run(`m-${id}`, id, `words of ${id}`, JSON.stringify([{ type: "text", text: `words of ${id}` }]));
}
const count = (table: string, where = "1=1") =>
  (world.sql.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get() as any).n;

test("the download has everything of one person, and no keys", async () => {
  chat("mine");
  chat("hidden", "u1", { temporary: 1 });
  chat("other", "u2");
  world.sql.exec(`
    INSERT INTO artifacts VALUES ('a','u1','mine','Doc','markdown',NULL,2,5,6);
    INSERT INTO artifact_versions VALUES ('a',1,'one',5), ('a',2,'two "quoted"',6);
    INSERT INTO connectors (id, user_id, kind, name, address, secret, tools, created_at)
      VALUES ('c','u1','mcp','Notion','https://mcp.notion.com/mcp','SEALED-KEY','[]',1);
    INSERT INTO devices (id, user_id, name, token_hash, created_at, used_at, expires_at)
      VALUES ('d','u1','Crumb on Linux','TOKEN-HASH',1,1,1);
    INSERT INTO github_accounts (user_id, login, secret, created_at) VALUES ('u1','someone','GITHUB-KEY',1);`);
  const ledger = world.sql.prepare(
    "INSERT INTO usage_ledger (id, user_id, day, kind, model, credits, created_at) VALUES (?, 'u1', '2026-12-23', 'text', 'm', 1, ?)",
  );
  for (let n = 0; n < 1001; n++) ledger.run(`l${n}`, n);

  const response = await download(request("GET"), none);
  expect(response.headers.get("content-disposition")).toMatch(/elixpo-chat-\d{4}-\d\d-\d\d\.json/);
  const raw = await response.text();
  const file = JSON.parse(raw);
  expect(file).toMatchObject({ format: "elixpo-chat-export", version: 1, account: { name: "u1" } });
  expect(file.chats.map((c: any) => c.id)).toEqual(["mine"]);
  expect(file.messages).toEqual([
    expect.objectContaining({ chat_id: "mine", parts: [{ type: "text", text: "words of mine" }] }),
  ]);
  expect(file.artifacts.map((a: any) => a.content)).toEqual(["one", 'two "quoted"']);
  expect(file.connected_apps).toEqual([expect.objectContaining({ name: "Notion" })]);
  expect(file.credit_use).toHaveLength(1001);
  for (const secret of ["SEALED-KEY", "TOKEN-HASH", "GITHUB-KEY", "words of other", "words of hidden"]) {
    expect(raw).not.toContain(secret);
  }
  expect((await download(new Request("https://chat.test/api"), none)).status).toBe(401);
});

test("deleting all chats takes every chat of one person, and only those", async () => {
  chat("a");
  chat("b", "u1", { archived: 1 });
  chat("c", "u1", { temporary: 1 });
  chat("other", "u2");
  world.sql.exec(`
    INSERT INTO memories (id, user_id, content, source, created_at) VALUES ('m','u1','likes tea','user',1);
    INSERT INTO artifacts VALUES ('x','u1','a','Doc','markdown',NULL,1,5,6);
    INSERT INTO artifact_versions VALUES ('x',1,'one',5);`);
  const response = await removeAll(request("DELETE"), none);
  expect(await response.json()).toEqual({ deleted: 3 });
  expect([count("conversations"), count("messages"), count("artifacts"), count("memories")]).toEqual([1, 1, 0, 1]);
  expect(count("message_search", "message_search MATCH 'words'")).toBe(1);
});

test("the podcast feed is valid for titles with special characters", async () => {
  world.sql
    .prepare(
      `INSERT INTO shows (id, kind, day, title, summary, source_url, source_name, duration, lines, audio, images, created_at)
       VALUES ('podcast-2026-12-23','podcast','2026-12-23',?,'Sum','https://example.com/?a=1&b=2','Ex',61.4,'[]',?,'[]',1766448000000)`,
    )
    .run('Salt & <light> "waves"', JSON.stringify({ key: "SECRET/KEY", mime: "audio/mpeg", size: 1234 }));
  const response = await podcastFeed();
  const body = await response.text();
  expect(body).toContain("<title>Salt &amp; &lt;light&gt; &quot;waves&quot;</title>");
  expect(body).toContain('length="1234" type="audio/mpeg"');
  expect(body).toContain("<itunes:duration>61</itunes:duration>");
  expect(body).toContain("?a=1&amp;b=2");
  expect(body).not.toContain("SECRET/KEY");
});

test("the security contact does not expire", async () => {
  const body = await securityText().text();
  const expires = Date.parse(/Expires: (.*)/.exec(body)?.[1] ?? "");
  expect(expires).toBeGreaterThan(Date.now());
  expect(expires).toBeLessThan(Date.now() + 366 * 86_400_000);
});

test("the error page shows the code to report, never the error itself", () => {
  const error = Object.assign(new Error("SELECT secret FROM users"), { digest: "12345" });
  const html = renderToStaticMarkup(createElement(Failed, { error, retry: () => {} }));
  expect(html).toContain("12345");
  expect(html).toContain("Try again");
  expect(html).not.toContain("SELECT");
});
