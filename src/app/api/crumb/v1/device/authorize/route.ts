import { beginSignIn } from "@/lib/code/devices";
import { gatewayError } from "@/lib/code/gateway";
import { sha256Hex } from "@/lib/server/crypto";
import { getEnv } from "@/lib/server/env";
import { json, rateLimit, readJson } from "@/lib/server/http";

/** Starts the sign-in of a terminal. Nobody is signed in yet, so it is limited by address. */
export async function POST(request: Request) {
  try {
    const address = request.headers.get("cf-connecting-ip") ?? "unknown";
    await rateLimit(`device:${(await sha256Hex(address)).slice(0, 24)}`, 20, 600);
    const body = await readJson(request);
    const { origin } = new URL((await getEnv()).APP_URL || request.url);
    const started = await beginSignIn({ clientName: body.client_name, deviceName: body.device_name }, origin);
    return json(started, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return gatewayError(error);
  }
}
