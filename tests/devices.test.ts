import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { POST as complete } from "@/app/api/crumb/v1/chat/completions/route";
import { POST as authorize } from "@/app/api/crumb/v1/device/authorize/route";
import { DELETE as leave } from "@/app/api/crumb/v1/device/route";
import { POST as collect } from "@/app/api/crumb/v1/device/token/route";
import { GET as me } from "@/app/api/crumb/v1/me/route";
import { GET as models } from "@/app/api/crumb/v1/models/route";
import { GET as exported } from "@/app/api/crumb/v1/sessions/[id]/export/route";
import { GET as sessions } from "@/app/api/crumb/v1/sessions/route";
import { DELETE as signOut } from "@/app/api/devices/[id]/route";
import { POST as confirmCode } from "@/app/api/devices/code/route";
import { GET as devices } from "@/app/api/devices/route";
import { issueToken } from "@/lib/code/gateway";
import { eraseUser } from "@/lib/server/account";
import { startMock } from "./mock-pollinations.mjs";
import { signIn, useMock, world } from "./setup";

let mock: Awaited<ReturnType<typeof startMock>>;
beforeAll(async () => {
  mock = await startMock(0, { delay: 0 });
});
afterAll(() => {
  vi.useRealTimers();
  return mock.close();
});
beforeEach(async () => {
  vi.useRealTimers();
  useMock(mock.url);
  await signIn("u1");
  await signIn("u2");
});

