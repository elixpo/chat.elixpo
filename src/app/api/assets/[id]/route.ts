import { getSessionUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/server/env";
import { errorResponse, HttpError, withUser } from "@/lib/server/http";
import { type AssetRow, deleteAsset } from "@/lib/server/storage";

/** Files load for their owner, and for anyone when shown in a shared chat. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const env = await getEnv();
    const user = await getSessionUser(request.headers.get("cookie"));
    const row = await env.DB.prepare(
      `SELECT a.*, COALESCE(c.is_shared, 0) AS shared FROM assets a
         LEFT JOIN conversations c ON c.id = a.conversation_id WHERE a.id = ?`,
    )
      .bind(id)
      .first<AssetRow & { shared: number }>();
    if (!row || (row.user_id !== user?.id && !(row.shared && row.origin === "generated"))) {
      throw new HttpError(404, "That file does not exist.", "not_found");
    }
    const range = request.headers.get("range");
    const object = await env.MEDIA.get(row.r2_key, range ? { range: request.headers } : undefined);
    if (!object) throw new HttpError(404, "That file is no longer stored.", "not_found");

    const headers = new Headers({
      "Content-Type": row.mime === "text/plain" ? "text/plain; charset=utf-8" : row.mime,
      "Cache-Control": "private, max-age=86400",
      "Accept-Ranges": "bytes",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    });
    if (new URL(request.url).searchParams.has("download")) {
      headers.set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(row.name)}`);
    }
    const part = object.range as { offset?: number; length?: number } | undefined;
    if (range && part?.length !== undefined) {
      const start = part.offset ?? 0;
      headers.set("Content-Range", `bytes ${start}-${start + part.length - 1}/${object.size}`);
      headers.set("Content-Length", String(part.length));
      return new Response(object.body as BodyInit, { status: 206, headers });
    }
    headers.set("Content-Length", String(object.size));
    return new Response(object.body as BodyInit, { headers });
  } catch (error) {
    return errorResponse(error);
  }
}

export const DELETE = withUser<{ id: string }>(async (_request, user, { id }) => {
  await deleteAsset(user.id, id);
  return new Response(null, { status: 204 });
});
