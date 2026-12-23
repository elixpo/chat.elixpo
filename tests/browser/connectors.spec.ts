import { accessible, expect, noSidewaysScroll, shot, test } from "./helpers";

test.beforeEach(async ({ request, baseURL }) => {
  const { connectors } = await (await request.get("/api/connectors")).json();
  for (const { id } of connectors) {
    await request.delete(`/api/connectors/${id}`, { headers: { Origin: baseURL as string } });
  }
});

test("an app is added from the list and its tools get rules @phone", async ({ page }) => {
  await page.goto("/settings?section=connectors");
  await page.getByLabel("Search apps").fill("documentation");
  await expect(page.getByRole("button", { name: "Connect Notion" })).toBeHidden();
  await page.getByRole("button", { name: "Connect Context7" }).click();
  await expect(page.getByLabel("Use Context7")).toBeChecked();
  await page.getByLabel("Search apps").fill("");
  await expect(page.getByRole("button", { name: "Connect Context7" })).toBeHidden();
  await shot(page, "connectors");

  await page.getByText("3 tools").click();
  await page.getByRole("button", { name: /Rule for Search pages: Allowed/ }).click();
  await page.getByRole("menuitemradio", { name: "Ask first" }).click();
  await page.getByRole("button", { name: /Rule for Update page: Ask first/ }).click();
  await expect(page.getByRole("menuitemradio", { name: "Allowed" })).toHaveCount(0);
  await page.getByRole("menuitemradio", { name: "Off" }).click();
  await expect(page.getByRole("button", { name: /Rule for Update page: Off/ })).toBeVisible();
  await shot(page, "connector-rules");
  await noSidewaysScroll(page);
  await accessible(page);

  await page.reload();
  await page.getByText("3 tools").click();
  await expect(page.getByRole("button", { name: /Rule for Search pages: Ask first/ })).toBeVisible();
  await page.getByRole("button", { name: "Refresh tools" }).click();
  await expect(page.getByText("Context7 has 3 tools.")).toBeVisible();
});

test("an app without a sign-in asks for a token @phone", async ({ page }) => {
  await page.goto("/settings?section=connectors");
  await page.getByRole("button", { name: "Connect GitHub" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("link", { name: /Make a token at GitHub/ })).toBeVisible();
  await dialog.getByLabel("Access token").fill("github_pat_x");
  await shot(page, "connector-token");
  await accessible(page);
  await dialog.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByLabel("Use GitHub")).toBeChecked();
});
