export const STATEMENT_DEADLINE_TIME_ZONE = "Asia/Phnom_Penh";
export const STATEMENT_DEADLINE_HOUR = 10;
export const STATEMENT_REMINDER_OFFSETS_HOURS = [72, 10];

// Dates supplied for 2026. Future years can be entered from the Statement Delivery page.
export const DEFAULT_STATEMENT_DEADLINES = {
  "2026-01": "2026-01-19", "2026-02": "2026-02-13", "2026-03": "2026-03-18",
  "2026-04": "2026-04-20", "2026-05": "2026-05-18", "2026-06": "2026-06-18",
  "2026-07": "2026-07-20", "2026-08": "2026-08-18", "2026-09": "2026-09-18",
  "2026-10": "2026-10-19", "2026-11": "2026-11-13", "2026-12": "2026-12-18"
};

export function defaultStatementDeadlineForYear(year, month) {
  const monthKey = `2026-${String(month).padStart(2, "0")}`;
  const defaultDate = DEFAULT_STATEMENT_DEADLINES[monthKey];
  return defaultDate ? `${year}-${String(month).padStart(2, "0")}-${defaultDate.slice(-2)}` : "";
}

export function expandStatementDeadlineSchedule(overrides = {}, fromYear = new Date().getFullYear() - 1, toYear = new Date().getFullYear() + 5) {
  const years = new Set(Array.from({ length: Math.max(0, toYear - fromYear + 1) }, (_, index) => fromYear + index));
  for (const key of Object.keys(overrides || {})) years.add(Number(key.slice(0, 4)));
  const schedule = {};
  for (const year of years) {
    for (let month = 1; month <= 12; month += 1) {
      const key = `${year}-${String(month).padStart(2, "0")}`;
      schedule[key] = overrides[key] || defaultStatementDeadlineForYear(year, month);
    }
  }
  return schedule;
}

export function statementDeadlineDateTime(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) return null;
  const [year, month, day] = date.split("-").map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return new Date(Date.UTC(year, month - 1, day, STATEMENT_DEADLINE_HOUR - 7));
}

export function validateStatementDeadlineSchedule(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Statement deadlines must be provided as a month-to-date schedule.");
  }
  const result = {};
  for (const [month, date] of Object.entries(input)) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !statementDeadlineDateTime(date)) {
      throw new Error(`Invalid statement deadline for ${month}.`);
    }
    if (date.slice(0, 7) !== month) throw new Error(`Deadline date must be within ${month}.`);
    result[month] = date;
  }
  return result;
}

export function statementDeadlineReminders(schedule, now = new Date()) {
  const due = [];
  for (const [month, date] of Object.entries(schedule || {})) {
    const deadline = statementDeadlineDateTime(date);
    if (!deadline) continue;
    for (const hours of STATEMENT_REMINDER_OFFSETS_HOURS) {
      const reminderAt = new Date(deadline.getTime() - hours * 60 * 60 * 1000);
      if (reminderAt <= now) due.push({ month, date, hoursBefore: hours, deadlineAt: deadline.toISOString(), reminderAt: reminderAt.toISOString() });
    }
  }
  return due.sort((a, b) => a.reminderAt.localeCompare(b.reminderAt));
}
