// The only file that touches the inside of Home Assistant's own page.

import { endAtMoment, onlyReads } from "./message-rules.js";
import { PageClock } from "./page-clock.js";

/** The page has all of these today. When one is gone after an update, the replay does not start. */
export function whatIsMissing(app) {
  if (!app) return "home-assistant";
  if (typeof app._updateHass !== "function") return "home-assistant._updateHass";
  if (!app.hass?.states) return "home-assistant.hass.states";
  for (const method of ["sendMessage", "sendMessagePromise", "subscribeMessage"]) {
    if (typeof app.hass.connection?.[method] !== "function") return `connection.${method}`;
  }
  return null;
}

/**
 * Shows states of the past on the page, and keeps everything on the page from acting on the house.
 * Events: "blocked" when a card tried to, "disconnected" when Home Assistant went away.
 */
export class House extends EventTarget {
  #app = null;
  #connection;
  #ask;
  #clock = new PageClock();
  #moment = null;
  #presentStates = null;
  #shownStates = null;
  #ownMethods = null;
  #updateOfAnotherScript = null;
  #graphs = new Set();
  #feedGraphs = null;
  #templates = new Set();

  /** Must run before the cards load, because they subscribe once. */
  constructor(connection) {
    super();
    this.#connection = connection;
    this.#ask = connection.sendMessagePromise.bind(connection);
    this.#guard(connection);
  }

  get isInThePast() {
    return this.#moment !== null;
  }

  get hass() {
    return document.querySelector("home-assistant")?.hass;
  }

  /** The states of this instant, also while the page shows the past. */
  get presentStates() {
    return this.#presentStates ?? this.hass.states;
  }

