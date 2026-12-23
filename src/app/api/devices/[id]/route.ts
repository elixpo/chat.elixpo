import { signOutDevice } from "@/lib/code/devices";
import { json, withUser } from "@/lib/server/http";

export const DELETE = withUser<{ id: string }>(async (_request, user, { id }) => {
  await signOutDevice(user.id, id);
  return json({ ok: true });
});
