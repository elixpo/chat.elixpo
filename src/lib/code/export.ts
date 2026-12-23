import { getDb } from "@/lib/server/env";
import { HttpError } from "@/lib/server/http";
import { redact } from "./crumb-events";
import type { ChangedFile, CodeSession } from "./sessions";
import { requireSession } from "./sessions";

/**
 * A code session as a Crumb session file, version 1. The format is described in
 * docs/reference/session-file.md of the Crumb repository, with its limits.
 */

/** Crumb resumes at most 4 MiB of conversation. The rest is room for the other fields. */
const MAX_CONVERSATION = 3.5 * 1024 * 1024;
const MAX_TURNS = 2000;
const MAX_TEXT = 1024 * 1024;
const MAX_FACTS = 256;

/** Keys that a person may have pasted, besides those that are removed everywhere. */
const clean = (value: string) =>
  redact(value).replace(
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)|\b(AKIA[A-Z0-9]{16}|AIza[\w-]{30,}|xox[abeoprs]-[\w-]{10,}|glpat-[\w-]{16,}|npm_\w{30,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,})/g,
    "[key removed]",
  );

const bytes = (value: string) => new TextEncoder().encode(value).byteLength;

/** Cut to a number of bytes, never in the middle of a character. */
function cut(value: string, limit: number): string {
  const encoded = new TextEncoder().encode(value);
  if (encoded.byteLength <= limit) return value;
  return new TextDecoder().decode(encoded.slice(0, limit - 3)).replace(/\uFFFD+$/, "");
}

const NO_ANSWER: Record<string, string> = {
  cancelled: "I was stopped before I answered.",
  limit: "I reached a limit before I answered.",
  failed: "Something failed before I answered.",
};

export async function exportSession(userId: string, id: string): Promise<{ file: string; name: string }> {
  const session = await requireSession(userId, id);
  // Only the text of the answers is read. What the tools printed can be large and stays here.
  const { results } = await (await getDb())
    .prepare(
      `SELECT state, finish, request,
         (SELECT group_concat(json_extract(value, '$.text'), char(10) || char(10))
            FROM json_each(parts) WHERE json_extract(value, '$.type') = 'text') AS answer
         FROM code_turns WHERE session_id = ? ORDER BY created_at DESC LIMIT ${MAX_TURNS + 1}`,
    )
    .bind(id)
    .all<{ state: string; finish: string | null; request: string; answer: string | null }>();
  if (results.some((turn) => turn.state !== "done")) {
    throw new HttpError(409, "Wait until Crumb has finished, or stop it.", "working");
  }

  // Newest first, until the conversation is as large as Crumb can resume.
  const turns: { user: string; assistant: string }[] = [];
  let size = 0;
  for (const turn of results.slice(0, MAX_TURNS)) {
    const entry = {
      user: cut(clean(turn.request), MAX_TEXT),
      assistant: cut(clean(turn.answer?.trim() ?? ""), MAX_TEXT) || NO_ANSWER[turn.finish ?? ""] || "Done.",
    };
    size += bytes(JSON.stringify(entry));
    if (size > MAX_CONVERSATION) break;
    turns.unshift(entry);
  }

  const files = JSON.parse(session.files) as ChangedFile[];
  const notes = [
    "This session was started on chat.elixpo.com.",
    turns.length < results.length && "Its oldest turns were left out, because it is too long.",
    files.length > 0 && unsaved(session),
  ].filter(Boolean);

  const file = {
    format: "crumb-session",
    version: 1,
    exported_at_ms: Date.now(),
    session: {
      id: session.id,
      label: label(session.title),
      created_at_ms: session.created_at,
      updated_at_ms: session.updated_at,
      turns: turns.length,
      workspace: workspace(session),
    },
    conversation: {
      turns,
      action_facts: files.slice(0, MAX_FACTS).map((change) => cut(`${change.status} ${change.path}`, 1000)),
      artifact_references: [],
      summary: notes.join(" "),
    },
  };
  return { file: JSON.stringify(file), name: `${session.id}.json` };
}

const label = (title: string) =>
  clean(title)
    .replace(/\p{C}+/gu, " ")
    .trim()
    .slice(0, 80) || "Code session";

const unsaved = (session: CodeSession) =>
  session.pushed_branch
    ? `Its changes were pushed to the branch ${session.pushed_branch}. Anything changed after that is only on the website.`
    : "Its changed files were not pushed, so they are only on the website and may be missing here.";

function workspace(session: CodeSession) {
  const name = cut(session.repo?.split("/").pop() ?? label(session.title), 200);
  if (session.source !== "github" || !session.repo) return { name };
  const branch = session.pushed_branch ?? session.branch;
  const commit = session.pushed_branch ? session.pushed_sha : session.base_sha;
  return {
    name,
    ...(branch ? { git_branch: branch } : {}),
    ...(commit ? { git_commit: commit } : {}),
    git_remote: `https://github.com/${session.repo}.git`,
  };
}
