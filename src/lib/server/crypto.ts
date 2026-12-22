const encoder = new TextEncoder();

const hex = (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");

export async function sha256Hex(value: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

export async function hmacSha256Hex(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}

/** Compares without returning early, so timing does not reveal the prefix. */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function randomToken(bytes = 32): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

const MAX_SKEW_SECONDS = 300;

/**
 * Verifies the `sha256=<hex>[,sha256=<hex>]` signature that Elixpo Pay and
 * Elixpo Accounts send over `${timestamp}.${rawBody}`. Several values appear
 * while a secret is being rotated; any match is accepted.
 */
export async function verifyWebhook(
  secret: string,
  timestamp: string | null,
  header: string | null,
  rawBody: string,
  nowSeconds = Date.now() / 1000,
): Promise<boolean> {
  const sent = Number(timestamp);
  if (!timestamp || !header || !Number.isFinite(sent)) return false;
  if (Math.abs(nowSeconds - sent) > MAX_SKEW_SECONDS) return false;
  const expected = await hmacSha256Hex(secret, `${timestamp}.${rawBody}`);
  return header
    .split(",")
    .map((part) => part.trim().replace(/^sha256=/, ""))
    .some((candidate) => constantTimeEqual(candidate, expected));
}
