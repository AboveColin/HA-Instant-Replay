import assert from "node:assert/strict";
import { test } from "node:test";
import { causeKey, loadCauses } from "../../custom_components/instant_replay/frontend/causes.js";

const start = Date.parse("2026-05-01T00:00:00Z");
const change = (entityId, seconds, worthTelling = true) => ({ entityId, time: start + seconds * 1000, worthTelling });
const states = {
  "person.emma": { entity_id: "person.emma", attributes: { user_id: "u1", friendly_name: "Emma" } },
  "light.hall": { entity_id: "light.hall", attributes: {} },
};

test("an automation, another entity or a person can be the cause", async () => {
  const changes = [change("light.hall", 10), change("light.hall", 20), change("light.hall", 30), change("light.hall", 40)];
  const when = (seconds) => start / 1000 + seconds + 0.2;
  let asked;
  const causes = await loadCauses(async (message) => {
    asked = message;
    return [
      { entity_id: "light.hall", when: when(10), context_name: "Night light", context_entity_id: "automation.night" },
      { entity_id: "light.hall", when: when(20), context_entity_id: "switch.wall", context_entity_id_name: "Wall switch" },
      { entity_id: "light.hall", when: when(30), context_user_id: "u1" },
      { entity_id: "light.hall", when: when(40), context_entity_id: "light.hall" },
      { name: "Something else", when: when(41) },
    ];
  }, changes, states, start, start + 60_000);
  assert.deepEqual(asked.entity_ids, ["light.hall"]);
  assert.deepEqual(changes.map((one) => causes.get(causeKey(one))), ["Night light", "Wall switch", "Emma", undefined]);
});

test("without a logbook, or without changes, there are no causes", async () => {
  const refuse = async () => { throw new Error("unknown command"); };
  assert.equal((await loadCauses(refuse, [change("light.hall", 1)], states, start, start + 1)).size, 0);
  assert.equal((await loadCauses(refuse, [change("light.hall", 1, false)], states, start, start + 1)).size, 0);
});
