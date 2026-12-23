import { accessible, expect, noSidewaysScroll, shot, test } from "./helpers";

const GRANT = "urn:ietf:params:oauth:grant-type:device_code";

test("a terminal is signed in with its code and signed out again @phone", async ({ page, request }) => {
  const begun = await (
    await request.post("/api/crumb/v1/device/authorize", {
      data: { client_name: "Crumb", device_name: `Crumb on ${test.info().project.name}` },
    })
  ).json();
  const name = `Crumb on ${test.info().project.name}`;

  await page.goto("/device");
  await page.getByLabel("Code").fill("bbbb cccc");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "wrong or too old" })).toBeVisible();
  await shot(page, "device-code");

  await page.goto(begun.verification_uri_complete);
  await expect(page.getByText(begun.user_code)).toBeVisible();
  await expect(page.getByText(name)).toBeVisible();
  await shot(page, "device-confirm");
  await noSidewaysScroll(page);
  await accessible(page);
  await page.getByRole("button", { name: "Yes, sign it in" }).click();
  await expect(page.getByRole("heading", { name: "You are signed in" })).toBeVisible();

  const collect = () =>
    request.post("/api/crumb/v1/device/token", { data: { grant_type: GRANT, device_code: begun.device_code } });
  const { access_token } = await (await collect()).json();
  const headers = { Authorization: `Bearer ${access_token}` };
  expect((await request.get("/api/crumb/v1/me", { headers })).status()).toBe(200);

  await page.goto("/settings?section=account");
  await expect(page.getByText(name)).toBeVisible();
  await shot(page, "device-list");
  await accessible(page);
  await page.getByRole("button", { name: `Sign out ${name}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText(name, { exact: true })).toBeHidden();
  expect((await request.get("/api/crumb/v1/me", { headers })).status()).toBe(401);
});
