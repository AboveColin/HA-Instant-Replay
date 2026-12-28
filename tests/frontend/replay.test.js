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
  letGraphsFollow() {}
  leavePresent() { this.isBack = false; }
  returnToPresent() { this.isBack = true; }
  show(shownStates, moment) { this.shown.push([moment, shownStates["light.hall"].state]); }
}

const HOUR = 3_600_000;

/** Every entity is off at first, and goes on in the middle of the day. */
const history = ({ type, entity_ids: entityIds, start_time: start, end_time: end, include_start_time_state: withFirstState }) => {
  if (type !== "history/history_during_period") return [];
  const middle = now - 12 * HOUR;
  const rows = [];
  if (withFirstState) rows.push({ s: "off", a: {}, lu: Date.parse(start) / 1000 });
  if (Date.parse(start) < middle && middle <= Date.parse(end)) rows.push({ s: "on", a: {}, lu: middle / 1000 });
  return Object.fromEntries(entityIds.map((id) => [id, structuredClone(rows)]));
};

/** Home Assistant answers about the first `parts` parts, and about more after a call of `goOn`. */
function answersInParts(parts) {
  const waiting = [];
  const starts = new Set();
  const answer = (message) => {
    starts.add(message.start_time);
    if (starts.size <= parts || message.type !== "history/history_during_period") return history(message);
    return new Promise((done, failed) => waiting.push({ goOn: () => done(history(message)), fail: failed }));
  };
  const goOn = async () => {
    for (let round = 0; round < 40; round++) {
      waiting.splice(0).forEach((one) => one.goOn());
      await wait(1);
    }
  };
  return { answer, goOn, waiting };
}

const wait = (milliseconds) => new Promise((done) => setTimeout(done, milliseconds));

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

test("every state is there from the first moment on, while the rest of the day still loads", async () => {
  const many = Object.fromEntries(Array.from({ length: 2500 }, (_, number) => [`sensor.number_${number}`, entity(`sensor.number_${number}`, "1")]));
  const { answer } = answersInParts(1);
  const house = new FakeHouse(answer);
  house.presentStates = { ...states, ...many };
  let unavailable = null;
  house.show = (shown) => (unavailable = Object.values(shown).filter(({ state }) => state === "unavailable").length);
  replay = new Replay(house);
  await replay.open({ play: false });
  assert.equal(unavailable, 0);
  assert.equal(replay.loaded, 1 / 8);
  assert.equal(replay.everythingLoaded, false);
});

test("playing waits for what is not loaded, and then goes on", async () => {
  const { answer, goOn } = answersInParts(1);
  const house = new FakeHouse(answer);
  replay = new Replay(house);
  await replay.open({ seconds: 0.2 });
  await wait(250);
  assert.equal(replay.moment, replay.start + 3 * HOUR);
  assert.ok(replay.isPlaying);
  const finished = new Promise((done) => replay.addEventListener("finished", done));
  await goOn();
  await finished;
  assert.equal(replay.moment, replay.end);
  assert.equal(house.shown.at(-1)[1], "on");
});

test("a moment that is not loaded yet comes on screen as soon as it is", async () => {
  const { answer, goOn } = answersInParts(1);
  const house = new FakeHouse(answer);
  replay = new Replay(house);
  await replay.open({ play: false });
  const target = replay.start + 20 * HOUR;
  replay.seek(target);
  assert.equal(replay.moment, replay.start);
  assert.equal(replay.wanted, target);
  await goOn();
  assert.equal(replay.moment, target);
  assert.equal(replay.wanted, null);
  assert.deepEqual(house.shown.map(([moment]) => moment), [replay.start, target]);
});

test("when the history stops halfway, what is loaded stays usable", async () => {
  const { answer, waiting } = answersInParts(2);
  const house = new FakeHouse(answer);
  replay = new Replay(house);
  const { error: logError } = console;
  console.error = () => {};
  await replay.open({ seconds: 0.2 });
  await wait(20);
  replay.seek(replay.start + 20 * HOUR);
  waiting[0].fail({ message: "database is locked" });
  await wait(20);
  console.error = logError;
  assert.equal(replay.error, "database is locked");
  assert.equal(replay.isPlaying, false);
  assert.equal(replay.wanted, null);
  replay.seek(replay.start + 5 * HOUR);
  assert.equal(replay.moment, replay.start + 5 * HOUR);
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
