// Finds what people did in the house, for the bars on the timeline and for skipping quiet hours.

import { domainOf } from "./past-states.js";

const DOMAINS_PEOPLE_NOTICE = new Set([
  "alarm_control_panel", "climate", "cover", "fan", "humidifier", "input_boolean", "light", "lawn_mower", "lock",
  "media_player", "person", "switch", "vacuum", "valve", "water_heater",
]);

const SENSORS_PEOPLE_NOTICE = new Set([
  "door", "garage_door", "gas", "lock", "moisture", "motion", "occupancy", "opening", "presence", "smoke", "window",
]);

/** They fire all day, so they count as activity but are not worth a sentence. */
const FIRES_ALL_DAY = new Set(["motion", "occupancy", "presence"]);

/**
 * What changes more often in a day is a machine that switches itself, and it hides what people did.
 * People use the same light or door a few dozen times a day at most. This is an estimate with room to spare.
 */
const MOST_CHANGES_BY_PEOPLE = 80;

const NOT_A_STATE = new Set(["unavailable", "unknown"]);

export const isRealState = (row) => !NOT_A_STATE.has(row.s);

export function peopleNotice(entityId, state, registryEntry) {
  if (registryEntry?.entity_category || registryEntry?.hidden) return false;
  const domain = domainOf(entityId);
  if (domain === "binary_sensor") return SENSORS_PEOPLE_NOTICE.has(state?.attributes.device_class);
  return DOMAINS_PEOPLE_NOTICE.has(domain);
}

/** Every change of a day that a person could have noticed, in order. */
export function noticeableChanges(pastStates, states, registry) {
  return Object.entries(states)
    .filter(([entityId, state]) => peopleNotice(entityId, state, registry?.[entityId]))
    .map(([entityId, state]) => changesOf(entityId, state, pastStates.rows(entityId)))
    .filter((changes) => changes.length <= MOST_CHANGES_BY_PEOPLE)
    .flat()
    .sort((one, other) => one.time - other.time);
}

function changesOf(entityId, state, rows) {
  const worthTelling = !FIRES_ALL_DAY.has(state.attributes.device_class);
  return rows
    .filter(isRealState)
    .filter((row, index, all) => index > 0 && all[index - 1].s !== row.s)
    .map((row) => ({ time: (row.lc ?? row.lu) * 1000, entityId, state: row.s, worthTelling }));
}

/** Changes per equal part of the period. */
export function countPerPart(changes, start, end, parts) {
  const counts = new Array(parts).fill(0);
  for (const { time } of changes) {
    if (time >= start && time <= end) counts[Math.min(parts - 1, Math.floor(((time - start) / (end - start)) * parts))]++;
  }
  return counts;
}

/** A quiet part takes this share of the time that the busiest part takes. */
const QUIET_SHARE = 0.15;

/**
 * Divides the playing time over the period: busy parts get more of it than quiet ones.
 * Both directions work with fractions from 0 to 1.
 */
export class Pace {
  #reachedAt = [0];

  constructor(counts) {
    const busiest = Math.max(1, ...counts);
    let total = 0;
    for (const count of counts) this.#reachedAt.push((total += QUIET_SHARE + (1 - QUIET_SHARE) * Math.sqrt(count / busiest)));
    this.#reachedAt = this.#reachedAt.map((reached) => reached / total);
  }

  static even() {
    return new Pace([0]);
  }

  /** @param {number} played share of the playing time that has passed */
  periodAt(played) {
    const parts = this.#reachedAt.length - 1;
    let part = 0;
    while (part < parts - 1 && this.#reachedAt[part + 1] < played) part++;
    const width = this.#reachedAt[part + 1] - this.#reachedAt[part];
    return (part + Math.min(1, Math.max(0, (played - this.#reachedAt[part]) / width))) / parts;
  }

  /** @param {number} share place in the period */
  playedAt(share) {
    const parts = this.#reachedAt.length - 1;
    const part = Math.min(parts - 1, Math.floor(share * parts));
    return this.#reachedAt[part] + (this.#reachedAt[part + 1] - this.#reachedAt[part]) * (share * parts - part);
  }
}
