// Holds the recorded history of one period and answers: what was every state at this moment?

/** The recorder skips these domains, and their state does not depend on the time of day. */
const NEVER_RECORDED = new Set(["scene", "zone"]);

/** Home Assistant does not record these, so today's value would tell something untrue about the past. */
const CHANGES_WITHOUT_RECORD = new Set([
  "access_token", "entity_picture_local", "media_position", "media_position_updated_at",
]);

export const domainOf = (entityId) => entityId.slice(0, entityId.indexOf("."));

const isoTime = (seconds) => new Date(seconds * 1000).toISOString();

export class PastStates {
  #start;
  #present;
  #recorded = new Map();
  #shown = new Map();

  /**
   * @param {number} start first moment of the period, in ms
   * @param {Record<string, any>} present the states of today, for everything that is not recorded
   */
  constructor(start, present) {
    this.#start = start;
    this.#present = present;
  }

  /**
   * Adds the next part of the history. Parts must come in order.
   * @param {Record<string, any[]>} history rows as `history/history_during_period` sends them
   */
  add(history) {
    for (const [entityId, rows] of Object.entries(history)) {
      const recorded = this.#recorded.get(entityId) ?? { rows: [], attributeNames: new Set() };
      const last = recorded.rows.at(-1);
      const newRows = rows.filter((row) => !last || row.lu > last.lu);
      if (!newRows.length) continue;
      let attributes = last?.a ?? {};
      const namesBefore = recorded.attributeNames.size;
      for (const row of newRows) {
        if (row.a) for (const name of Object.keys(row.a)) recorded.attributeNames.add(name);
        // Rows of a sensor come without attributes. They get those of the row before.
        attributes = row.a ??= attributes;
      }
      const attributesAreNew = !last || recorded.attributeNames.size > namesBefore;
      this.#recorded.set(entityId, {
        rows: recorded.rows.concat(newRows),
        attributeNames: recorded.attributeNames,
        lasting: attributesAreNew ? this.#lastingAttributes(entityId, recorded.attributeNames) : recorded.lasting,
      });
      if (attributesAreNew) this.#shown.delete(entityId);
    }
  }

  has(entityId) {
    return this.#recorded.has(entityId);
  }

  rows(entityId) {
    return this.#recorded.get(entityId)?.rows ?? [];
  }

  /** Copies of the rows after `from` up to and including `until` (ms), the way a live stream would send them. */
  rowsBetween(entityId, from, until) {
    const rows = this.rows(entityId);
    return rows.slice(lastRowAt(rows, from) + 1, lastRowAt(rows, until) + 1).map((row) => ({ ...row }));
  }

  /**
   * States that did not change since the last call are the same objects,
   * so cards skip them just like they do in daily use.
   */
  statesAt(moment) {
    const states = {};
    const changed = [];
    for (const entityId of Object.keys(this.#present)) {
      const before = this.#shown.get(entityId);
      const rowIndex = this.#rowIndexAt(entityId, moment);
      if (before?.rowIndex !== rowIndex) {
        this.#shown.set(entityId, { rowIndex, state: this.#stateOf(entityId, rowIndex) });
        if (before) changed.push(entityId);
      }
      states[entityId] = this.#shown.get(entityId).state;
    }
    return { states, changed };
  }

  /** Entities that Home Assistant keeps no history of. */
  withoutHistory(entityIds) {
    return entityIds.filter((entityId) => !this.has(entityId) && !NEVER_RECORDED.has(domainOf(entityId)));
  }

  #rowIndexAt(entityId, moment) {
    const recorded = this.#recorded.get(entityId);
    return recorded ? lastRowAt(recorded.rows, moment) : -1;
  }

  #stateOf(entityId, rowIndex) {
    const present = this.#present[entityId];
    if (NEVER_RECORDED.has(domainOf(entityId))) return present;
    if (rowIndex < 0) return { ...present, state: "unavailable" };
    const { rows, lasting } = this.#recorded.get(entityId);
    const row = rows[rowIndex];
    const attributes = { ...lasting, ...row.a };
    if (attributes.media_title && attributes.media_title === present.attributes.media_title) {
      attributes.entity_picture ??= present.attributes.entity_picture;
    }
    return {
      ...present,
      state: row.s,
      attributes,
      last_changed: this.#changedAt(present, rows, rowIndex),
      last_updated: isoTime(row.lu),
    };
  }

  /** The first row stands for "it already was like this", so its time is only the start of the period. */
  #changedAt(present, rows, rowIndex) {
    const row = rows[rowIndex];
    const neverChanged = rows.length === 1 && Date.parse(present.last_changed) < this.#start;
    return neverChanged ? present.last_changed : isoTime(row.lc ?? row.lu);
  }

  /** Attributes of today that say something about the device and not about the moment. */
  #lastingAttributes(entityId, recordedNames) {
    const changesWithTheMedia = domainOf(entityId) === "media_player" ? /^(media_|entity_picture|app_)/ : null;
    return Object.fromEntries(
      Object.entries(this.#present[entityId]?.attributes ?? {}).filter(
        ([name]) => !recordedNames.has(name) && !CHANGES_WITHOUT_RECORD.has(name) && !changesWithTheMedia?.test(name)
      )
    );
  }
}

/** Index of the last row at or before `moment` (ms), or -1. */
function lastRowAt(rows, moment) {
  const seconds = moment / 1000;
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (rows[middle].lu <= seconds) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}
