import { getEnv } from "@/lib/server/env";

/** Where links to published pages point. In development they stay local, whatever wrangler.toml names. */
export async function addresses(): Promise<{ PUBLISHED_ORIGIN?: string; APP_URL?: string }> {
  const { PUBLISHED_ORIGIN, APP_URL } = await getEnv();
  if (process.env.NODE_ENV !== "development") return { PUBLISHED_ORIGIN, APP_URL };
  return { PUBLISHED_ORIGIN, APP_URL: process.env.APP_URL ?? `http://localhost:${process.env.PORT ?? 3000}` };
}
