// What a page may send to Home Assistant while it shows the past.
// Anything that is not known to be reading stays in the browser.

const READING_WORDS = new Set([
  "browse", "capabilities", "consumption", "descriptions", "forecast", "get", "history", "info", "list",
  "related", "source", "statistic", "statistics", "status", "stream", "subscribe", "units", "unsubscribe",
]);

const WRITING_WORDS = new Set([
  "add", "adjust", "call", "change", "clear", "create", "delete", "disable", "enable", "execute", "fire",
  "import", "install", "process", "remove", "reset", "restore", "run", "save", "set", "start", "stop",
  "uninstall", "update",
]);

const READING_COMMANDS = new Set([
  "auth/sign_path", "brands/access_token", "camera/webrtc/candidate", "camera/webrtc/offer",
  "history/history_during_period", "logbook/event_stream", "lovelace/config", "lovelace/resources",
  "map_tiles/access_token", "ping", "render_template", "usage_prediction/common_control",
]);

const COMMANDS_WITH_A_PERIOD = new Set([
  "energy/fossil_energy_consumption", "history/history_during_period", "history/stream",
  "logbook/event_stream", "logbook/get_events", "recorder/statistics_during_period",
]);

export function onlyReads(command) {
  if (READING_COMMANDS.has(command)) return true;
  const words = command.split(/[/_]/);
  return words.some((word) => READING_WORDS.has(word)) && !words.some((word) => WRITING_WORDS.has(word));
}

/** The same question, asked as if `moment` (ms) is now: nothing after it may come back. */
export function endAtMoment(message, moment) {
  if (!COMMANDS_WITH_A_PERIOD.has(message.type)) return message;
  const end = Math.min(message.end_time ? Date.parse(message.end_time) : Infinity, moment);
  const start = Math.min(Date.parse(message.start_time), end);
  return { ...message, start_time: isoTime(start), end_time: isoTime(end) };
}

const isoTime = (milliseconds) => new Date(milliseconds).toISOString();
