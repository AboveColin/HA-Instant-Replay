import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { bar, call, launch, openDashboard, pausedAt, startReplay, stateOnPage } from "./page.js";

let browser;
before(async () => (browser = await launch()));
afterEach(() => Promise.all(browser.contexts().map((context) => context.close())));
after(() => browser.close());

const replay = (page) => page.evaluate(() => (({ moment, start, end, isPlaying, isOpen }) => ({ moment, start, end, isPlaying, isOpen }))(window.instantReplay));

test("one click plays the last 24 hours, and space stops it", async () => {
  const page = await openDashboard(browser, "/tiles-house/home");
  await startReplay(page);
  await page.waitForTimeout(1500);
  const playing = await replay(page);
  assert.ok(playing.isPlaying);
  assert.ok(playing.moment > playing.start);
  assert.equal(playing.end - playing.start, 86_400_000);
  await page.keyboard.press("Space");
  const paused = await replay(page);
  assert.equal(paused.isPlaying, false);
  await page.waitForTimeout(300);
  assert.equal((await replay(page)).moment, paused.moment);
});

test("the arrow keys go five minutes back and forth", async () => {
  const page = await openDashboard(browser, "/tiles-house/home");
  await startReplay(page);
  await pausedAt(page, 0.5);
  const { moment } = await replay(page);
  await page.keyboard.press("ArrowRight");
  assert.equal((await replay(page)).moment, moment + 300_000);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  assert.equal((await replay(page)).moment, moment - 300_000);
});

test("the address can start a replay, which returns to now at the end", async () => {
  const page = await openDashboard(browser, "/tiles-house/home?replay=2");
  await bar(page).waitFor({ timeout: 5000 });
  await bar(page).waitFor({ state: "hidden", timeout: 12_000 });
  assert.equal(await stateOnPage(page, "light.living_room"), "on");
});

test("the play action starts it only on the dashboard that is named", async () => {
  const [named, other] = await Promise.all(["/our-house/home", "/tiles-house/second"].map((path) => openDashboard(browser, path)));
  await Promise.all([named, other].map((page) => page.locator(".instant-replay-button").waitFor()));
  await named.waitForTimeout(500);
  await call("/api/services/instant_replay/play", { dashboard: "/our-house/home", seconds: 120 });
  await bar(named).waitFor({ timeout: 5000 });
  assert.equal(await other.locator("#instant-replay .bar").count(), 0);
  assert.match(await bar(named).locator(".speed").textContent(), /120/);
});

test("another view opened during the replay shows the past too", async () => {
  const page = await openDashboard(browser, "/tiles-house/home");
  await startReplay(page);
  await pausedAt(page, 0.6);
  await page.getByRole("tab", { name: "Second" }).click();
  await page.locator("hui-gauge-card").waitFor();
  assert.ok((await replay(page)).isOpen);
  const power = await stateOnPage(page, "sensor.power");
  await page.locator("hui-gauge-card").getByText(power).first().waitFor({ timeout: 4000 });
});

test("the last event is told with its cause", async () => {
  const page = await openDashboard(browser, "/tiles-house/home");
  await startReplay(page);
  await page.waitForFunction(() => window.instantReplay.causes.size > 20);
  const event = await page.evaluate(() => {
    const { changes, causes } = window.instantReplay;
    return changes.find((change) => change.entityId === "cover.living_room" && change.state === "open" && causes.size);
  });
  await page.evaluate((time) => {
    window.instantReplay.pause();
    window.instantReplay.seek(time + 500);
  }, event.time);
  assert.equal(await bar(page).locator(".what").textContent(), "Living room blinds: Open");
  assert.match(await bar(page).locator(".cause").textContent(), /^\d\d:\d\d by Blinds at sunrise$/);
});

test("one button plays what happened while the user was away", async () => {
  const page = await openDashboard(browser, "/tiles-house/home");
  await startReplay(page);
  await page.waitForFunction(() => window.instantReplay.everythingLoaded);
  const away = await page.evaluate(() => {
    const { instantReplay } = window;
    instantReplay.pause();
    instantReplay.setSeconds(6);
    window.shown = [];
    instantReplay.addEventListener("shown", () => {
      const { state } = document.querySelector("home-assistant").hass.states["person.emma"];
      window.shown.push({ moment: instantReplay.moment, state });
    });
    return instantReplay.timeAway();
  });
  await bar(page).getByText("While you were away").click();
  await page.waitForFunction(() => window.shown.length > 1 && !window.instantReplay.isPlaying, null, { timeout: 20_000 });
  const shown = await page.evaluate(() => window.shown);
  assert.deepEqual(shown[0], { moment: away.from, state: "not_home" });
  assert.deepEqual(shown.at(-1), { moment: away.to, state: "home" });
  assert.ok(shown.slice(0, -1).every(({ state }) => state === "not_home"));
});
