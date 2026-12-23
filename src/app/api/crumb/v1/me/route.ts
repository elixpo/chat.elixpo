import { getBalance, getPlan } from "@/lib/billing/usage";
import { SCOPE } from "@/lib/code/devices";
import { gatewayError, requireDevice } from "@/lib/code/gateway";
import { getDb } from "@/lib/server/env";
import { json } from "@/lib/server/http";

/** Whose account a terminal uses, and what is left on it. */
export async function GET(request: Request) {
  try {
    const { user_id } = await requireDevice(request);
    const plan = await getPlan(user_id);
    const user = await (await getDb())
      .prepare("SELECT display_name, username FROM users WHERE id = ?")
      .bind(user_id)
      .first<{ display_name: string | null; username: string | null }>();
    const { daily, extra } = await getBalance(user_id, plan);
    return json({
      user: { name: user?.display_name || user?.username || "Elixpo user" },
      plan: plan.id,
      credits: { daily, extra },
      scope: SCOPE,
    });
  } catch (error) {
    return gatewayError(error);
  }
}
