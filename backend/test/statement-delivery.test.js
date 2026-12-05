import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_STATEMENT_DEADLINES,
  expandStatementDeadlineSchedule,
  statementDeadlineDateTime,
  statementDeadlineReminders,
  validateStatementDeadlineSchedule
} from "../lib/statement-delivery.js";

test("2027 inherits the 2026 monthly deadlines unless a date is overridden", () => {
  const schedule = expandStatementDeadlineSchedule({ "2027-02": "2027-02-20" }, 2027, 2027);
  assert.equal(schedule["2027-01"], "2027-01-19");
  assert.equal(schedule["2027-02"], "2027-02-20");
  assert.equal(schedule["2027-12"], "2027-12-18");
});

test("default schedule contains the supplied 2026 dates", () => {
  assert.deepEqual(Object.values(DEFAULT_STATEMENT_DEADLINES), [
    "2026-01-19", "2026-02-13", "2026-03-18", "2026-04-20", "2026-05-18", "2026-06-18",
    "2026-07-20", "2026-08-18", "2026-09-18", "2026-10-19", "2026-11-13", "2026-12-18"
  ]);
});

test("deadline timestamp is 9 AM Cambodia time", () => {
  assert.equal(statementDeadlineDateTime("2027-01-19").toISOString(), "2027-01-19T02:00:00.000Z");
  assert.equal(statementDeadlineDateTime("2027-02-30"), null);
});

test("reminders become due at 72 hours and 10 hours before the deadline", () => {
  const schedule = { "2026-12": "2026-12-18" };
  const atThreeDays = statementDeadlineReminders(schedule, new Date("2026-12-15T02:00:00.000Z"));
  assert.deepEqual(atThreeDays.map((item) => item.hoursBefore), [72]);
  const atTenHours = statementDeadlineReminders(schedule, new Date("2026-12-17T16:00:00.000Z"));
  assert.deepEqual(atTenHours.map((item) => item.hoursBefore), [72, 10]);
  assert.equal(atTenHours[1].reminderAt, "2026-12-17T16:00:00.000Z");
});

test("schedule validation requires dates to match their month", () => {
  assert.deepEqual(validateStatementDeadlineSchedule({ "2027-01": "2027-01-19" }), { "2027-01": "2027-01-19" });
  assert.throws(() => validateStatementDeadlineSchedule({ "2027-01": "2027-02-19" }), /within 2027-01/);
});
