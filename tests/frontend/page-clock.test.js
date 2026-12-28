import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { PageClock } from "../../custom_components/instant_replay/frontend/page-clock.js";

const RealDate = Date;
const moment = RealDate.parse("2026-05-01T12:00:00Z");
const clock = new PageClock();
afterEach(() => clock.restore());

test("now is the chosen moment and everything else about dates keeps working", () => {
  const real = new RealDate(0);
  clock.show(moment);
  assert.ok(Math.abs(Date.now() - moment) < 50);
  assert.ok(Math.abs(new Date().getTime() - moment) < 50);
  assert.ok(Date().startsWith(new RealDate(moment).toString().slice(0, 15)));
  assert.equal(new Date(2026, 0, 2).getDate(), 2);
  assert.equal(new Date("2026-05-02T00:00:00Z").toISOString(), "2026-05-02T00:00:00.000Z");
  assert.equal(Date.UTC(2026, 0, 1), RealDate.UTC(2026, 0, 1));
  assert.ok(real instanceof Date);
  assert.ok(new Date() instanceof RealDate);
  class Special extends Date {}
  assert.ok(new Special() instanceof Special);
  assert.ok(Math.abs(new Special().getTime() - moment) < 50);
});

test("the clock runs on after a jump, so charts can finish their animation", async () => {
  clock.show(moment);
  await new Promise((done) => setTimeout(done, 60));
  assert.ok(Date.now() - moment >= 50);
});

test("afterwards the page has its own Date back, also when another script had replaced it", () => {
  class DateOfAnotherScript extends RealDate {}
  globalThis.Date = DateOfAnotherScript;
  clock.show(moment);
  clock.show(moment + 1000);
  clock.restore();
  assert.equal(Date, DateOfAnotherScript);
  globalThis.Date = RealDate;
  clock.restore();
  assert.equal(Date, RealDate);
});
