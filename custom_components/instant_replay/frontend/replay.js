// Plays a period: knows the moment, moves it, and tells the house to show it.

import { Pace, countPerPart, isRealState, noticeableChanges } from "./activity.js";
import { causeKey, loadCauses } from "./causes.js";
import { entitiesOnScreen, lightUpCardsOf, restartCardsWithHistory } from "./dashboard.js";
import { historyInParts } from "./history-loader.js";
import { realNow } from "./page-clock.js";
import { PastStates } from "./past-states.js";

const DAY = 24 * 3_600_000;
export const PARTS_ON_THE_TIMELINE = 144;

/** Playing may take at most this share of the time of the browser, so a slow tablet stays usable. */
const SHARE_OF_THE_BROWSER = 0.6;
const SHORTEST_TIME_BETWEEN_FRAMES = 33;
/** Dragging stops this long before graphs load again. */
const PAUSE_BEFORE_GRAPHS_LOAD = 250;
const SHORTEST_TIME_BETWEEN_TEMPLATES = 200;
/** A walk with the dog is not worth a button. */
const SHORTEST_TIME_AWAY = 30 * 60_000;

/** Fires "change" after every change of its public fields, "shown" after every moment and "finished" at the end. */
export class Replay extends EventTarget {
  isOpen = false;
  isPlaying = false;
  /** Share of the period that is loaded, from its start. */
  loaded = 0;
  everythingLoaded = false;
  error = null;
  start = 0;
  end = 0;
  /** The moment on screen. */
  moment = 0;
  /** The moment that the user asked for while it was not loaded yet, or null. */
  wanted = null;
  counts = [];
  changes = [];
  /** Who or what was behind a change, by `causeKey`. */
  causes = new Map();
  withoutHistory = [];
  secondsPerPeriod = 60;
  skipsQuietHours = true;

  #house;
  #pastStates = null;
  #pace = Pace.even();
  #load = 0;
  #loadedUntil = 0;
  #graphTimer = 0;
  #stopAt = null;
  #templates = { busy: false, shownFor: null, lastAt: 0 };

