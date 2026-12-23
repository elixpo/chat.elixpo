import { nanoid } from "nanoid";
import { randomToken, sha256Hex } from "@/lib/server/crypto";
import { getDb } from "@/lib/server/env";
import { HttpError } from "@/lib/server/http";

/**
 * Signs in a Crumb that runs on a person's own computer (RFC 8628). Crumb shows
 * a short code, the person confirms it on /device, and Crumb collects a token.
 */

const CODE_LIFETIME = 10 * 60;
const INTERVAL = 5;
const TOKEN_LIFETIME = 90 * 24 * 60 * 60;
const MAX_DEVICES = 20;
/** Credits set aside longer ago than this belong to a call that never ended properly. */
const HOLD_LIFETIME_MS = 10 * 60 * 1000;
export const SCOPE = "account models sessions:read";
export const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";

/** No vowels, so no words, and nothing that looks like something else. */
const LETTERS = "BCDFGHJKLMNPQRSTVWXZ";

export interface Device {
  id: string;
  user_id: string;
  name: string;
  token_hash: string;
  created_at: number;
  used_at: number;
  expires_at: number;
}

function userCode(): string {
  let code = "";
  // 240 is the largest multiple of 20 in a byte. Above it, some letters would come up more often.
  while (code.length < 8) {
    for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
      if (byte < 240 && code.length < 8) code += LETTERS[byte % 20];
    }
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** The code as it is stored, from whatever a person typed. */
export function readUserCode(typed: unknown): string {
  const letters = String(typed ?? "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
  if (letters.length !== 8) throw new HttpError(400, "The code has eight letters.", "bad_code");
  return `${letters.slice(0, 4)}-${letters.slice(4)}`;
}

/** A name that is safe to show: one line of printable text. */
const cleanName = (value: unknown) =>
  (typeof value === "string" ? value : "")
    .replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, " ")
    .trim()
    .slice(0, 60);

export async function beginSignIn(input: { clientName: unknown; deviceName: unknown }, origin: string) {
  const deviceCode = randomToken();
  const code = userCode();
  const now = Date.now();
  const db = await getDb();
  await db.batch([
    db.prepare("DELETE FROM device_codes WHERE expires_at < ?").bind(now - 3_600_000),
    db.prepare("DELETE FROM devices WHERE expires_at < ?").bind(now),
    db
      .prepare("INSERT INTO device_codes (code_hash, user_code, name, interval_s, expires_at) VALUES (?, ?, ?, ?, ?)")
      .bind(
        await sha256Hex(deviceCode),
        code,
        cleanName(input.deviceName) || cleanName(input.clientName) || "Crumb",
        INTERVAL,
        now + CODE_LIFETIME * 1000,
      ),
  ]);
  return {
    device_code: deviceCode,
    user_code: code,
    verification_uri: `${origin}/device`,
    verification_uri_complete: `${origin}/device?code=${code}`,
    expires_in: CODE_LIFETIME,
    interval: INTERVAL,
  };
}

export type SignInError = "authorization_pending" | "slow_down" | "access_denied" | "expired_token";

/** What the terminal gets when it asks whether the person has confirmed. */
export async function collectToken(deviceCode: string): Promise<{ token: string } | { error: SignInError }> {
  const db = await getDb();
  const hash = await sha256Hex(deviceCode);
  const now = Date.now();
  const row = await db
    .prepare("SELECT state, interval_s, polled_at, expires_at FROM device_codes WHERE code_hash = ?")
    .bind(hash)
    .first<{ state: string; interval_s: number; polled_at: number; expires_at: number }>();
  if (!row || row.expires_at <= now) return { error: "expired_token" };
  if (row.state === "denied") {
    await db.prepare("DELETE FROM device_codes WHERE code_hash = ?").bind(hash).run();
    return { error: "access_denied" };
  }
  if (row.state === "waiting") {
    // A second of grace, because the clock of a network is not exact.
    const early = now - row.polled_at < row.interval_s * 1000 - 1000;
    await db
      .prepare("UPDATE device_codes SET polled_at = ?, interval_s = interval_s + ? WHERE code_hash = ?")
      .bind(now, early ? 5 : 0, hash)
      .run();
    return { error: early ? "slow_down" : "authorization_pending" };
  }
  // Taking the row away first means one code never gives two tokens.
  const taken = await db
    .prepare("DELETE FROM device_codes WHERE code_hash = ? AND state = 'allowed' RETURNING user_id, name")
    .bind(hash)
    .first<{ user_id: string; name: string }>();
  if (!taken) return { error: "expired_token" };
  const token = `crumb_${randomToken()}`;
  await db
    .prepare(
      "INSERT INTO devices (id, user_id, name, token_hash, created_at, used_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(nanoid(), taken.user_id, taken.name, await sha256Hex(token), now, now, now + TOKEN_LIFETIME * 1000)
    .run();
  return { token };
}

export const TOKEN_SECONDS = TOKEN_LIFETIME;

const gone = () => new HttpError(404, "That code is wrong or too old. Start again in your terminal.", "not_found");

export async function findSignIn(code: string): Promise<{ name: string }> {
  const row = await (await getDb())
    .prepare("SELECT name FROM device_codes WHERE user_code = ? AND state = 'waiting' AND expires_at > ?")
    .bind(code, Date.now())
    .first<{ name: string }>();
  if (!row) throw gone();
  return row;
}

export async function answerSignIn(userId: string, code: string, allow: boolean): Promise<void> {
  if (allow && (await listDevices(userId)).length >= MAX_DEVICES) {
    throw new HttpError(
      409,
      `You have ${MAX_DEVICES} terminals signed in. Sign one out in Settings first.`,
      "too_many",
    );
  }
  const { meta } = await (await getDb())
    .prepare(
      "UPDATE device_codes SET state = ?, user_id = ? WHERE user_code = ? AND state = 'waiting' AND expires_at > ?",
    )
    .bind(allow ? "allowed" : "denied", userId, code, Date.now())
    .run();
  if (!meta.changes) throw gone();
}

export async function listDevices(userId: string): Promise<Device[]> {
  const db = await getDb();
  await db.prepare("DELETE FROM devices WHERE user_id = ? AND expires_at <= ?").bind(userId, Date.now()).run();
  const { results } = await db
    .prepare("SELECT * FROM devices WHERE user_id = ? ORDER BY used_at DESC")
    .bind(userId)
    .all<Device>();
  return results;
}

export async function signOutDevice(userId: string, id: string): Promise<void> {
  await (await getDb()).prepare("DELETE FROM devices WHERE id = ? AND user_id = ?").bind(id, userId).run();
}

export async function findDevice(tokenHash: string): Promise<Device | null> {
  const db = await getDb();
  const now = Date.now();
  const row = await db
    .prepare("SELECT * FROM devices WHERE token_hash = ? AND expires_at > ?")
    .bind(tokenHash, now)
    .first<Device>();
  // Once an hour is enough for "last used".
  if (row && now - row.used_at > 3_600_000) {
    await db.prepare("UPDATE devices SET used_at = ? WHERE id = ?").bind(now, row.id).run();
  }
  return row;
}

/**
 * Sets credits aside before a call, over all terminals of the person, so that
 * calls sent together cannot spend the same credits. False when too few are left.
 */
export async function holdCredits(device: Device, credits: number, left: number): Promise<boolean> {
  const now = Date.now();
  const { meta } = await (await getDb())
    .prepare(
      `UPDATE devices SET held = CASE WHEN held_at > ?1 THEN held ELSE 0 END + ?2, held_at = ?3
        WHERE id = ?4 AND ?2 + (
          SELECT COALESCE(SUM(CASE WHEN held_at > ?1 THEN held ELSE 0 END), 0) FROM devices WHERE user_id = ?5
        ) <= ?6`,
    )
    .bind(now - HOLD_LIFETIME_MS, credits, now, device.id, device.user_id, left)
    .run();
  return meta.changes > 0;
}

export async function releaseCredits(device: Device, credits: number): Promise<void> {
  await (await getDb())
    .prepare("UPDATE devices SET held = MAX(0, held - ?) WHERE id = ?")
    .bind(credits, device.id)
    .run();
}
