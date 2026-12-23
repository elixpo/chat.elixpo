// The Worker entry: serves the OpenNext app and runs its scheduled work.
// @ts-expect-error Written by the OpenNext build.
import app from "../.open-next/worker.js";
import { handleVoice, isVoiceCall } from "./voice";

// @ts-expect-error Durable Object classes OpenNext's cache needs exported.
export * from "../.open-next/worker.js";

export default {
  fetch(request: Request, env: CloudflareEnv, ctx: ExecutionContext) {
    if (isVoiceCall(request)) return handleVoice(request, env, ctx, (inner) => app.fetch(inner, env, ctx));
    return app.fetch(request, env, ctx);
  },
  async scheduled(event: ScheduledController, env: CloudflareEnv, ctx: ExecutionContext) {
    const job = event.cron === "*/10 * * * *" ? "sandboxes" : "models";
    const response: Response = await app.fetch(
      new Request(`${env.APP_URL ?? "https://chat.elixpo.com"}/api/cron/${job}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${env.CRON_SECRET ?? ""}` },
      }),
      env,
      ctx,
    );
    if (!response.ok) throw new Error(`Scheduled ${job}: HTTP ${response.status}`);
  },
};
