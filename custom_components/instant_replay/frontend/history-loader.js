// Loads the history of a period in parts, what is on screen first.

import { domainOf } from "./past-states.js";

/** For these an attribute can change while the state stays the same, such as the brightness of a light. */
const ATTRIBUTES_MATTER = new Set([
  "alarm_control_panel", "climate", "cover", "device_tracker", "event", "fan", "humidifier", "image", "lawn_mower",
  "light", "media_player", "person", "sun", "vacuum", "valve", "water_heater", "weather",
]);

const ENTITIES_PER_REQUEST = 150;

function* requestsFor(entityIds, start, end) {
  for (const attributesMatter of [true, false]) {
    const alike = entityIds.filter((entityId) => ATTRIBUTES_MATTER.has(domainOf(entityId)) === attributesMatter);
    for (let first = 0; first < alike.length; first += ENTITIES_PER_REQUEST) {
      yield {
        type: "history/history_during_period",
        start_time: new Date(start).toISOString(),
        end_time: new Date(end).toISOString(),
        entity_ids: alike.slice(first, first + ENTITIES_PER_REQUEST),
        minimal_response: !attributesMatter,
        significant_changes_only: !attributesMatter,
      };
    }
  }
}

/**
 * @param {(message: any) => Promise<any>} ask
 * @param {(share: number) => void} tellProgress
 */
export async function loadHistory(ask, pastStates, entityIds, start, end, tellProgress = () => {}) {
  const requests = [...requestsFor(entityIds, start, end)];
  let finished = 0;
  for (const request of requests) {
    pastStates.add(await ask(request));
    tellProgress(++finished / requests.length);
  }
}
