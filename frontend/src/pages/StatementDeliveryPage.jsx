import { useEffect, useMemo, useState } from "react";
import { useApp } from "../AppContext.js";
import { Input, PageHead, Panel, Select } from "../components/ui.jsx";
import { api, downloadFile } from "../lib/api.js";
import { expandStatementDeadlineSchedule } from "../../../backend/lib/statement-delivery.js";

const monthName = (month) => new Date(`${month}-01T12:00:00`).toLocaleString("en", { month: "long" });
const deadlineAt = (date) => new Date(`${date}T10:00:00+07:00`);
const deadlineWeekday = (date) => new Intl.DateTimeFormat("en", { timeZone: "Asia/Phnom_Penh", weekday: "long" }).format(deadlineAt(date));
const isWeekendDeadline = (date) => date && [0, 6].includes(new Date(`${date}T12:00:00+07:00`).getUTCDay());
const prettyDate = (date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Phnom_Penh", day: "2-digit", month: "2-digit", year: "2-digit" }).format(deadlineAt(date));
const yearsFromSchedule = (deadlines) => [...new Set(Object.keys(deadlines || {}).map((month) => Number(month.slice(0, 4))))].sort((a, b) => b - a);

export function StatementDeliveryPage() {
  const { flash, isAdmin, isOwner, setData } = useApp();
  const [year, setYear] = useState(new Date().getFullYear());
  const [deadlines, setDeadlines] = useState({});
  const [overrides, setOverrides] = useState({});
  const [reminders, setReminders] = useState([]);
  const [configured, setConfigured] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingTelegram, setTestingTelegram] = useState(false);
  const years = useMemo(() => [...new Set([...yearsFromSchedule(deadlines), ...Array.from({ length: 7 }, (_, index) => new Date().getFullYear() - 1 + index), year])].sort((a, b) => b - a), [deadlines, year]);
  useEffect(() => {
    api("/api/statement-delivery").then((result) => {
      const savedDates = result.overrides || result.deadlines || {};
      const currentYear = new Date().getFullYear();
      setDeadlines(expandStatementDeadlineSchedule(savedDates, 2026, Math.max(currentYear + 5, currentYear)));
      setOverrides(savedDates);
      setReminders(result.reminders || []);
      setConfigured(Boolean(result.configured));
      setYear(currentYear >= 2026 ? currentYear : 2026);
    }).catch((error) => flash(error.message, "error"));
  }, []);
  const months = Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`);
  const rows = months.map((month) => ({ month, date: deadlines[month] || "" })).sort((a, b) => (a.date || "9999-12-31").localeCompare(b.date || "9999-12-31"));
  const next = rows.filter((row) => row.date && deadlineAt(row.date) >= new Date()).sort((a, b) => deadlineAt(a.date) - deadlineAt(b.date))[0];
  async function saveSchedule() {
    setSaving(true);
    try {
      const yearSchedule = Object.fromEntries(months.map((month) => [month, deadlines[month]]));
      const response = await api("/api/statement-delivery", { method: "PUT", body: JSON.stringify({ year, deadlines: yearSchedule }) });
      const savedDates = response.overrides || response.deadlines || overrides;
      setDeadlines(expandStatementDeadlineSchedule(savedDates, 2026, Math.max(new Date().getFullYear() + 5, year)));
      setOverrides(savedDates);
      setData((current) => ({ ...current, settings: { ...current.settings, statementDeliveryDeadlines: savedDates } }));
      flash(`${year} statement deadlines saved.`);
    } catch (error) { flash(error.message, "error"); }
    finally { setSaving(false); }
  }
  async function sendTelegramTest() {
    setTestingTelegram(true);
    try {
      await api("/api/statement-delivery/test-telegram", { method: "POST", body: "{}" });
      flash("Test message sent to the configured Telegram chat. Check Telegram.");
    } catch (error) { flash(error.message, "error"); }
    finally { setTestingTelegram(false); }
  }
  function setMonthDate(month, date) {
    setDeadlines((current) => ({ ...current, [month]: date }));
  }
  return <main className="app-content mx-auto grid max-w-[1500px] gap-4 p-4 pb-20 lg:pb-4">
    <PageHead title="Statement Deadline" meta="View the full year and keep each monthly delivery deadline up to date." />
    <Panel>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-xs font-black uppercase tracking-wider text-teal-700">Annual Schedule</div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">Year
            <span className="relative block">
              <Select value={year} onChange={(event) => setYear(Number(event.target.value))} aria-label="Schedule year" className="min-h-12 min-w-32 appearance-none rounded-xl border-slate-200 bg-white pl-4 pr-11 text-base font-black text-slate-800 shadow-sm transition hover:border-teal-400 focus:border-teal-600 focus:ring-4 focus:ring-teal-100">
                {years.map((item) => <option key={item} value={item}>{item}</option>)}
              </Select>
              <svg className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </span>
          </label>
          {isAdmin && <button type="button" onClick={saveSchedule} disabled={saving} className="group inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-teal-700 to-emerald-600 px-5 py-3 text-sm font-black text-white shadow-md shadow-teal-900/15 ring-1 ring-inset ring-white/20 transition duration-200 hover:-translate-y-0.5 hover:from-teal-800 hover:to-emerald-700 hover:shadow-lg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-200 active:translate-y-0 disabled:translate-y-0 disabled:cursor-wait disabled:opacity-70">
            {saving ? <><svg className="animate-spin" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".3" strokeWidth="3"/><path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/></svg>Saving…</> : <>Save schedule<svg className="transition-transform group-hover:translate-x-0.5" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg></>}
          </button>}
          <button type="button" onClick={() => downloadFile(`/api/export/statement-deadlines?year=${year}&format=pdf`).catch((error) => flash(error.message, "error"))} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-black text-slate-700 shadow-sm transition hover:border-teal-300 hover:text-teal-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-100">
            Download PDF
          </button>
          <button type="button" onClick={() => downloadFile(`/api/export/statement-deadlines?year=${year}&format=xls`).catch((error) => flash(error.message, "error"))} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-black text-slate-700 shadow-sm transition hover:border-teal-300 hover:text-teal-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-100">
            Download Excel
          </button>
          {isOwner && <button type="button" onClick={sendTelegramTest} disabled={!configured || testingTelegram} title={configured ? "Send a one-time test message to the configured Telegram chat" : "Telegram is not configured on this server"} className="group inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-gradient-to-b from-white to-sky-50 px-3 py-2 text-xs font-black text-sky-800 shadow-sm shadow-sky-900/5 transition hover:-translate-y-0.5 hover:border-sky-400 hover:from-sky-50 hover:to-sky-100 hover:shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-100 active:translate-y-0 disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50">
            {testingTelegram ? <><svg className="animate-spin" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".3" strokeWidth="3"/><path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/></svg>Sending…</> : <>Send test message<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4 20-7Z"/></svg></>}
          </button>}
        </div>
      </div>
      {next && <div className="mt-5 rounded-2xl border border-teal-200 bg-teal-50 p-4">
        <div className="text-[10px] font-black uppercase tracking-wider text-teal-700">Next upcoming deadline</div>
        <div className="mt-1 text-xl font-black text-slate-900">{deadlineWeekday(next.date)} · {prettyDate(next.date)}</div>
        <div className="text-sm font-bold text-slate-600">10:00 AM · Cambodia time</div>
      </div>}
    </Panel>
    {!configured && <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-800">Telegram is not configured. The schedule is visible, but automatic reminders cannot be delivered.</div>}
    <Panel className="!p-0 overflow-hidden">
      <div className="grid grid-cols-[1fr_1.5fr_1fr] gap-3 bg-slate-900 px-4 py-3 text-[10px] font-black uppercase tracking-wider text-white sm:px-6">
        <div>Month</div><div>Delivery deadline</div><div>Reminder status</div>
      </div>
      <div className="divide-y divide-slate-100">
        {rows.map(({ month, date }) => {
          const due = date ? deadlineAt(date) : null;
          const isNext = next?.month === month;
          const weekend = isWeekendDeadline(date);
          const past = due && due < new Date();
          const monthReminders = reminders.filter((item) => item.month === month && item.date === date);
          return <div key={month} className={`grid grid-cols-[1fr_1.5fr_1fr] items-center gap-3 px-4 py-3 sm:px-6 ${weekend ? "bg-amber-50 ring-1 ring-inset ring-amber-200" : isNext ? "bg-teal-50/60" : ""}`}>
            <div className={`font-black ${weekend ? "text-amber-900" : "text-slate-800"}`}>{monthName(month)}{weekend && <span className="ml-2 inline-flex rounded-full bg-amber-200 px-2 py-0.5 align-middle text-[10px] font-black uppercase tracking-wide text-amber-900">Weekend</span>}</div>
            <div>{isAdmin ? <><Input aria-label={`${month} deadline`} type="date" value={date} onChange={(event) => setMonthDate(month, event.target.value)} />{date && <div className="mt-1 text-xs font-semibold text-slate-500">{deadlineWeekday(date)} · 10:00 AM Cambodia time</div>}</> : date ? <><div className="font-bold text-slate-800">{deadlineWeekday(date)} · {prettyDate(date)}</div><div className="text-xs font-semibold text-slate-500">10:00 AM Cambodia time</div></> : <span className="text-sm font-semibold text-slate-400">Not scheduled</span>}</div>
            <div className="text-xs font-bold text-slate-500">
              {!date ? "Set a date" : past ? "Past deadline" : <>{[72, 10].map((hours) => {
                const item = monthReminders.find((record) => record.hoursBefore === hours);
                return <div key={hours} className={item?.status === "sent" ? "text-emerald-700" : item?.status === "failed" ? "text-red-600" : ""}>{hours === 72 ? "3 days" : "10 hours"}: {item?.status === "sent" ? "sent" : item?.status === "failed" ? "retry pending" : "scheduled"}</div>;
              })}</>}
            </div>
          </div>;
        })}
      </div>
    </Panel>
  </main>;
}