  constructor(house) {
    super();
    this.#house = house;
    house.letGraphsFollow((entityId, from, until) => this.#pastStates?.rowsBetween(entityId, from, until) ?? []);
    house.addEventListener("disconnected", () => this.close());
  }

  /** Opens at the last 24 hours. */
  async open({ play = true, seconds = this.secondsPerPeriod } = {}) {
    if (this.isOpen) return;
    this.#house.leavePresent();
    this.isOpen = true;
    this.secondsPerPeriod = seconds;
    const now = realNow();
    if ((await this.#openPeriod(now - DAY, now, now - DAY)) && play) this.play();
  }

  close() {
    if (!this.isOpen) return;
    this.#load++;
    clearTimeout(this.#graphTimer);
    this.isOpen = this.isPlaying = false;
    this.start = this.end = this.moment = 0;
    this.wanted = null;
    this.#house.returnToPresent();
    this.#pastStates = null;
    this.#tell("change");
    restartCardsWithHistory();
  }

  play() {
    if (this.isPlaying || !this.#pastStates) return;
    if (this.moment >= this.end) this.seek(this.start);
    this.isPlaying = true;
    this.#tell("change");
    this.#playFrames(this.#load);
  }

  playPart({ from, to }) {
    this.pause();
    this.seek(from);
    this.#stopAt = to;
    this.play();
  }

  pause() {
    this.#stopAt = null;
    if (!this.isPlaying) return;
    this.isPlaying = false;
    this.#tell("change");
    this.#settle();
  }

  seek(moment) {
    if (!this.#pastStates) return;
    this.#stopAt = null;
    this.wanted = Math.min(this.end, Math.max(this.start, moment));
    this.#showWanted();
  }

  seekBy(milliseconds) {
    this.seek((this.wanted ?? this.moment) + milliseconds);
  }

  /** @param {number} days negative for an earlier period */
  async move(days) {
    const end = Math.min(realNow(), this.end + days * DAY);
    if (end === this.end) return;
    const shareBefore = ((this.wanted ?? this.moment) - this.start) / (this.end - this.start);
    await this.#openPeriod(end - DAY, end, end - DAY + shareBefore * DAY);
  }

  setSeconds(seconds) {
    this.secondsPerPeriod = seconds;
    this.#tell("change");
  }

  setSkipsQuietHours(skips) {
    this.skipsQuietHours = skips;
    this.#choosePace();
    this.#tell("change");
  }

  /** The last thing before the moment that is worth telling, with its cause when that is known. */
  lastChange() {
    let latest = null;
    for (const change of this.changes) {
      if (change.time > this.moment) break;
      if (change.worthTelling) latest = change;
    }
    return latest && { ...latest, cause: this.causes.get(causeKey(latest)) };
  }

  /** The last time in this period that the user was away from home, or null. */
  timeAway() {
    const { user } = this.#house.hass;
    const person = Object.values(this.#house.presentStates).find(({ attributes }) => attributes.user_id && attributes.user_id === user?.id);
    const rows = person ? (this.#pastStates?.rows(person.entity_id) ?? []).filter(isRealState) : [];
    let time = null;
    rows.forEach((row, index) => {
      const cameHome = row.s === "home" && index > 0 && rows[index - 1].s !== "home";
      if (!cameHome) return;
      let left = index - 1;
      while (left > 0 && rows[left - 1].s !== "home") left--;
      const [from, to] = [Math.max(this.start, rows[left].lu * 1000), row.lu * 1000];
      if (to - from >= SHORTEST_TIME_AWAY) time = { from, to };
    });
    return time;
  }

  /** The dark parts of the period, as shares from 0 to 1. */
  nights() {
    const rows = (this.#pastStates?.rows("sun.sun") ?? []).filter(isRealState);
    const share = (seconds) => Math.min(this.loaded, Math.max(0, (seconds * 1000 - this.start) / (this.end - this.start)));
    const turns = rows.filter((row, index) => index === 0 || rows[index - 1].s !== row.s);
    return turns
      .map((row, index) => ({ dark: row.s === "below_horizon", from: share(row.lu), to: index + 1 < turns.length ? share(turns[index + 1].lu) : this.loaded }))
      .filter((part) => part.dark && part.to > part.from);
  }

  /**
   * Loads until `target` can be shown, shows it, and loads the rest while the user watches.
   * @returns whether the period is ready, so false when another one was asked for meanwhile
   */
  async #openPeriod(start, end, target) {
    const load = ++this.#load;
    const present = this.#house.presentStates;
    const pastStates = new PastStates(start, present);
    const parts = historyInParts((message) => this.#house.ask(message), Object.keys(present), start, end);
    let loadedUntil = start;
    const loadPart = async () => {
      const { value: part } = await parts.next();
      if (load !== this.#load) return false;
      part.answers.forEach((history) => pastStates.add(history));
      loadedUntil = part.until;
      this.loaded = (loadedUntil - start) / (end - start);
      this.#tell("change");
      return true;
    };
    Object.assign(this, { isPlaying: false, error: null, loaded: 0, everythingLoaded: false, causes: new Map(), wanted: null });
    this.#tell("change");
    try {
      while (loadedUntil === start || loadedUntil < target) if (!(await loadPart())) return false;
    } catch (error) {
      if (load === this.#load) this.#fail(error);
      return false;
    }
    Object.assign(this, { start, end, withoutHistory: [] });
    this.#pastStates = pastStates;
    this.#loadedUntil = loadedUntil;
    this.seek(target);
    this.#countActivity();
    void this.#loadRest(async () => {
      if (!(await loadPart())) return false;
      this.#loadedUntil = loadedUntil;
      return true;
    }, load);
    return true;
  }

  async #loadRest(loadPart, load) {
    try {
      while (this.#loadedUntil < this.end) {
        if (!(await loadPart())) return;
        this.#showWanted();
        this.#countActivity();
      }
      this.everythingLoaded = true;
      this.withoutHistory = this.#pastStates.withoutHistory(entitiesOnScreen(this.#house.presentStates));
      this.#tell("change");
      const causes = await loadCauses((message) => this.#house.ask(message), this.changes, this.#house.presentStates, this.start, this.end);
      if (load !== this.#load) return;
      this.causes = causes;
      this.#tell("change");
    } catch (error) {
      if (load === this.#load) this.#fail(error);
    }
  }

  /** Shows the moment that the user asked for, as soon as it is loaded. */
  #showWanted() {
    if (this.wanted === null) return;
    if (this.wanted > this.#loadedUntil) return void this.#tell("change");
    const moment = this.wanted;
    this.wanted = null;
    this.#show(moment);
    if (!this.isPlaying) this.#settle();
  }

  #fail(error) {
    console.error("Instant Replay could not load the history", error);
    this.error = error?.message ?? String(error);
    this.isPlaying = false;
    this.wanted = null;
    this.#tell("change");
  }

  #countActivity() {
    this.changes = noticeableChanges(this.#pastStates, this.#house.presentStates, this.#house.hass.entities);
    this.counts = countPerPart(this.changes, this.start, this.end, PARTS_ON_THE_TIMELINE);
    this.#choosePace();
    this.#tell("change");
  }

  #choosePace() {
    this.#pace = this.skipsQuietHours ? new Pace(this.counts) : Pace.even();
  }

  #playFrames(load) {
    let before = performance.now();
    const next = () => {
      if (!this.isPlaying || load !== this.#load) return;
      const began = performance.now();
      const until = this.#stopAt ?? this.end;
      const reachedWhatIsLoaded = this.moment >= Math.min(until, this.#loadedUntil) && this.moment < until;
      if (this.wanted !== null || reachedWhatIsLoaded) {
        before = began;
        setTimeout(next, SHORTEST_TIME_BETWEEN_FRAMES);
        return;
      }
      const played = this.#pace.playedAt((this.moment - this.start) / (this.end - this.start));
      const playedNow = Math.min(1, played + (began - before) / 1000 / this.secondsPerPeriod);
      before = began;
      this.#show(Math.min(until, this.#loadedUntil, this.start + this.#pace.periodAt(playedNow) * (this.end - this.start)));
      if (this.moment >= until) {
        this.pause();
        if (until === this.end) this.#tell("finished");
        return;
      }
      requestAnimationFrame(() => {
        const cost = performance.now() - began;
        setTimeout(next, Math.max(0, Math.max(SHORTEST_TIME_BETWEEN_FRAMES, cost / SHARE_OF_THE_BROWSER) - cost));
      });
    };
    next();
  }

  #show(moment) {
    this.moment = moment;
    const { states, changed } = this.#pastStates.statesAt(moment);
    this.#house.show(states, moment);
    if (this.isPlaying) this.#lightUp(changed);
    void this.#showTemplates();
    this.#tell("shown");
  }

  #lightUp(changed) {
    const noticeable = new Set(this.changes.map((change) => change.entityId));
    lightUpCardsOf(changed.filter((entityId) => noticeable.has(entityId)), this.#house.presentStates);
  }

  /** Graphs and templates that could not keep up get the moment on screen. */
  #settle() {
    clearTimeout(this.#graphTimer);
    this.#graphTimer = setTimeout(() => {
      restartCardsWithHistory();
      this.#templates.shownFor = null;
      void this.#showTemplates();
    }, PAUSE_BEFORE_GRAPHS_LOAD);
  }

  /** One request at a time. When it is back, the moment of then is asked for. */
  async #showTemplates() {
    const work = this.#templates;
    if (work.busy) return;
    work.busy = true;
    try {
      while (this.isOpen && this.#pastStates && this.#house.templates.length && work.shownFor !== this.moment) {
        await waitFor(work.lastAt + SHORTEST_TIME_BETWEEN_TEMPLATES - performance.now());
        if (!this.isOpen) return;
        work.lastAt = performance.now();
        const moment = this.moment;
        await this.#renderTemplates(moment);
        work.shownFor = moment;
      }
    } catch (error) {
      console.error("Instant Replay could not show templates of the past", error);
    } finally {
      work.busy = false;
    }
  }

  async #renderTemplates(moment) {
    const templates = this.#house.templates;
    const { states } = this.#pastStates.statesAt(moment);
    const given = (entityIds) => Object.fromEntries(entityIds.filter((id) => id in states).map((id) => [id, slim(states[id])]));
    for (const template of templates) template.needs ??= new Set();
    const ask = (some) =>
      this.#house.ask({
        type: "instant_replay/render_templates",
        moment: moment / 1000,
        states: given([...new Set(some.flatMap((template) => [...template.needs]))]),
        templates: some.map(({ message }) => ({ template: message.template, variables: message.variables ?? {} })),
      });
    const results = await ask(templates);
    const incomplete = [];
    results.forEach((result, index) => {
      const template = templates[index];
      const missing = (result.not_given ?? []).filter((entityId) => this.#pastStates.has(entityId) && !template.needs.has(entityId));
      missing.forEach((entityId) => template.needs.add(entityId));
      if (missing.length) incomplete.push(template);
      else this.#showTemplate(template, result);
    });
    if (incomplete.length) (await ask(incomplete)).forEach((result, index) => this.#showTemplate(incomplete[index], result));
  }

  #showTemplate(template, result) {
    if (!this.isOpen || !("result" in result)) return;
    template.showResult({ result: result.result, listeners: template.present?.listeners });
  }

  #tell(event) {
    this.dispatchEvent(new Event(event));
  }
}

const slim = ({ state, attributes, last_changed, last_updated }) => ({ state, attributes, last_changed, last_updated });

const waitFor = (milliseconds) => new Promise((done) => setTimeout(done, Math.max(0, milliseconds)));
