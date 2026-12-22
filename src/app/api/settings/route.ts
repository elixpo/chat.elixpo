import { getDb } from "@/lib/server/env";
import { json, readJson, text, withUser } from "@/lib/server/http";

interface Row {
  custom_instructions: string | null;
  memory_enabled: number;
  email_notifications: number;
}

const load = async (id: string) =>
  (await getDb())
    .prepare("SELECT custom_instructions, memory_enabled, email_notifications FROM users WHERE id = ?")
    .bind(id)
    .first<Row>();

const view = (row: Row | null) => ({
  customInstructions: row?.custom_instructions ?? "",
  memoryEnabled: Boolean(row?.memory_enabled ?? 1),
  emailNotifications: Boolean(row?.email_notifications ?? 1),
});

export const GET = withUser(async (_request, user) => json(view(await load(user.id))));

export const PATCH = withUser(async (request, user) => {
  const next = { ...view(await load(user.id)), ...(await readJson(request)) };
  await (await getDb())
    .prepare("UPDATE users SET custom_instructions = ?, memory_enabled = ?, email_notifications = ? WHERE id = ?")
    .bind(
      text(next.customInstructions, "Instructions", 4000, false) || null,
      next.memoryEnabled ? 1 : 0,
      next.emailNotifications ? 1 : 0,
      user.id,
    )
    .run();
  return json(view(await load(user.id)));
});
