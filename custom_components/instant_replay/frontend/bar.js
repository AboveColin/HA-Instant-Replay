// The bar at the bottom: the moment, the timeline and the buttons.

import { dashboardOnScreen } from "./dashboard.js";
import { Film, canFilm } from "./film.js";
import { realNow } from "./page-clock.js";
import { PARTS_ON_THE_TIMELINE } from "./replay.js";
import { momentWriter, textIn } from "./texts.js";

const DAY = 24 * 3_600_000;
const SPEEDS = [30, 60, 120, 300];
const ARROW_KEY_STEP = 5 * 60_000;
const NOTICE_STAYS_FOR = 2600;
const SECONDS_OF_A_FILM = 20;
/** The film shows the last moment this long. */
const FILM_ENDS_AFTER = 900;

const ICONS = {
  play: "M8,5.14V19.14L19,12.14L8,5.14Z",
  pause: "M14,19H18V5H14M6,19H10V5H6V19Z",
  earlier: "M15.41,16.58L10.83,12L15.41,7.41L14,6L8,12L14,18L15.41,16.58Z",
  later: "M8.59,16.58L13.17,12L8.59,7.41L10,6L16,12L10,18L8.59,16.58Z",
};
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

const STYLE = `
  :host { --replay: #ff5a36; position: fixed; inset: 0; z-index: 7; pointer-events: none; font-family: var(--ha-font-family-body, Roboto, system-ui, sans-serif); color: var(--primary-text-color, #1c1c1c); }
  :host([hidden]) { display: none; }
  .edge { position: absolute; inset: 0; box-shadow: inset 0 0 0 3px var(--replay), inset 0 0 60px rgb(255 90 54 / 16%); }
  .bar { position: absolute; bottom: calc(14px + env(safe-area-inset-bottom)); left: var(--middle, 50%); transform: translateX(-50%); width: min(780px, var(--room, 100vw) - 24px); box-sizing: border-box; padding: 14px 18px 12px; border-radius: 22px; pointer-events: auto; background: color-mix(in srgb, var(--card-background-color, #fff) 90%, transparent); backdrop-filter: blur(18px) saturate(1.4); -webkit-backdrop-filter: blur(18px) saturate(1.4); box-shadow: 0 10px 40px rgb(0 0 0 / 32%), inset 0 0 0 1px color-mix(in srgb, var(--primary-text-color, #000) 9%, transparent); }
  .top { display: grid; grid-template-columns: auto auto 1fr auto; align-items: center; gap: 14px; }
  .tag { display: flex; align-items: center; gap: 7px; background: var(--replay); color: #fff; font-weight: 800; font-size: 11px; letter-spacing: .09em; text-transform: uppercase; padding: 5px 9px 5px 8px; border-radius: 7px; }
  .tag::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: #fff; }
  .playing .tag::before { animation: blink 1.1s steps(2, jump-none) infinite; }
  @keyframes blink { to { opacity: .25; } }
  .moment { display: flex; align-items: baseline; gap: 9px; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .waiting .moment { opacity: .45; }
  .time { font-size: 27px; font-weight: 700; letter-spacing: -.02em; line-height: 1; }
  .day, .cause, .hours, .notice { color: var(--secondary-text-color, #666); font-size: 13px; }
  .story { min-width: 0; font-size: 14px; line-height: 1.25; }
  .story > div { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .what { font-weight: 600; }
  button { font: inherit; color: inherit; border: 0; background: none; cursor: pointer; padding: 0; -webkit-tap-highlight-color: transparent; }
  button:focus-visible, .timeline:focus-visible { outline: 2px solid var(--replay); outline-offset: 2px; }
  .now, .chip { background: color-mix(in srgb, var(--primary-text-color, #000) 9%, transparent); border-radius: 99px; padding: 8px 14px; font-size: 13px; font-weight: 600; white-space: nowrap; }
  .now:hover, .chip:hover { background: color-mix(in srgb, var(--primary-text-color, #000) 16%, transparent); }
  .middle { display: grid; grid-template-columns: 48px 1fr; gap: 14px; align-items: center; margin-top: 12px; }
  .toggle { width: 48px; height: 48px; border-radius: 50%; background: var(--replay); display: grid; place-items: center; }
  .toggle svg { width: 27px; fill: #fff; }
  .timeline { position: relative; height: 48px; border-radius: 11px; overflow: hidden; cursor: ew-resize; touch-action: none; background: color-mix(in srgb, var(--primary-text-color, #000) 7%, transparent); }
  .night { position: absolute; top: 0; bottom: 0; background: rgb(28 38 92 / 22%); }
  .timeline svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .bars { fill: color-mix(in srgb, var(--primary-text-color, #000) 38%, transparent); }
  .bars.passed { fill: var(--replay); clip-path: inset(0 calc(100% - var(--place, 0%)) 0 0); }
  .head { position: absolute; top: 0; bottom: 0; left: var(--place, 0%); width: 3px; margin-left: -1.5px; border-radius: 2px; background: var(--primary-text-color, #000); }
  .loading { position: absolute; left: 0; bottom: 0; height: 3px; background: var(--replay); width: calc(var(--loaded, 0) * 100%); transition: width .2s, opacity .4s; }
  .hours { position: relative; height: 15px; margin: 4px 0 0 62px; font-size: 11px; font-variant-numeric: tabular-nums; }
  .hours span { position: absolute; transform: translateX(-50%); }
  .bottom { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
  .bottom .chip { padding: 6px 12px; font-weight: 500; font-size: 12.5px; }
  .arrow { width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; }
  .arrow:hover { background: color-mix(in srgb, var(--primary-text-color, #000) 10%, transparent); }
  .arrow svg { width: 22px; fill: currentColor; }
  .arrow:disabled { opacity: .3; cursor: default; }
  .chip[aria-pressed="true"] { background: color-mix(in srgb, var(--replay) 20%, transparent); }
  .chip[hidden] { display: none; }
  .filming .bottom, .filming .now { display: none; }
  .notice { flex: 1; min-width: 0; text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .notice.strong { color: var(--replay); font-weight: 600; }
  .refused { animation: refuse .32s; }
  @keyframes refuse { 25% { margin-left: -7px; } 75% { margin-left: 7px; } }
  @media (max-width: 640px) {
    .bar { padding: 12px 14px 10px; border-radius: 20px; }
    .top { grid-template-columns: auto 1fr auto; gap: 10px; }
    .story { grid-column: 1 / -1; grid-row: 2; display: flex; gap: 6px; min-height: 18px; }
    .time { font-size: 23px; }
    .middle { grid-template-columns: 44px 1fr; gap: 10px; margin-top: 8px; }
    .toggle { width: 44px; height: 44px; }
    .hours { margin-left: 54px; }
    .notice:not(.strong) { display: none; }
    .bottom { overflow-x: auto; scrollbar-width: none; margin-inline: -14px; padding-inline: 14px; }
    .arrow { flex: none; }
  }
  @media (prefers-reduced-motion: reduce) { .tag::before, .refused { animation: none !important; } }
`;

