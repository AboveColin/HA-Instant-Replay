import assert from "node:assert/strict";
import { test } from "node:test";
import { LANGUAGES, momentWriter, textIn } from "../../custom_components/instant_replay/frontend/texts.js";

const NAMES_AND_VALUES = {
  start: {}, replay: {}, backToNow: {}, play: {}, pause: {}, previousDay: {}, nextDay: {}, skipQuiet: {}, away: {}, film: {},
  timeline: {}, loading: {}, blocked: {}, speed: { seconds: 60 }, by: { name: "Emma" }, withoutHistory: { names: "Hall" }, failed: { reason: "no" }, filmFailed: { reason: "no" },
};

test("every language has every text, with its values filled in", () => {
  for (const language of LANGUAGES) {
    for (const [name, values] of Object.entries(NAMES_AND_VALUES)) {
      const text = textIn(language, name, values);
      assert.ok(text && !/[{}]|undefined/.test(text), `${language} ${name}: ${text}`);
      for (const value of Object.values(values)) assert.ok(text.includes(value), `${language} ${name}`);
    }
  }
});

test("a language without texts gets English, and a region gets its language", () => {
  assert.equal(textIn("fi", "play"), "Play");
  assert.equal(textIn("de-CH", "play"), "Abspielen");
  assert.equal(textIn(undefined, "play"), "Play");
});

test("moments are written the way the user chose", () => {
  const moment = Date.parse("2026-05-01T19:05:00Z");
  const write = (locale) => momentWriter({ locale: { language: "en", time_zone: "server", ...locale }, config: { time_zone: "Europe/Paris" } }).time(moment);
  assert.equal(write({ time_format: "24" }), "21:05");
  assert.match(write({ time_format: "12" }), /^0?9:05\sPM$/);
});
