import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { backToNow, bar, call, dragTo, launch, openDashboard, pausedAt, recordedStates, startReplay, stateOnPage } from "./page.js";

let browser;
before(async () => (browser = await launch()));
afterEach(() => Promise.all(browser.contexts().map((context) => context.close())));
after(() => browser.close());

const RECORDED = [
  "light.living_room", "light.kitchen", "light.hall", "light.bedroom", "light.kids_room", "light.bathroom", "light.garden",
  "cover.living_room", "climate.house", "lock.front_door", "binary_sensor.hall_motion", "media_player.television",
  "vacuum.robbie", "person.emma", "sensor.outside_temperature", "sensor.power", "sensor.bathroom_humidity", "sun.sun",
];
const COMPARED_ATTRIBUTES = ["brightness", "temperature", "current_temperature", "hvac_action", "media_title", "current_position"];

test("every state on the page equals what Home Assistant recorded, at any moment", async () => {
  const page = await openDashboard(browser, "/tiles-house/home");
  await startReplay(page);
  let compared = 0;
  for (const share of [0.02, 0.17, 0.33, 0.41, 0.55, 0.68, 0.81, 0.87, 0.93, 0.98]) {
    await dragTo(page, share);
    const { moment, states } = await page.evaluate((ids) => {
      const { hass } = document.querySelector("home-assistant");
      return { moment: window.instantReplay.moment, states: Object.fromEntries(ids.map((id) => [id, hass.states[id]])) };
    }, RECORDED);
    const recorded = await recordedStates(moment, RECORDED);
    for (const entityId of RECORDED) {
      assert.equal(states[entityId].state, recorded[entityId].state, `${entityId} at ${new Date(moment).toISOString()}`);
      for (const name of COMPARED_ATTRIBUTES) {
        assert.equal(states[entityId].attributes[name] ?? null, recorded[entityId].attributes[name] ?? null, `${entityId} ${name}`);
      }
      compared++;
    }
  }
  assert.equal(compared, 180);
  assert.deepEqual(page.problems, []);
});

test("a card with a template shows the text of that moment", async () => {
  const page = await openDashboard(browser, "/tiles-house/home");
  await startReplay(page);
  for (const share of [0.45, 0.9]) {
    await dragTo(page, share);
    const expected = await page.evaluate(() => {
      const { states } = document.querySelector("home-assistant").hass;
      const lights = Object.values(states).filter((state) => state.entity_id.startsWith("light.") && state.state === "on").length;
      const clock = new Date(window.instantReplay.moment).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
      return `It is ${clock}. ${lights} lights are on, and Emma is ${states["person.emma"].state === "home" ? "home" : "away"}.`;
    });
    await page.locator("hui-markdown-card").getByText(expected).waitFor({ timeout: 4000 });
  }
});

test("graphs ask for nothing after the moment", async () => {
  const page = await openDashboard(browser, "/tiles-house/home");
  await startReplay(page);
  page.messages.length = 0;
  const moment = await pausedAt(page, 0.5);
  const historyAsked = () => page.messages.filter(({ type }) => ["history/stream", "recorder/statistics_during_period"].includes(type));
  for (let waited = 0; waited < 10_000 && !historyAsked().some(({ type }) => type === "history/stream"); waited += 200) await page.waitForTimeout(200);
  await page.waitForTimeout(500);
  const asked = historyAsked();
  assert.ok(asked.some(({ type }) => type === "history/stream"), "a graph loaded again");
  for (const message of asked) assert.ok(Math.abs(Date.parse(message.end_time) - moment) < 10_000, `${message.type} ends at ${message.end_time}`);
});

test("a graph follows while the replay plays", async () => {
  const page = await openDashboard(browser, "/tiles-house/home");
  await startReplay(page);
  await pausedAt(page, 0.5);
  await page.waitForTimeout(1200);
  const lastPoint = () =>
    page.evaluate(() => {
      const inside = (root) => [...root.querySelectorAll("*")].flatMap((element) => [element, ...(element.shadowRoot ? inside(element.shadowRoot) : [])]);
      const graph = inside(document).find((element) => element.localName === "hui-history-graph-card");
      return Math.max(...graph._stateHistory.line[0].data[0].states.map((state) => state.last_changed));
    });
  const before = await lastPoint();
  await page.keyboard.press("Space");
  await page.waitForTimeout(2500);
  await page.keyboard.press("Space");
  const moment = await page.evaluate(() => window.instantReplay.moment);
  const now = await lastPoint();
  assert.ok(now > before + 600_000, "new points arrived");
  assert.ok(now <= moment, "and none from after the moment");
});

test("an entity without history is unavailable, and the bar says so", async () => {
  const page = await openDashboard(browser, "/tiles-house/second");
  assert.equal(await stateOnPage(page, "sensor.not_recorded"), "5");
  await startReplay(page);
  assert.equal(await stateOnPage(page, "sensor.not_recorded"), "unavailable");
  await bar(page).getByText("Home Assistant keeps no history of: Not recorded").waitFor();
  await backToNow(page);
  assert.equal(await stateOnPage(page, "sensor.not_recorded"), "5");
});

test("a card that reads all states never sees one that is not loaded yet", async () => {
  const page = await openDashboard(browser, "/tiles-house/second");
  await page.locator("demo-counting-card").waitFor();
  const shown = () => page.locator("demo-counting-card").evaluate((card) => card.shown);
  await page.waitForTimeout(500);
  const before = await shown();
  await startReplay(page);
  await pausedAt(page, 0.5);
  await page.waitForFunction(() => window.instantReplay.everythingLoaded);
  const during = (await shown()).slice(before.length);
  assert.ok(during.length > 3);
  assert.equal(Math.max(...during), during.at(-1), `unavailable: ${during}`);
});

test("what changes in the house meanwhile waits until the user is back", async () => {
  const page = await openDashboard(browser, "/tiles-house/home");
  await startReplay(page);
  await pausedAt(page, 0.5);
  const past = await stateOnPage(page, "vacuum.robbie");
  await call("/api/services/demo_house/set_state", { entity: "vacuum.robbie", state: "error" });
  await page.waitForTimeout(500);
  assert.equal(await stateOnPage(page, "vacuum.robbie"), past);
  await backToNow(page);
  assert.equal(await stateOnPage(page, "vacuum.robbie"), "error");
  await call("/api/services/demo_house/set_state", { entity: "vacuum.robbie", state: "docked" });
  await page.waitForFunction(() => document.querySelector("home-assistant").hass.states["vacuum.robbie"].state === "docked");
});

test("the day before can be reached, and shows other states", async () => {
  const page = await openDashboard(browser, "/tiles-house/home");
  await startReplay(page);
  await pausedAt(page, 0.5);
  const day = page.locator("#instant-replay .day");
  const today = await day.textContent();
  const moment = await page.evaluate(() => window.instantReplay.moment);
  await page.locator("#instant-replay .earlier").click();
  await page.waitForFunction((before) => window.instantReplay.moment && window.instantReplay.moment < before - 80_000_000, moment);
  assert.notEqual(await day.textContent(), today);
  assert.ok(Math.abs(moment - (await page.evaluate(() => window.instantReplay.moment)) - 86_400_000) < 60_000);
});