  /** Templates on the page, as { message, showResult }. */
  get templates() {
    return [...this.#templates];
  }

  /** Ask Home Assistant something for the replay itself. */
  ask(message) {
    return this.#ask(message);
  }

  subscribe(callback, message) {
    return this.#connection.subscribeMessage(callback, message);
  }

  leavePresent() {
    const app = document.querySelector("home-assistant");
    const missing = whatIsMissing(app);
    if (missing) throw new Error(`Instant Replay does not work with this version of Home Assistant: ${missing} is missing`);
    this.#app = app;
    this.#presentStates = app.hass.states;
    const { callService, callApi, callApiRaw, fetchWithAuth } = app.hass;
    this.#ownMethods = { callService, callApi, callApiRaw, fetchWithAuth };
    this.#updateOfAnotherScript = Object.hasOwn(app, "_updateHass") ? app._updateHass : null;
    app._updateHass = (change) => this.#receive(change);
  }

  /**
   * Finds out which states the cards on screen read, by giving them the same states through a spy.
   * A card that goes over all states, to count the lights for example, needs all of them.
   */
  async statesInUse() {
    const states = this.#shownStates ?? this.presentStates;
    const entityIds = new Set();
    let needsAll = false;
    const noteName = (name) => typeof name === "string" && name in states && entityIds.add(name);
    const spy = new Proxy(states, {
      get: (target, name) => (noteName(name), target[name]),
      has: (target, name) => (noteName(name), name in target),
      ownKeys: (target) => ((needsAll = true), Reflect.ownKeys(target)),
    });
    this.#update({ states: spy });
    await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
    if (this.#app) this.#update({ states: this.#shownStates ?? this.presentStates });
    return { entityIds: [...entityIds], needsAll };
  }

  show(states, moment) {
    this.#shownStates = states;
    const arriving = this.#moment === null;
    this.#moment = moment;
    this.#clock.show(moment);
    this.#update(arriving ? { states, ...this.#harmlessMethods() } : { states });
    this.#feedGraphs?.(moment);
  }

  returnToPresent() {
    if (!this.#app) return;
    this.#moment = null;
    this.#clock.restore();
    delete this.#app._updateHass;
    if (this.#updateOfAnotherScript) this.#app._updateHass = this.#updateOfAnotherScript;
    this.#app._updateHass({ states: this.#presentStates, ...this.#ownMethods });
    this.#app = null;
    this.#presentStates = this.#shownStates = null;
    for (const template of this.#templates) if (template.present) template.showResult(template.present);
  }

  /** `rowsFor(entityId, from, until)` gives the history that a graph needs to follow the moment. */
  letGraphsFollow(rowsFor) {
    this.#feedGraphs = (moment) => {
      for (const graph of this.#graphs) {
        if (graph.shownUntil === null || graph.shownUntil >= moment) continue;
        const states = {};
        for (const entityId of graph.entityIds) {
          const rows = rowsFor(entityId, graph.shownUntil, moment);
          if (rows.length) states[entityId] = rows;
        }
        graph.shownUntil = moment;
        if (Object.keys(states).length) graph.receive({ states });
      }
    };
  }

  #receive(change) {
    if (change.connected === false) {
      this.dispatchEvent(new Event("disconnected"));
      document.querySelector("home-assistant")._updateHass(change);
      return;
    }
    const { states, ...rest } = change;
    if (states) this.#presentStates = states;
    if (!this.isInThePast) this.#update(change);
    else if (Object.keys(rest).length || !states) this.#update(rest);
  }

  #update(change) {
    (this.#updateOfAnotherScript ?? Object.getPrototypeOf(this.#app)._updateHass).call(this.#app, change);
  }

  #harmlessMethods() {
    const readOnly = (method) => (verb, ...given) =>
      String(verb).toUpperCase() === "GET" ? method(verb, ...given) : Promise.reject(this.#block());
    const { callApi, callApiRaw, fetchWithAuth } = this.#ownMethods;
    return {
      callService: async () => {
        this.#block();
        return { context: { id: "" } };
      },
      callApi: readOnly(callApi),
      callApiRaw: callApiRaw && readOnly(callApiRaw),
      fetchWithAuth: (path, options) =>
        (options?.method ?? "GET").toUpperCase() === "GET" ? fetchWithAuth(path, options) : Promise.reject(this.#block()),
    };
  }

  #block() {
    this.dispatchEvent(new Event("blocked"));
    return { code: "in_the_past", message: "This page shows the past, so nothing in the house changes" };
  }

  #guard(connection) {
    const { sendMessage, sendMessagePromise, subscribeMessage } = connection;
    const mayLeave = (message, commandId) => !this.isInThePast || commandId !== undefined || onlyReads(message.type);

    connection.sendMessage = (message, commandId) => {
      if (mayLeave(message, commandId)) return sendMessage.call(connection, message, commandId);
      this.#block();
    };
    connection.sendMessagePromise = (message) => {
      if (!this.isInThePast) return sendMessagePromise.call(connection, message);
      if (!onlyReads(message.type)) return Promise.reject(this.#block());
      return sendMessagePromise.call(connection, endAtMoment(message, this.#moment));
    };
    connection.subscribeMessage = (callback, message, options) => {
      const subscribe = (receive, asked = message) => subscribeMessage.call(connection, receive, asked, options);
      if (this.isInThePast && !onlyReads(message.type)) return Promise.reject(this.#block());
      if (message.type === "render_template") return this.#subscribeTemplate(subscribe, callback, message);
      if (message.type === "history/stream") return this.#subscribeGraph(subscribe, callback, message);
      return subscribe(callback, this.isInThePast ? endAtMoment(message, this.#moment) : message);
    };
  }

  async #subscribeTemplate(subscribe, callback, message) {
    const template = { message, present: null, showResult: callback };
    this.#templates.add(template);
    const receive = (result) => {
      template.present = result;
      if (!this.isInThePast) callback(result);
    };
    return this.#untilUnsubscribed(this.#templates, template, subscribe(receive));
  }

  async #subscribeGraph(subscribe, callback, message) {
    const startedInThePast = this.isInThePast;
    const graph = { entityIds: message.entity_ids, receive: callback, shownUntil: startedInThePast ? this.#moment : null };
    this.#graphs.add(graph);
    const receive = (part) => {
      if (startedInThePast === this.isInThePast) callback(part);
    };
    const asked = startedInThePast ? endAtMoment(message, this.#moment) : message;
    return this.#untilUnsubscribed(this.#graphs, graph, subscribe(receive, asked));
  }

  async #untilUnsubscribed(all, one, subscribing) {
    try {
      const unsubscribe = await subscribing;
      return () => {
        all.delete(one);
        return unsubscribe();
      };
    } catch (error) {
      all.delete(one);
      throw error;
    }
  }
}
