// Opens the demo house in a browser and gives the tests short ways to look at it.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as playwright from "playwright";

const folder = process.env.DEMO_FOLDER ?? ".demo";
export const access = JSON.parse(readFileSync(resolve(import.meta.dirname, "../..", folder, "access.json"), "utf8"));

/** BROWSER is chrome (as installed), firefox or webkit. */
export function launch(args = []) {
  const name = process.env.BROWSER ?? "chrome";
  if (name === "chrome") return playwright.chromium.launch({ channel: "chrome", args });
  return playwright[name].launch();
}

/** SLOW_DOWN=6 makes Chrome six times slower, like a cheap tablet or the machines of GitHub. */
export async function openDashboard(browser, path, settings = {}) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 }, timezoneId: access.timeZone, locale: "en-GB", ...settings });
  await context.addInitScript(({ address, token }) => {
    const tokens = { access_token: token, token_type: "Bearer", expires_in: 1e9, hassUrl: address, clientId: null, expires: Date.now() + 1e12, refresh_token: "" };
    localStorage.setItem("hassTokens", JSON.stringify(tokens));
  }, access);
  const page = await context.newPage();
  page.messages = listenToMessages(page);
  page.problems = [];
  page.on("pageerror", (error) => page.problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && page.problems.push(message.text()));
  if (process.env.SLOW_DOWN) {
    const session = await context.newCDPSession(page);
    await session.send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.SLOW_DOWN) });
  }
  await page.goto(access.address + path);
  await page.locator("hui-card").first().waitFor({ timeout: 30_000 });
  return page;
}

export const replayButton = (page) => page.locator(".instant-replay-button");
export const bar = (page) => page.locator("#instant-replay .bar");

/** Drags the timeline to a share of the period. */
export async function dragTo(page, share) {
  const box = await page.locator("#instant-replay .timeline").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * share, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
}

export const stateOnPage = (page, entityId) =>
  page.evaluate((id) => document.querySelector("home-assistant").hass.states[id]?.state, entityId);

export async function call(path, data) {
  const response = await fetch(access.address + path, {
    method: data ? "POST" : "GET",
    headers: { Authorization: `Bearer ${access.token}`, "Content-Type": "application/json" },
    body: data && JSON.stringify(data),
  });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

export async function startReplay(page) {
  await replayButton(page).click();
  await bar(page).waitFor();
  await page.waitForFunction(() => document.querySelector("#instant-replay").shadowRoot.querySelector(".day").textContent);
}

export const pausedAt = async (page, share) => {
  await dragTo(page, share);
  await page.waitForFunction(() => window.instantReplay.wanted === null);
  return page.evaluate(() => Date.now() - (Date.now() % 1000));
};

export const backToNow = async (page) => {
  await page.locator("#instant-replay .now").click();
  await bar(page).waitFor({ state: "hidden" });
};

/** Collects every message that the page sends to Home Assistant. Call this before the page opens. */
export function listenToMessages(page) {
  const messages = [];
  page.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => messages.push(...[JSON.parse(payload)].flat()))
  );
  return messages;
}

/** Asks Home Assistant itself, without the page, what the states were. */
export async function recordedStates(moment, entityIds) {
  const from = new Date(moment - 26 * 3_600_000).toISOString();
  const until = new Date(moment).toISOString();
  const query = new URLSearchParams({ filter_entity_id: entityIds.join(","), end_time: until, significant_changes_only: "0" });
  const history = await call(`/api/history/period/${from}?${query}`);
  return Object.fromEntries(history.map((rows) => [rows.at(-1).entity_id, rows.at(-1)]));
}
