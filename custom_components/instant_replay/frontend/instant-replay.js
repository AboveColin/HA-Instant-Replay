// Home Assistant loads this file on every page.

import { ReplayBar } from "./bar.js";
import { keepButtonInToolbar } from "./button.js";
import { dashboardOnScreen, isBeingEdited } from "./dashboard.js";
import { House } from "./house.js";
import { realNow } from "./page-clock.js";
import { Replay } from "./replay.js";
import { textIn } from "./texts.js";

const LOOK_AGAIN_AFTER = 1000;
const STAYS_AT_THE_END_FOR = 1500;
/** A replay that ends this close to now has caught up. */
const IS_NOW = 15 * 60_000;

/** This file can load before the page starts to connect. The page then calls hassConnectionReady. */
function connectionOfPage() {
  if (window.hassConnection) return window.hassConnection;
  return new Promise((resolve) => {
    const callOfAnotherScript = window.hassConnectionReady;
    window.hassConnectionReady = (connecting) => {
      callOfAnotherScript?.(connecting);
      resolve(connecting);
    };
  });
}

async function start() {
  const { conn: connection } = await connectionOfPage();
  const house = new House(connection);
  const replay = new Replay(house);
  const bar = new ReplayBar(replay, house);
  window.instantReplay = replay;
  let options = { show_button: true };
  let addressSeen = null;

  const open = async (how) => {
    try {
      await replay.open(how);
    } catch (error) {
      console.error(error);
      document.querySelector("home-assistant").dispatchEvent(new CustomEvent("hass-notification", { detail: { message: error.message } }));
    }
  };

  replay.addEventListener("finished", () => {
    if (realNow() - replay.end > IS_NOW) return;
    setTimeout(() => {
      if (!replay.isPlaying && replay.moment === replay.end) replay.close();
    }, STAYS_AT_THE_END_FOR);
  });

  const look = () => {
    if (!house.hass?.states || document.hidden) return;
    const onDashboard = dashboardOnScreen() !== null;
    if (replay.isOpen && (!onDashboard || isBeingEdited())) replay.close();
    if (!onDashboard) return;
    if (options.show_button) keepButtonInToolbar(textIn(house.hass.locale.language, "start"), () => (replay.isOpen ? replay.close() : open()));
    if (addressSeen === location.href) return;
    addressSeen = location.href;
    const asked = new URLSearchParams(location.search).get("replay");
    if (asked !== null && !replay.isOpen) open(Number(asked) ? { seconds: Number(asked) } : {});
  };
  setInterval(look, LOOK_AGAIN_AFTER);

  options = await house.ask({ type: "instant_replay/info" });
  bar.daysKept = options.days_kept;
  look();
  await house.subscribe(({ dashboard, seconds }) => {
    if (location.pathname.startsWith(dashboard) && !document.hidden) open({ seconds });
  }, { type: "instant_replay/subscribe" });
}

start().catch((error) => console.error("Instant Replay did not start", error));
