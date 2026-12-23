import { cleanTools } from "@/lib/connectors";
import { McpClient, NeedsSignIn } from "@/lib/connectors/mcp";
import { bearer, getConnector, markBroken, type RemoteTool, type ToolRule } from "@/lib/connectors/store";
import { getDb } from "@/lib/server/env";
import { HttpError, json, rateLimit, readJson, withUser } from "@/lib/server/http";

/** Switches an app on or off, sets the rule of one tool, or asks the app for its tools again. */
export const PATCH = withUser<{ id: string }>(async (request, user, { id }) => {
  const body = await readJson(request);
  const row = await getConnector(user.id, id);
  const db = await getDb();

  if (typeof body.enabled === "boolean") {
    await db
      .prepare("UPDATE connectors SET enabled = ? WHERE id = ?")
      .bind(body.enabled ? 1 : 0, id)
      .run();
    return json({ ok: true });
  }
  if (row.kind !== "mcp") throw new HttpError(400, "That cannot be changed for this app.", "bad_request");

  if (typeof body.tool === "string") {
    const known = (JSON.parse(row.tools) as RemoteTool[]).some((tool) => tool.name === body.tool);
    if (!known || !["default", "ask", "off"].includes(String(body.rule))) {
      throw new HttpError(400, "That tool was not found.", "bad_request");
    }
    // One statement, so two changes made together are both kept.
    const path = `$."${body.tool}"`;
    const change = body.rule === "default" ? "json_remove(rules, ?1)" : "json_set(rules, ?1, ?3)";
    const values = body.rule === "default" ? [path, id] : [path, id, body.rule as ToolRule];
    await db
      .prepare(`UPDATE connectors SET rules = ${change} WHERE id = ?2`)
      .bind(...values)
      .run();
    return json({ ok: true });
  }

  if (body.refresh !== true) throw new HttpError(400, "Nothing to change.", "bad_request");
  await rateLimit(`connect:${user.id}`, 20, 600);
  try {
    const client = new McpClient(row.address, await bearer(row), AbortSignal.timeout(30_000));
    await client.connect();
    const tools = cleanTools(await client.listTools());
    if (!tools.length) throw new HttpError(400, "This server has no tools that can be used here.", "no_tools");
    await db.prepare("UPDATE connectors SET tools = ?, broken = 0 WHERE id = ?").bind(JSON.stringify(tools), id).run();
    return json({ count: tools.length });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error instanceof NeedsSignIn) {
      await markBroken(id);
      throw new HttpError(401, `Sign in to ${row.name} again.`, "reconnect");
    }
    throw new HttpError(502, `${row.name} did not answer. Try again.`, "refused");
  }
});

export const DELETE = withUser<{ id: string }>(async (_request, user, { id }) => {
  await (await getDb()).prepare("DELETE FROM connectors WHERE id = ? AND user_id = ?").bind(id, user.id).run();
  return json({ ok: true });
});
