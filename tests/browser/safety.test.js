import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { access, backToNow, bar, launch, openDashboard, pausedAt, startReplay, stateOnPage } from "./page.js";

let browser;
before(async () => (browser = await launch()));
afterEach(() => Promise.all(browser.contexts().map((context) => context.close())));
after(() => browser.close());

/** Every action that Home Assistant itself receives, whoever sends it. */
async function listenToActions() {
  const socket = new WebSocket(access.address.replace("http", "ws") + "/api/websocket");
  const actions = [];
  await new Promise((ready, failed) => {
    socket.onerror = failed;
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === "auth_required") socket.send(JSON.stringify({ type: "auth", access_token: access.token }));
      if (message.type === "auth_ok") socket.send(JSON.stringify({ id: 1, type: "subscribe_events", event_type: "call_service" }));
      if (message.type === "result") ready();
      if (message.type === "event") actions.push(message.event.data);
    };
  });
  return { actions: () => actions.filter(({ domain }) => domain === "light"), close: () => socket.close() };
}

const tryEverything = (page) =>
  page.evaluate(async () => {
    const { hass } = document.querySelector("home-assistant");
    const target = { entity_id: "light.kids_room" };
    const attempts = {
      callService: () => hass.callService("light", "toggle", target),
      callWS: () => hass.callWS({ type: "call_service", domain: "light", service: "toggle", service_data: target }),
      sendWS: () => hass.sendWS({ type: "call_service", domain: "light", service: "toggle", service_data: target }),
      script: () => hass.callWS({ type: "execute_script", sequence: [{ action: "light.toggle", target }] }),
      subscribe: () => hass.connection.subscribeMessage(() => {}, { type: "execute_script", sequence: [{ action: "light.toggle", target }] }),
      api: () => hass.callApi("POST", "services/light/toggle", target),
      fetch: () => hass.fetchWithAuth("/api/services/light/toggle", { method: "POST", body: JSON.stringify(target) }),
    };
    const refused = [];
    for (const [name, attempt] of Object.entries(attempts)) await Promise.resolve().then(attempt).catch(() => refused.push(name));
    return refused;
  });

test("nothing on the page can act on the house in the past, and everything can again afterwards", async () => {
  const listener = await listenToActions();
  const page = await openDashboard(browser, "/tiles-house/home");
  await startReplay(page);
  await pausedAt(page, 0.6);
  await page.locator("hui-tile-card").filter({ hasText: "Kitchen" }).locator("ha-tile-icon").first().click();
  await bar(page).getByText("This is the past. Nothing in the house changes.").waitFor();
  assert.deepEqual(await tryEverything(page), ["callWS", "script", "subscribe", "api", "fetch"]);
  await page.waitForTimeout(500);
  assert.deepEqual(listener.actions(), []);

  await backToNow(page);
  assert.deepEqual(await tryEverything(page), []);
  await page.waitForTimeout(500);
  assert.equal(listener.actions().length, 7);
  listener.close();
});

test("afterwards the page is as it was", async () => {
  const page = await openDashboard(browser, "/tiles-house/home");
  const look = () =>
    page.evaluate(() => {
      const app = document.querySelector("home-assistant");
      return {
        clockIsRight: Math.abs(Date.now() - performance.timeOrigin - performance.now()) < 2000,
        ownDate: Date === window.dateBefore,
        ownUpdate: Object.hasOwn(app, "_updateHass"),
        padding: document.body.style.paddingBottom,
        states: Object.fromEntries(Object.entries(app.hass.states).map(([id, state]) => [id, state.state])),
      };
    });
  await page.evaluate(() => (window.dateBefore = Date));
  const before = await look();
  await startReplay(page);
  await pausedAt(page, 0.4);
  assert.equal((await look()).clockIsRight, false);
  await page.keyboard.press("Escape");
  await bar(page).waitFor({ state: "hidden" });
  const afterwards = await look();
  for (const entityId of ["vacuum.robbie"]) delete before.states[entityId], delete afterwards.states[entityId];
  assert.deepEqual(afterwards, before);
  assert.equal(before.clockIsRight, true);
  assert.deepEqual(page.problems, []);
});

for (const [place, path] of [["the settings", "/config/dashboard"], ["edit mode", "/editable-house/home?edit=1"]]) {
  test(`going to ${place} ends the replay`, async () => {
    const page = await openDashboard(browser, "/editable-house/home");
    await startReplay(page);
    await page.evaluate((to) => {
      history.pushState(null, "", to);
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    }, path);
    await bar(page).waitFor({ state: "hidden", timeout: 4000 });
    assert.ok(await page.evaluate(() => Math.abs(Date.now() - performance.timeOrigin - performance.now()) < 2000));
  });
}

test("losing the connection ends the replay, and the page recovers", async () => {
  const page = await openDashboard(browser, "/tiles-house/home");
  await startReplay(page);
  await page.evaluate(() => document.querySelector("home-assistant").hass.connection.socket.close());
  await bar(page).waitFor({ state: "hidden", timeout: 4000 });
  await page.waitForFunction(() => document.querySelector("home-assistant").hass.connected, null, { timeout: 15_000 });
  assert.equal(await stateOnPage(page, "light.living_room"), "on");
});

test("when Home Assistant changed inside, the replay says so and leaves the page alone", async () => {
  const page = await openDashboard(browser, "/tiles-house/home");
  await page.evaluate(() => (document.querySelector("home-assistant")._updateHass = undefined));
  await page.locator(".instant-replay-button").click();
  await page.getByText("does not work with this version of Home Assistant").first().waitFor({ timeout: 4000 });
  assert.equal(await page.locator("#instant-replay .bar").count(), 0);
  assert.equal(await stateOnPage(page, "light.living_room"), "on");
});