const CONTENT = `
  <style>${STYLE}</style>
  <div class="edge"></div>
  <section class="bar">
    <div class="top">
      <span class="tag"></span>
      <div class="moment"><span class="time"></span><span class="day"></span></div>
      <div class="story"><div class="what"></div><div class="cause"></div></div>
      <button class="now"></button>
    </div>
    <div class="middle">
      <button class="toggle"></button>
      <div class="timeline" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="1440">
        <div class="nights"></div>
        <svg class="bars" preserveAspectRatio="none" viewBox="0 0 ${PARTS_ON_THE_TIMELINE} 100"><path/></svg>
        <svg class="bars passed" preserveAspectRatio="none" viewBox="0 0 ${PARTS_ON_THE_TIMELINE} 100"><path/></svg>
        <div class="loading"></div>
        <div class="head"></div>
      </div>
    </div>
    <div class="hours"></div>
    <div class="bottom">
      <button class="arrow earlier">${icon("earlier")}</button>
      <button class="arrow later">${icon("later")}</button>
      <button class="chip speed"></button>
      <button class="chip quiet"></button>
      <button class="chip away"></button>
      <button class="chip film"></button>
      <div class="notice" role="status"></div>
    </div>
  </section>
`;

export class ReplayBar {
  daysKept = 10;

