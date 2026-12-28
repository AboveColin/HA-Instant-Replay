import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

globalThis.document = { querySelector: () => null };
globalThis.requestAnimationFrame = (callback) => setTimeout(callback, 1);
globalThis.matchMedia = () => ({ matches: true });
const { Replay } = await import("../../custom_components/instant_replay/frontend/replay.js");

const now = Date.now();
const entity = (entity_id, state) => ({ entity_id, state, attributes: {}, last_changed: new Date(now).toISOString() });
const states = { "light.hall": entity("light.hall", "on"), "sun.sun": entity("sun.sun", "above_horizon") };

/** Stands in for the page. `answer` says what Home Assistant sends back. */
class FakeHouse extends EventTarget {
  templates = [];
  presentStates = states;
  hass = { entities: {}, user: { id: "me" } };
  shown = [];
  isBack = true;

  constructor(answer) {
    super();
    this.answer = answer;
  }

  ask = async (message) => this.answer(message);
  statesInUse = async () => ({ entityIds: ["light.hall"], needsAll: false });
  letGraphsFollow() {}
  leavePresent() { this.isBack = false; }
  returnToPresent() { this.isBack = true; }
  show(shownStates, moment) { this.shown.push([moment, shownStates["light.hall"].state]); }
}

const history = ({ type, entity_ids: entityIds, start_time: start }) => {
  if (type !== "history/history_during_period") return [];
  const seconds = Date.parse(start) / 1000;
  return Object.fromEntries(entityIds.map((id) => [id, [{ s: "off", a: {}, lu: seconds }, { s: "on", a: {}, lu: seconds + 43_200 }]]));
};

let replay;
afterEach(() => replay.close());

test("it plays from the start to the end, in order", async () => {
  const house = new FakeHouse(history);
  replay = new Replay(house);
  const finished = new Promise((done) => replay.addEventListener("finished", done));
  await replay.open({ seconds: 0.3 });
  await finished;
  const moments = house.shown.map(([moment]) => moment);
  assert.deepEqual(moments, [...moments].sort((one, other) => one - other));
  assert.equal(moments[0], replay.start);
  assert.equal(moments.at(-1), replay.end);
  assert.equal(house.shown[0][1], "off");
  assert.equal(house.shown.at(-1)[1], "on");
});

test("a part stops exactly at its end, also when the browser is slow", async () => {
  const house = new FakeHouse(history);
  replay = new Replay(house);
  let finished = false;
  replay.addEventListener("finished", () => (finished = true));
  await replay.open({ play: false, seconds: 0.4 });
  const quickFrame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (callback) => setTimeout(callback, 90);
  const part = { from: replay.start + 3_600_000, to: replay.start + 8_000_000 };
  const stopped = new Promise((done) => replay.addEventListener("change", () => !replay.isPlaying && replay.moment >= part.to && done()));
  replay.playPart(part);
  await stopped;
  globalThis.requestAnimationFrame = quickFrame;
  assert.equal(replay.moment, part.to);
  assert.equal(finished, false);
});

test("when the history does not load, it says why, and the way back works", async () => {
  const house = new FakeHouse(() => Promise.reject({ code: "unknown_error", message: "database is locked" }));
  replay = new Replay(house);
  const { error: logError } = console;
  console.error = () => {};
  await replay.open();
  console.error = logError;
  assert.equal(replay.error, "database is locked");
  assert.deepEqual(house.shown, []);
  replay.play();
  assert.equal(replay.isPlaying, false);
  replay.close();
  assert.ok(house.isBack);
});

test("a card that reads everything waits until everything is loaded", async () => {
  const many = Object.fromEntries(Array.from({ length: 400 }, (_, number) => [`sensor.number_${number}`, entity(`sensor.number_${number}`, "1")]));
  const house = new FakeHouse(history);
  house.presentStates = { ...states, ...many };
  house.statesInUse = async () => ({ entityIds: [], needsAll: true });
  const unavailable = [];
  house.show = (shown) => unavailable.push(Object.values(shown).filter(({ state }) => state === "unavailable").length);
  replay = new Replay(house);
  await replay.open({ play: false });
  assert.ok(unavailable.length > 0);
  assert.equal(Math.max(...unavailable), 0);
});

test("closing while it loads does not bring the past back", async () => {
  let answer;
  const house = new FakeHouse((message) => new Promise((done) => (answer = () => done(history(message)))));
  replay = new Replay(house);
  const opening = replay.open();
  await new Promise((done) => setTimeout(done, 5));
  replay.close();
  answer();
  await opening;
  assert.deepEqual(house.shown, []);
  assert.equal(replay.isOpen, false);
});
