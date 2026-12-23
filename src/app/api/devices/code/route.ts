import { answerSignIn, findSignIn, readUserCode } from "@/lib/code/devices";
import { HttpError, json, rateLimit, readJson, withUser } from "@/lib/server/http";

/** Looks a code up, or answers it. Few tries, so codes cannot be guessed. */
export const POST = withUser(async (request, user) => {
  await rateLimit(`device-code:${user.id}`, 20, 600);
  const body = await readJson(request);
  const code = readUserCode(body.code);
  if (body.answer === undefined) return json({ code, ...(await findSignIn(code)) });
  if (body.answer !== "allow" && body.answer !== "deny") throw new HttpError(400, "Answer yes or no.", "bad_request");
  await answerSignIn(user.id, code, body.answer === "allow");
  return json({ ok: true });
});
