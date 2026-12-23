import { listDevices } from "@/lib/code/devices";
import { json, withUser } from "@/lib/server/http";

export const GET = withUser(async (_request, user) =>
  json({
    devices: (await listDevices(user.id)).map(({ id, name, created_at, used_at, expires_at }) => ({
      id,
      name,
      createdAt: created_at,
      usedAt: used_at,
      expiresAt: expires_at,
    })),
  }),
);
