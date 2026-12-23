import { exportSession } from "@/lib/code/export";
import { gatewayError, requireDevice } from "@/lib/code/gateway";
import { rateLimit } from "@/lib/server/http";

/** A code session as a file that `crumb --teleport` reads. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user_id } = await requireDevice(request);
    await rateLimit(`export:${user_id}`, 30, 600);
    const { file, name } = await exportSession(user_id, (await params).id);
    const body = new TextEncoder().encode(file);
    return new Response(body, {
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(body.byteLength),
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return gatewayError(error);
  }
}
