import { nanoid } from "nanoid";
import type { AssetRef } from "@/lib/agent/events";
import type { Media } from "@/lib/agent/pollinations";
import { getEnv } from "./env";
import { HttpError } from "./http";

export interface AssetRow {
  id: string;
  user_id: string;
  conversation_id: string | null;
  project_id: string | null;
  kind: AssetRef["kind"];
  origin: "upload" | "generated";
  name: string;
  mime: string;
  size: number;
  r2_key: string;
  prompt: string | null;
  model: string | null;
  params: string | null;
  text_content: string | null;
  created_at: number;
}

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
};

const baseMime = (mime: string) => mime.split(";")[0].trim().toLowerCase();

/** One byte range of a file, null for the whole file, or "invalid" when it starts past the end. */
export function parseRange(header: string | null, size: number): { offset: number; length: number } | null | "invalid" {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!match || (!match[1] && !match[2])) return null;
  const offset = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return offset > end ? "invalid" : { offset, length: end - offset + 1 };
}

export const kindOf = (mime: string): AssetRef["kind"] => {
  const family = baseMime(mime).split("/")[0];
  return family === "image" || family === "video" || family === "audio" ? family : "file";
};

export const assetRef = (row: AssetRow): AssetRef => ({
  id: row.id,
  kind: row.kind,
  name: row.name,
  mime: row.mime,
  ...(row.prompt ? { prompt: row.prompt } : {}),
});

export async function saveAsset(input: {
  userId: string;
  media: Media;
  origin: AssetRow["origin"];
  name?: string;
  conversationId?: string | null;
  projectId?: string | null;
  prompt?: string;
  model?: string;
  params?: Record<string, unknown>;
  textContent?: string | null;
}): Promise<AssetRow> {
  const env = await getEnv();
  const id = nanoid();
  const mime = baseMime(input.media.mime);
  const row: AssetRow = {
    id,
    user_id: input.userId,
    conversation_id: input.conversationId ?? null,
    project_id: input.projectId ?? null,
    kind: kindOf(mime),
    origin: input.origin,
    name: input.name ?? `${id}.${EXTENSIONS[mime] ?? "bin"}`,
    mime,
    size: input.media.bytes.byteLength,
    r2_key: `${input.userId}/${id}`,
    prompt: input.prompt ?? null,
    model: input.model ?? null,
    params: input.params ? JSON.stringify(input.params) : null,
    text_content: input.textContent ?? null,
    created_at: Date.now(),
  };
  await env.MEDIA.put(row.r2_key, input.media.bytes, { httpMetadata: { contentType: mime } });
  await env.DB.prepare(
    `INSERT INTO assets (id, user_id, conversation_id, project_id, kind, origin, name, mime, size,
       r2_key, prompt, model, params, text_content, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(...Object.values(row))
    .run();
  return row;
}

export async function getAsset(userId: string, id: string): Promise<AssetRow> {
  const row = await (await getEnv()).DB.prepare("SELECT * FROM assets WHERE id = ? AND user_id = ?")
    .bind(id, userId)
    .first<AssetRow>();
  if (!row) throw new HttpError(404, "That file does not exist.", "not_found");
  return row;
}

export async function getAssets(userId: string, ids: string[]): Promise<AssetRow[]> {
  return Promise.all(ids.map((id) => getAsset(userId, id)));
}

export async function readMedia(row: AssetRow): Promise<Media> {
  const object = await (await getEnv()).MEDIA.get(row.r2_key);
  if (!object) throw new HttpError(404, "That file is no longer stored.", "not_found");
  return { bytes: await object.arrayBuffer(), mime: row.mime };
}

export async function deleteAsset(userId: string, id: string): Promise<void> {
  const row = await getAsset(userId, id);
  const env = await getEnv();
  await env.MEDIA.delete(row.r2_key);
  await env.DB.prepare("DELETE FROM assets WHERE id = ?").bind(id).run();
}

export function toDataUri(media: Media): string {
  const bytes = new Uint8Array(media.bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${media.mime};base64,${btoa(binary)}`;
}
