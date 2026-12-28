import assert from "node:assert/strict";
import { test } from "node:test";
import { Pace, countPerPart, noticeableChanges, peopleNotice } from "../../custom_components/instant_replay/frontend/activity.js";
import { PastStates } from "../../custom_components/instant_replay/frontend/past-states.js";

const entity = (attributes = {}) => ({ state: "on", attributes, last_changed: "2026-05-02T00:00:00Z" });

test("only things that people notice count", () => {
  assert.ok(peopleNotice("light.hall", entity(), {}));
  assert.ok(peopleNotice("binary_sensor.front_door", entity({ device_class: "door" }), {}));
  assert.ok(!peopleNotice("binary_sensor.update", entity({ device_class: "update" }), {}));
  assert.ok(!peopleNotice("sensor.power", entity(), {}));
  assert.ok(!peopleNotice("switch.child_lock", entity(), { entity_category: "config" }));
  assert.ok(!peopleNotice("light.hidden", entity(), { hidden: true }));
});

test("losing the connection is not a change, and a brighter light is not either", () => {
  const states = { "light.hall": entity(), "binary_sensor.hall": entity({ device_class: "motion" }) };
  const past = new PastStates(0, states);
  past.add({
    "light.hall": [{ s: "off", lu: 0 }, { s: "unavailable", lu: 10 }, { s: "off", lu: 20 }, { s: "on", lu: 30 }, { s: "on", lu: 35, lc: 30 }],
    "binary_sensor.hall": [{ s: "off", lu: 0 }, { s: "on", lu: 25 }],
  });
  assert.deepEqual(noticeableChanges(past, states, {}), [
    { time: 25_000, entityId: "binary_sensor.hall", state: "on", worthTelling: false },
    { time: 30_000, entityId: "light.hall", state: "on", worthTelling: true },
  ]);
});

test("a machine that switches all day does not hide what people did", () => {
  const states = { "switch.pump": entity(), "light.hall": entity() };
  const past = new PastStates(0, states);
  const switching = (times) => Array.from({ length: times + 1 }, (_, index) => ({ s: index % 2 ? "on" : "off", lu: index }));
  past.add({ "switch.pump": switching(81), "light.hall": switching(80) });
  const changes = noticeableChanges(past, states, {});
  assert.equal(changes.length, 80);
  assert.ok(changes.every((change) => change.entityId === "light.hall"));
});

test("changes are counted per part, the last moment included", () => {
  assert.deepEqual(countPerPart([{ time: 0 }, { time: 49 }, { time: 50 }, { time: 100 }, { time: 101 }], 0, 100, 2), [2, 2]);
});

test("quiet parts go by faster, and both directions agree", () => {
  const pace = new Pace([0, 0, 9, 0]);
  assert.equal(pace.periodAt(0), 0);
  assert.equal(pace.periodAt(1), 1);
  assert.ok(pace.playedAt(0.75) - pace.playedAt(0.5) > 3 * (pace.playedAt(0.5) - pace.playedAt(0.25)));
  for (const share of [0, 0.1, 0.25, 0.5, 0.6, 0.75, 0.99, 1]) assert.ok(Math.abs(pace.periodAt(pace.playedAt(share)) - share) < 1e-9);
});

test("an even pace changes nothing", () => {
  for (const share of [0, 0.3, 1]) assert.ok(Math.abs(Pace.even().periodAt(share) - share) < 1e-9);
});
