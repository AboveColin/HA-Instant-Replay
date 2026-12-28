import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { after, before, test } from "node:test";
import { bar, launch, openDashboard, startReplay } from "./page.js";

let browser;
before(async () => (browser = await launch(["--auto-accept-this-tab-capture"])));
after(() => browser.close());

test("the day can be saved as a video", { skip: (process.env.BROWSER ?? "chrome") !== "chrome" && "only Chrome can choose the tab by itself" }, async () => {
  const page = await openDashboard(browser, "/tiles-house/home");
  await startReplay(page);
  await page.waitForFunction(() => window.instantReplay.everythingLoaded);
  const downloading = page.waitForEvent("download", { timeout: 28_000 });
  await bar(page).getByText("Save as video").click();
  await page.waitForFunction(() => window.instantReplay.isPlaying);
  assert.ok(await bar(page).locator(".bottom").isHidden());
  const download = await downloading;
  assert.match(download.suggestedFilename(), /^replay-\d{4}-\d\d-\d\d\.(mp4|webm)$/);
  const file = await download.path();
  assert.ok(statSync(file).size > 200_000, `${statSync(file).size} bytes`);
  if (process.env.KEEP_FILM) await download.saveAs(process.env.KEEP_FILM);
});

test("when the browser can not record, the bar says why", async () => {
  const page = await openDashboard(browser, "/tiles-house/home");
  await startReplay(page);
  await page.waitForFunction(() => window.instantReplay.everythingLoaded);
  // Any browser refuses here in its own way, so this test chooses the reason itself.
  await page.evaluate(() => (navigator.mediaDevices.getDisplayMedia = () => Promise.reject(new DOMException("No screen here", "NotSupportedError"))));
  await bar(page).getByText("Save as video").click();
  await bar(page).getByText("The video was not recorded: No screen here").waitFor({ timeout: 3000 });
});
