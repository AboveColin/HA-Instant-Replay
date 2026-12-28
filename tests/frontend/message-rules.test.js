import assert from "node:assert/strict";
import { test } from "node:test";
import { endAtMoment, onlyReads } from "../../custom_components/instant_replay/frontend/message-rules.js";

const ACTS_ON_THE_HOUSE_OR_SAVES = [
  "call_service", "execute_script", "fire_event", "conversation/process", "assist_pipeline/run", "lovelace/config/save",
  "lovelace/config/delete", "frontend/set_user_data", "todo/item/move", "calendar/event/create", "backup/restore",
  "config/entity_registry/update", "config/device_registry/remove", "recorder/clear_statistics",
  "recorder/adjust_sum_statistics", "recorder/update_statistics_metadata", "zwave_js/set_config_parameter",
  "zwave_js/hard_reset_controller", "zha/devices/permit", "supervisor/api", "shopping_list/items/add", "person/create",
  "media_source/local_source/remove", "input_boolean/update", "some_integration/open_the_door", "matter/commission",
];

const ONLY_READS = [
  "history/stream", "history/history_during_period", "recorder/statistics_during_period", "recorder/statistic_during_period",
  "logbook/event_stream", "logbook/get_events", "render_template", "subscribe_events", "subscribe_entities",
  "unsubscribe_events", "ping", "lovelace/config", "weather/subscribe_forecast", "camera/stream", "camera/webrtc/offer",
  "camera/webrtc/get_client_config", "auth/sign_path", "todo/item/list", "todo/item/subscribe", "calendar/event/subscribe",
  "media_player/browse_media", "energy/get_prefs", "energy/info", "energy/fossil_energy_consumption", "entity/source",
  "config/entity_registry/list_for_display", "frontend/get_translations", "frontend/get_icons", "search/related",
  "persistent_notification/subscribe", "get_states", "get_services", "recorder/get_statistics_metadata",
];

test("nothing that acts on the house or saves something may leave the page", () => {
  assert.deepEqual(ACTS_ON_THE_HOUSE_OR_SAVES.filter(onlyReads), []);
});

test("a word for changing something wins from a word for reading", () => {
  for (const word of ["add", "call", "clear", "delete", "fire", "remove", "reset", "run", "save", "set", "start", "update"]) {
    assert.equal(onlyReads(`lights/${word}_list`), false, word);
  }
});

test("cards can still read", () => {
  assert.deepEqual(ONLY_READS.filter((command) => !onlyReads(command)), []);
});

const moment = Date.parse("2026-05-01T12:00:00Z");

test("a live graph ends at the moment on screen", () => {
  const asked = { type: "history/stream", entity_ids: ["sensor.a"], start_time: "2026-04-30T12:00:00.000Z" };
  const sent = endAtMoment(asked, moment);
  assert.equal(sent.end_time, "2026-05-01T12:00:00.000Z");
  assert.equal(sent.start_time, asked.start_time);
  assert.deepEqual(sent.entity_ids, ["sensor.a"]);
  assert.equal(asked.end_time, undefined);
});

test("an earlier end stays, a later end and a later start move back", () => {
  const earlier = { type: "recorder/statistics_during_period", start_time: "2026-04-01T00:00:00Z", end_time: "2026-04-02T00:00:00Z" };
  assert.equal(Date.parse(endAtMoment(earlier, moment).end_time), Date.parse(earlier.end_time));
  const later = { type: "logbook/get_events", start_time: "2026-05-01T18:00:00Z", end_time: "2026-05-02T00:00:00Z" };
  assert.equal(Date.parse(endAtMoment(later, moment).end_time), moment);
  assert.equal(Date.parse(endAtMoment(later, moment).start_time), moment);
});

test("other messages stay as they are", () => {
  const message = { type: "todo/item/list", entity_id: "todo.a" };
  assert.equal(endAtMoment(message, moment), message);
});
