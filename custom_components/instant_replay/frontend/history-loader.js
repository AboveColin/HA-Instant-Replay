// Loads the history of a period from its start to its end, a few hours at a time, like a video.
// Every part has all entities, so what is loaded can be shown without gaps.

import { domainOf } from "./past-states.js";

/** For these an attribute can change while the state stays the same, such as the brightness of a light. */
const ATTRIBUTES_MATTER = new Set([
  "alarm_control_panel", "climate", "cover", "device_tracker", "event", "fan", "humidifier", "image", "lawn_mower",
  "light", "media_player", "person", "sun", "vacuum", "valve", "water_heater", "weather",
]);

const PART_LENGTH = 3 * 3_600_000;
const ENTITIES_PER_REQUEST = 1000;

const isoTime = (moment) => new Date(moment).toISOString();

function requestsFor(entityIds) {
  const requests = [];
  for (const attributesMatter of [true, false]) {
    const alike = entityIds.filter((entityId) => ATTRIBUTES_MATTER.has(domainOf(entityId)) === attributesMatter);
    for (let first = 0; first < alike.length; first += ENTITIES_PER_REQUEST) {
      requests.push({
        type: "history/history_during_period",
        entity_ids: alike.slice(first, first + ENTITIES_PER_REQUEST),
        minimal_response: !attributesMatter,
        significant_changes_only: !attributesMatter,
      });
    }
  }
  return requests;
}

/**
 * Gives { until, answers } for each part: the history up to the moment `until`, following on the part before.
 * @param {(message: any) => Promise<any>} ask
 */
export async function* historyInParts(ask, entityIds, start, end) {
  const requests = requestsFor(entityIds);
  for (let from = start; from < end; from += PART_LENGTH) {
    const until = Math.min(from + PART_LENGTH, end);
    const period = { start_time: isoTime(from), end_time: isoTime(until), include_start_time_state: from === start };
    yield { until, answers: await Promise.all(requests.map((request) => ask({ ...request, ...period }))) };
  }
}
