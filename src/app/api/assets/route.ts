import { requireProject } from "@/lib/chat/db";
import { getDb } from "@/lib/server/env";
import { HttpError, json, rateLimit, withUser } from "@/lib/server/http";
import { type AssetRow, assetRef, saveAsset } from "@/lib/server/storage";
import { checkUpload } from "@/lib/server/uploads";

const SORTS: Record<string, string> = {
  new: "created_at DESC",
  old: "created_at",
  name: "lower(COALESCE(prompt, name))",
  size: "size DESC",
};

export const GET = withUser(async (request, user) => {
  const query = new URL(request.url).searchParams;
  const kind = query.get("kind");
  const { results } = await (await getDb())
    .prepare(
      `SELECT * FROM assets WHERE user_id = ?1 AND temporary = 0 AND (?2 IS NULL OR kind = ?2)
         AND (?3 IS NULL OR project_id = ?3) AND (?4 IS NULL OR origin = ?4)
         AND (?5 IS NULL OR instr(lower(name || ' ' || COALESCE(prompt, '')), ?5) > 0)
       ORDER BY ${SORTS[query.get("sort") ?? ""] ?? SORTS.new}, id LIMIT 60 OFFSET ?6`,
    )
    .bind(
      user.id,
      kind,
      query.get("project"),
      query.get("origin"),
      query.get("q")?.trim().toLowerCase().slice(0, 100) || null,
      Math.max(0, Math.trunc(Number(query.get("offset")) || 0)),
    )
    .all<AssetRow>();
  return json({
    assets: results.map((row) => ({
      ...assetRef(row),
      model: row.model,
      origin: row.origin,
      conversationId: row.conversation_id,
      createdAt: row.created_at,
      size: row.size,
    })),
  });
});

export const POST = withUser(async (request, user) => {
  await rateLimit(`upload:${user.id}`, 60, 60);
  if (Number(request.headers.get("content-length")) > 26 * 1024 * 1024) {
    throw new HttpError(413, "That file is too large.", "too_large");
  }
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "Choose a file to attach.", "bad_request");
  const projectId = form.get("project_id");
  if (typeof projectId === "string") await requireProject(user.id, projectId);
  const bytes = await file.arrayBuffer();
  const { mime, textContent } = checkUpload(file.name, file.type, new Uint8Array(bytes));
  const row = await saveAsset({
    userId: user.id,
    media: { bytes, mime },
    origin: "upload",
    // biome-ignore lint/suspicious/noControlCharactersInRegex: removing them is the point
    name: file.name.replace(/[\u0000-\u001f/\\]/g, "_").slice(0, 160) || "file",
    projectId: typeof projectId === "string" ? projectId : null,
    textContent,
  });
  return json({ asset: assetRef(row) }, { status: 201 });
});