  #replay;
  #house;
  #element = null;
  #parts = {};
  #write = null;
  #drawn = {};
  #noticeTimer = 0;
  #paddingBefore = "";

  constructor(replay, house) {
    this.#replay = replay;
    this.#house = house;
    replay.addEventListener("change", () => this.#showEverything());
    replay.addEventListener("shown", () => this.#showMoment());
    house.addEventListener("blocked", () => this.#refuse());
  }

  #text(name, values) {
    return textIn(this.#house.hass.locale.language, name, values);
  }

  #build() {
    const element = document.createElement("div");
    element.id = "instant-replay";
    const root = element.attachShadow({ mode: "open" });
    root.innerHTML = CONTENT;
    const names = [
      "bar", "tag", "time", "day", "what", "cause", "now", "toggle", "timeline", "nights", "loading", "hours",
      "earlier", "later", "speed", "quiet", "away", "film", "notice",
    ];
    for (const name of names) this.#parts[name] = root.querySelector(`.${name}`);
    this.#parts.bars = root.querySelectorAll(".bars path");
    this.#listen(this.#parts);
    document.body.append(element);
    this.#element = element;
  }

  #listen({ now, toggle, timeline, earlier, later, speed, quiet, away, film }) {
    const replay = this.#replay;
    now.addEventListener("click", () => replay.close());
    toggle.addEventListener("click", () => this.#togglePlaying());
    earlier.addEventListener("click", () => replay.move(-1));
    later.addEventListener("click", () => replay.move(1));
    speed.addEventListener("click", () => replay.setSeconds(SPEEDS[(SPEEDS.indexOf(replay.secondsPerPeriod) + 1) % SPEEDS.length]));
    quiet.addEventListener("click", () => replay.setSkipsQuietHours(!replay.skipsQuietHours));
    away.addEventListener("click", () => replay.playPart(replay.timeAway()));
    film.addEventListener("click", () => this.#makeFilm());
    const seekTo = (event) => {
      const { left, width } = timeline.getBoundingClientRect();
      const share = Math.min(1, Math.max(0, (event.clientX - left) / width));
      replay.seek(replay.start + share * (replay.end - replay.start));
    };
    timeline.addEventListener("pointerdown", (event) => {
      timeline.setPointerCapture(event.pointerId);
      replay.pause();
      seekTo(event);
    });
    timeline.addEventListener("pointermove", (event) => {
      if (timeline.hasPointerCapture(event.pointerId)) seekTo(event);
    });
    window.addEventListener("keydown", (event) => this.#useKey(event), true);
    window.addEventListener("resize", () => this.#place());
  }

  async #makeFilm() {
    const replay = this.#replay;
    replay.pause();
    const film = await Film.start().catch((error) => this.#sayWhyNoFilm(error));
    if (!film) return;
    const { bar } = this.#parts;
    const secondsBefore = replay.secondsPerPeriod;
    const day = new Date(replay.end).toISOString().slice(0, 10);
    bar.classList.add("filming");
    replay.setSeconds(SECONDS_OF_A_FILM);
    replay.seek(replay.start);
    replay.play();
    const stops = () => !replay.isPlaying;
    await new Promise((done) => {
      const look = () => stops() && (replay.removeEventListener("change", look), done());
      replay.addEventListener("change", look);
    });
    await new Promise((done) => setTimeout(done, FILM_ENDS_AFTER));
    await film.save(day);
    bar.classList.remove("filming");
    replay.setSeconds(secondsBefore);
  }

  #sayWhyNoFilm(error) {
    const theUserSaidNo = error.name === "NotAllowedError";
    if (!theUserSaidNo) this.#warn(this.#text("filmFailed", { reason: error.message }));
  }

  #togglePlaying() {
    if (this.#replay.isPlaying) this.#replay.pause();
    else this.#replay.play();
  }

  #useKey(event) {
    const replay = this.#replay;
    const isForSomethingElse = event
      .composedPath()
      .some((element) => /^(input|textarea|select)$|dialog/.test(element.localName) || element.isContentEditable);
    if (!replay.isOpen || isForSomethingElse || event.ctrlKey || event.metaKey || event.altKey) return;
    const onAnotherButton = event.composedPath()[0]?.localName === "button";
    const actions = {
      Escape: () => replay.close(),
      ArrowLeft: () => replay.seekBy(-ARROW_KEY_STEP),
      ArrowRight: () => replay.seekBy(ARROW_KEY_STEP),
      ...(onAnotherButton ? {} : { " ": () => this.#togglePlaying() }),
    };
    if (!actions[event.key]) return;
    event.preventDefault();
    event.stopPropagation();
    actions[event.key]();
  }

  #showEverything() {
    const { isOpen, isPlaying, loaded, everythingLoaded, error, end, secondsPerPeriod, skipsQuietHours } = this.#replay;
    if (!isOpen) return void this.#hide();
    if (!this.#element) this.#build();
    if (this.#element.hidden || !this.#write) this.#arrive();
    const { bar, tag, now, toggle, timeline, loading, earlier, later, speed, quiet, away, film } = this.#parts;
    bar.classList.toggle("playing", isPlaying);
    tag.textContent = this.#text("replay");
    away.textContent = this.#text("away");
    away.hidden = !this.#replay.timeAway();
    film.textContent = this.#text("film");
    film.hidden = !canFilm() || !everythingLoaded;
    now.textContent = this.#text("backToNow");
    setButton(toggle, icon(isPlaying ? "pause" : "play"), this.#text(isPlaying ? "pause" : "play"));
    setButton(earlier, null, this.#text("previousDay"));
    setButton(later, null, this.#text("nextDay"));
    earlier.disabled = Boolean(end) && end - 2 * DAY < realNow() - this.daysKept * DAY;
    later.disabled = !end || realNow() - end < 60_000;
    speed.textContent = this.#text("speed", { seconds: secondsPerPeriod });
    quiet.textContent = this.#text("skipQuiet");
    quiet.setAttribute("aria-pressed", String(skipsQuietHours));
    timeline.setAttribute("aria-label", this.#text("timeline"));
    loading.style.setProperty("--loaded", String(loaded));
    loading.style.opacity = everythingLoaded ? "0" : "1";
    this.#drawTimeline();
    this.#showNotice(error);
    if (end) this.#showMoment();
  }

  #showNotice(error) {
    const { notice } = this.#parts;
    if (notice.classList.contains("strong") && !error) return;
    const { withoutHistory, end, wanted } = this.#replay;
    const names = withoutHistory.map((entityId) => this.#nameOf(entityId)).join(", ");
    notice.classList.toggle("strong", Boolean(error));
    notice.textContent = error
      ? this.#text("failed", { reason: error })
      : !end || wanted !== null ? this.#text("loading") : names && this.#text("withoutHistory", { names });
    notice.title = notice.textContent;
  }

  #nameOf(entityId) {
    return this.#house.presentStates[entityId]?.attributes.friendly_name ?? entityId;
  }

  #drawTimeline() {
    const { counts, start, end } = this.#replay;
    if (this.#drawn.counts === counts || !end) return;
    this.#drawn = { counts };
    const { bars, nights, hours } = this.#parts;
    const most = Math.max(1, ...counts);
    const shape = counts
      .map((count, part) => {
        const height = count ? 14 + 74 * Math.sqrt(count / most) : 5;
        return `M${part + 0.15},100v-${height.toFixed(1)}h.7v${height.toFixed(1)}z`;
      })
      .join("");
    for (const path of bars) path.setAttribute("d", shape);
    nights.replaceChildren(
      ...this.#replay.nights().map(({ from, to }) => {
        const night = Object.assign(document.createElement("div"), { className: "night" });
        night.style.left = `${from * 100}%`;
        night.style.width = `${(to - from) * 100}%`;
        return night;
      })
    );
    hours.replaceChildren(
      ...wholeHours(start, end, 3).map((moment) => {
        const label = Object.assign(document.createElement("span"), { textContent: this.#write.time(moment) });
        label.style.left = `${((moment - start) / (end - start)) * 100}%`;
        return label;
      })
    );
  }

  #showMoment() {
    const { start, end, wanted } = this.#replay;
    const moment = wanted ?? this.#replay.moment;
    const { bar, time, day, what, cause, timeline } = this.#parts;
    bar.classList.toggle("waiting", wanted !== null);
    time.textContent = this.#write.time(moment);
    day.textContent = this.#write.day(moment);
    bar.style.setProperty("--place", `${((moment - start) / (end - start)) * 100}%`);
    timeline.setAttribute("aria-valuenow", String(Math.round((moment - start) / 60_000)));
    timeline.setAttribute("aria-valuetext", `${day.textContent} ${time.textContent}`);
    const change = this.#replay.lastChange();
    if (!change) {
      what.textContent = cause.textContent = "";
      return;
    }
    const state = this.#house.presentStates[change.entityId];
    const at = this.#write.time(change.time);
    what.textContent = `${this.#nameOf(change.entityId)}: ${this.#house.hass.formatEntityState(state, change.state)}`;
    cause.textContent = change.cause ? `${at} ${this.#text("by", { name: change.cause })}` : at;
  }

  #refuse() {
    if (!this.#element) return;
    const { bar } = this.#parts;
    this.#warn(this.#text("blocked"));
    bar.classList.remove("refused");
    void bar.offsetWidth;
    bar.classList.add("refused");
  }

  #warn(text) {
    const { notice } = this.#parts;
    clearTimeout(this.#noticeTimer);
    notice.textContent = text;
    notice.classList.add("strong");
    this.#noticeTimer = setTimeout(() => {
      notice.classList.remove("strong");
      this.#showNotice(this.#replay.error);
    }, NOTICE_STAYS_FOR);
  }

  #arrive() {
    this.#write = momentWriter(this.#house.hass);
    this.#drawn = {};
    this.#element.hidden = false;
    this.#place();
    this.#paddingBefore = document.body.style.paddingBottom;
    document.body.style.paddingBottom = `${this.#parts.bar.offsetHeight + 28}px`;
  }

  #hide() {
    if (!this.#element || this.#element.hidden) return;
    this.#element.hidden = true;
    document.body.style.paddingBottom = this.#paddingBefore;
  }

  /** In the middle of the dashboard, next to the sidebar. */
  #place() {
    const dashboard = dashboardOnScreen()?.getBoundingClientRect();
    if (!dashboard?.width) return;
    this.#parts.bar.style.setProperty("--middle", `${dashboard.left + dashboard.width / 2}px`);
    this.#parts.bar.style.setProperty("--room", `${dashboard.width}px`);
  }
}

function setButton(button, content, label) {
  if (content !== null) button.innerHTML = content;
  button.title = label;
  button.setAttribute("aria-label", label);
}

/** Moments in the period on the whole hour, `every` so many hours. */
export function wholeHours(start, end, every) {
  const moments = [];
  const moment = new Date(start);
  moment.setMinutes(0, 0, 0);
  while (moment.getTime() < end) {
    const share = (moment.getTime() - start) / (end - start);
    if (moment.getHours() % every === 0 && share > 0.03 && share < 0.97) moments.push(moment.getTime());
    moment.setHours(moment.getHours() + 1);
  }
  return moments;
}
