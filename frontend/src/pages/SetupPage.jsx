import { useEffect, useState } from "react";
import { useApp } from "../AppContext.js";
import { Button, Input, Select, Field, Panel, KpiCard, MetricCard, PageHead } from "../components/ui.jsx";
import { localDate, today, currentMonth, money, roundMoney, unitMoney, parseMoney, fromLocationMatchKey, locationMatchKey, locationBaseKey, priceEffectiveDate, routeKey, CRANE_LOCATION_ORDER, NO_CRANE_LOCATION_ORDER, makeLocationSort, craneLocationSort, noCraneLocationSort, deliverySort, truckTypeLabel, formatDate, formatDateTime, formatCambodiaDateTime, monthName, groupPriceHistory } from "../lib/format.js";
import { getToken, getRole, setToken, setRole, api, downloadFile } from "../lib/api.js";
import { applyEffectivePriceToDelivery, findEffectivePrice, priceRouteKey } from "../../../backend/lib/calc.js";

const recoveryReasonLabel = (reason) => ({
  manual: "Created manually",
  "after-change": "Automatic after changes",
  "before-delete": "Safety backup before deletion",
  retry: "Automatic retry",
  "before-restore": "Safety backup before restore"
}[reason] || "Automatic backup");

export function SetupPage({ pricingOnly = false }) {
  const { activeCompanyPriceCounts, activeCompanyPriceRows, applyBulkPriceUpdate, bulkExistingDates, bulkPriceForm, bulkPriceRows, companyPriceGroups, createManualBackup, createStaffUser, data, deletePrice, deleteStaffUser, deleteTruck, downloadBackup, driverPriceForm, driverPriceGroups, editPasswordId, editPasswordValue, isAdmin, isOwner, isEditingTruck, locations, newUserForm, priceCompareDates, priceForm, pricingMode, restoreBackup, saveDriverPrice, savePrice, saveSettings, saveStaffPassword, saveTruck, setBulkLocationFilter, setBulkPriceForm, setDriverPriceForm, setEditPasswordId, setEditPasswordValue, setNewUserForm, setPriceForm, setPricingMode, setSettingsForm, setSetupLocationSearch, setSetupSection, setStaffUserRole, setTruckForm, settingsForm, setupLocationSearch, setupSection, staffUsers, truckForm } = useApp();
  const [recoveryStatus, setRecoveryStatus] = useState(null);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [retryingTelegram, setRetryingTelegram] = useState(false);
  const [retryTelegramError, setRetryTelegramError] = useState("");
  const canRetryTelegram = Boolean(recoveryStatus?.lastVerified && recoveryStatus.lastVerified.status !== "sent" && recoveryStatus.configured);
  const [truckSearch, setTruckSearch] = useState("");
  const [pricingView, setPricingView] = useState("home");
  const [pricingReview, setPricingReview] = useState(null);
  const loadRecoveryStatus = () => api("/api/recovery/status").then(setRecoveryStatus).catch(() => setRecoveryStatus(null));
  useEffect(() => {
    if (!isOwner) return undefined;
    loadRecoveryStatus();
    const timer = setInterval(loadRecoveryStatus, 60000);
    return () => clearInterval(timer);
  }, [isOwner]);
  async function handleCreateBackup() {
    setCreatingBackup(true);
    try {
      await createManualBackup();
      await loadRecoveryStatus();
    } catch (_) {
      // createManualBackup already shows the server error to the user.
    } finally {
      setCreatingBackup(false);
    }
  }
  async function handleRetryTelegram() {
    setRetryingTelegram(true);
    setRetryTelegramError("");
    try {
      await api("/api/recovery/retry-telegram", { method: "POST" });
      await loadRecoveryStatus();
    } catch (error) {
      setRetryTelegramError(error.message || "Telegram delivery failed.");
      await loadRecoveryStatus();
    } finally {
      setRetryingTelegram(false);
    }
  }
  const setupGroups = [
    { key: "fleet", label: "Truck Management", description: "Manage trucks and driver details", sections: [["trucks", "Trucks", "Add trucks and update driver details."]] },
    { key: "admin", label: "Administration", description: "People and data safety", sections: [["users", "Users & roles", "Manage access and passwords."], ...(isOwner ? [["settings", "System settings", "Company defaults and delete protection."], ["backup", "Backup & recovery", "Create, download, or restore a backup."]] : [])] },
  ];
  const currentSetupGroup = setupGroups.find((group) => group.sections.some(([key]) => key === setupSection)) || setupGroups[0];
  const activeSection = pricingOnly ? "pricing" : setupSection;
  const isSetupHome = !pricingOnly && activeSection === "home";
  const priceFormForMode = pricingMode === "driver" ? driverPriceForm : priceForm;
  const priceGroupsForMode = pricingMode === "driver" ? driverPriceGroups : companyPriceGroups;
  const priceForMode = price => pricingMode === "driver" ? price.truckSalaryUnitPrice : price.companyUnitPrice;
  const bulkRouteOrder = bulkPriceForm.truckType === "With Crane" ? CRANE_LOCATION_ORDER : NO_CRANE_LOCATION_ORDER;
  const bulkRouteLineCount = (bulkPriceForm.locationsText || "").split(/\r?\n/).filter((line) => line.trim()).length;
  const bulkPriceLineCount = (bulkPriceForm.pricesText || "").split(/\r?\n/).filter((line) => line.trim()).length;
  const bulkTextareaRows = Math.max(8, bulkRouteLineCount, bulkPriceLineCount);
  const bulkProvinceGroups = [];
  const seenBulkProvinces = new Map();
  for (const location of bulkRouteOrder) {
    const match = location.match(/\(([^)]+)\)$/);
    const province = match ? match[1] : "Other";
    if (!seenBulkProvinces.has(province)) { seenBulkProvinces.set(province, []); bulkProvinceGroups.push(province); }
    seenBulkProvinces.get(province).push(location);
  }
  const samePriceRouteAndDate = (price, candidate) => fromLocationMatchKey(price.fromLocation) === fromLocationMatchKey(candidate.fromLocation)
    && locationBaseKey(price.toLocation) === locationBaseKey(candidate.toLocation)
    && price.truckType === candidate.truckType
    && priceEffectiveDate(price) === candidate.effectiveDate;
  function buildSinglePriceReview() {
    const form = priceFormForMode;
    const existingById = data.prices.find((price) => price.id === form.id);
    const currentPrice = findEffectivePrice(data, {
      fromLocation: form.fromLocation || data.settings.defaultFromLocation || "",
      toLocation: form.toLocation,
      truckType: form.truckType,
      deliveryDate: form.effectiveDate || today()
    });
    const candidate = {
      id: form.id || "__price-review__",
      fromLocation: form.fromLocation || data.settings.defaultFromLocation || "",
      toLocation: form.toLocation,
      truckType: form.truckType,
      distanceKm: Number(form.distanceKm || 0),
      companyUnitPrice: pricingMode === "driver" ? Number(existingById?.companyUnitPrice ?? currentPrice?.companyUnitPrice ?? 0) : Number(form.companyUnitPrice || 0),
      truckSalaryUnitPrice: pricingMode === "driver" ? Number(form.truckSalaryUnitPrice || 0) : Number(existingById?.truckSalaryUnitPrice ?? currentPrice?.truckSalaryUnitPrice ?? 0),
      effectiveDate: form.effectiveDate || today(),
      active: true
    };
    const previewPrices = [...data.prices];
    const replaceIndex = previewPrices.findIndex((price) => price.id === candidate.id || samePriceRouteAndDate(price, candidate));
    if (replaceIndex >= 0) previewPrices[replaceIndex] = candidate;
    else previewPrices.push(candidate);
    const route = priceRouteKey(candidate);
    const changedDeliveries = data.deliveries.filter((delivery) => {
      if (priceRouteKey(delivery) !== route) return false;
      return applyEffectivePriceToDelivery({ prices: previewPrices }, { ...delivery });
    }).length;
    setPricingReview({ kind: "single", mode: pricingMode, candidate, currentPrice, changedDeliveries });
  }
  function buildBulkPriceReview() {
    const validRows = bulkPriceRows.filter((row) => row.valid);
    const candidates = validRows.map((row, index) => {
      const currentPrice = findEffectivePrice(data, {
        fromLocation: bulkPriceForm.fromLocation || data.settings.defaultFromLocation || "",
        toLocation: row.toLocation,
        truckType: bulkPriceForm.truckType,
        deliveryDate: bulkPriceForm.effectiveDate
      });
      const isDriverOnly = bulkPriceForm.priceType === "driver";
      const isCompanyOnly = bulkPriceForm.priceType === "company";
      return {
        id: `__bulk-review-${index}`,
        fromLocation: bulkPriceForm.fromLocation || data.settings.defaultFromLocation || "",
        toLocation: row.toLocation,
        truckType: bulkPriceForm.truckType,
        distanceKm: Number(row.distanceKm === "" || row.distanceKm == null ? currentPrice?.distanceKm || 0 : row.distanceKm),
        companyUnitPrice: isDriverOnly ? Number(currentPrice?.companyUnitPrice || 0) : Number(row.companyUnitPrice || 0),
        truckSalaryUnitPrice: isCompanyOnly ? Number(currentPrice?.truckSalaryUnitPrice || 0) : Number(row.truckSalaryUnitPrice || 0),
        effectiveDate: bulkPriceForm.effectiveDate,
        active: true
      };
    });
    const previewPrices = [...data.prices];
    for (const candidate of candidates) {
      const replaceIndex = previewPrices.findIndex((price) => samePriceRouteAndDate(price, candidate));
      if (replaceIndex >= 0) previewPrices[replaceIndex] = candidate;
      else previewPrices.push(candidate);
    }
    const routeKeys = new Set(candidates.map(priceRouteKey));
    const changedDeliveries = data.deliveries.filter((delivery) => routeKeys.has(priceRouteKey(delivery)) && applyEffectivePriceToDelivery({ prices: previewPrices }, { ...delivery })).length;
    setPricingReview({ kind: "bulk", mode: bulkPriceForm.priceType, candidates, changedDeliveries });
  }
  async function confirmPricingReview() {
    if (!pricingReview) return;
    const review = pricingReview;
    const saved = review.kind === "bulk"
      ? await applyBulkPriceUpdate({ confirmed: true })
      : review.mode === "driver"
        ? await saveDriverPrice({ preventDefault() {} })
        : await savePrice({ preventDefault() {} });
    if (saved) setPricingReview(null);
  }
  const reviewCandidates = pricingReview?.kind === "bulk" ? pricingReview.candidates : pricingReview?.candidate ? [pricingReview.candidate] : [];
  const reviewFirst = reviewCandidates[0];
  const reviewPrevious = pricingReview?.kind === "single" ? pricingReview.currentPrice : null;
  const reviewType = pricingReview?.mode === "driver" ? "Driver price" : pricingReview?.mode === "company" ? "Company price" : "Company and driver prices";
  const reviewEffectiveDate = reviewFirst?.effectiveDate ? formatDate(reviewFirst.effectiveDate) : "";
  const PageWrapper = pricingOnly ? "div" : "main";
  return (
        <PageWrapper className={`app-content mx-auto grid max-w-[1500px] gap-4 p-4 ${pricingOnly ? "" : "pb-20 lg:pb-4"}`}>
          {isSetupHome && <PageHead title="Setup" meta="Choose an area to manage. Each area opens its own focused workspace." />}

          {isSetupHome && <Panel>
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3 px-1">
              <div><h2 className="text-lg font-black text-slate-900">Choose a setup area</h2><p className="mt-1 text-sm font-semibold text-slate-500">Open a workspace for the tools you need.</p></div>
              <div className="text-xs font-bold text-slate-500">{data.trucks.filter((t) => t.active !== false).length} active trucks <span className="mx-1 text-slate-300">·</span> {staffUsers.length} staff users</div>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {setupGroups.map((group) => (
                <button
                  key={group.key}
                  type="button"
                  onClick={() => setSetupSection(group.sections[0][0])}
                  className="group flex min-h-36 items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-teal-300 hover:shadow-lg hover:shadow-slate-900/5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-100"
                >
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-600 transition group-hover:bg-teal-700 group-hover:text-white">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{group.key === "fleet" ? <><path d="M3 6h12v11H3z"/><path d="M15 10h4l3 3v4h-7z"/><circle cx="7" cy="19" r="2"/><circle cx="18" cy="19" r="2"/></> : <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></>}</svg>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-lg font-black text-slate-900">{group.label}</span>
                    <span className="mt-1 block text-sm font-semibold text-slate-500">{group.description}</span>
                    <span className="mt-3 inline-flex items-center gap-1 text-xs font-black text-teal-700">Open {group.label}<svg className="transition-transform group-hover:translate-x-1" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span>
                  </span>
                </button>
              ))}
            </div>
          </Panel>}

          {isSetupHome && <a
            href="https://kam-jey.vercel.app/"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open Kam Jey loan dashboard in a new tab"
            className="group relative isolate flex min-h-36 items-center gap-4 overflow-hidden rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-white via-indigo-50/80 to-violet-100/80 p-5 text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-lg hover:shadow-indigo-950/10 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-100"
          >
            <span aria-hidden="true" className="absolute -right-8 -top-12 -z-10 h-40 w-40 rounded-full bg-violet-200/50 blur-2xl transition group-hover:bg-violet-300/60" />
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white text-indigo-700 shadow-sm ring-1 ring-indigo-100 transition group-hover:scale-105">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 20h18M5 20V8l7-4 7 4v12M9 20v-6h6v6M8 9h.01M12 9h.01M16 9h.01" />
              </svg>
            </span>
            <span className="min-w-0 flex-1">
              <span className="mb-1 inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-indigo-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />Connected system</span>
              <span className="block text-lg font-black tracking-tight text-slate-900">Kam Jey</span>
              <span className="mt-0.5 block text-sm font-semibold text-slate-600">Loan dashboard</span>
              <span className="mt-3 inline-flex items-center gap-1.5 text-xs font-black text-indigo-700">Open system <svg className="transition-transform group-hover:translate-x-1" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10" /></svg></span>
            </span>
          </a>}

          {isSetupHome && <a
            href="https://drive.google.com/drive/folders/101AqRH-sJL-ziOh0DrCrwNn9rVj-4163?usp=sharing"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open Google Drive in a new tab"
            className="group relative isolate flex min-h-36 items-center gap-4 overflow-hidden rounded-2xl border border-sky-200/80 bg-gradient-to-br from-white via-sky-50/80 to-blue-100/80 p-5 text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-lg hover:shadow-sky-950/10 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-100"
          >
            <span aria-hidden="true" className="absolute -right-8 -top-12 -z-10 h-40 w-40 rounded-full bg-blue-200/50 blur-2xl transition group-hover:bg-blue-300/60" />
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white text-sky-700 shadow-sm ring-1 ring-sky-100 transition group-hover:scale-105">
              <svg width="28" height="28" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#00832d" d="M16.2 32.8 7.1 32.8l9.4-16.3h9.1z" />
                <path fill="#2684fc" d="M16.5 32.8h24.4l-4.6 8H11.9z" />
                <path fill="#ffba00" d="m25.6 16.5 12.3 21.3-4.6 8-12.3-21.3z" />
                <path fill="#0066da" d="m7.1 32.8 4.8 8h9.2l-4.6-8z" />
                <path fill="#00ac47" d="m16.5 16.5 4.6 8 4.5-8-4.6-8z" />
              </svg>
            </span>
            <span className="min-w-0 flex-1">
              <span className="mb-1 inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-sky-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />Document storage</span>
              <span className="block text-lg font-black tracking-tight text-slate-900">Google Drive</span>
              <span className="mt-0.5 block text-sm font-semibold text-slate-600">PDF files and documents</span>
              <span className="mt-3 inline-flex items-center gap-1.5 text-xs font-black text-sky-700">Open Drive <svg className="transition-transform group-hover:translate-x-1" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10" /></svg></span>
            </span>
          </a>}

          {!pricingOnly && !isSetupHome && (
            <Panel className="!p-4 sm:!p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <Button type="button" variant="quiet" className="mb-3 min-h-9 px-2 text-xs" onClick={() => setSetupSection("home")}>
                    <svg className="mr-1.5" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
                    All setup areas
                  </Button>
                  <div className="text-[10px] font-black uppercase tracking-[0.16em] text-teal-700">Setup workspace</div>
                  <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900">{currentSetupGroup.label}</h1>
                  <p className="mt-1 text-sm font-semibold text-slate-500">{currentSetupGroup.description}</p>
                </div>
                {currentSetupGroup.sections.length > 1 && (
                  <div className="flex flex-wrap gap-2 self-end rounded-2xl bg-slate-100 p-1.5" aria-label={`${currentSetupGroup.label} tasks`}>
                    {currentSetupGroup.sections.map(([key, label]) => (
                      <button key={key} type="button" onClick={() => setSetupSection(key)} className={`rounded-xl px-4 py-2.5 text-xs font-black transition ${activeSection === key ? "bg-slate-900 text-white shadow-sm" : "text-slate-600 hover:bg-white hover:text-slate-900"}`}>{label}</button>
                    ))}
                  </div>
                )}
              </div>
            </Panel>
          )}

          {activeSection === "backup" && isOwner && (
            <Panel className="overflow-hidden !p-0">
              <div className="relative overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 px-5 py-4 text-white sm:px-6 sm:py-5">
                <div className="pointer-events-none absolute -right-10 -top-16 h-36 w-36 rounded-full border border-white/10" />
                <div className="pointer-events-none absolute -right-2 -top-10 h-24 w-24 rounded-full border border-teal-300/15" />
                <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/10 text-teal-200">
                      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 4.5 6v5.5c0 4.7 3.2 7.8 7.5 9.5 4.3-1.7 7.5-4.8 7.5-9.5V6L12 3Z"/><path d="m9 12 2 2 4-4"/></svg>
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-xl font-black tracking-tight sm:text-2xl">Backup &amp; Recovery</h2>
                    </div>
                  </div>
                  <span className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-black uppercase tracking-wider ${
                    recoveryStatus?.protection === "protected"
                      ? "border-emerald-300/25 bg-emerald-300/10 text-emerald-200"
                      : recoveryStatus?.protection === "local_only"
                        ? "border-amber-300/25 bg-amber-300/10 text-amber-200"
                        : "border-rose-300/25 bg-rose-300/10 text-rose-200"
                  }`}>
                    <span className={`h-2 w-2 rounded-full ${recoveryStatus?.protection === "protected" ? "bg-emerald-300" : recoveryStatus?.protection === "local_only" ? "bg-amber-300" : "bg-rose-300"}`} />
                    {recoveryStatus?.protection === "protected" ? "Protected" : recoveryStatus?.protection === "local_only" ? "Local copy only" : "Not protected yet"}
                  </span>
                </div>
                <div className="relative mt-3 flex items-center gap-2 border-t border-white/10 pt-3 text-[11px] font-semibold leading-4 text-slate-300 sm:text-xs">
                  <svg className="shrink-0 text-teal-300" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>
                  Automatic backups run one hour after the latest data change. When Telegram is configured, verified recovery ZIPs are sent there automatically.
                </div>
              </div>

              <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-6 xl:grid-cols-4">
                {[
                  { label: "Latest backup", value: recoveryStatus?.details?.createdAt ? formatCambodiaDateTime(recoveryStatus.details.createdAt) : "No backup yet", icon: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></> },
                  { label: "Archive size", value: recoveryStatus?.lastVerified?.fileSize ? `${(recoveryStatus.lastVerified.fileSize / 1024 / 1024).toFixed(2)} MB` : "—", icon: <><path d="M4 7h16v13H4z"/><path d="M8 7V4h8v3M9 11h6M9 15h6"/></> },
                  { label: "Included data", value: recoveryStatus?.details ? `${recoveryStatus.details.counts.statements} statements · ${recoveryStatus.details.counts.deliveries} deliveries` : "Waiting for backup details", icon: <><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7"/></> },
                  { label: "Telegram", value: recoveryStatus?.lastSent?.sentAt ? `${formatCambodiaDateTime(recoveryStatus.lastSent.sentAt)} Cambodia` : recoveryStatus?.configured ? "Waiting for first send" : "Not configured", icon: <><path d="m21 3-7.5 18-3.8-7.7L2 9.5 21 3Z"/><path d="m9.7 13.3 4.8-4.8"/></> }
                ].map((item) => (
                  <div key={item.label} className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 transition hover:border-teal-200 hover:bg-teal-50/40">
                    <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">
                      <svg className="shrink-0 text-teal-700" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{item.icon}</svg>
                      {item.label}
                    </div>
                    <div className="mt-2 break-words text-sm font-black leading-5 text-slate-900">{item.value}</div>
                  </div>
                ))}
              </div>

              {recoveryStatus?.lastVerified && (
                <div className="mx-4 rounded-2xl border border-slate-200 bg-white p-4 sm:mx-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/></svg></span>
                      <div className="min-w-0">
                        <div className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">Latest recovery file</div>
                        <div className="mt-1 break-all text-xs font-bold leading-5 text-slate-800">{recoveryStatus.lastVerified.fileName}</div>
                      </div>
                    </div>
                    <span className="rounded-full bg-slate-100 px-3 py-1.5 text-[10px] font-black uppercase tracking-wide text-slate-600">{recoveryReasonLabel(recoveryStatus.details?.reason)}</span>
                  </div>
                </div>
              )}

              {recoveryStatus?.failed && (
                <div className="mx-4 mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold leading-6 text-amber-900 sm:mx-6">
                  <div className="font-black">{recoveryStatus.failed.status === "delivery_failed" ? "Telegram delivery needs attention" : "Backup creation failed"}</div>
                  <div className="mt-1">{recoveryStatus.failed.status === "delivery_failed" ? "The verified ZIP is saved locally, but Telegram delivery did not complete." : "The system could not create a verified recovery ZIP."} {recoveryStatus.failed.nextAttemptAt ? `Automatic retry: ${formatCambodiaDateTime(recoveryStatus.failed.nextAttemptAt)} Cambodia. ` : "An automatic retry is scheduled. "}{recoveryStatus.failed.error}</div>
                </div>
              )}
              {retryTelegramError && <div role="alert" className="mx-4 mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-bold text-rose-800 sm:mx-6">Retry failed: {retryTelegramError}</div>}

              <div className="mt-5 border-t border-slate-100 bg-slate-50/70 p-4 sm:px-6 sm:py-5">
                <div>
                  <h3 className="text-sm font-black text-slate-900">Backup actions</h3>
                  <p className="mt-1 text-xs font-medium leading-5 text-slate-500">Create a fresh archive, save the latest one, or restore from a ZIP.</p>
                </div>
                <div className={`mt-4 grid w-full gap-3 sm:grid-cols-2 xl:grid-cols-3 ${canRetryTelegram ? "2xl:grid-cols-4" : ""}`}>
                    <Button type="button" className="min-h-[68px] w-full justify-start gap-3 rounded-2xl px-4 text-left shadow-md shadow-teal-900/10 transition hover:-translate-y-0.5 hover:shadow-lg" disabled={creatingBackup} onClick={handleCreateBackup}>
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white">
                        {creatingBackup
                          ? <svg className="animate-spin" width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" opacity=".3"/><path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/></svg>
                          : <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4"/><path d="M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-black">{creatingBackup ? "Creating backup…" : "Create Backup Now"}</span>
                        <span className="mt-1 block text-[10px] font-semibold leading-4 text-teal-50/85">{creatingBackup ? "Verifying the archive" : "Capture the current system data"}</span>
                      </span>
                    </Button>
                    {canRetryTelegram && (
                      <Button type="button" variant="secondary" className="min-h-[68px] w-full justify-start gap-3 rounded-2xl px-4 text-left transition hover:-translate-y-0.5" disabled={retryingTelegram} onClick={handleRetryTelegram}>
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 7v5h-5"/><path d="M4.9 9a8 8 0 0 1 13.4-2L20 12M4 12v5h5"/><path d="M19.1 15a8 8 0 0 1-13.4 2L4 12"/></svg></span>
                        <span><span className="block text-sm font-black">{retryingTelegram ? "Sending…" : "Retry Telegram"}</span><span className="mt-1 block text-[10px] font-semibold leading-4 text-slate-500">Send the saved ZIP again</span></span>
                      </Button>
                    )}
                    <Button type="button" variant="secondary" className="min-h-[68px] w-full justify-start gap-3 rounded-2xl px-4 text-left transition hover:-translate-y-0.5" disabled={!recoveryStatus?.lastVerified} onClick={downloadBackup}>
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4"/><path d="M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg></span>
                      <span><span className="block text-sm font-black">Download Latest ZIP</span><span className="mt-1 block text-[10px] font-semibold leading-4 text-slate-500">Save the newest backup file</span></span>
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      className="min-h-[68px] w-full justify-start gap-3 rounded-2xl px-4 text-left transition hover:-translate-y-0.5"
                      onClick={restoreBackup}
                      aria-label="Upload a recovery ZIP to restore the system"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5"/><path d="M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5"/></svg></span>
                      <span>
                        <span className="block text-sm font-black">Upload recovery ZIP</span>
                        <span className="mt-1 block text-[10px] font-semibold leading-4 text-rose-700/75">Select a file to restore</span>
                      </span>
                    </Button>
                </div>
                <p className="mt-4 flex items-start gap-2 border-t border-slate-200/70 pt-3 text-xs font-medium leading-5 text-slate-500">
                  <svg className="mt-0.5 shrink-0 text-amber-600" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v5M12 17h.01"/></svg>
                  Restoring replaces the current system data with the selected backup. Create a fresh backup first if you may need to return to today’s data.
                </p>
              </div>
            </Panel>
          )}

          {activeSection === "trucks" && (
            <Panel>
              <h2 className="mb-3 text-lg font-bold">Truck Management</h2>
              <form className="grid gap-3 md:grid-cols-2 xl:grid-cols-5" onSubmit={saveTruck}>
                <Input placeholder="Truck No" required value={truckForm.truckNo} onChange={(e) => setTruckForm({ ...truckForm, truckNo: e.target.value.toUpperCase() })} />
                <Select value={truckForm.truckType} onChange={(e) => setTruckForm({ ...truckForm, truckType: e.target.value })}>
                  <option value="With Crane">Crane</option>
                  <option value="Without Crane">No Crane</option>
                </Select>
                <Input placeholder="Driver Name" value={truckForm.driverName} onChange={(e) => setTruckForm({ ...truckForm, driverName: e.target.value })} />
                <Input placeholder="Phone" value={truckForm.phone} onChange={(e) => setTruckForm({ ...truckForm, phone: e.target.value })} />
                <div className="flex gap-2">
                  <Button type="submit">{isEditingTruck ? "Save Truck" : "Add Truck"}</Button>
                  {isEditingTruck && (
                    <Button type="button" variant="secondary" onClick={() => setTruckForm({ truckNo: "", truckType: "With Crane", driverName: "", phone: "" })}>Cancel</Button>
                  )}
                </div>
              </form>
              <div className="mt-6 flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-900">Truck directory</h3>
                  <p className="mt-0.5 text-xs font-semibold text-slate-500">{data.trucks.length} trucks · search by truck number, driver, or phone</p>
                </div>
                <div className="relative w-full sm:max-w-sm">
                  <svg className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
                  <Input aria-label="Search trucks" placeholder="Search trucks…" value={truckSearch} onChange={(event) => setTruckSearch(event.target.value)} className="pl-10" />
                </div>
              </div>
              <div className="mt-4 grid gap-5">
                {["With Crane", "Without Crane"].map((truckType) => {
                  const isCrane = truckType === "With Crane";
                  const allTypeTrucks = data.trucks.filter((truck) => truck.truckType === truckType);
                  const query = truckSearch.trim().toLocaleLowerCase();
                  const trucks = allTypeTrucks.filter((truck) => !query || [truck.truckNo, truck.driverName, truck.phone].some((value) => String(value || "").toLocaleLowerCase().includes(query)));
                  return (
                    <div key={truckType}>
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <span className={`h-2.5 w-2.5 rounded-full ${isCrane ? "bg-teal-500" : "bg-sky-500"}`} />
                          <h3 className="text-xs font-black uppercase tracking-widest text-slate-500">{truckTypeLabel(truckType)}</h3>
                        </div>
                        <span className="text-xs font-bold text-slate-400">{query ? `${trucks.length} of ${allTypeTrucks.length}` : `${trucks.length}`} trucks</span>
                      </div>
                      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100">
                        {trucks.map((truck) => {
                          const isActive = truck.active !== false;
                          return (
                            <div key={truck.truckNo} className={`grid gap-3 px-4 py-3 sm:grid-cols-[minmax(150px,0.8fr)_minmax(160px,1fr)_minmax(130px,0.8fr)_auto] sm:items-center ${isActive ? "" : "bg-slate-50/70"}`}>
                              <div className="flex min-w-0 items-center gap-2.5">
                                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${isCrane ? "bg-teal-50 text-teal-700" : "bg-sky-50 text-sky-700"}`}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h12v11H3z"/><path d="M15 10h4l3 3v4h-7z"/><circle cx="7" cy="19" r="2"/><circle cx="18" cy="19" r="2"/></svg></span>
                                <div className="min-w-0"><div className={`truncate text-sm font-black ${isActive ? "text-slate-900" : "text-slate-500"}`}>{truck.truckNo}</div><div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{isActive ? truckTypeLabel(truckType) : "Inactive"}</div></div>
                              </div>
                              <div className={`truncate text-sm font-bold ${truck.driverName ? "text-slate-700" : "text-slate-400"}`}>{truck.driverName || "No driver assigned"}</div>
                              <div className="text-xs font-semibold text-slate-500">{truck.phone || "No phone"}</div>
                              <div className="flex gap-2 sm:justify-end">
                                <Button type="button" variant="secondary" className="min-h-9 px-3 py-1.5 text-xs" onClick={() => setTruckForm(truck)}>Edit</Button>
                                <Button type="button" variant="danger" className="min-h-9 px-3 py-1.5 text-xs" onClick={() => deleteTruck(truck)}>Delete</Button>
                              </div>
                            </div>
                          );
                        })}
                        {trucks.length === 0 && (
                          <div className="p-5 text-center text-sm font-bold text-slate-400">
                            {query ? "No matching trucks in this group." : `No ${truckTypeLabel(truckType).toLowerCase()} trucks yet.`}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Panel>
          )}

          {activeSection === "pricing" && pricingView === "home" && (
            <Panel>
              <div className="mb-5"><h2 className="text-xl font-black text-slate-950">Choose a price task</h2><p className="mt-1 text-sm text-slate-600">Select one area. The next screen will focus only on that task.</p></div>
              <div className="grid gap-4 md:grid-cols-3">
                {[
                  { key: "company", title: "Company Prices", detail: "Add, edit, delete, and review company prices by route.", color: "teal" },
                  { key: "driver", title: "Driver Prices", detail: "Add, edit, delete, and review driver prices by route.", color: "sky" },
                  { key: "bulk", title: "Bulk Update", detail: "Update prices for several routes in one operation.", color: "amber" },
                ].map((card) => <button key={card.key} type="button" onClick={() => { if (card.key === "bulk") setPricingView("bulk"); else { setPricingMode(card.key); setPricingView(card.key); } }} className={`group min-h-44 rounded-2xl border p-5 text-left transition hover:-translate-y-0.5 hover:shadow-md ${card.color === "teal" ? "border-teal-200 bg-teal-50/60 hover:border-teal-500" : card.color === "sky" ? "border-sky-200 bg-sky-50/60 hover:border-sky-500" : "border-amber-200 bg-amber-50/60 hover:border-amber-500"}`}>
                  <span className={`mb-4 flex h-11 w-11 items-center justify-center rounded-xl text-xl font-black ${card.color === "teal" ? "bg-teal-700 text-white" : card.color === "sky" ? "bg-sky-700 text-white" : "bg-amber-500 text-white"}`}>{card.key === "bulk" ? "↗" : "$"}</span>
                  <span className="block text-lg font-black text-slate-950">{card.title}</span><span className="mt-1 block text-sm leading-5 text-slate-600">{card.detail}</span><span className="mt-4 block text-sm font-black text-slate-700 group-hover:text-teal-800">Open →</span>
                </button>)}
              </div>
            </Panel>
          )}

          {activeSection === "pricing" && (pricingView === "company" || pricingView === "driver") && (
            <Panel>
              <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                <div><h2 className="text-xl font-black">{pricingView === "company" ? "Company Prices" : "Driver Prices"}</h2><p className="mt-1 text-sm text-slate-500">Manage this price type only. Review delivery impact before saving.</p></div>
                <Button type="button" variant="secondary" onClick={() => setPricingView("home")}>← Back to price tasks</Button>
              </div>
              <div className="mb-5 flex flex-wrap items-center justify-end gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex flex-wrap gap-2 text-xs font-black"><span className="rounded-full bg-teal-100 px-3 py-1.5 text-teal-900">Crane {priceGroupsForMode.filter((group) => group.activePrice && group.truckType === "With Crane").length}</span><span className="rounded-full bg-sky-100 px-3 py-1.5 text-sky-900">No Crane {priceGroupsForMode.filter((group) => group.activePrice && group.truckType === "Without Crane").length}</span><span className="rounded-full bg-white px-3 py-1.5 text-slate-700">{priceGroupsForMode.length} routes</span></div>
              </div>

              <section className="mb-5 rounded-2xl border border-teal-200 bg-teal-50/50 p-4">
                <div className="mb-3"><h3 className="font-black text-slate-900">{priceFormForMode.id ? "Edit route price" : "Add a route price"}</h3><p className="mt-1 text-xs text-slate-600">After you confirm, the system applies this dated price and recalculates matching saved deliveries from its effective date.</p></div>
                <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); buildSinglePriceReview(); }}>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <Field label="From location"><Input required value={priceFormForMode.fromLocation} onChange={(event) => pricingMode === "driver" ? setDriverPriceForm({ ...driverPriceForm, fromLocation: event.target.value }) : setPriceForm({ ...priceForm, fromLocation: event.target.value })} placeholder={data.settings.defaultFromLocation || "Warehouse"} /></Field>
                    <Field label="To location"><Input required list="pricing-route-options" value={priceFormForMode.toLocation} onChange={(event) => pricingMode === "driver" ? setDriverPriceForm({ ...driverPriceForm, toLocation: event.target.value }) : setPriceForm({ ...priceForm, toLocation: event.target.value })} placeholder="Choose or type a route" /><datalist id="pricing-route-options">{locations.map((location) => <option key={location} value={location} />)}</datalist></Field>
                    <Field label="Truck type"><Select value={priceFormForMode.truckType} onChange={(event) => pricingMode === "driver" ? setDriverPriceForm({ ...driverPriceForm, truckType: event.target.value }) : setPriceForm({ ...priceForm, truckType: event.target.value })}><option value="With Crane">Crane</option><option value="Without Crane">No Crane</option></Select></Field>
                    <Field label="Effective date"><Input type="date" required value={priceFormForMode.effectiveDate || today()} onChange={(event) => pricingMode === "driver" ? setDriverPriceForm({ ...driverPriceForm, effectiveDate: event.target.value }) : setPriceForm({ ...priceForm, effectiveDate: event.target.value })} /></Field>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                    <Field label="Distance (KM)"><Input type="number" min="0" step="0.1" value={priceFormForMode.distanceKm} onChange={(event) => pricingMode === "driver" ? setDriverPriceForm({ ...driverPriceForm, distanceKm: event.target.value }) : setPriceForm({ ...priceForm, distanceKm: event.target.value })} placeholder="e.g. 25.5" /></Field>
                    <Field label={`${pricingMode === "driver" ? "Driver" : "Company"} price ($)`}><Input type="number" min="0" step="0.001" required value={pricingMode === "driver" ? driverPriceForm.truckSalaryUnitPrice : priceForm.companyUnitPrice} onChange={(event) => pricingMode === "driver" ? setDriverPriceForm({ ...driverPriceForm, truckSalaryUnitPrice: event.target.value }) : setPriceForm({ ...priceForm, companyUnitPrice: event.target.value })} placeholder="e.g. 7.500" /></Field>
                    <div className="flex gap-2">{priceFormForMode.id && <Button type="button" variant="secondary" onClick={() => pricingMode === "driver" ? setDriverPriceForm({ id: "", fromLocation: data.settings.defaultFromLocation || "", toLocation: "", truckType: "With Crane", distanceKm: "", truckSalaryUnitPrice: "", effectiveDate: today() }) : setPriceForm({ id: "", fromLocation: data.settings.defaultFromLocation || "", toLocation: "", truckType: "With Crane", distanceKm: "", companyUnitPrice: "", truckSalaryUnitPrice: "", effectiveDate: today() })}>Cancel edit</Button>}<Button type="submit">Review before saving</Button></div>
                  </div>
                </form>
              </section>

              <div className="mb-4 grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm sm:grid-cols-2">
                <p className="text-slate-700"><span className="font-black">Save a price:</span> the review shows how many saved deliveries would be recalculated.</p>
                <p className="text-slate-700"><span className="font-black">Delete a price:</span> removes or deactivates it in the price list; saved delivery prices and amounts stay unchanged.</p>
              </div>

              <div className="mb-4 max-w-xl"><Field label="Find a route"><Input type="search" value={setupLocationSearch} onChange={(event) => setSetupLocationSearch(event.target.value)} placeholder="Search destination" /></Field></div>
              <div className="grid max-h-[680px] gap-3 overflow-auto pr-1">
                {priceGroupsForMode.map((group) => <section key={group.key} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 px-4 py-3"><div><h3 className="font-black text-slate-900">{group.fromLocation} → {group.toLocation}</h3><p className="mt-0.5 text-xs font-semibold text-slate-500">{truckTypeLabel(group.truckType)} · {group.versions.length} dated price{group.versions.length === 1 ? "" : "s"}</p></div><div className="text-right"><div className="text-[10px] font-black uppercase tracking-wide text-slate-500">{group.activePrice ? "Current price" : group.upcomingPrice ? "Upcoming price" : "Price status"}</div><div className="text-lg font-black text-teal-900">{group.activePrice ? `$ ${unitMoney(priceForMode(group.activePrice))}` : group.upcomingPrice ? `$ ${unitMoney(priceForMode(group.upcomingPrice))}` : "No active price"}</div><div className="text-xs text-slate-500">{group.activePrice ? `Effective ${formatDate(priceEffectiveDate(group.activePrice))}` : group.upcomingPrice ? `Starts ${formatDate(priceEffectiveDate(group.upcomingPrice))}` : "Add a price above"}</div></div></div>
                  <div className="divide-y divide-slate-100">{group.versions.map((price) => <div key={price.id} className={`grid gap-3 p-3 md:grid-cols-[minmax(220px,260px)_1fr_auto] md:items-center ${price.id === group.activePrice?.id ? "bg-teal-50/50" : "bg-white"}`}>
                    <div className="flex flex-wrap items-center gap-2 font-bold text-slate-800"><span>{formatDate(priceEffectiveDate(price))}</span>{price.id === group.activePrice?.id && <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-black text-teal-800">Current</span>}{price.id === group.upcomingPrice?.id && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-black text-sky-800">Upcoming</span>}{price.active === false && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-500">Inactive</span>}</div>
                    <div className="text-sm text-slate-600">{Number(price.distanceKm || 0).toFixed(1)} KM · {pricingMode === "driver" ? "Driver" : "Company"} $ {unitMoney(priceForMode(price))}</div>
                    <div className="flex gap-2"><Button type="button" variant="secondary" onClick={() => { if (pricingMode === "driver") setDriverPriceForm({ id: price.id, fromLocation: price.fromLocation, toLocation: price.toLocation, truckType: price.truckType, distanceKm: price.distanceKm, truckSalaryUnitPrice: price.truckSalaryUnitPrice, effectiveDate: priceEffectiveDate(price) }); else setPriceForm({ ...price, effectiveDate: priceEffectiveDate(price) }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</Button><Button type="button" variant="danger" onClick={() => deletePrice(price)}>Delete</Button></div>
                  </div>)}</div>
                </section>)}
                {!priceGroupsForMode.length && <p className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">No matching routes yet. Add a price above to start the history.</p>}
              </div>
            </Panel>
          )}

          {activeSection === "pricing" && pricingView === "bulk" && (
            <Panel>
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-black">Bulk Update</h2><p className="mt-1 text-sm text-slate-500">Choose one price type, select routes, and enter each price beside its route.</p></div><Button type="button" variant="secondary" onClick={() => setPricingView("home")}>← Back to price tasks</Button></div>

              <section className="mb-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="mb-3 flex items-center gap-2"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-black text-white">1</span><h3 className="font-black text-slate-900">Choose what to update</h3></div>
                <div className="mb-4 grid gap-3 sm:grid-cols-2">
                  {[["company", "Company Price", "Update the amount paid to the company."], ["driver", "Driver Price", "Update the amount paid to the driver."]].map(([value, label, help]) => <button key={value} type="button" aria-pressed={bulkPriceForm.priceType === value} onClick={() => setBulkPriceForm((form) => ({ ...form, priceType: value, pricesText: "" }))} className={`rounded-xl border p-4 text-left transition ${bulkPriceForm.priceType === value ? "border-teal-600 bg-teal-50 ring-2 ring-teal-100" : "border-slate-200 bg-white hover:border-slate-400"}`}><span className="block font-black text-slate-900">{label}</span><span className="mt-1 block text-sm text-slate-500">{help}</span></button>)}
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <Field label="Truck type"><Select value={bulkPriceForm.truckType} onChange={(event) => { setBulkPriceForm((form) => ({ ...form, truckType: event.target.value, locationsText: "", pricesText: "", rowsText: "" })); setBulkLocationSearch(""); }}><option value="With Crane">Crane</option><option value="Without Crane">No Crane</option></Select></Field>
                  <Field label="Effective date from"><Input type="date" required value={bulkPriceForm.effectiveDate} onChange={(event) => setBulkPriceForm((form) => ({ ...form, effectiveDate: event.target.value }))} /></Field>
                  <Field label="From location"><Input placeholder={data.settings.defaultFromLocation || "Warehouse-09"} value={bulkPriceForm.fromLocation} onChange={(event) => setBulkPriceForm((form) => ({ ...form, fromLocation: event.target.value, locationsText: "", pricesText: "" }))} /></Field>
                  <div className="self-end text-sm font-semibold text-slate-600">{bulkPriceForm.priceType === "driver" ? "Driver" : "Company"} prices · {truckTypeLabel(bulkPriceForm.truckType)}</div>
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200 p-4">
                <div className="mb-3 flex items-center gap-2"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-black text-white">2</span><h3 className="font-black text-slate-900">Enter prices in the same order</h3><span className="ml-auto text-xs font-bold text-slate-500">{bulkPriceRows.filter((row) => row.valid).length} ready / {bulkPriceRows.length} routes</span></div>
                <p className="mb-3 text-sm text-slate-600">Choose a province or All to fill the route list, then enter prices in the matching order.</p>
                <div className="mb-3 flex flex-wrap gap-2">{bulkProvinceGroups.map((province) => { const provinceLocations = seenBulkProvinces.get(province); return <button key={province} type="button" onClick={() => setBulkPriceForm((form) => ({ ...form, locationsText: provinceLocations.join("\n"), pricesText: "", rowsText: "" }))} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 transition hover:border-teal-500 hover:bg-teal-50">{province} <span className="text-xs text-slate-400">({provinceLocations.length})</span></button>; })}<button type="button" onClick={() => setBulkPriceForm((form) => ({ ...form, locationsText: bulkRouteOrder.join("\n"), pricesText: "", rowsText: "" }))} className="rounded-lg border border-teal-700 bg-teal-700 px-3 py-2 text-sm font-bold text-white hover:bg-teal-800">All ({bulkRouteOrder.length})</button></div>
                <div className="grid gap-3 lg:grid-cols-2">
                  <Field label="Routes"><textarea rows={bulkTextareaRows} className="min-h-48 w-full resize-y rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold leading-6 text-slate-900 shadow-sm outline-none transition focus:border-teal-600 focus:ring-4 focus:ring-teal-100" placeholder={"KH.Dangkao (PP)\nKH.Mean Chey (PP)\nD.Ang Snuol (Kandal)"} value={bulkPriceForm.locationsText} onChange={(event) => setBulkPriceForm((form) => ({ ...form, locationsText: event.target.value, pricesText: "", rowsText: "" }))} /></Field>
                  <Field label={bulkPriceForm.priceType === "driver" ? "Driver prices (one per line)" : "Company prices (one per line)"}><textarea rows={bulkTextareaRows} className="min-h-48 w-full resize-y rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold leading-6 text-slate-900 shadow-sm outline-none transition focus:border-teal-600 focus:ring-4 focus:ring-teal-100" placeholder={"7.51\n7.89\n9.12"} value={bulkPriceForm.pricesText} onChange={(event) => setBulkPriceForm((form) => ({ ...form, pricesText: event.target.value }))} /></Field>
                </div>
                {(() => { const locationsCount = (bulkPriceForm.locationsText || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean).length; const pricesCount = bulkPriceForm.pricesText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).length; if (!locationsCount && !pricesCount) return null; return <p className={`mt-3 rounded-lg px-3 py-2 text-sm font-bold ${locationsCount === pricesCount ? "bg-teal-50 text-teal-800" : "bg-rose-50 text-rose-700"}`}>{locationsCount} routes · {pricesCount} prices {locationsCount === pricesCount ? "— counts match" : "— counts must match"}</p>; })()}
                <div className="mt-4 overflow-auto rounded-xl border border-slate-200"><table className="w-full min-w-[700px] border-collapse bg-white text-sm"><thead className="bg-slate-900 text-white"><tr><th className="px-3 py-3 text-left">Entered route</th><th className="px-3 py-3 text-left">Matched route</th><th className="px-3 py-3 text-right">Current price</th><th className="px-3 py-3 text-right">New price</th><th className="px-3 py-3 text-left">Check</th></tr></thead><tbody>{bulkPriceRows.map((row) => <tr key={row.line} className="border-t border-slate-100 odd:bg-white even:bg-slate-50"><td className="px-3 py-2.5 font-semibold">{row.rawLocation}</td><td className="px-3 py-2.5 font-bold text-teal-800">{row.toLocation || "No match"}</td><td className="px-3 py-2.5 text-right">{row.hasCurrentPrice ? `$ ${unitMoney(row.oldPrice)}` : "No price"}</td><td className="px-3 py-2.5 text-right font-black">{row.newPrice === "" ? "Missing" : `$ ${unitMoney(row.newPrice)}`}</td><td className="px-3 py-2.5"><span className={`rounded-full px-2 py-1 text-xs font-black ${row.valid ? "bg-teal-100 text-teal-800" : "bg-rose-100 text-rose-700"}`}>{row.statusText}</span></td></tr>)}{!bulkPriceRows.length && <tr><td colSpan="5" className="px-3 py-6 text-center text-sm text-slate-500">Choose a province or enter route names to begin.</td></tr>}</tbody></table></div>
                <div className="mt-4 flex flex-wrap items-center gap-2"><Button type="button" onClick={buildBulkPriceReview} disabled={bulkPriceRows.length < 1 || bulkPriceRows.some((row) => !row.valid)}>Review price update</Button><Button type="button" variant="secondary" onClick={() => setBulkPriceForm((form) => ({ ...form, locationsText: "", pricesText: "", rowsText: "" }))}>Clear</Button></div>
              </section>
            </Panel>
          )}

          {pricingReview && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPricingReview(null); }}>
              <section role="dialog" aria-modal="true" aria-labelledby="pricing-review-title" className="max-h-[90vh] w-full max-w-2xl overflow-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-7">
                <div className="flex items-start justify-between gap-4">
                  <div><p className="text-xs font-black uppercase tracking-[0.15em] text-teal-700">Final review</p><h2 id="pricing-review-title" className="mt-1 text-2xl font-black text-slate-950">Confirm price change</h2><p className="mt-1 text-sm text-slate-600">Check the price and delivery impact before saving.</p></div>
                  <button type="button" aria-label="Close review" onClick={() => setPricingReview(null)} className="rounded-lg px-3 py-1 text-2xl leading-none text-slate-500 hover:bg-slate-100">×</button>
                </div>
                <dl className="mt-5 grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                  <div><dt className="text-xs font-bold uppercase text-slate-500">Change</dt><dd className="mt-1 font-black text-slate-900">{reviewType}</dd></div>
                  <div><dt className="text-xs font-bold uppercase text-slate-500">Effective</dt><dd className="mt-1 font-black text-slate-900">{reviewEffectiveDate}</dd></div>
                  {pricingReview.kind === "single" ? <>
                    <div><dt className="text-xs font-bold uppercase text-slate-500">Route</dt><dd className="mt-1 font-black text-slate-900">{reviewFirst.fromLocation} → {reviewFirst.toLocation}</dd></div>
                    <div><dt className="text-xs font-bold uppercase text-slate-500">Truck type</dt><dd className="mt-1 font-black text-slate-900">{truckTypeLabel(reviewFirst.truckType)}</dd></div>
                    <div><dt className="text-xs font-bold uppercase text-slate-500">Current {pricingReview.mode} price</dt><dd className="mt-1 font-black text-slate-700">{reviewPrevious ? `$ ${unitMoney(priceForMode(reviewPrevious))}` : "No current price"}</dd></div>
                    <div><dt className="text-xs font-bold uppercase text-slate-500">New {pricingReview.mode} price</dt><dd className="mt-1 font-black text-teal-800">$ {unitMoney(priceForMode(reviewFirst))}</dd></div>
                  </> : <>
                    <div><dt className="text-xs font-bold uppercase text-slate-500">Routes</dt><dd className="mt-1 font-black text-slate-900">{pricingReview.candidates.length} · {truckTypeLabel(reviewFirst?.truckType)}</dd></div>
                    <div><dt className="text-xs font-bold uppercase text-slate-500">Update type</dt><dd className="mt-1 font-black text-slate-900">Bulk update</dd></div>
                    <div className="sm:col-span-2 max-h-28 overflow-auto"><dt className="text-xs font-bold uppercase text-slate-500">Routes included</dt><dd className="mt-1 text-sm font-semibold text-slate-700">{pricingReview.candidates.map((candidate) => candidate.toLocation).join(" · ")}</dd></div>
                  </>}
                </dl>
                <div className={`mt-4 rounded-2xl border p-4 ${pricingReview.changedDeliveries ? "border-amber-200 bg-amber-50" : "border-teal-200 bg-teal-50"}`}>
                  <div className="text-xs font-black uppercase tracking-wide text-slate-600">Existing delivery rows that will change</div>
                  <div className="mt-1 text-3xl font-black text-slate-950">{pricingReview.changedDeliveries}</div>
                  <p className="mt-1 text-sm text-slate-700">{pricingReview.changedDeliveries ? `After you confirm, the system recalculates these matching deliveries using prices effective from ${reviewEffectiveDate}, including their saved totals.` : "No saved delivery rows will change for this update. Deleting a price also leaves saved delivery amounts unchanged."}</p>
                </div>
                <div className="sticky bottom-0 mt-5 flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-white pt-4"><Button type="button" variant="secondary" onClick={() => setPricingReview(null)}>Cancel</Button><Button type="button" onClick={confirmPricingReview}>{pricingReview.kind === "bulk" ? "Confirm and save update" : "Confirm and save price"}</Button></div>
              </section>
            </div>
          )}

          {activeSection === "active-prices" && (
            <Panel>
              <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <h2 className="text-lg font-bold">Active Company Prices</h2>
                  <p className="mt-1 text-sm font-bold text-slate-500">
                    Latest active company price per location as of {formatDate(today())}.
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-black text-slate-700">
                  Crane {activeCompanyPriceCounts.withCrane} | No Crane {activeCompanyPriceCounts.withoutCrane} | Total {activeCompanyPriceCounts.total}
                </span>
              </div>
              <div className="mb-4 max-w-2xl">
                <Field label="Search To Location">
                  <Input
                    placeholder="Type location name"
                    value={setupLocationSearch}
                    onChange={(event) => setSetupLocationSearch(event.target.value)}
                  />
                </Field>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                <KpiCard label="Crane Locations" value={activeCompanyPriceCounts.withCrane} tone="teal" />
                <KpiCard label="No Crane Locations" value={activeCompanyPriceCounts.withoutCrane} tone="sky" />
                <KpiCard label="Total Active Locations" value={activeCompanyPriceCounts.total} />
              </div>

              <div className="mt-4 grid gap-4 xl:grid-cols-2">
                {["With Crane", "Without Crane"].map((truckType) => {
                  const rows = activeCompanyPriceRows.filter((price) => price.truckType === truckType);
                  return (
                    <div key={truckType} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                      <div className={`flex items-center justify-between px-4 py-3 ${truckType === "With Crane" ? "bg-teal-50" : "bg-sky-50"}`}>
                        <h3 className="text-sm font-black uppercase tracking-wide text-slate-700">{truckTypeLabel(truckType)}</h3>
                        <span className="rounded-full bg-white px-2 py-0.5 text-xs font-black text-slate-600">{rows.length} locations</span>
                      </div>
                      <div className="max-h-[620px] overflow-auto">
                        <table className="w-full min-w-[620px] border-collapse text-sm">
                          <thead className="sticky top-0 bg-slate-900 text-white">
                            <tr>
                              <th className="w-14 px-3 py-3 text-center font-black">No</th>
                              <th className="px-3 py-3 text-left font-black">To Location</th>
                              <th className="w-24 px-3 py-3 text-right font-black">KM</th>
                              <th className="w-32 px-3 py-3 text-right font-black">Company Price</th>
                              <th className="w-32 px-3 py-3 text-center font-black">Effective</th>
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((price, index) => (
                              <tr key={price.id} className="border-b border-slate-100 odd:bg-white even:bg-slate-50">
                                <td className="px-3 py-3 text-center font-bold">{index + 1}</td>
                                <td className="px-3 py-3 font-black">{price.toLocation}</td>
                                <td className="px-3 py-3 text-right tabular-nums">{price.distanceKm || ""}</td>
                                <td className="px-3 py-3 text-right font-black tabular-nums">$ {unitMoney(price.companyUnitPrice)}</td>
                                <td className="px-3 py-3 text-center text-xs font-bold text-slate-500">{formatDate(priceEffectiveDate(price))}</td>
                              </tr>
                            ))}
                            {rows.length === 0 && (
                              <tr>
                                <td className="px-3 py-6 text-center text-sm font-bold text-slate-500" colSpan="5">
                                  No active company prices for {truckTypeLabel(truckType)}.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Panel>
          )}

          {activeSection === "company" && (
            <Panel>
              <h2 className="mb-3 text-lg font-bold">Company Price</h2>
              <form className="grid gap-3" onSubmit={savePrice}>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="From Location"><Input placeholder="From Location" required value={priceForm.fromLocation} onChange={(e) => setPriceForm({ ...priceForm, fromLocation: e.target.value })} /></Field>
                  <Field label="To Location"><Input placeholder="To Location" required value={priceForm.toLocation} onChange={(e) => setPriceForm({ ...priceForm, toLocation: e.target.value })} /></Field>
                  <Field label="Truck Type">
                    <Select value={priceForm.truckType} onChange={(e) => setPriceForm({ ...priceForm, truckType: e.target.value })}>
                      <option value="With Crane">Crane</option>
                      <option value="Without Crane">No Crane</option>
                    </Select>
                  </Field>
                </div>
                <div className="grid gap-3 sm:grid-cols-4">
                  <Field label="Effective Date"><Input type="date" required value={priceForm.effectiveDate || today()} onChange={(e) => setPriceForm({ ...priceForm, effectiveDate: e.target.value })} /></Field>
                  <Field label="Distance (KM)"><Input type="number" step="0.1" placeholder="e.g. 25.5" value={priceForm.distanceKm} onChange={(e) => setPriceForm({ ...priceForm, distanceKm: e.target.value })} /></Field>
                  <Field label="Company Price ($)"><Input type="number" step="0.001" placeholder="e.g. 7.500" required value={priceForm.companyUnitPrice} onChange={(e) => setPriceForm({ ...priceForm, companyUnitPrice: e.target.value })} /></Field>
                  <Field label=" ">
                    <div className="flex gap-2">
                      <Button type="submit">{priceForm.id ? "Save" : "Add Price"}</Button>
                      {priceForm.id && (
                        <Button type="button" variant="secondary" onClick={() => setPriceForm({ id: "", fromLocation: data.settings.defaultFromLocation || "", toLocation: "", truckType: priceForm.truckType, distanceKm: "", companyUnitPrice: "", truckSalaryUnitPrice: "", effectiveDate: priceCompareDates[priceCompareDates.length - 1] || today() })}>Cancel</Button>
                      )}
                    </div>
                  </Field>
                </div>
              </form>
              <div className="mt-4 max-w-2xl">
                <Field label="Search To Location">
                  <Input
                    placeholder="Type location name"
                    value={setupLocationSearch}
                    onChange={(event) => setSetupLocationSearch(event.target.value)}
                  />
                </Field>
              </div>
              <div className="mt-4 grid max-h-[620px] gap-2 overflow-auto pr-1">
                  <div className="grid gap-2">
                    <h3 className="mt-2 text-sm font-black uppercase tracking-wide text-slate-500">{truckTypeLabel(priceForm.truckType)}</h3>
                    {companyPriceGroups.map((group) => (
                      <div key={group.key} className="rounded-2xl border border-slate-200 bg-white p-4">
                        <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-start">
                          <div>
                            <strong className="block text-base">{group.fromLocation} to {group.toLocation}</strong>
                            <span className="text-xs font-bold text-slate-500">
                              {truckTypeLabel(group.truckType)} | {group.versions.length} price version{group.versions.length === 1 ? "" : "s"}
                            </span>
                          </div>
                          <div className="rounded-xl bg-teal-50 px-3 py-2 text-right">
                            <div className="text-[11px] font-black uppercase tracking-wide text-teal-700">Active Today</div>
                            <div className="text-lg font-black text-teal-950">{group.activePrice ? `$ ${unitMoney(group.activePrice.companyUnitPrice)}` : "No active price"}</div>
                            {group.activePrice && <div className="text-xs font-bold text-teal-700">from {formatDate(priceEffectiveDate(group.activePrice))}</div>}
                          </div>
                        </div>
                        <div className="mt-3 overflow-hidden rounded-xl border border-slate-100">
                          {group.versions.map((price) => {
                            const isActive = price.id === group.activePrice?.id;
                            return (
                              <div key={price.id} className={`grid gap-3 border-b border-slate-100 p-3 last:border-b-0 md:grid-cols-[130px_1fr_auto] md:items-center ${isActive ? "bg-teal-50/70" : "bg-white"}`}>
                                <div className="font-black text-slate-900">{formatDate(priceEffectiveDate(price))}</div>
                                <div className="text-sm font-bold text-slate-600">
                                  {Number(price.distanceKm || 0).toFixed(1)} KM | Company $ {unitMoney(price.companyUnitPrice)}
                                  {isActive && <span className="ml-2 rounded-full bg-teal-100 px-2 py-0.5 text-xs font-black text-teal-800">Active</span>}
                                  {price.active === false && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-black text-slate-500">Inactive</span>}
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  <Button type="button" variant="secondary" onClick={() => setPriceForm({ ...price, effectiveDate: priceEffectiveDate(price) })}>Edit</Button>
                                  <Button type="button" variant="danger" onClick={() => deletePrice(price)}>Delete</Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
              </div>
            </Panel>
          )}

          {activeSection === "driver" && (
            <Panel>
              <h2 className="mb-3 text-lg font-bold">Driver Price</h2>
              <form className="grid gap-3" onSubmit={saveDriverPrice}>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="From Location"><Input placeholder="From Location" required value={driverPriceForm.fromLocation} onChange={(e) => setDriverPriceForm({ ...driverPriceForm, fromLocation: e.target.value })} /></Field>
                  <Field label="To Location"><Input placeholder="To Location" required value={driverPriceForm.toLocation} onChange={(e) => setDriverPriceForm({ ...driverPriceForm, toLocation: e.target.value })} /></Field>
                  <Field label="Truck Type">
                    <Select value={driverPriceForm.truckType} onChange={(e) => setDriverPriceForm({ ...driverPriceForm, truckType: e.target.value })}>
                      <option value="With Crane">Crane</option>
                      <option value="Without Crane">No Crane</option>
                    </Select>
                  </Field>
                </div>
                <div className="grid gap-3 sm:grid-cols-4">
                  <Field label="Effective Date"><Input type="date" required value={driverPriceForm.effectiveDate || today()} onChange={(e) => setDriverPriceForm({ ...driverPriceForm, effectiveDate: e.target.value })} /></Field>
                  <Field label="Distance (KM)"><Input type="number" step="0.1" placeholder="e.g. 25.5" value={driverPriceForm.distanceKm} onChange={(e) => setDriverPriceForm({ ...driverPriceForm, distanceKm: e.target.value })} /></Field>
                  <Field label="Driver Price ($)"><Input type="number" step="0.001" placeholder="e.g. 6.500" required value={driverPriceForm.truckSalaryUnitPrice} onChange={(e) => setDriverPriceForm({ ...driverPriceForm, truckSalaryUnitPrice: e.target.value })} /></Field>
                  <Field label=" ">
                    <div className="flex gap-2">
                      <Button type="submit">{driverPriceForm.id ? "Save" : "Add Price"}</Button>
                      {driverPriceForm.id && (
                        <Button type="button" variant="secondary" onClick={() => setDriverPriceForm({ id: "", fromLocation: data.settings.defaultFromLocation || "", toLocation: "", truckType: driverPriceForm.truckType, distanceKm: "", truckSalaryUnitPrice: "", effectiveDate: priceCompareDates[priceCompareDates.length - 1] || today() })}>Cancel</Button>
                      )}
                    </div>
                  </Field>
                </div>
              </form>
              <div className="mt-4 max-w-2xl">
                <Field label="Search To Location">
                  <Input
                    placeholder="Type location name"
                    value={setupLocationSearch}
                    onChange={(event) => setSetupLocationSearch(event.target.value)}
                  />
                </Field>
              </div>
              <div className="mt-4 grid max-h-[620px] gap-2 overflow-auto pr-1">
                  <div className="grid gap-2">
                    <h3 className="mt-2 text-sm font-black uppercase tracking-wide text-slate-500">{truckTypeLabel(driverPriceForm.truckType)}</h3>
                    {driverPriceGroups.map((group) => (
                      <div key={group.key} className="rounded-2xl border border-slate-200 bg-white p-4">
                        <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-start">
                          <div>
                            <strong className="block text-base">{group.fromLocation} to {group.toLocation}</strong>
                            <span className="text-xs font-bold text-slate-500">
                              {truckTypeLabel(group.truckType)} | {group.versions.length} driver price version{group.versions.length === 1 ? "" : "s"}
                            </span>
                          </div>
                          <div className="rounded-xl bg-amber-50 px-3 py-2 text-right">
                            <div className="text-[11px] font-black uppercase tracking-wide text-amber-700">Active Today</div>
                            <div className="text-lg font-black text-amber-950">{group.activePrice ? `$ ${unitMoney(group.activePrice.truckSalaryUnitPrice)}` : "No active price"}</div>
                            {group.activePrice && <div className="text-xs font-bold text-amber-700">from {formatDate(priceEffectiveDate(group.activePrice))}</div>}
                          </div>
                        </div>
                        <div className="mt-3 overflow-hidden rounded-xl border border-slate-100">
                          {group.versions.map((price) => {
                            const isActive = price.id === group.activePrice?.id;
                            return (
                              <div key={price.id} className={`grid gap-3 border-b border-slate-100 p-3 last:border-b-0 md:grid-cols-[130px_1fr_auto] md:items-center ${isActive ? "bg-amber-50/70" : "bg-white"}`}>
                                <div className="font-black text-slate-900">{formatDate(priceEffectiveDate(price))}</div>
                                <div className="text-sm font-bold text-slate-600">
                                  {Number(price.distanceKm || 0).toFixed(1)} KM | Driver $ {unitMoney(price.truckSalaryUnitPrice)}
                                  {isActive && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-black text-amber-800">Active</span>}
                                  {price.active === false && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-black text-slate-500">Inactive</span>}
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  <Button type="button" variant="secondary" onClick={() => setDriverPriceForm({
                                    id: price.id,
                                    fromLocation: price.fromLocation,
                                    toLocation: price.toLocation,
                                    truckType: price.truckType,
                                    distanceKm: price.distanceKm,
                                    truckSalaryUnitPrice: price.truckSalaryUnitPrice,
                                    effectiveDate: priceEffectiveDate(price)
                                  })}>Edit</Button>
                                  <Button type="button" variant="danger" onClick={() => deletePrice(price)}>Delete</Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
              </div>
            </Panel>
          )}

          {activeSection === "users" && (
            <div className="grid gap-4">
              <Panel className="overflow-hidden !p-0">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white px-5 py-5 sm:px-6">
                  <div>
                    <div className="text-[10px] font-black uppercase tracking-[0.16em] text-teal-700">Access management</div>
                    <h2 className="mt-1 text-xl font-black tracking-tight text-slate-950">User accounts</h2>
                    <p className="mt-1 text-sm font-medium text-slate-500">Create accounts and manage who can access each part of the system.</p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white px-4 py-2 text-center shadow-sm">
                    <div className="text-xl font-black leading-6 text-slate-900">{staffUsers.length}</div>
                    <div className="mt-0.5 text-[10px] font-black uppercase tracking-wider text-slate-500">Accounts</div>
                  </div>
                </div>

                <div className="grid gap-3 p-4 sm:grid-cols-3 sm:p-5">
                  {[
                    { title: "Owner", detail: "Full access and recovery", color: "violet", icon: <><path d="M12 3 4.5 6v5.5c0 4.7 3.2 7.8 7.5 9.5 4.3-1.7 7.5-4.8 7.5-9.5V6L12 3Z"/><path d="m9 12 2 2 4-4"/></> },
                    { title: "Admin", detail: "Setup, prices, and staff", color: "teal", icon: <><path d="M12 3v18M3 12h18"/><circle cx="12" cy="12" r="9"/></> },
                    { title: "Staff", detail: "Daily delivery work", color: "sky", icon: <><circle cx="12" cy="8" r="4"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></> }
                  ].map((role) => (
                    <div key={role.title} className={`flex items-center gap-3 rounded-2xl border p-3.5 ${role.color === "violet" ? "border-violet-200 bg-violet-50/70" : role.color === "teal" ? "border-teal-200 bg-teal-50/70" : "border-sky-200 bg-sky-50/70"}`}>
                      <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${role.color === "violet" ? "bg-violet-100 text-violet-700" : role.color === "teal" ? "bg-teal-100 text-teal-700" : "bg-sky-100 text-sky-700"}`}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{role.icon}</svg></span>
                      <span><span className="block text-sm font-black text-slate-900">{role.title}</span><span className="mt-0.5 block text-xs font-semibold text-slate-500">{role.detail}</span></span>
                    </div>
                  ))}
                </div>

                <div className="px-4 pb-5 sm:px-5">
                  <form onSubmit={createStaffUser} className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 sm:p-5">
                    <div className="mb-4 flex items-center gap-3">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span>
                      <div><h3 className="text-sm font-black text-slate-900">Add a user</h3><p className="mt-0.5 text-xs font-medium text-slate-500">Choose a username, password, and access level.</p></div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_0.8fr_auto] xl:items-end">
                      <Field label="Username"><Input value={newUserForm.username} onChange={(e) => setNewUserForm({ ...newUserForm, username: e.target.value })} required placeholder="e.g. sokheng" autoComplete="off" /></Field>
                      <Field label="Password"><Input type="password" value={newUserForm.password} onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })} required placeholder="At least 6 characters" autoComplete="new-password" /></Field>
                      <Field label="Role">
                        <select value={newUserForm.role} onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value })} className="app-select min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 pr-10 text-sm font-semibold text-slate-900 shadow-sm outline-none focus:border-teal-700 focus:ring-4 focus:ring-teal-100">
                          <option value="staff">Staff</option>
                          <option value="admin" disabled={!isOwner}>Admin{!isOwner ? " (owner only)" : ""}</option>
                          <option value="owner" disabled={!isOwner}>Owner{!isOwner ? " (owner only)" : ""}</option>
                        </select>
                      </Field>
                      <Button type="submit" className="min-h-11 gap-2 px-5"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Create user</Button>
                    </div>
                  </form>
                </div>
              </Panel>

              <Panel className="overflow-hidden !p-0">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
                  <div><h3 className="text-base font-black text-slate-900">Accounts</h3><p className="mt-0.5 text-xs font-medium text-slate-500">Update access or credentials for an existing account.</p></div>
                  <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-black text-slate-600">{staffUsers.length} total</span>
                </div>
                {staffUsers.length === 0 ? (
                  <div className="px-5 py-12 text-center">
                    <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></svg></span>
                    <p className="mt-3 text-sm font-black text-slate-800">No user accounts yet</p><p className="mt-1 text-xs font-medium text-slate-500">Create an account above to get started.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {staffUsers.map((user) => (
                      <div key={user.id} className="grid gap-3 px-5 py-4 transition hover:bg-slate-50/70 sm:px-6 lg:grid-cols-[minmax(170px,1fr)_minmax(140px,0.7fr)_minmax(130px,0.7fr)_minmax(260px,1.4fr)] lg:items-center">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${user.role === "owner" ? "bg-violet-100 text-violet-700" : user.role === "admin" ? "bg-teal-100 text-teal-700" : "bg-slate-100 text-slate-600"}`}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></svg></span>
                          <div className="min-w-0"><div className="truncate text-sm font-black text-slate-900">{user.username}</div><div className="mt-0.5 text-xs font-medium text-slate-500">{user.protected ? "Managed by server credentials" : `Added ${user.createdAt?.slice(0, 10) || "recently"}`}</div></div>
                        </div>
                        <div>
                          {user.protected ? <span className="inline-flex rounded-full bg-violet-100 px-3 py-1.5 text-[10px] font-black uppercase tracking-wide text-violet-800">Owner</span> : isOwner ? (
                            <select aria-label={`Role for ${user.username}`} value={user.role} onChange={(event) => setStaffUserRole(user.id, event.target.value)} className="min-h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-black capitalize text-slate-700 outline-none transition focus:border-teal-600 focus:ring-4 focus:ring-teal-100">
                              <option value="staff">Staff</option><option value="admin">Admin</option><option value="owner">Owner</option>
                            </select>
                          ) : <span className={`inline-flex rounded-full px-3 py-1.5 text-[10px] font-black uppercase tracking-wide ${user.role === "owner" ? "bg-violet-100 text-violet-800" : user.role === "admin" ? "bg-teal-100 text-teal-800" : "bg-slate-100 text-slate-600"}`}>{user.role}</span>}
                        </div>
                        <div className="text-xs font-semibold text-slate-500">{user.protected ? "Protected login" : "Account"}</div>
                        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                          {user.protected ? <span className="text-xs font-semibold text-slate-400">Change credentials on the server</span> : editPasswordId === user.id ? (
                            <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto lg:justify-end">
                              <input type="password" value={editPasswordValue} onChange={(event) => setEditPasswordValue(event.target.value)} placeholder="New password" autoComplete="new-password" className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-teal-500 focus:ring-4 focus:ring-teal-100 lg:w-40 lg:flex-none" />
                              <Button type="button" className="min-h-10 px-3 text-xs" onClick={() => saveStaffPassword(user.id)}>Save</Button>
                              <Button type="button" variant="secondary" className="min-h-10 px-3 text-xs" onClick={() => { setEditPasswordId(null); setEditPasswordValue(""); }}>Cancel</Button>
                            </div>
                          ) : (
                            <>
                              {user.role !== "admin" && user.role !== "owner" || isOwner ? <Button type="button" variant="secondary" className="min-h-9 px-3 py-1.5 text-xs" onClick={() => { setEditPasswordId(user.id); setEditPasswordValue(""); }}>Change password</Button> : <span className="text-xs font-semibold text-slate-400">Owner only</span>}
                              {user.role === "owner" ? <span className="text-xs font-semibold text-slate-400">Change role to delete</span> : user.role !== "admin" || isOwner ? <Button type="button" variant="danger" className="min-h-9 px-3 py-1.5 text-xs" onClick={() => deleteStaffUser(user.id)}>Delete</Button> : <span className="text-xs font-semibold text-slate-400">Owner only</span>}
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            </div>
          )}

          {activeSection === "settings" && isOwner && (
            <Panel>
              <div className="mb-6 flex items-start gap-3 border-b border-slate-100 pb-5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.7 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.7-1l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.7-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.7 1l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 2Z"/></svg></span>
                <div><div className="text-[10px] font-black uppercase tracking-[0.16em] text-teal-700">Owner controls</div><h2 className="mt-1 text-xl font-black text-slate-950">System settings</h2><p className="mt-1 text-sm font-medium text-slate-500">Set company details, delivery defaults, and statement deletion protection.</p></div>
              </div>
              <form className="grid gap-5" onSubmit={saveSettings}>
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="Company name"><Input value={settingsForm.companyName} onChange={(e) => setSettingsForm({ ...settingsForm, companyName: e.target.value })} placeholder="Company name shown in the app" /></Field>
                  <Field label="Default from location"><Input value={settingsForm.defaultFromLocation} onChange={(e) => setSettingsForm({ ...settingsForm, defaultFromLocation: e.target.value })} placeholder="For example, Warehouse-09" /></Field>
                </div>
                <div className="max-w-2xl rounded-2xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5">
                  <div className="mb-4 flex items-start gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v5M12 17h.01"/></svg></span>
                    <div><h3 className="text-sm font-black text-amber-950">Statement deletion protection</h3><p className="mt-1 text-xs font-medium leading-5 text-amber-900/80">Admins must enter this password before permanently deleting a statement and its delivery rows.</p></div>
                  </div>
                  <Field label="VIP delete password" hint="Leave blank to turn off the extra password prompt.">
                    <Input type="password" value={settingsForm.deletePassword} onChange={(e) => setSettingsForm({ ...settingsForm, deletePassword: e.target.value })} placeholder="Set or update password…" autoComplete="new-password" />
                  </Field>
                </div>
                <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
                  <Button type="submit" className="gap-2 px-5"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8M7 3v5h8"/></svg>Save settings</Button>
                  <p className="text-xs font-medium text-slate-500">Changes apply across the system after saving.</p>
                </div>
              </form>
            </Panel>
          )}

        </PageWrapper>
  );
}
