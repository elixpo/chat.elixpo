import { gatewayError, listModels } from "@/lib/code/gateway";
import { json } from "@/lib/server/http";

export async function GET(request: Request) {
  try {
    return json({ object: "list", data: await listModels(request) });
  } catch (error) {
    return gatewayError(error);
  }
}
