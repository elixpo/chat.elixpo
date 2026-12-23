import { signOutDevice } from "@/lib/code/devices";
import { gatewayError, requireDevice } from "@/lib/code/gateway";
import { json } from "@/lib/server/http";

/** Signs out the terminal that asks. */
export async function DELETE(request: Request) {
  try {
    const device = await requireDevice(request);
    await signOutDevice(device.user_id, device.id);
    return json({ ok: true });
  } catch (error) {
    return gatewayError(error);
  }
}
