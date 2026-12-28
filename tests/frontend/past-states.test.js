import assert from "node:assert/strict";
import { test } from "node:test";
import { PastStates } from "../../custom_components/instant_replay/frontend/past-states.js";

const start = Date.parse("2026-05-01T00:00:00Z");
const at = (hours) => start / 1000 + hours * 3600;
const moment = (hours) => at(hours) * 1000;
const present = (entity_id, state, attributes = {}, last_changed = "2026-05-02T00:00:00.000Z") => ({
  entity_id, state, attributes, last_changed, last_updated: last_changed, context: { id: "now" },
});

function house() {
  const states = {
    "light.hall": present("light.hall", "on", { friendly_name: "Hall", brightness: 255, supported_color_modes: ["brightness"] }),
    "sensor.outside": present("sensor.outside", "9", { friendly_name: "Outside", unit_of_measurement: "C" }),
    "media_player.television": present("media_player.television", "playing", {
      friendly_name: "TV", media_title: "Tonight", entity_picture: "/tonight.jpg", media_position: 12, source_list: ["A"],
    }),
    "zone.home": present("zone.home", "1"),
    "sensor.not_recorded": present("sensor.not_recorded", "5", { friendly_name: "Secret" }),
    "lock.front": present("lock.front", "locked", {}, "2026-04-20T00:00:00.000Z"),
  };
  const past = new PastStates(start, states);
  past.add({
    "light.hall": [
      { s: "off", a: { friendly_name: "Hall", brightness: null }, lu: at(0) },
      { s: "on", a: { friendly_name: "Hall", brightness: 40 }, lu: at(7) },
      { s: "on", a: { friendly_name: "Hall", brightness: 200 }, lu: at(8), lc: at(7) },
      { s: "off", a: { friendly_name: "Hall", brightness: null }, lu: at(9) },
    ],
    "sensor.outside": [{ s: "4", a: { friendly_name: "Outside", unit_of_measurement: "C" }, lu: at(1) }, { s: "5", lu: at(2) }],
    "media_player.television": [
      { s: "off", a: { friendly_name: "TV" }, lu: at(0) },
      { s: "playing", a: { friendly_name: "TV", media_title: "Morning show" }, lu: at(6) },
      { s: "playing", a: { friendly_name: "TV", media_title: "Tonight" }, lu: at(20) },
    ],
    "lock.front": [{ s: "locked", a: {}, lu: at(0) }],
  });
  return { past, states };
}

test("a state and its attributes are those of the last change before the moment", () => {
  const { past } = house();
  const light = (hours) => past.statesAt(moment(hours)).states["light.hall"];
  assert.equal(light(6.99).state, "off");
  assert.equal(light(7).state, "on");
  assert.equal(light(7.5).attributes.brightness, 40);
  assert.equal(light(8.5).attributes.brightness, 200);
  assert.equal(light(8.5).last_changed, new Date(moment(7)).toISOString());
  assert.equal(light(8.5).last_updated, new Date(moment(8)).toISOString());
  assert.equal(light(23).attributes.brightness, null);
  assert.deepEqual(light(23).attributes.supported_color_modes, ["brightness"]);
});

test("rows without attributes use those of the row before", () => {
  const { past } = house();
  assert.equal(past.statesAt(moment(3)).states["sensor.outside"].attributes.unit_of_measurement, "C");
});

test("what is playing today does not show up in the past", () => {
  const { past } = house();
  const television = (hours) => past.statesAt(moment(hours)).states["media_player.television"].attributes;
  assert.equal(television(1).media_title, undefined);
  assert.equal(television(1).entity_picture, undefined);
  assert.equal(television(7).entity_picture, undefined);
  assert.equal(television(7).media_position, undefined);
  assert.deepEqual(television(7).source_list, ["A"]);
  assert.equal(television(21).entity_picture, "/tonight.jpg");
});

test("an entity without history is unavailable instead of showing today's value", () => {
  const { past, states } = house();
  const shown = past.statesAt(moment(5)).states;
  assert.equal(shown["sensor.not_recorded"].state, "unavailable");
  assert.equal(shown["zone.home"], states["zone.home"]);
  assert.equal(past.statesAt(moment(0.5)).states["sensor.outside"].state, "unavailable");
  assert.deepEqual(past.withoutHistory(Object.keys(states)), ["sensor.not_recorded"]);
});

test("something that never changed in the period keeps the time it really changed", () => {
  const { past } = house();
  assert.equal(past.statesAt(moment(5)).states["lock.front"].last_changed, "2026-04-20T00:00:00.000Z");
});

test("unchanged states are the same objects, and changes are named", () => {
  const { past } = house();
  const first = past.statesAt(moment(5));
  assert.deepEqual(first.changed, []);
  const second = past.statesAt(moment(5.5));
  assert.equal(second.states["light.hall"], first.states["light.hall"]);
  assert.deepEqual(second.changed, []);
  assert.deepEqual(past.statesAt(moment(7)).changed.sort(), ["light.hall", "media_player.television"]);
  assert.deepEqual(past.statesAt(moment(5)).changed.sort(), ["light.hall", "media_player.television"]);
});

test("the next part of the history follows on the one before", () => {
  const { past } = house();
  const before = past.statesAt(moment(23)).states;
  past.add({
    "light.hall": [{ s: "off", a: { brightness: null }, lu: at(9) }, { s: "on", a: { brightness: 90 }, lu: at(23.5) }],
    "sensor.outside": [{ s: "7", a: { friendly_name: "Outside", unit_of_measurement: "F" }, lu: at(23.2) }, { s: "8", lu: at(23.4) }],
    "lock.front": [],
  });
  assert.deepEqual(past.rows("light.hall").map((row) => row.lu), [at(0), at(7), at(8), at(9), at(23.5)]);
  assert.equal(past.statesAt(moment(23)).states["light.hall"], before["light.hall"]);
  const later = past.statesAt(moment(23.6)).states;
  assert.equal(later["light.hall"].attributes.brightness, 90);
  assert.equal(later["sensor.outside"].state, "8");
  assert.equal(later["sensor.outside"].attributes.unit_of_measurement, "F");
  assert.equal(later["lock.front"].state, "locked");
});

test("an attribute that shows up later in the day is no longer taken from today", () => {
  const states = { "vacuum.robot": present("vacuum.robot", "docked", { error: "stuck", fan_speed_list: ["low"] }) };
  const past = new PastStates(start, states);
  past.add({ "vacuum.robot": [{ s: "docked", a: {}, lu: at(0) }] });
  past.add({ "vacuum.robot": [{ s: "error", a: { error: "stuck" }, lu: at(4) }] });
  assert.equal(past.statesAt(moment(1)).states["vacuum.robot"].attributes.error, undefined);
  assert.deepEqual(past.statesAt(moment(1)).states["vacuum.robot"].attributes.fan_speed_list, ["low"]);
});

test("rows between two moments are copies, because graphs change them", () => {
  const { past } = house();
  const rows = past.rowsBetween("light.hall", moment(7), moment(9));
  assert.deepEqual(rows.map((row) => row.lu), [at(8), at(9)]);
  rows[0].lu = 0;
  assert.equal(past.rows("light.hall")[2].lu, at(8));
});
