import { readFile } from "node:fs/promises";
import { accessible, expect, noSidewaysScroll, send, shot, test } from "./helpers";

test("a person downloads their data and deletes all chats @phone", async ({ page, request }) => {
  await page.goto("/chat/new");
  await send(page, "hello there");
  await expect(page).toHaveURL(/\/chat\/(?!new)/);
  await expect(page.getByRole("button", { name: "Stop" })).toBeHidden();

  await page.goto("/settings?section=data");
  const waiting = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download", exact: true }).click();
  const file = JSON.parse(await readFile(await (await waiting).path(), "utf8"));
  expect(file.messages.some((message: { content: string }) => message.content === "hello there")).toBe(true);
  await shot(page, "your-data");
  await noSidewaysScroll(page);
  await accessible(page);

  await page.getByRole("button", { name: "Delete all chats" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete all chats" }).click();
  await expect(page.getByText(/deleted\.$/)).toBeVisible();
  expect((await (await request.get("/api/chats")).json()).chats).toEqual([]);
});

test("the site can be installed and followed", async ({ page, request }) => {
  await page.goto("/podcast");
  const manifest = await page.locator('link[rel="manifest"]').getAttribute("href");
  const { icons, start_url } = await (await request.get(manifest as string)).json();
  expect(start_url).toBe("/chat/new");
  for (const { src } of icons) expect((await request.get(src)).ok(), src).toBe(true);
  for (const kind of ["podcast", "news"]) {
    const feed = await request.get(`/${kind}/feed.xml`);
    expect(feed.headers()["content-type"]).toContain("rss+xml");
    const broken = await page.evaluate(
      (text) => new DOMParser().parseFromString(text, "text/xml").querySelector("parsererror")?.textContent ?? "",
      await feed.text(),
    );
    expect(broken).toBe("");
  }
  expect((await request.get("/.well-known/security.txt")).ok()).toBe(true);
  await page.goto("/changelog");
  await shot(page, "changelog");
});
