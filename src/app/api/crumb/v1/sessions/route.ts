import { gatewayError, requireDevice } from "@/lib/code/gateway";
import { listSessions } from "@/lib/code/sessions";
import { json } from "@/lib/server/http";

/** The code sessions a terminal can go on with. */
export async function GET(request: Request) {
  try {
    const { user_id } = await requireDevice(request);
    const sessions = await listSessions(user_id);
    return json({
      sessions: sessions.map(({ id, title, repo, branch, pushedBranch, status, updatedAt }) => ({
        id,
        title,
        repo,
        branch: pushedBranch ?? branch,
        status,
        updated_at_ms: updatedAt,
      })),
    });
  } catch (error) {
    return gatewayError(error);
  }
}
