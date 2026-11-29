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
  const { activeCompanyPriceCounts, activeCompanyPriceRows, applyBulkPriceUpdate, bulkExistingDates, bulkPriceForm, bulkPriceRows, companyPriceGroups, createManualBackup, createStaffUser, data, deletePrice, deletePricesByDate, deleteStaffUser, deleteTruck, downloadBackup, driverPriceForm, driverPriceGroups, editPasswordId, editPasswordValue, isAdmin, isOwner, isEditingTruck, locations, newUserForm, priceCompareDates, priceForm, pricingMode, restoreBackup, saveDriverPrice, savePrice, saveSettings, saveStaffPassword, saveTruck, setBulkLocationFilter, setBulkPriceForm, setDriverPriceForm, setEditPasswordId, setEditPasswordValue, setNewUserForm, setPriceForm, setPricingMode, setSettingsForm, setSetupLocationSearch, setSetupSection, setStaffUserRole, setTruckForm, settingsForm, setupLocationSearch, setupSection, staffUsers, truckForm } = useApp();
  const [recoveryStatus, setRecoveryStatus] = useState(null);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [retryingTelegram, setRetryingTelegram] = useState(false);
  const [retryTelegramError, setRetryTelegramError] = useState("");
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
    { key: "fleet", label: "Fleet", description: "Truck details", sections: [["trucks", "Trucks", "Add trucks and update driver details."]] },
    { key: "admin", label: "Administration", description: "People and data safety", sections: [["users", "Users & roles", "Manage access and passwords."], ...(isOwner ? [["backup", "Backup & recovery", "Create, download, or restore a backup."]] : [])] },
  ];
  const currentSetupGroup = setupGroups.find((group) => group.sections.some(([key]) => key === setupSection)) || setupGroups[0];
  const activeSection = pricingOnly ? "pricing" : setupSection;
  const priceFormForMode = pricingMode === "driver" ? driverPriceForm : priceForm;
  const priceGroupsForMode = pricingMode === "driver" ? driverPriceGroups : companyPriceGroups;
  const priceForMode = price => pricingMode === "driver" ? price.truckSalaryUnitPrice : price.companyUnitPrice;
  const samePriceRouteAndDate = (price, candidate) => fromLocationMatchKey(price.fromLocation) === fromLocationMatchKey(candidate.fromLocation)
    && locationBaseKey(price.toLocation) === locationBaseKey(candidate.toLocation)
    && price.truckType === candidate.truckType
    && priceEffectiveDate(price) === candidate.effectiveDate;
  function buildSinglePriceReview() {
    const form = priceFormForMode;
    const existingById = data.prices.find((price) => price.id === form.id);
    const candidate = {
      id: form.id || "__price-review__",
      fromLocation: form.fromLocation || data.settings.defaultFromLocation || "",
      toLocation: form.toLocation,
      truckType: form.truckType,
      distanceKm: Number(form.distanceKm || 0),
      companyUnitPrice: pricingMode === "driver" ? Number(existingById?.companyUnitPrice || 0) : Number(form.companyUnitPrice || 0),
      truckSalaryUnitPrice: pricingMode === "driver" ? Number(form.truckSalaryUnitPrice || 0) : Number(existingById?.truckSalaryUnitPrice || 0),
      effectiveDate: form.effectiveDate || today(),
      active: true
    };
    const currentPrice = findEffectivePrice(data, { fromLocation: candidate.fromLocation, toLocation: candidate.toLocation, truckType: candidate.truckType, deliveryDate: candidate.effectiveDate });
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
          {!pricingOnly && <PageHead title="Setup" meta="Choose one area to manage. Your changes save to the system as you make them." />}

          {!pricingOnly && <Panel>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 px-1">
              <div><h2 className="text-sm font-black text-slate-900">What do you need to manage?</h2><p className="mt-0.5 text-xs font-semibold text-slate-500">Start with a category, then choose a task.</p></div>
              <div className="text-xs font-bold text-slate-500">{data.trucks.filter((t) => t.active !== false).length} active trucks <span className="mx-1 text-slate-300">·</span> {staffUsers.length} staff users</div>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              {setupGroups.map((group) => (
                <button
                  key={group.key}
                  type="button"
                  onClick={() => { if (!group.sections.some(([key]) => key === setupSection)) setSetupSection(group.sections[0][0]); }}
                  className={`flex min-h-[78px] items-center gap-3 rounded-2xl border p-4 text-left transition ${currentSetupGroup.key === group.key ? "border-teal-600 bg-teal-50 ring-2 ring-teal-100" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"}`}
                >
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${currentSetupGroup.key === group.key ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-500"}`}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{group.key === "fleet" ? <><path d="M3 6h12v11H3z"/><path d="M15 10h4l3 3v4h-7z"/><circle cx="7" cy="19" r="2"/><circle cx="18" cy="19" r="2"/></> : group.key === "pricing" ? <><path d="M12 2v20"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></> : <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></>}</svg></span>
                  <span><span className={`block text-sm font-black ${currentSetupGroup.key === group.key ? "text-teal-950" : "text-slate-800"}`}>{group.label}</span><span className="mt-1 block text-xs font-semibold text-slate-500">{group.description}</span></span>
                </button>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
              <span className="mr-1 text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">{currentSetupGroup.label} tasks</span>
              {currentSetupGroup.sections.map(([key, label]) => <button key={key} type="button" onClick={() => setSetupSection(key)} className={`rounded-xl px-3.5 py-2 text-xs font-black transition ${activeSection === key ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"}`}>{label}</button>)}
            </div>
          </Panel>}

          {activeSection === "backup" && isOwner && (
            <Panel>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-black text-slate-900">Backup & Recovery</h2>
                  <p className="mt-1 text-sm font-bold text-slate-500">After your last change, the system waits 1 hour, creates a verified recovery ZIP, and sends it to Telegram.</p>
                </div>
                <span className={`rounded-full border px-3 py-1.5 text-xs font-black uppercase tracking-wide ${
                  recoveryStatus?.protection === "protected"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : recoveryStatus?.protection === "local_only"
                      ? "border-amber-200 bg-amber-50 text-amber-700"
                      : "border-red-200 bg-red-50 text-red-700"
                }`}>
                  {recoveryStatus?.protection === "protected" ? "Protected" : recoveryStatus?.protection === "local_only" ? "Local copy only" : "Not protected yet"}
                </span>
              </div>

              <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">Latest backup</div>
                  <div className="mt-1 text-sm font-black text-slate-900">{recoveryStatus?.details?.createdAt ? formatCambodiaDateTime(recoveryStatus.details.createdAt) : "No backup yet"}</div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">ZIP size</div>
                  <div className="mt-1 text-sm font-black text-slate-900">{recoveryStatus?.lastVerified?.fileSize ? `${(recoveryStatus.lastVerified.fileSize / 1024 / 1024).toFixed(2)} MB` : "—"}</div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">System data</div>
                  <div className="mt-1 text-sm font-black text-slate-900">{recoveryStatus?.details ? `${recoveryStatus.details.counts.statements} statements · ${recoveryStatus.details.counts.deliveries} deliveries` : "—"}</div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">Last sent to Telegram</div>
                  <div className="mt-1 text-sm font-black text-slate-900">{recoveryStatus?.lastSent?.sentAt ? `${formatCambodiaDateTime(recoveryStatus.lastSent.sentAt)} Cambodia` : recoveryStatus?.configured ? "Not sent yet" : "Not configured"}</div>
                </div>
              </div>

              {recoveryStatus?.lastVerified && (
                <div className="mt-3 grid gap-2 rounded-2xl border border-slate-200 bg-white p-3 text-xs sm:grid-cols-[1fr_auto] sm:items-center">
                  <div className="min-w-0">
                    <div className="font-black uppercase tracking-wide text-slate-400">Latest recovery file</div>
                    <div className="mt-0.5 break-all font-bold text-slate-700">{recoveryStatus.lastVerified.fileName}</div>
                  </div>
                  <div className="font-black text-slate-500">{recoveryReasonLabel(recoveryStatus.details?.reason)}</div>
                </div>
              )}

              {recoveryStatus?.failed && (
                <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm font-bold text-amber-800">
                  {recoveryStatus.failed.status === "delivery_failed" ? "The ZIP is verified locally, but Telegram delivery failed." : "Backup creation failed."} {recoveryStatus.failed.nextAttemptAt ? `Automatic retry: ${formatCambodiaDateTime(recoveryStatus.failed.nextAttemptAt)} Cambodia. ` : "Automatic retry is scheduled. "}{recoveryStatus.failed.error}
                </div>
              )}
              {retryTelegramError && <div className="mt-3 text-sm font-bold text-red-700">Retry failed: {retryTelegramError}</div>}

              <div className="mt-5 flex flex-wrap gap-2">
                <Button type="button" disabled={creatingBackup} onClick={handleCreateBackup}>{creatingBackup ? "Creating & verifying…" : "Create Backup Now"}</Button>
                {recoveryStatus?.lastVerified && recoveryStatus.lastVerified.status !== "sent" && recoveryStatus.configured && (
                  <Button type="button" variant="secondary" disabled={retryingTelegram} onClick={handleRetryTelegram}>
                    {retryingTelegram ? "Sending to Telegram…" : "Retry Telegram Now"}
                  </Button>
                )}
                <Button type="button" variant="secondary" disabled={!recoveryStatus?.lastVerified} onClick={downloadBackup}>Download Latest ZIP</Button>
                <Button type="button" variant="danger" onClick={restoreBackup}>Restore From ZIP</Button>
              </div>
              <p className="mt-4 text-xs font-bold text-slate-500">Creating or downloading a backup does not change your data. Restoring replaces current data, so use Restore only after data loss or damage.</p>
            </Panel>
          )}

          {activeSection === "trucks" && (
            <Panel>
              <h2 className="mb-3 text-lg font-bold">Truck Master</h2>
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
              <div className="mt-4 grid gap-5 max-h-[640px] overflow-auto pr-1">
                {["With Crane", "Without Crane"].map((truckType) => {
                  const isCrane = truckType === "With Crane";
                  const trucks = data.trucks.filter((t) => t.truckType === truckType);
                  return (
                    <div key={truckType}>
                      <div className="mb-2 flex items-center gap-2">
                        <span className={`h-2 w-2 rounded-full ${isCrane ? "bg-teal-500" : "bg-sky-500"}`} />
                        <h3 className="text-xs font-black uppercase tracking-widest text-slate-500">
                          {truckTypeLabel(truckType)} — {trucks.length} trucks
                        </h3>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        {trucks.map((truck) => {
                          const isActive = truck.active !== false;
                          return (
                            <div key={truck.truckNo} className={`overflow-hidden rounded-2xl border shadow-sm ${isActive ? "border-slate-200" : "border-slate-100 opacity-60"}`}>
                              <div className={`flex items-center justify-between px-4 py-3 ${isCrane ? "bg-teal-700" : "bg-sky-700"}`}>
                                <div className="flex items-center gap-2">
                                  <span className="text-base font-black tracking-tight text-white">{truck.truckNo}</span>
                                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${isCrane ? "bg-teal-500/40 text-white" : "bg-sky-500/40 text-white"}`}>
                                    {isCrane ? "CRANE" : "NO CRANE"}
                                  </span>
                                </div>
                                {!isActive && (
                                  <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-black text-white">Inactive</span>
                                )}
                              </div>
                              <div className="bg-white px-4 py-3">
                                <div className="flex items-center gap-2 text-sm font-black text-slate-700">
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-slate-400"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                                  {truck.driverName || <span className="font-bold text-slate-400">No driver assigned</span>}
                                </div>
                                {truck.phone && (
                                  <div className="mt-1 flex items-center gap-2 text-xs font-bold text-slate-500">
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 13a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.56 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
                                    {truck.phone}
                                  </div>
                                )}
                                <div className="mt-3 flex gap-2">
                                  <Button type="button" variant="secondary" onClick={() => setTruckForm(truck)}>Edit</Button>
                                  <Button type="button" variant="danger" onClick={() => deleteTruck(truck)}>Delete</Button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                        {trucks.length === 0 && (
                          <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-sm font-bold text-slate-400">
                            No {truckTypeLabel(truckType).toLowerCase()} trucks yet.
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
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 px-4 py-3"><div><h3 className="font-black text-slate-900">{group.fromLocation} → {group.toLocation}</h3><p className="mt-0.5 text-xs font-semibold text-slate-500">{truckTypeLabel(group.truckType)} · {group.versions.length} dated price{group.versions.length === 1 ? "" : "s"}</p></div><div className="text-right"><div className="text-[10px] font-black uppercase tracking-wide text-slate-500">Current price</div><div className="text-lg font-black text-teal-900">{group.activePrice ? `$ ${unitMoney(priceForMode(group.activePrice))}` : "No active price"}</div><div className="text-xs text-slate-500">{group.activePrice ? `Effective ${formatDate(priceEffectiveDate(group.activePrice))}` : "Add a price above"}</div></div></div>
                  <div className="divide-y divide-slate-100">{group.versions.map((price) => <div key={price.id} className={`grid gap-3 p-3 md:grid-cols-[130px_1fr_auto] md:items-center ${price.id === group.activePrice?.id ? "bg-teal-50/50" : "bg-white"}`}>
                    <div className="font-bold text-slate-800">{formatDate(priceEffectiveDate(price))}{price.id === group.activePrice?.id && <span className="ml-2 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-black text-teal-800">Current</span>}{price.active === false && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-500">Inactive</span>}</div>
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
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold">Bulk Update</h2><p className="mt-1 text-sm text-slate-500">Review each route and affected delivery rows before applying.</p></div><Button type="button" variant="secondary" onClick={() => setPricingView("home")}>← Back to price tasks</Button></div>
              <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <h2 className="text-lg font-bold">Bulk Price Update</h2>
                  <p className="mt-1 text-sm font-bold text-slate-500">
                    Paste fixed system locations and new prices. The system will block unknown or duplicated locations before updating.
                  </p>
                </div>
                <span className="rounded-full bg-teal-50 px-3 py-1 text-sm font-black text-teal-800">
                  {bulkPriceRows.filter((row) => row.valid).length} ready / {bulkPriceRows.length} rows
                </span>
              </div>

              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <Field label="Price Update Type">
                  <Select value={bulkPriceForm.priceType} onChange={(e) => setBulkPriceForm({ ...bulkPriceForm, priceType: e.target.value })}>
                    <option value="both">Company + Driver</option>
                    <option value="company">Company Price Only</option>
                    <option value="driver">Driver Price Only</option>
                  </Select>
                </Field>
                <Field label="Truck Type">
                  <Select value={bulkPriceForm.truckType} onChange={(e) => { setBulkPriceForm({ ...bulkPriceForm, truckType: e.target.value }); setBulkLocationFilter(""); }}>
                    <option value="With Crane">Crane</option>
                    <option value="Without Crane">No Crane</option>
                  </Select>
                </Field>
                <Field label="Effective Date">
                  <Input type="date" required value={bulkPriceForm.effectiveDate} onChange={(e) => setBulkPriceForm({ ...bulkPriceForm, effectiveDate: e.target.value })} />
                  {bulkExistingDates.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {bulkExistingDates.map((d) => (
                        <button key={d} type="button"
                          onClick={() => setBulkPriceForm((f) => ({ ...f, effectiveDate: d }))}
                          className={`rounded px-2 py-0.5 text-xs font-medium border transition-colors ${d === bulkPriceForm.effectiveDate ? "bg-teal-600 text-white border-teal-600" : "bg-white text-slate-600 border-slate-300 hover:border-teal-400 hover:text-teal-700"}`}>
                          {formatDate(d)}
                        </button>
                      ))}
                    </div>
                  )}
                </Field>
                <Field label="From Location">
                  <Input placeholder={data.settings.defaultFromLocation || "Warehouse-09"} value={bulkPriceForm.fromLocation} onChange={(e) => setBulkPriceForm({ ...bulkPriceForm, fromLocation: e.target.value })} />
                </Field>
              </div>

              {(() => {
                const order = bulkPriceForm.truckType === "With Crane" ? CRANE_LOCATION_ORDER : NO_CRANE_LOCATION_ORDER;
                const provinceGroups = [];
                const seen = new Map();
                for (const loc of order) {
                  const m = loc.match(/\(([^)]+)\)$/);
                  const prov = m ? m[1] : "Other";
                  if (!seen.has(prov)) { seen.set(prov, []); provinceGroups.push(prov); }
                  seen.get(prov).push(loc);
                }
                return (
                  <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-xs text-slate-500 font-medium mb-2">Click a province to fill the Location box, then paste your prices:</p>
                    <div className="flex flex-wrap gap-2">
                      {provinceGroups.map((prov) => {
                        const locs = seen.get(prov);
                        return (
                          <button key={prov} type="button"
                            onClick={() => setBulkPriceForm((f) => ({ ...f, locationsText: locs.join("\n"), pricesText: "", driverPricesText: "", rowsText: "" }))}
                            className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-teal-50 hover:border-teal-500 hover:text-teal-700 transition">
                            {prov} <span className="text-xs font-normal text-slate-400">({locs.length})</span>
                          </button>
                        );
                      })}
                      <button type="button"
                        onClick={() => setBulkPriceForm((f) => ({ ...f, locationsText: order.join("\n"), pricesText: "", driverPricesText: "", rowsText: "" }))}
                        className="px-3 py-1.5 rounded-lg bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition">
                        All <span className="text-xs font-normal opacity-80">({order.length})</span>
                      </button>
                    </div>
                  </div>
                );
              })()}

              <div className="mt-4 grid gap-3 lg:grid-cols-[0.9fr_1.3fr]">
                <div>
                  <div className={`grid gap-3 ${bulkPriceForm.priceType === "both" ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
                    <Field label="Location">
                      <textarea
                        className="min-h-[260px] w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold shadow-sm outline-none transition focus:border-teal-600 focus:ring-4 focus:ring-teal-100"
                        placeholder={"KH.Dangkao (PP)\nKH.Mean Chey (PP)\nD.Ang Snuol (Kandal)"}
                        value={bulkPriceForm.locationsText}
                        onChange={(e) => setBulkPriceForm({ ...bulkPriceForm, locationsText: e.target.value, rowsText: "" })}
                      />
                    </Field>
                    <Field label={bulkPriceForm.priceType === "driver" ? "Driver Price" : "Company Price"}>
                      <textarea
                        className="min-h-[260px] w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold shadow-sm outline-none transition focus:border-teal-600 focus:ring-4 focus:ring-teal-100"
                        placeholder={"7.51\n7.89\n9.12"}
                        value={bulkPriceForm.pricesText}
                        onChange={(e) => setBulkPriceForm({ ...bulkPriceForm, pricesText: e.target.value })}
                      />
                    </Field>
                    {bulkPriceForm.priceType === "both" && (
                      <Field label="Driver Price">
                        <textarea
                          className="min-h-[260px] w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold shadow-sm outline-none transition focus:border-teal-600 focus:ring-4 focus:ring-teal-100"
                          placeholder={"7.00\n7.20\n8.40"}
                          value={bulkPriceForm.driverPricesText}
                          onChange={(e) => setBulkPriceForm({ ...bulkPriceForm, driverPricesText: e.target.value })}
                        />
                      </Field>
                    )}
                  </div>
                  {(() => {
                    const locCount = (bulkPriceForm.locationsText || bulkPriceForm.rowsText).split(/\r?\n/).map(l => l.trim()).filter(Boolean).length;
                    const priceCount = bulkPriceForm.pricesText.split(/\r?\n/).map(l => l.trim()).filter(Boolean).length;
                    const driverCount = bulkPriceForm.priceType === "both" ? bulkPriceForm.driverPricesText.split(/\r?\n/).map(l => l.trim()).filter(Boolean).length : priceCount;
                    if (locCount === 0 && priceCount === 0) return null;
                    const mismatch = locCount !== priceCount || (bulkPriceForm.priceType === "both" && locCount !== driverCount);
                    return mismatch ? (
                      <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-bold text-red-700">
                        {locCount} location{locCount !== 1 ? "s" : ""} but {priceCount} price{priceCount !== 1 ? "s" : ""}
                        {bulkPriceForm.priceType === "both" && locCount !== driverCount ? ` and ${driverCount} driver price${driverCount !== 1 ? "s" : ""}` : ""}
                        {" "}— counts must match exactly.
                      </div>
                    ) : (
                      <div className="mt-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-sm font-bold text-teal-700">
                        {locCount} location{locCount !== 1 ? "s" : ""} and {priceCount} price{priceCount !== 1 ? "s" : ""} — counts match ✓
                      </div>
                    );
                  })()}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(() => {
                      const locCount = (bulkPriceForm.locationsText || bulkPriceForm.rowsText).split(/\r?\n/).map(l => l.trim()).filter(Boolean).length;
                      const priceCount = bulkPriceForm.pricesText.split(/\r?\n/).map(l => l.trim()).filter(Boolean).length;
                      const driverCount = bulkPriceForm.priceType === "both" ? bulkPriceForm.driverPricesText.split(/\r?\n/).map(l => l.trim()).filter(Boolean).length : priceCount;
                      const countMismatch = locCount > 0 && (locCount !== priceCount || (bulkPriceForm.priceType === "both" && locCount !== driverCount));
                      return (
                        <Button type="button" onClick={buildBulkPriceReview} disabled={bulkPriceRows.length < 1 || bulkPriceRows.some((row) => !row.valid) || countMismatch}>
                          Review price update
                        </Button>
                      );
                    })()}
                    <Button type="button" variant="secondary" onClick={() => setBulkPriceForm({ ...bulkPriceForm, locationsText: "", pricesText: "", driverPricesText: "", rowsText: "" })}>
                      Clear
                    </Button>
                    <Button type="button" variant="danger" onClick={deletePricesByDate}>
                      Delete All Prices for This Date
                    </Button>
                  </div>
                  <p className="mt-3 text-xs font-bold text-slate-500">
                    Paste the same number of rows in Location and Price. All rows must match an existing system location before Apply is enabled.
                  </p>
                </div>

                <div className="overflow-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[760px] border-collapse bg-white text-sm">
                    <thead className="bg-slate-900 text-white">
                      <tr>
                        <th className="px-3 py-3 text-left font-black">Pasted Location</th>
                        <th className="px-3 py-3 text-left font-black">System Location</th>
                        <th className="px-3 py-3 text-right font-black">Old Price</th>
                        <th className="px-3 py-3 text-right font-black">New Price</th>
                        <th className="px-3 py-3 text-left font-black">Comparison</th>
                        <th className="px-3 py-3 text-center font-black">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bulkPriceRows.map((row) => (
                        <tr key={row.line} className="border-b border-slate-100 odd:bg-white even:bg-slate-50">
                          <td className="px-3 py-3 font-bold">{row.rawLocation || `Line ${row.line}`}</td>
                          <td className="px-3 py-3 font-bold text-teal-800">{row.toLocation || "No match"}</td>
                          <td className="px-3 py-3 text-right">
                            {bulkPriceForm.priceType === "both"
                              ? `$ ${unitMoney(row.currentCompanyUnitPrice)} / $ ${unitMoney(row.currentTruckSalaryUnitPrice)}`
                              : `$ ${unitMoney(row.oldPrice)}`}
                          </td>
                          <td className="px-3 py-3 text-right font-black">
                            {bulkPriceForm.priceType === "both"
                              ? `${row.companyUnitPrice === "" ? "Missing" : `$ ${unitMoney(row.companyUnitPrice)}`} / ${row.truckSalaryUnitPrice === "" ? "Missing" : `$ ${unitMoney(row.truckSalaryUnitPrice)}`}`
                              : row.newPrice === "" ? "Missing" : `$ ${unitMoney(row.newPrice)}`}
                          </td>
                          <td className="px-3 py-3 font-bold">{row.compareText}</td>
                          <td className="px-3 py-3 text-center">
                            <span className={`rounded-full px-2 py-0.5 text-xs font-black ${row.valid ? "bg-teal-100 text-teal-800" : "bg-rose-100 text-rose-700"}`}>
                              {row.statusText || (row.valid ? "Approve" : "Check")}
                            </span>
                          </td>
                        </tr>
                      ))}
                      {bulkPriceRows.length === 0 && (
                        <tr>
                          <td className="px-3 py-6 text-center text-sm font-bold text-slate-500" colSpan="6">
                            Paste locations and prices to verify before applying.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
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
                <div className="mt-5 flex flex-wrap justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setPricingReview(null)}>Go back</Button><Button type="button" onClick={confirmPricingReview}>Confirm &amp; {pricingReview.kind === "bulk" ? "apply update" : "save price"}</Button></div>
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
            <>
              <Panel>
                <div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-black">Users &amp; roles</h2><p className="mt-1 text-sm text-slate-500">Give each person the access they need. Owner controls critical recovery actions.</p></div><span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-black">{staffUsers.length} accounts</span></div>
                <div className="mb-5 grid gap-3 md:grid-cols-3">{[["Owner", "Full access, role oversight, and backup recovery", "border-violet-200 bg-violet-50 text-violet-950"], ["Admin", "Daily setup, prices, payments, and staff access", "border-teal-200 bg-teal-50 text-teal-950"], ["Staff", "Data entry and everyday delivery work", "border-slate-200 bg-slate-50 text-slate-900"]].map(([title, desc, style]) => <div key={title} className={`rounded-xl border p-3 ${style}`}><div className="text-sm font-black">{title}</div><p className="mt-1 text-xs leading-relaxed opacity-80">{desc}</p></div>)}</div>
                <form onSubmit={createStaffUser} className="mb-6 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-xs font-black uppercase tracking-wide text-slate-500">Add New User</p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Username"><Input value={newUserForm.username} onChange={(e) => setNewUserForm({ ...newUserForm, username: e.target.value })} required placeholder="e.g. sokheng" /></Field>
                    <Field label="Password"><Input type="password" value={newUserForm.password} onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })} required placeholder="Min 6 characters" /></Field>
                    <Field label="Role">
                      <select value={newUserForm.role} onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value })} className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 pr-10 text-sm font-bold outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100">
                        <option value="staff">Staff</option>
                        <option value="admin" disabled={!isOwner}>Admin{!isOwner ? " (owner only)" : ""}</option>
                        <option value="owner" disabled={!isOwner}>Owner{!isOwner ? " (owner only)" : ""}</option>
                      </select>
                    </Field>
                  </div>
                  <div><Button type="submit">Create User</Button></div>
                </form>
                {staffUsers.length === 0 ? (
                  <p className="text-sm font-bold text-slate-400 text-center py-4">No staff users yet.</p>
                ) : (
                  <div className="overflow-auto rounded-xl border border-slate-200">
                    <table className="w-full border-collapse bg-white text-sm">
                      <thead className="bg-slate-900 text-white text-xs">
                        <tr>
                          <th className="px-4 py-3 text-left">Username</th>
                          <th className="px-4 py-3 text-left">Role</th>
                          <th className="px-4 py-3 text-left">Created</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {staffUsers.map((u) => (
                          <tr key={u.id} className="border-b border-slate-100 odd:bg-white even:bg-slate-50">
                            <td className="px-4 py-3 font-black">{u.username}</td>
                            <td className="px-4 py-3">
                              {u.protected ? <span className="rounded-full bg-violet-100 px-2.5 py-1 text-xs font-black uppercase text-violet-800">Owner</span> : isOwner ? <select aria-label={`Role for ${u.username}`} value={u.role} onChange={e => setStaffUserRole(u.id, e.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold"><option value="staff">Staff</option><option value="admin">Admin</option><option value="owner">Owner</option></select> : <span className={`rounded-full px-2.5 py-1 text-xs font-black uppercase ${u.role === "owner" ? "bg-violet-100 text-violet-800" : u.role === "admin" ? "bg-teal-100 text-teal-700" : "bg-slate-100 text-slate-600"}`}>{u.role}</span>}{u.protected && <span className="ml-2 text-xs font-semibold text-slate-400">Server login</span>}
                            </td>
                            <td className="px-4 py-3 text-slate-500 text-xs">{u.createdAt?.slice(0, 10) || "Configured"}</td>
                            <td className="px-4 py-3 text-right">
                              {u.protected ? <span className="text-xs text-slate-500">Managed in server credentials</span> : editPasswordId === u.id ? (
                                <div className="flex items-center gap-2 justify-end">
                                  <input type="password" value={editPasswordValue} onChange={(e) => setEditPasswordValue(e.target.value)} placeholder="New password" className="h-8 rounded-lg border border-slate-200 px-2 text-sm outline-none focus:border-teal-500 w-36" />
                                  <Button type="button" onClick={() => saveStaffPassword(u.id)}>Save</Button>
                                  <Button type="button" variant="secondary" onClick={() => { setEditPasswordId(null); setEditPasswordValue(""); }}>Cancel</Button>
                                </div>
                              ) : (
                                <div className="flex gap-2 justify-end">
                                  {u.role !== "admin" && u.role !== "owner" || isOwner ? <Button type="button" variant="secondary" onClick={() => { setEditPasswordId(u.id); setEditPasswordValue(""); }}>Change Password</Button> : <span className="self-center text-xs text-slate-400">Owner only</span>}
                                  {u.role === "owner" ? <span className="self-center text-xs text-slate-400">Change role to delete</span> : u.role !== "admin" || isOwner ? <Button type="button" variant="danger" onClick={() => deleteStaffUser(u.id)}>Delete</Button> : <span className="self-center text-xs text-slate-400">Owner only</span>}
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>

              {isOwner && (
                <div className="grid gap-4">
                  <Panel>
                    <h2 className="mb-3 text-lg font-bold">Settings</h2>
                    <form className="grid gap-3" onSubmit={saveSettings}>
                      <Field label="Company"><Input value={settingsForm.companyName} onChange={(e) => setSettingsForm({ ...settingsForm, companyName: e.target.value })} /></Field>
                      <Field label="Default From Location"><Input value={settingsForm.defaultFromLocation} onChange={(e) => setSettingsForm({ ...settingsForm, defaultFromLocation: e.target.value })} /></Field>
                      <Field label="VIP Delete Password" hint="Required to delete any statement. Leave blank to allow deletion without a password.">
                        <Input type="password" value={settingsForm.deletePassword} onChange={(e) => setSettingsForm({ ...settingsForm, deletePassword: e.target.value })} placeholder="Set a password…" />
                      </Field>
                      <div><Button type="submit">Save Settings</Button></div>
                    </form>
                  </Panel>

                </div>
              )}
            </>
          )}

        </PageWrapper>
  );
}
