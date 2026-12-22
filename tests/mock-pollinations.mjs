/**
 * A local stand-in for the Pollinations API, for development and tests without
 * a key: `npm run mock`, then start the app with
 * POLLINATIONS_BASE_URL=http://127.0.0.1:4010
 *
 * The last user message picks the behaviour: "search", "draw", "app", "speak",
 * "remember", "slow", "down" (first model fails), anything else is plain text.
 */
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { crc32, deflateSync } from "node:zlib";

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};

/** A 512 pixel gradient PNG. */
export function png(size = 512) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = y * (size * 3 + 1) + 1 + x * 3;
      const inside = (x - size / 2) ** 2 + (y - size / 2) ** 2 < (size / 3) ** 2;
      rows.set(inside ? [243, 181, 41] : [58 + (y >> 3), 101, 199], at);
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Two seconds of a quiet tone. */
export function wav() {
  const rate = 8000;
  const samples = rate * 2;
  const out = Buffer.alloc(44 + samples);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + samples, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate, 28);
  out.writeUInt16LE(1, 32);
  out.writeUInt16LE(8, 34);
  out.write("data", 36);
  out.writeUInt32LE(samples, 40);
  for (let i = 0; i < samples; i++) out[44 + i] = 128 + Math.round(20 * Math.sin((i * 2 * Math.PI * 330) / rate));
  return out;
}

const PAGE = `<style>body{font:18px sans-serif;padding:32px}button{padding:10px 18px}</style><h1>Counter</h1><button id="b">Clicked 0 times</button><script>let n=0;b.onclick=()=>{b.textContent="Clicked "+(++n)+" times"}</script>`;

const PLANS = {
  search: [{ name: "web_search", args: { query: "latest ocean exploration news" } }],
  draw: [{ name: "generate_image", args: { prompt: "A yellow sun over a blue sea", aspect: "square" } }],
  app: [{ name: "create_artifact", args: { title: "Click counter", kind: "html", content: PAGE } }],
  speak: [{ name: "generate_speech", args: { text: "Once upon a time." } }],
  remember: [{ name: "remember", args: { fact: "Prefers metric units" } }],
};
const ANSWERS = {
  search:
    "Two findings stand out.\n\n| Topic | Source |\n|---|---|\n| New reef mapped | [Example](https://example.com/reef) |\n| Deep sea sensors | [Example](https://example.org/sensors) |\n\nBoth were published this month.",
  draw: "Here is the picture, with a warm sun over calm water.",
  app: "The counter is ready. Press the button to try it.",
  speak: "Here is the recording.",
  remember: "I will use metric units from now on.",
};
const PLAIN =
  "Here is a short answer.\n\n## Example\n\n1. Read the file\n2. Count the words\n\n```python\nfrom pathlib import Path\n\nprint(len(Path('notes.txt').read_text().split()))\n```\n\nThis prints **one number**.";

const textOf = (content) =>
  typeof content === "string" ? content : (content ?? []).map((part) => part.text ?? "").join(" ");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function startMock(port = 4010, { delay = 12 } = {}) {
  const requests = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const part of request) chunks.push(part);
    const raw = Buffer.concat(chunks);
    const path = request.url.split("?")[0];
    const json = (body, status = 200) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };
    const isJson = request.headers["content-type"]?.includes("json");
    const body = isJson && raw.length ? JSON.parse(raw) : {};
    requests.push({ method: request.method, url: request.url, body });

    if (path === "/v1/images/generations" || path === "/v1/images/edits") {
      return json({ data: [{ b64_json: png().toString("base64") }] });
    }
    if (path === "/v1/audio/speech") {
      response.writeHead(200, { "Content-Type": "audio/wav" });
      return response.end(wav());
    }
    if (path === "/v1/audio/transcriptions") return json({ text: "Hello from the microphone" });
    if (path !== "/v1/chat/completions") return json({ error: "not found" }, 404);

    const lastUser = body.messages.findLastIndex((m) => m.role === "user");
    const asked = textOf(body.messages[lastUser]?.content).toLowerCase();
    const usage = { prompt_tokens: 900, completion_tokens: 120 };
    if (!body.stream) {
      const search = /sonar|search/.test(body.model);
      return json({
        choices: [
          { message: { content: search ? "A reef was mapped and sensors were deployed." : "Sample chat title" } },
        ],
        ...(search ? { citations: ["https://example.com/reef", "https://example.org/sensors"] } : {}),
        usage,
      });
    }
    const attempts = requests.filter((r) => r.body?.stream && r.body.messages.length === body.messages.length).length;
    if (/\bdown\b/.test(asked) && attempts % 2 === 1) return json({ error: "unavailable" }, 503);

    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = (delta, extra = {}) =>
      response.write(`data: ${JSON.stringify({ choices: [{ delta }], ...extra })}\n\n`);
    const key = Object.keys(PLANS).find((word) => new RegExp(`\\b${word}\\b`).test(asked));
    const ranTools = body.messages.slice(lastUser + 1).some((m) => m.role === "tool");
    if (key && !ranTools && body.tools) {
      send({ reasoning_content: "The request needs a tool." });
      PLANS[key].forEach((call, index) => {
        const args = JSON.stringify(call.args);
        const half = Math.floor(args.length / 2);
        send({
          tool_calls: [
            {
              index,
              id: `call_${requests.length}_${index}`,
              function: { name: call.name, arguments: args.slice(0, half) },
            },
          ],
        });
        send({ tool_calls: [{ index, function: { arguments: args.slice(half) } }] });
      });
    } else {
      const answer = key ? ANSWERS[key] : asked.includes("slow") ? `${PLAIN} `.repeat(20) : PLAIN;
      for (const word of answer.match(/\S*\s*/g).filter(Boolean)) {
        if (response.destroyed) return;
        send({ content: word });
        await wait(delay);
      }
    }
    response.write(`data: ${JSON.stringify({ choices: [], usage })}\n\n`);
    response.end("data: [DONE]\n\n");
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () =>
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        requests,
        close: () => new Promise((r) => server.close(r)),
      }),
    );
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { url } = await startMock(Number(process.env.PORT) || 4010);
  console.log(`Mock Pollinations at ${url}`);
}
