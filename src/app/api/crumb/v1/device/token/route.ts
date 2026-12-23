import { collectToken, DEVICE_GRANT, SCOPE, TOKEN_SECONDS } from "@/lib/code/devices";
import { gatewayError } from "@/lib/code/gateway";
import { json } from "@/lib/server/http";

const headers = { "Cache-Control": "no-store" };
const refuse = (error: string) => json({ error }, { status: 400, headers });

/** A terminal asks here until the person has answered. Errors have the shape OAuth gives them. */
export async function POST(request: Request) {
  try {
    const raw = (await request.text()).slice(0, 10_000);
    const isForm = request.headers.get("content-type")?.includes("application/x-www-form-urlencoded");
    let body: Record<string, unknown> | null = null;
    try {
      body = isForm ? Object.fromEntries(new URLSearchParams(raw)) : JSON.parse(raw);
    } catch {
      // Said below.
    }
    if (body?.grant_type !== DEVICE_GRANT) return refuse("unsupported_grant_type");
    if (typeof body.device_code !== "string") return refuse("invalid_request");
    const result = await collectToken(body.device_code);
    if ("error" in result) return refuse(result.error);
    return json(
      { access_token: result.token, token_type: "Bearer", expires_in: TOKEN_SECONDS, scope: SCOPE },
      { headers },
    );
  } catch (error) {
    return gatewayError(error);
  }
}