const none = { params: Promise.resolve({}) };
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const site = (body?: unknown, user = "u1") =>
  new Request("https://chat.test/api", {
    method: body === undefined ? "GET" : "POST",
    headers: { cookie: `elixpo_session=token-${user}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const cli = (token = "", body?: unknown) =>
  new Request("https://chat.test/api/crumb/v1", {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const read = async (answer: Response | Promise<Response>) => {
  const response = await answer;
  return { status: response.status, headers: response.headers, body: (await response.json()) as any };
};
const start = async (name?: string) =>
  (await read(authorize(cli("", { client_name: "Crumb", device_name: name })))).body;
const poll = (device_code: string) =>
  read(collect(cli("", { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code })));
const say = (code: string, answer?: string, user = "u1") => read(confirmCode(site({ code, answer }, user), none));

async function terminal(user = "u1") {
  const { device_code, user_code } = await start("Crumb on Linux");
  await say(user_code, "allow", user);
  return (await poll(device_code)).body.access_token as string;
}

test("a terminal gets a token once the person has confirmed its code", async () => {
  const begun = await start("Crumb on\nLinux\u202e");
  expect(begun.user_code).toMatch(/^[B-Z]{4}-[B-Z]{4}$/);
  expect(begun.verification_uri_complete).toBe(`https://chat.test/device?code=${begun.user_code}`);
  expect((await poll(begun.device_code)).body).toEqual({ error: "authorization_pending" });
  expect((await poll(begun.device_code)).body).toEqual({ error: "slow_down" });

  const typed = begun.user_code.toLowerCase().replace("-", " ");
  expect((await say(typed)).body).toEqual({ code: begun.user_code, name: "Crumb on Linux" });
  expect((await poll(begun.device_code)).body.error).toBe("slow_down");
  expect((await say(typed, "allow")).status).toBe(200);
  expect((await say(typed, "allow", "u2")).status).toBe(404);

  const both = await Promise.all([poll(begun.device_code), poll(begun.device_code)]);
  const given = both.filter((answer) => answer.status === 200);
  expect(given).toHaveLength(1);
  expect(given[0].body).toMatchObject({ token_type: "Bearer", expires_in: 7_776_000 });
  const token = given[0].body.access_token;
  const stored = JSON.stringify([
    world.sql.prepare("SELECT * FROM devices").all(),
    world.sql.prepare("SELECT * FROM device_codes").all(),
  ]);
  expect(stored).not.toContain(token);
  expect((await read(me(cli(token)))).body).toMatchObject({ user: { name: "u1" }, plan: "free" });
  expect(JSON.stringify((await read(me(cli(token)))).body)).not.toContain("@example.com");
});

test("no, a wrong code and an old code give nothing", async () => {
  const refused = await start();
  await say(refused.user_code, "deny");
  expect((await poll(refused.device_code)).body).toEqual({ error: "access_denied" });
  expect((await poll("made-up")).body).toEqual({ error: "expired_token" });
  expect((await say("ABC")).status).toBe(400);
  expect((await read(collect(cli("", { grant_type: "password" })))).body).toEqual({ error: "unsupported_grant_type" });

  const late = await start();
  vi.useFakeTimers({ now: Date.now() + 601_000, toFake: ["Date"] });
  expect((await poll(late.device_code)).body).toEqual({ error: "expired_token" });
});

test("codes cannot be guessed by trying many", async () => {
  const answers = [];
  for (let i = 0; i < 21; i++) answers.push(await say("BBBB-CCCC"));
  expect(answers.slice(0, 20).every((a) => a.status === 404)).toBe(true);
  expect(answers[20].status).toBe(429);
  expect(Number(answers[20].headers.get("retry-after"))).toBeGreaterThan(0);
});

test("a terminal is listed and signed out, from the site and by itself", async () => {
  const first = await terminal();
  const second = await terminal();
  const list = async (user = "u1") => (await read(devices(site(undefined, user), none))).body.devices;
  expect(await list("u2")).toEqual([]);
  expect((await list()).map((d: any) => d.name)).toEqual(["Crumb on Linux", "Crumb on Linux"]);
  const [{ id }] = await list();
  await signOut(site({}, "u2"), at(id));
  expect(await list()).toHaveLength(2);
  await signOut(site({}), at(id));
  const open = [first, second].filter(Boolean);
  const states = await Promise.all(open.map(async (token) => (await me(cli(token))).status));
  expect(states.sort()).toEqual([200, 401]);
  for (const token of open) await leave(cli(token));
  expect(await list()).toEqual([]);

  await terminal();
  await eraseUser("u1");
  expect(world.sql.prepare("SELECT COUNT(*) AS n FROM devices").get()).toEqual({ n: 0 });
});

test("a terminal uses the models of its plan and pays with credits", async () => {
  const token = await terminal();
  const { data } = (await read(models(cli(token)))).body;
  const ids = data.map((model: any) => model.id);
  expect(ids).toContain("balanced");
  expect(ids).not.toContain("deep");
  expect(data[0].context_window === null || data[0].context_window > 1000).toBe(true);
  expect(data.every((model: any) => model.capabilities.tools === true)).toBe(true);

  const ask = (model: string) =>
    complete(cli(token, { model, stream: true, messages: [{ role: "user", content: "hi" }] }));
  const reply = await ask("balanced");
  expect(await reply.text()).toContain("[DONE]");
  const spent = world.sql.prepare("SELECT user_id, credits FROM usage_ledger").all();
  expect(spent).toEqual([{ user_id: "u1", credits: expect.any(Number) }]);
  expect(world.sql.prepare("SELECT held FROM devices").get()).toEqual({ held: 0 });
  expect((await read(ask("deep"))).status).toBe(402);
  expect((await read(ask("nothing/like-it"))).status).toBe(400);
  expect((await read(ask(""))).status).toBe(400);
});

test("calls sent together cannot spend the same credits", async () => {
  const token = await terminal();
  world.sql
    .prepare(
      "INSERT INTO usage_ledger (id, user_id, day, kind, model, credits, created_at) VALUES ('x','u1',?,'text','m',28,0)",
    )
    .run(new Date().toISOString().slice(0, 10));
  const ask = () =>
    complete(cli(token, { model: "balanced", stream: true, messages: [{ role: "user", content: "hi" }] }));
  const answers = await Promise.all(Array.from({ length: 8 }, ask));
  const passed = answers.filter((answer) => answer.ok);
  expect(passed.length).toBeGreaterThan(0);
  expect(passed.length).toBeLessThan(8);
  for (const answer of passed) await answer.text();
});

test("the key of a sandbox cannot read the account", async () => {
  const key = await issueToken({
    userId: "u1",
    model: "openai/gpt-5.3-codex",
    pack: "code",
    maxCredits: 5,
    expiresAt: Date.now() + 60_000,
  });
  for (const route of [me, sessions]) expect((await route(cli(key))).status).toBe(401);
  expect((await exported(cli(key), at("s"))).status).toBe(401);
});

test("a code session is exported as a Crumb session file", async () => {
  const token = await terminal();
  world.sql.exec(`INSERT INTO code_sessions (id, user_id, title, source, repo, branch, base_sha, pack, model, state, files,
      created_at, updated_at) VALUES ('s1','u1','Fix the build','github','elixpo/demo','main','${"a".repeat(40)}','code','','ready',
      '[{"path":"a.js","status":"changed","added":1,"removed":0}]',1,2)`);
  const turn = world.sql.prepare(
    `INSERT INTO code_turns (id, session_id, user_id, request, model, state, finish, parts, created_at)
     VALUES (?, 's1', 'u1', ?, 'm', ?, ?, ?, ?)`,
  );
  const parts = JSON.stringify([
    { type: "text", text: "First." },
    { type: "tool", id: "1", name: "shell", detail: "", state: "done", output: "secret output" },
    { type: "text", text: "Second é." },
  ]);
  turn.run("t1", "Fix it with AKIAABCDEFGHIJKLMNOP", "done", "completed", parts, 1);
  turn.run("t2", "Again", "done", "cancelled", "[]", 2);

  const listed = (await read(sessions(cli(token)))).body.sessions;
  expect(listed).toEqual([
    expect.objectContaining({ id: "s1", repo: "elixpo/demo", branch: "main", updated_at_ms: 2 }),
  ]);
  const response = await exported(cli(token), at("s1"));
  const raw = await response.text();
  expect(Number(response.headers.get("content-length"))).toBe(new TextEncoder().encode(raw).byteLength);
  const file = JSON.parse(raw);
  expect(file).toMatchObject({
    format: "crumb-session",
    version: 1,
    session: {
      id: "s1",
      label: "Fix the build",
      turns: 2,
      workspace: { name: "demo", git_branch: "main", git_remote: "https://github.com/elixpo/demo.git" },
    },
    conversation: {
      turns: [
        { user: "Fix it with [key removed]", assistant: "First.\n\nSecond é." },
        { user: "Again", assistant: "I was stopped before I answered." },
      ],
      action_facts: ["changed a.js"],
    },
  });
  expect(file).not.toHaveProperty("journal");
  expect(raw).not.toContain("secret output");
  expect(file.conversation.summary).toContain("were not pushed");

  expect((await exported(cli(await terminal("u2")), at("s1"))).status).toBe(404);
  turn.run("t3", "More", "running", null, "[]", 3);
  expect((await exported(cli(token), at("s1"))).status).toBe(409);
});

test("a very long session keeps its newest turns", async () => {
  const token = await terminal();
  world.sql.exec(
    "INSERT INTO code_sessions (id, user_id, title, source, pack, model, state, created_at, updated_at) VALUES ('s2','u1','Long','empty','code','','ready',1,2)",
  );
  for (let n = 1; n <= 5; n++) {
    world.sql
      .prepare(
        "INSERT INTO code_turns (id, session_id, user_id, request, model, state, finish, parts, created_at) VALUES (?, 's2', 'u1', ?, 'm', 'done', 'completed', '[]', ?)",
      )
      .run(`l${n}`, `${n}${"x".repeat(900_000)}`, n);
  }
  const { body } = await read(exported(cli(token), at("s2")));
  expect(body.conversation.turns.map((turn: any) => turn.user[0])).toEqual(["2", "3", "4", "5"]);
  expect(JSON.stringify(body.conversation).length).toBeLessThan(4 * 1024 * 1024);
  expect(body.conversation.summary).toContain("oldest turns were left out");
});
