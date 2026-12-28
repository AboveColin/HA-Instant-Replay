// Lets everything on the page believe it is an earlier moment.

const RealDate = globalThis.Date;

export const realNow = () => RealDate.now();

/** Charts animate on the clock, so it keeps running for a moment after each jump and then waits. */
const RUNS_ON_FOR_MS = 5000;

export class PageClock {
  #moment = null;
  #shownAt = 0;
  #dateBefore = null;

  show(moment) {
    this.#moment = moment;
    this.#shownAt = RealDate.now();
    if (this.#dateBefore) return;
    this.#dateBefore = globalThis.Date;
    const pastNow = () => this.#moment + Math.min(RealDate.now() - this.#shownAt, RUNS_ON_FOR_MS);
    const PastDate = new Proxy(this.#dateBefore, {
      construct: (target, given, newTarget) =>
        Reflect.construct(target, given.length ? given : [pastNow()], newTarget === PastDate ? target : newTarget),
      apply: () => new RealDate(pastNow()).toString(),
      get: (target, name) => (name === "now" ? pastNow : Reflect.get(target, name)),
    });
    globalThis.Date = PastDate;
  }

  restore() {
    if (!this.#dateBefore) return;
    globalThis.Date = this.#dateBefore;
    this.#dateBefore = null;
    this.#moment = null;
  }
}
