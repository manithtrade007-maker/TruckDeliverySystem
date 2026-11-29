import { useEffect, useRef, useState } from "react";
import { useApp } from "../AppContext.js";
import { Button, Input, Select, Field, Panel, KpiCard, MetricCard, MonthPicker, PageHead } from "../components/ui.jsx";
import { localDate, today, currentMonth, money, roundMoney, unitMoney, parseMoney, locationMatchKey, locationBaseKey, priceEffectiveDate, routeKey, CRANE_LOCATION_ORDER, NO_CRANE_LOCATION_ORDER, makeLocationSort, craneLocationSort, noCraneLocationSort, deliverySort, truckTypeLabel, formatDate, formatDateInput, formatDateTime, formatCambodiaDateTime, monthName, groupPriceHistory } from "../lib/format.js";
import { api, downloadFile, viewPdf } from "../lib/api.js";
import { getWarehouseProvinceId, inferProvinceId, provinces } from "../../../shared/provinces.js";

function DeliveryDateInput({ value, onChange, disabled, style, onFocus, onBlur }) {
  const nativeInputRef = useRef(null);

  function selectNativeDate(event) {
    const isoDate = event.target.value;
    onChange(isoDate);
  }

  function openDatePicker() {
    if (disabled) return;
    const picker = nativeInputRef.current;
    if (!picker) return;
    try {
      picker.showPicker();
    } catch (_) {
      picker.focus();
      picker.click();
    }
  }

  return (
    <div className="relative">
      <Input
        type="text"
        required
        readOnly
        disabled={disabled}
        placeholder="DD/MM/YYYY"
        aria-label="Delivery Date in day month year format"
        className="w-full cursor-pointer pr-12 tabular-nums"
        style={style}
        value={formatDateInput(value)}
        onFocus={onFocus}
        onBlur={onBlur}
        onClick={openDatePicker}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openDatePicker();
          }
        }}
      />
      <button type="button" disabled={disabled} aria-label="Open delivery date calendar" onClick={openDatePicker} className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-slate-600 hover:text-teal-700 disabled:cursor-not-allowed disabled:text-slate-400">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
      </button>
      <input
        ref={nativeInputRef}
        type="date"
        tabIndex="-1"
        aria-hidden="true"
        disabled={disabled}
        value={value || ""}
        onChange={selectNativeDate}
        className="pointer-events-none absolute right-3 top-1/2 h-px w-px -translate-y-1/2 opacity-0"
      />
    </div>
  );
}

function compactMonthName(value) {
  if (!/^\d{4}-\d{2}$/.test(value || "")) return "Not assigned";
  const [year, month] = value.split("-");
  return new Date(Number(year), Number(month) - 1, 1).toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

export function DataEntryPage() {
  const { activeField, backToStatementList, canEditRows, canFinishStatement, canSaveDelivery, clearHighlights, createEntryStatement, data, deleteDelivery, deleteStatement, deliveryForm, deliveryFormRef, duplicateInvoice, duplicateInvoiceStatement, editDelivery, entryActionTruckType, entryTruckType, expandStatementEdit, exportStatementFile, filteredStatements, filters, finishStatement, flash, getNextStatementNumber, invoiceInputRef, isAdmin, isDraft, isEditingDelivery, loadData, locations, missingPrice, openStatement, qtyTonError, qtyTonValid, reopenStatement, reportMonth, resetDeliveryForm, saveDelivery, saveStatement, selectedPrice, selectedStatement, selectedStatementId, selectedTruck, selectedViewStatement, setActiveField, setAssignModal, setAssignMonth, setDeliveryForm, setEntryActionTruckType, setExpandStatementEdit, setFilters, setReportMonth, setStatementForm, showStatementWorkspace, startEntryAction, statementCounts, statementForm, statementRows, totals, truckInputRef, truckMissing, truckOptions, truckTypeMismatch, viewStatement, viewStatementRows, viewTotals } = useApp();
  const [driveLinkStatement, setDriveLinkStatement] = useState(null);
  const qtyTonInputRef = useRef(null);
  const [driveLinkForm, setDriveLinkForm] = useState({ url: "", originalName: "" });
  const [verifiedDriveUrl, setVerifiedDriveUrl] = useState("");
  const [savingDriveLink, setSavingDriveLink] = useState(false);
  const [removingDriveLinkId, setRemovingDriveLinkId] = useState("");
  const [removingUploadedPdfId, setRemovingUploadedPdfId] = useState("");
  const [driveFolderOpen, setDriveFolderOpen] = useState(false);
  const [driveFolderUrl, setDriveFolderUrl] = useState("");
  const [driveFolderPreview, setDriveFolderPreview] = useState(null);
  const [savedDriveFolder, setSavedDriveFolder] = useState(null);
  const monthStatements = (data.statements || []).filter((statement) => statement.month === reportMonth);
  const linkedDrivePdfCount = monthStatements.filter((statement) => statement.drivePdfUrl).length;
  const [scanningDriveFolder, setScanningDriveFolder] = useState(false);
  const [applyingDriveFolder, setApplyingDriveFolder] = useState(false);

  useEffect(() => {
    if (!isAdmin || !reportMonth) {
      setSavedDriveFolder(null);
      return undefined;
    }
    let cancelled = false;
    api(`/api/drive-folder/config?month=${encodeURIComponent(reportMonth)}`)
      .then((result) => {
        if (!cancelled) setSavedDriveFolder(result.folder);
      })
      .catch(() => {
        if (!cancelled) setSavedDriveFolder(null);
      });
    return () => { cancelled = true; };
  }, [isAdmin, reportMonth]);

  function normalizeDriveFileUrl(value) {
    let parsed;
    try {
      parsed = new URL(String(value || "").trim());
    } catch {
      throw new Error("Enter a valid Google Drive PDF link.");
    }
    if (parsed.protocol !== "https:" || parsed.hostname !== "drive.google.com") {
      throw new Error("The document link must come from Google Drive.");
    }
    const pathMatch = parsed.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]+)/);
    const fileId = pathMatch?.[1] || parsed.searchParams.get("id");
    if (!fileId || !/^[A-Za-z0-9_-]{10,}$/.test(fileId)) {
      if (parsed.pathname.includes("/folders/")) throw new Error("Paste the individual PDF link, not the folder link.");
      throw new Error("Enter a valid Google Drive PDF link.");
    }
    return `https://drive.google.com/file/d/${fileId}/view`;
  }

  function startDriveLink(statement) {
    setDriveLinkStatement(statement);
    setDriveLinkForm({ url: "", originalName: `${statement.statementNumber}.pdf` });
    setVerifiedDriveUrl("");
  }

  function checkDriveLink() {
    try {
      const url = normalizeDriveFileUrl(driveLinkForm.url);
      window.open(url, "_blank", "noopener,noreferrer");
      setVerifiedDriveUrl(url);
    } catch (error) {
      flash(error.message, "error");
    }
  }

  async function saveDriveLink(event) {
    event.preventDefault();
    if (!driveLinkStatement) return;
    try {
      const url = normalizeDriveFileUrl(driveLinkForm.url);
      if (url !== verifiedDriveUrl) throw new Error("Click Check PDF before saving this link.");
      if (!driveLinkForm.originalName.trim().toLowerCase().endsWith(".pdf")) {
        throw new Error("Document name must end with .pdf.");
      }
      setSavingDriveLink(true);
      await api(`/api/statements/${encodeURIComponent(driveLinkStatement.id)}/drive-link`, {
        method: "POST",
        body: JSON.stringify({ url, originalName: driveLinkForm.originalName })
      });
      await loadData();
      flash(`Link saved: ${driveLinkForm.originalName.trim()} attached to Statement ${driveLinkStatement.statementNumber}.`);
      setDriveLinkStatement(null);
    } catch (error) {
      flash(`Link error: ${error.message}`, "error");
    } finally {
      setSavingDriveLink(false);
    }
  }

  function handlePdfView(statement) {
    viewPdf(`/api/statements/${encodeURIComponent(statement.id)}/pdf`).catch((error) => flash(error.message, "error"));
  }

  function openDrivePdf(statement) {
    window.open(statement.drivePdfUrl, "_blank", "noopener,noreferrer");
  }

  async function removeDriveLink(statement) {
    const confirmed = window.confirm(
      `Remove the PDF link from Statement ${statement.statementNumber}?\n\nThe PDF will remain in Google Drive.`
    );
    if (!confirmed) return;
    try {
      setRemovingDriveLinkId(statement.id);
      await api(`/api/statements/${encodeURIComponent(statement.id)}/drive-link`, { method: "DELETE" });
      await loadData();
      flash(`Link removed from Statement ${statement.statementNumber}. The Google Drive PDF was not deleted.`);
    } catch (error) {
      flash(`Remove link error: ${error.message}`, "error");
    } finally {
      setRemovingDriveLinkId("");
    }
  }

  async function removeUploadedPdf(statement) {
    const confirmed = window.confirm(
      `Remove the old uploaded PDF from Statement ${statement.statementNumber}?\n\nThe statement and all of its delivery data will remain unchanged.`
    );
    if (!confirmed) return;
    try {
      setRemovingUploadedPdfId(statement.id);
      await api(`/api/statements/${encodeURIComponent(statement.id)}/pdf`, { method: "DELETE" });
      await loadData();
      flash(`Uploaded PDF removed from Statement ${statement.statementNumber}. All statement data was kept.`);
    } catch (error) {
      flash(`Remove PDF error: ${error.message}`, "error");
    } finally {
      setRemovingUploadedPdfId("");
    }
  }

  function openDriveFolderSync() {
    const folderUrl = savedDriveFolder?.url || "";
    setDriveFolderPreview(null);
    setDriveFolderUrl(folderUrl);
    setDriveFolderOpen(true);
    if (folderUrl) performDriveFolderScan(folderUrl);
  }

  async function performDriveFolderScan(folderUrlToScan) {
    try {
      setScanningDriveFolder(true);
      const preview = await api("/api/drive-folder/preview", {
        method: "POST",
        body: JSON.stringify({ folderUrl: folderUrlToScan, month: reportMonth })
      });
      setDriveFolderPreview(preview);
      setSavedDriveFolder(preview.savedFolder);
      setDriveFolderUrl(preview.savedFolder?.url || folderUrlToScan);
    } catch (error) {
      flash(`Drive scan error: ${error.message}`, "error");
    } finally {
      setScanningDriveFolder(false);
    }
  }

  function scanDriveFolder(event) {
    event.preventDefault();
    return performDriveFolderScan(driveFolderUrl);
  }

  async function applyDriveFolderLinks() {
    if (!driveFolderPreview?.readyCount) return;
    try {
      setApplyingDriveFolder(true);
      const result = await api("/api/drive-folder/apply", {
        method: "POST",
        body: JSON.stringify({ folderUrl: driveFolderUrl, month: reportMonth })
      });
      await loadData();
      flash(`Google Drive sync complete: ${result.linkedCount} PDF link${result.linkedCount === 1 ? "" : "s"} added.`);
      setDriveFolderOpen(false);
      setDriveFolderPreview(null);
      setDriveFolderUrl("");
    } catch (error) {
      flash(`Drive sync error: ${error.message}`, "error");
    } finally {
      setApplyingDriveFolder(false);
    }
  }

  async function disconnectDriveFolder() {
    const confirmed = window.confirm(
      `Forget the saved Google Drive folder for ${monthName(reportMonth)}?\n\nExisting statement PDF links and Google Drive files will not be removed.`
    );
    if (!confirmed) return;
    try {
      await api(`/api/drive-folder/config?month=${encodeURIComponent(reportMonth)}`, { method: "DELETE" });
      setSavedDriveFolder(null);
      setDriveFolderPreview(null);
      setDriveFolderUrl("");
      setDriveFolderOpen(false);
      flash(`Google Drive folder disconnected for ${monthName(reportMonth)}. Existing PDF links were kept.`);
    } catch (error) {
      flash(`Disconnect error: ${error.message}`, "error");
    }
  }
  return (
        <main className="app-content mx-auto grid max-w-[1500px] gap-4 p-4 pb-20 lg:pb-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
          {!selectedViewStatement && !selectedStatement && !showStatementWorkspace && (
          <Panel className="lg:col-span-2">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="text-2xl font-black tracking-tight">Data Entry</h2>
                <p className="mt-1 text-sm font-bold text-slate-500">Choose one entry option, then create or edit a statement.</p>
              </div>
              <div className="grid gap-1 rounded-2xl bg-slate-100 p-1 md:grid-cols-2">
                {["With Crane", "Without Crane"].map((truckType) => (
                  <button
                    key={truckType}
                    type="button"
                    onClick={() => startEntryAction(truckType).catch((err) => flash(err.message, "error"))}
                    className={`w-full sm:min-w-[220px] rounded-xl px-4 py-3 text-left transition ${
                      entryTruckType === truckType
                        ? "bg-teal-700 text-white shadow-sm"
                        : "bg-white text-slate-700 hover:text-slate-950"
                    }`}
                  >
                    <div className="text-base font-black">{truckType === "With Crane" ? "Crane Entry" : "No Crane Entry"}</div>
                    <div className="mt-0.5 text-xs font-bold opacity-75">
                      {truckType === "With Crane"
                        ? `${data.trucks.filter((truck) => truck.active !== false && truck.truckType === "With Crane").length} trucks | ${statementCounts.withCrane} statements`
                        : `${data.trucks.filter((truck) => truck.active !== false && truck.truckType === "Without Crane").length} trucks | ${statementCounts.withoutCrane} statements`}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </Panel>
          )}

          {!selectedViewStatement && entryActionTruckType && (
            <div className="app-dialog fixed inset-0 z-30 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-md sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setEntryActionTruckType(""); }}>
              <div role="dialog" aria-modal="true" aria-labelledby="entry-dialog-title" className="w-full max-w-lg overflow-hidden rounded-t-[2rem] border border-white/70 bg-white shadow-2xl shadow-slate-950/30 sm:rounded-[2rem]">
                <div className="bg-gradient-to-br from-teal-800 via-teal-700 to-cyan-700 px-6 pb-7 pt-6 text-white sm:px-8 sm:pt-8">
                  <div className="flex items-start justify-between gap-4"><div><div className="mb-3 inline-flex rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-black uppercase tracking-[0.16em] text-teal-50">New statement</div><h3 id="entry-dialog-title" className="text-2xl font-black tracking-tight sm:text-3xl">{entryActionTruckType === "With Crane" ? "Crane Entry" : "No Crane Entry"}</h3><p className="mt-2 max-w-sm text-sm font-medium leading-6 text-teal-50/90">Start a statement for this truck type and add delivery rows.</p></div><button type="button" onClick={() => setEntryActionTruckType("")} aria-label="Close" className="rounded-xl p-2 text-white/80 transition hover:bg-white/15 hover:text-white"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="m18 6-12 12M6 6l12 12"/></svg></button></div>
                </div>
                <div className="p-5 sm:p-7"><button type="button" onClick={() => createEntryStatement(entryActionTruckType).catch((err) => flash(err.message, "error"))} className="group flex w-full items-center gap-4 rounded-2xl border border-teal-100 bg-teal-50/70 p-4 text-left transition hover:border-teal-300 hover:bg-teal-50 hover:shadow-lg hover:shadow-teal-900/10 sm:p-5"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-md shadow-teal-900/20"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14"/></svg></span><span className="min-w-0 flex-1"><span className="block text-base font-black text-slate-900">Create statement</span><span className="mt-0.5 block text-sm font-medium text-slate-500">Choose a month and statement date to continue.</span></span><svg className="shrink-0 text-teal-700 transition group-hover:translate-x-1" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button><button type="button" onClick={() => setEntryActionTruckType("")} className="mt-3 w-full rounded-xl px-4 py-3 text-sm font-bold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800">Cancel</button></div>
              </div>
            </div>
          )}

          {driveLinkStatement && (
            <div className="app-dialog fixed inset-0 z-40 flex items-end justify-center bg-slate-950/40 backdrop-blur-sm sm:items-center sm:p-4">
              <form onSubmit={saveDriveLink} className="w-full max-w-lg rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl shadow-slate-950/20 sm:rounded-3xl">
                <h3 className="text-xl font-black tracking-tight">Add PDF Link — Statement {driveLinkStatement.statementNumber}</h3>
                <p className="mt-1 text-sm font-bold text-slate-500">Paste the link for this statement's individual PDF, check it, then save.</p>
                <div className="mt-5 grid gap-4">
                  <Field label="Google Drive PDF Link">
                    <Input
                      type="url"
                      required
                      autoFocus
                      placeholder="https://drive.google.com/file/d/.../view"
                      value={driveLinkForm.url}
                      onChange={(event) => {
                        setDriveLinkForm({ ...driveLinkForm, url: event.target.value });
                        setVerifiedDriveUrl("");
                      }}
                    />
                  </Field>
                  <Field label="Document Name">
                    <Input
                      required
                      value={driveLinkForm.originalName}
                      onChange={(event) => setDriveLinkForm({ ...driveLinkForm, originalName: event.target.value })}
                    />
                  </Field>
                  {verifiedDriveUrl && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-black text-emerald-700">
                      Link opened for checking. Save only if it is the correct PDF.
                    </div>
                  )}
                </div>
                <div className="mt-5 grid gap-2 sm:grid-cols-3">
                  <Button type="button" variant="secondary" onClick={checkDriveLink}>Check PDF</Button>
                  <Button type="submit" disabled={savingDriveLink || !verifiedDriveUrl}>
                    {savingDriveLink ? (
                      <span className="inline-flex items-center gap-2">
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                        Saving…
                      </span>
                    ) : "Save Link"}
                  </Button>
                  <Button type="button" variant="quiet" disabled={savingDriveLink} onClick={() => setDriveLinkStatement(null)}>Cancel</Button>
                </div>
              </form>
            </div>
          )}

          {driveFolderOpen && (
            <div className="app-dialog fixed inset-0 z-40 flex items-end justify-center bg-slate-950/40 backdrop-blur-sm sm:items-center sm:p-4">
              <form onSubmit={scanDriveFolder} className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl shadow-slate-950/20 sm:rounded-3xl">
                <div>
                  <h3 className="text-xl font-black tracking-tight">Sync Google Drive Folder</h3>
                  <p className="mt-1 text-sm font-bold text-slate-500">
                    Match PDFs named like 1570.pdf to statements in {monthName(reportMonth)}. Review everything before linking.
                  </p>
                </div>
                <div className="mt-5 grid gap-4 sm:grid-cols-[180px_minmax(0,1fr)]">
                  <Field label="Statement Month">
                    <Input type="month" value={reportMonth} disabled />
                  </Field>
                  <Field label="Google Drive Folder Link">
                    <Input
                      type="url"
                      required
                      autoFocus
                      placeholder="https://drive.google.com/drive/folders/..."
                      value={driveFolderUrl}
                      onChange={(event) => {
                        setDriveFolderUrl(event.target.value);
                        setDriveFolderPreview(null);
                      }}
                    />
                  </Field>
                </div>

                {savedDriveFolder && (
                  <div className="mt-3 flex flex-col gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="text-[10px] font-black uppercase tracking-wide text-emerald-600">Remembered for {monthName(reportMonth)}</div>
                      <div className="truncate text-sm font-black text-emerald-800" title={savedDriveFolder.name}>{savedDriveFolder.name}</div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={scanningDriveFolder || applyingDriveFolder} onClick={() => { setDriveFolderUrl(""); setDriveFolderPreview(null); }} className="rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-xs font-black text-emerald-700 hover:bg-emerald-100 disabled:opacity-50">Change Folder</button>
                      <button type="button" disabled={scanningDriveFolder || applyingDriveFolder} onClick={disconnectDriveFolder} className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-black text-red-600 hover:bg-red-50 disabled:opacity-50">Disconnect</button>
                    </div>
                  </div>
                )}

                {driveFolderPreview && (
                  <div className="mt-5 min-h-0 overflow-auto rounded-2xl border border-slate-200">
                    <div className="sticky top-0 z-10 grid grid-cols-2 gap-2 border-b border-slate-200 bg-slate-50 p-3 sm:grid-cols-4">
                      <div><div className="text-[10px] font-black uppercase text-slate-400">Folder</div><div className="truncate text-sm font-black text-slate-800" title={driveFolderPreview.folder.name}>{driveFolderPreview.folder.name}</div></div>
                      <div><div className="text-[10px] font-black uppercase text-slate-400">PDF Files</div><div className="text-sm font-black text-slate-800">{driveFolderPreview.fileCount}</div></div>
                      <div><div className="text-[10px] font-black uppercase text-emerald-600">Ready</div><div className="text-sm font-black text-emerald-700">{driveFolderPreview.readyCount}</div></div>
                      <div><div className="text-[10px] font-black uppercase text-amber-600">Skipped</div><div className="text-sm font-black text-amber-700">{driveFolderPreview.skippedCount}</div></div>
                    </div>
                    <table className="w-full min-w-[620px] border-collapse text-sm">
                      <thead className="bg-slate-900 text-white">
                        <tr>
                          <th className="px-3 py-2 text-left font-black">PDF File</th>
                          <th className="px-3 py-2 text-center font-black">Statement</th>
                          <th className="px-3 py-2 text-center font-black">Result</th>
                          <th className="px-3 py-2 text-left font-black">Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {driveFolderPreview.rows.map((row) => (
                          <tr key={row.id} className="border-b border-slate-100 odd:bg-white even:bg-slate-50">
                            <td className="px-3 py-2 font-black text-slate-800">
                              <button type="button" className="hover:text-teal-700 hover:underline" onClick={() => window.open(row.url, "_blank", "noopener,noreferrer")}>{row.name}</button>
                            </td>
                            <td className="px-3 py-2 text-center font-black text-slate-700">{row.statementNumber ?? "—"}</td>
                            <td className="px-3 py-2 text-center">
                              <span className={`rounded-full px-2 py-1 text-[11px] font-black ${row.status === "ready" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"}`}>
                                {row.status === "ready" ? "Ready" : "Skipped"}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-xs font-bold text-slate-500">{row.reason}</td>
                          </tr>
                        ))}
                        {driveFolderPreview.rows.length === 0 && (
                          <tr><td colSpan="4" className="px-4 py-8 text-center font-bold text-slate-400">No PDF files were found in this folder.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="mt-5 grid gap-2 sm:grid-cols-3">
                  <Button type="submit" variant="secondary" disabled={scanningDriveFolder || applyingDriveFolder}>
                    {scanningDriveFolder ? (
                      <span className="inline-flex items-center gap-2"><span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-teal-700" />Scanning…</span>
                    ) : driveFolderPreview ? "Scan Again" : "Scan Folder"}
                  </Button>
                  <Button type="button" disabled={!driveFolderPreview?.readyCount || scanningDriveFolder || applyingDriveFolder} onClick={applyDriveFolderLinks}>
                    {applyingDriveFolder ? (
                      <span className="inline-flex items-center gap-2"><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />Linking…</span>
                    ) : `Link ${driveFolderPreview?.readyCount || 0} PDFs`}
                  </Button>
                  <Button type="button" variant="quiet" disabled={scanningDriveFolder || applyingDriveFolder} onClick={() => setDriveFolderOpen(false)}>Cancel</Button>
                </div>
              </form>
            </div>
          )}

          {selectedViewStatement && (
            <Panel className="lg:col-span-2">
              <div className="mb-4 flex flex-col gap-3">
                <div>
                  <h2 className="text-lg font-black tracking-tight">Statement {selectedViewStatement.statementNumber} — {monthName(selectedViewStatement.month)}</h2>
                  <p className="mt-1 text-sm font-bold text-slate-500">
                    {truckTypeLabel(selectedViewStatement.truckType)} | {selectedViewStatement.status} | {viewStatementRows.length}/30 rows
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="secondary" onClick={backToStatementList}>Back to Statements</Button>
                  <Button type="button" variant="secondary" onClick={() => openStatement(selectedViewStatement)}>Edit</Button>
                  {selectedViewStatement.drivePdfUrl ? (
                    <div className="flex min-w-0 items-center gap-2">
                      <Button type="button" variant="secondary" onClick={() => openDrivePdf(selectedViewStatement)}>View PDF</Button>
                      <span className="max-w-[260px] truncate text-xs font-bold text-slate-500" title={selectedViewStatement.drivePdfOriginalName || `${selectedViewStatement.statementNumber}.pdf`}>
                        {selectedViewStatement.drivePdfOriginalName || `${selectedViewStatement.statementNumber}.pdf`}
                      </span>
                      <button type="button" disabled={removingDriveLinkId === selectedViewStatement.id} onClick={() => removeDriveLink(selectedViewStatement)}
                        className="whitespace-nowrap rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-xs font-black text-red-600 transition hover:bg-red-100 disabled:cursor-wait disabled:opacity-60">
                        {removingDriveLinkId === selectedViewStatement.id ? "Removing…" : "Remove Link"}
                      </button>
                    </div>
                  ) : selectedViewStatement.hasScannedPdf ? (
                    <div className="flex min-w-0 items-center gap-2">
                      <Button type="button" variant="secondary" onClick={() => handlePdfView(selectedViewStatement)}>View PDF</Button>
                      <span className="max-w-[260px] truncate text-xs font-bold text-slate-500" title={selectedViewStatement.scannedPdfOriginalName || "Scanned PDF"}>
                        {selectedViewStatement.scannedPdfOriginalName || "Scanned PDF"}
                      </span>
                      <button type="button" disabled={removingUploadedPdfId === selectedViewStatement.id} onClick={() => removeUploadedPdf(selectedViewStatement)}
                        className="whitespace-nowrap rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-xs font-black text-red-600 transition hover:bg-red-100 disabled:cursor-wait disabled:opacity-60">
                        {removingUploadedPdfId === selectedViewStatement.id ? "Removing…" : "Remove Uploaded PDF"}
                      </button>
                    </div>
                  ) : (
                    <Button type="button" variant="secondary" onClick={() => startDriveLink(selectedViewStatement)}>Add Drive Link</Button>
                  )}
                  <Button
                    type="button"
                    onClick={() => {
                      downloadFile(`/api/export/accounting?statementId=${encodeURIComponent(selectedViewStatement.id)}&truckType=${encodeURIComponent(selectedViewStatement.truckType)}`).catch((err) => flash(err.message, "error"));
                    }}
                    disabled={viewStatementRows.length < 1 && !selectedViewStatement?.isManual}
                  >
                    Export Statement
                  </Button>
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <KpiCard label="Rows" value={`${viewStatementRows.length}/30`} tone="blue" />
                <KpiCard label="Total QTY" value={`${viewTotals.qty.toFixed(4)}T`} tone="slate" />
                <KpiCard label="Total Amount" value={`$${money(viewTotals.amount)}`} tone="amber" />
              </div>
              <div className="mt-4 overflow-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[1100px] border-collapse bg-white text-sm">
                  <thead className="bg-slate-900 text-white">
                    <tr>
                      <th className="px-3 py-3 text-left font-black">No</th>
                      <th className="px-3 py-3 text-left font-black">Delivery Date</th>
                      <th className="px-3 py-3 text-left font-black">Invoice Number</th>
                      <th className="px-3 py-3 text-left font-black">Truck Number</th>
                      <th className="px-3 py-3 text-left font-black">Type of Truck</th>
                      <th className="px-3 py-3 text-left font-black">From Location</th>
                      <th className="px-3 py-3 text-left font-black">To Location</th>
                      <th className="px-3 py-3 text-right font-black">QTY(T)</th>
                      <th className="px-3 py-3 text-right font-black">Unit Price</th>
                      <th className="px-3 py-3 text-right font-black">Total Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {viewStatementRows.map((row, index) => (
                      <tr key={row.id} className="border-b border-slate-100 odd:bg-white even:bg-slate-50">
                        <td className="px-3 py-3 font-bold">{index + 1}</td>
                        <td className="px-3 py-3">{formatDate(row.deliveryDate)}</td>
                        <td className="px-3 py-3">{row.invoiceNo}</td>
                        <td className="px-3 py-3 font-bold">{row.truckNo}</td>
                        <td className="px-3 py-3">{truckTypeLabel(row.truckType)}</td>
                        <td className="px-3 py-3">{row.fromLocation}</td>
                        <td className="px-3 py-3">{row.toLocation}</td>
                        <td className="px-3 py-3 text-right font-bold">{Number(row.qtyTon || 0).toFixed(5)}T</td>
                        <td className="px-3 py-3 text-right">$ {unitMoney(row.companyUnitPrice)}</td>
                        <td className="px-3 py-3 text-right font-black">$ {money(row.companyTotalAmount)}</td>
                      </tr>
                    ))}
                    {viewStatementRows.length === 0 && (
                      <tr>
                        <td className="px-3 py-6 text-center text-sm font-bold text-slate-500" colSpan="10">No delivery rows in this statement.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}

          {!selectedViewStatement && !showStatementWorkspace && !selectedStatement && (() => {
            const svgR = 54;
            const svgCirc = 2 * Math.PI * svgR;
            const total = statementCounts.total;
            const craneFrac = total > 0 ? statementCounts.withCrane / total : 0;
            const nocrFrac = total > 0 ? statementCounts.withoutCrane / total : 0;
            const monthLabel = statementCounts.month
              ? new Date(statementCounts.month + "-01").toLocaleString("default", { month: "long", year: "numeric" })
              : "";
            return (
              <Panel className="lg:col-span-2">
                <p className="mb-4 text-xs font-black uppercase tracking-wide text-slate-500">{monthLabel} — Statement Overview</p>
                <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
                  <div className="relative flex-shrink-0">
                    <svg width="160" height="160" viewBox="0 0 160 160">
                      <circle cx="80" cy="80" r={svgR} fill="none" stroke="#e2e8f0" strokeWidth="26" />
                      {craneFrac > 0 && (
                        <circle cx="80" cy="80" r={svgR} fill="none" stroke="#0d9488" strokeWidth="26"
                          strokeDasharray={`${craneFrac * svgCirc} ${svgCirc}`}
                          transform="rotate(-90 80 80)" strokeLinecap="butt" />
                      )}
                      {nocrFrac > 0 && (
                        <circle cx="80" cy="80" r={svgR} fill="none" stroke="#3b82f6" strokeWidth="26"
                          strokeDasharray={`${nocrFrac * svgCirc} ${svgCirc}`}
                          transform={`rotate(${-90 + craneFrac * 360} 80 80)`} strokeLinecap="butt" />
                      )}
                      <text x="80" y="73" textAnchor="middle" fontSize="28" fontWeight="900" fill="#0f172a">{total}</text>
                      <text x="80" y="92" textAnchor="middle" fontSize="11" fontWeight="700" fill="#64748b" letterSpacing="1">TOTAL</text>
                    </svg>
                  </div>
                  <div className="flex flex-1 flex-col gap-3 w-full">
                    <div className="flex items-center gap-4 rounded-xl bg-teal-50 border border-teal-100 px-4 py-3">
                      <div className="h-4 w-4 rounded-sm bg-teal-600 flex-shrink-0" />
                      <div className="flex-1">
                        <div className="text-xs font-black uppercase tracking-wide text-teal-700">Crane Statements</div>
                        <div className="text-2xl font-black text-teal-950">{statementCounts.withCrane}</div>
                        <div className="text-xs font-bold text-teal-600 mt-0.5">${statementCounts.craneAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-lg font-black text-teal-700">{total > 0 ? Math.round(craneFrac * 100) : 0}%</div>
                        <div className="text-xs font-bold text-teal-500">of count</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 rounded-xl bg-sky-50 border border-sky-100 px-4 py-3">
                      <div className="h-4 w-4 rounded-sm bg-blue-500 flex-shrink-0" />
                      <div className="flex-1">
                        <div className="text-xs font-black uppercase tracking-wide text-blue-700">No Crane Statements</div>
                        <div className="text-2xl font-black text-blue-950">{statementCounts.withoutCrane}</div>
                        <div className="text-xs font-bold text-blue-600 mt-0.5">${statementCounts.noCraneAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-lg font-black text-blue-600">{total > 0 ? Math.round(nocrFrac * 100) : 0}%</div>
                        <div className="text-xs font-bold text-blue-400">of count</div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between rounded-xl bg-slate-50 border border-slate-200 px-4 py-2.5">
                      <div className="text-xs font-black uppercase tracking-wide text-slate-600">Total Revenue</div>
                      <div className="text-xl font-black text-slate-900">${statementCounts.totalAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                    </div>
                  </div>
                </div>
              </Panel>
            );
          })()}

          {!selectedViewStatement && !showStatementWorkspace && !selectedStatement && (
            <Panel id="all-statements-panel" className="lg:col-span-2">
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="text-lg font-black tracking-tight">All Statements</h2>
                <span className="w-fit rounded-full bg-slate-100 px-3 py-1 text-sm font-black text-slate-600">
                  Crane {statementCounts.withCrane} | No Crane {statementCounts.withoutCrane} | Total {statementCounts.total}
                </span>
              </div>
              {isAdmin && (
                <div className={`mb-4 flex flex-col gap-3 rounded-2xl border p-3 sm:flex-row sm:items-center ${savedDriveFolder ? "border-emerald-200 bg-emerald-50/70" : "border-slate-200 bg-slate-50"}`}>
                  <span className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl ${savedDriveFolder ? "bg-emerald-100 text-emerald-700" : "bg-white text-slate-500"}`}>
                    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M8 13h8"/><path d="m13 10 3 3-3 3"/></svg>
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-black text-slate-900">Google Drive PDFs</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-black uppercase ${savedDriveFolder ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>{savedDriveFolder ? "Connected" : "Not connected"}</span>
                    </div>
                    <div className="mt-0.5 truncate text-xs font-bold text-slate-600" title={savedDriveFolder?.name || ""}>
                      {savedDriveFolder ? `${monthName(reportMonth)} PDF Folder` : `Connect a Google Drive folder for ${monthName(reportMonth)}`}
                    </div>
                    {savedDriveFolder && <div className="mt-0.5 text-[11px] font-bold text-emerald-700">{linkedDrivePdfCount} of {monthStatements.length} statement PDFs linked</div>}
                  </div>
                  <button type="button" onClick={openDriveFolderSync}
                    className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-black transition sm:flex-shrink-0 ${savedDriveFolder ? "border-emerald-300 bg-white text-emerald-700 hover:border-emerald-500 hover:bg-emerald-100" : "border-teal-700 bg-teal-700 text-white hover:bg-teal-800"}`}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4v6h6"/><path d="M20 20v-6h-6"/><path d="M5.1 15a8 8 0 0 0 13.2 2.9L20 14"/><path d="M18.9 9A8 8 0 0 0 5.7 6.1L4 10"/></svg>
                    {savedDriveFolder ? "Sync PDFs" : "Connect Folder"}
                  </button>
                </div>
              )}
              <div className="grid gap-3 md:grid-cols-2">
                <MonthPicker label="Statement Month" className="sm:w-full" value={reportMonth} onChange={(e) => setReportMonth(e.target.value)} />
                <Field label="Statement No">
                  <Input
                    placeholder="Search statement number"
                    value={filters.statementNumber}
                    onChange={(e) => setFilters({ ...filters, statementNumber: e.target.value })}
                  />
                </Field>
              </div>
              <div className="mt-4 overflow-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[420px] border-collapse text-sm">
                  <thead className="bg-slate-900 text-white">
                    <tr>
                      <th className="px-3 py-2.5 text-left font-black">Statement</th>
                      <th className="hidden lg:table-cell px-3 py-2.5 text-center font-black">Created</th>
                      <th className="hidden sm:table-cell px-3 py-2.5 text-center font-black">Type</th>
                      <th className="px-3 py-2.5 text-center font-black">Status</th>
                      <th className="hidden sm:table-cell px-3 py-2.5 text-center font-black">Rows</th>
                      <th className="px-3 py-2.5 text-right font-black">Amount</th>
                      {isAdmin && <th className="hidden w-[150px] md:table-cell px-3 py-2.5 text-center font-black">Pay Month</th>}
                      <th className="px-3 py-2.5 text-center font-black">Document Link</th>
                      <th className="px-3 py-2.5 text-right font-black">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStatements.length === 0 && (
                      <tr><td colSpan="99" className="px-4 py-8 text-center text-sm font-bold text-slate-400">No statements for this month.</td></tr>
                    )}
                    {filteredStatements.map((statement) => {
                      const statusCls = statement.isManual
                        ? "bg-orange-100 text-orange-700"
                        : statement.status === "Draft" ? "bg-amber-100 text-amber-800"
                        : statement.status === "Exported" ? "bg-sky-100 text-sky-800"
                        : statement.status === "Finished" ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-100 text-slate-600";
                      const statusLabel = statement.isManual ? "Manual" : statement.status;
                      const isActive = statement.id === selectedStatementId;
                      return (
                        <tr key={statement.id} className={`border-b border-slate-100 transition ${isActive ? "bg-teal-50" : "odd:bg-white even:bg-slate-50/60 hover:bg-slate-100"}`}>
                          <td className="px-3 py-2.5 font-black text-slate-800">
                            {statement.statementNumber}
                          </td>
                          <td className="hidden lg:table-cell px-3 py-2.5 text-center whitespace-nowrap text-xs font-semibold tabular-nums text-slate-500" title={statement.createdAt ? formatCambodiaDateTime(statement.createdAt) : "Creation date unavailable"}>
                            {statement.createdAt ? formatCambodiaDateTime(statement.createdAt) : "—"}
                          </td>
                          <td className="hidden sm:table-cell px-3 py-2.5 text-center">
                            {!statement.isManual && (
                              <span className={`rounded-full px-2 py-0.5 text-xs font-black ${statement.truckType === "With Crane" ? "bg-teal-100 text-teal-800" : "bg-sky-100 text-sky-800"}`}>
                                {truckTypeLabel(statement.truckType)}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <span className={`rounded-full px-2 py-0.5 text-xs font-black ${statusCls}`}>{statusLabel}</span>
                          </td>
                          <td className="hidden sm:table-cell px-3 py-2.5 text-center tabular-nums text-slate-600">
                            {statement.isManual ? "—" : `${statement.rowCount}/30`}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums font-black text-slate-800">
                            ${money(statement.companyTotalAmount)}
                          </td>
                          {isAdmin && (
                            <td className="hidden min-w-[150px] md:table-cell px-3 py-2.5 text-center">
                              <button type="button"
                                onClick={() => { setAssignModal(statement); setAssignMonth(statement.paymentMonth || currentMonth()); }}
                                title={statement.paymentMonth ? `Change payment month from ${monthName(statement.paymentMonth)}` : "Assign a payment month"}
                                className={`mx-auto inline-flex min-w-[126px] items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left transition ${statement.paymentMonth ? "border-teal-200 bg-teal-50 text-teal-800 hover:border-teal-500 hover:bg-teal-100" : "border-dashed border-slate-300 bg-white text-slate-600 hover:border-teal-500 hover:text-teal-700"}`}>
                                <span className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg ${statement.paymentMonth ? "bg-teal-100" : "bg-slate-100"}`}>
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="3"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                </span>
                                <span className="min-w-0">
                                  <span className="block text-[9px] font-black uppercase tracking-wide opacity-60">{statement.paymentMonth ? "Assigned" : "Pay month"}</span>
                                  <span className="block whitespace-nowrap text-xs font-black">{compactMonthName(statement.paymentMonth)}</span>
                                </span>
                              </button>
                            </td>
                          )}
                          <td className="px-3 py-2.5 text-center">
                            {statement.drivePdfUrl ? (
                              <div className="flex flex-col items-center gap-1">
                                <div className="flex items-center justify-center gap-1.5">
                                  <button type="button" onClick={() => openDrivePdf(statement)} title="Open linked PDF" aria-label={`Open linked PDF for Statement ${statement.statementNumber}`}
                                    className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2.5 text-xs font-black text-teal-800 transition hover:border-teal-400 hover:bg-teal-100">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>
                                    Open PDF
                                  </button>
                                  <button type="button" disabled={removingDriveLinkId === statement.id} onClick={() => removeDriveLink(statement)} title="Remove PDF link" aria-label={`Remove PDF link from Statement ${statement.statementNumber}`}
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-sm transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-100 disabled:cursor-wait disabled:opacity-60">
                                    {removingDriveLinkId === statement.id ? (
                                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-rose-600" />
                                    ) : (
                                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m10 13.5 4-4"/><path d="M7.5 16a4.5 4.5 0 0 1 0-6.4l2.1-2.1a4.5 4.5 0 0 1 6.4 0"/><path d="M16.5 8a4.5 4.5 0 0 1 0 6.4l-2.1 2.1a4.5 4.5 0 0 1-6.4 0"/><path d="m3 3 18 18"/></svg>
                                    )}
                                  </button>
                                </div>
                                <span className="max-w-[160px] truncate text-[11px] font-bold text-slate-500" title={statement.drivePdfOriginalName || `${statement.statementNumber}.pdf`}>
                                  {statement.drivePdfOriginalName || `${statement.statementNumber}.pdf`}
                                </span>
                              </div>
                            ) : statement.hasScannedPdf ? (
                              <div className="flex flex-col items-center gap-1">
                                <div className="flex items-center justify-center gap-1.5">
                                  <button type="button" onClick={() => handlePdfView(statement)} title="Open uploaded PDF" aria-label={`Open uploaded PDF for Statement ${statement.statementNumber}`}
                                    className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2.5 text-xs font-black text-teal-800 transition hover:border-teal-400 hover:bg-teal-100">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>
                                    Open PDF
                                  </button>
                                  <button type="button" disabled={removingUploadedPdfId === statement.id} onClick={() => removeUploadedPdf(statement)} title="Remove uploaded PDF" aria-label={`Remove uploaded PDF from Statement ${statement.statementNumber}`}
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-sm transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-100 disabled:cursor-wait disabled:opacity-60">
                                    {removingUploadedPdfId === statement.id ? (
                                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-rose-600" />
                                    ) : (
                                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m10 13.5 4-4"/><path d="M7.5 16a4.5 4.5 0 0 1 0-6.4l2.1-2.1a4.5 4.5 0 0 1 6.4 0"/><path d="M16.5 8a4.5 4.5 0 0 1 0 6.4l-2.1 2.1a4.5 4.5 0 0 1-6.4 0"/><path d="m3 3 18 18"/></svg>
                                    )}
                                  </button>
                                </div>
                                <span className="max-w-[160px] truncate text-[11px] font-bold text-slate-500" title={statement.scannedPdfOriginalName || "Scanned PDF"}>
                                  {statement.scannedPdfOriginalName || "Scanned PDF"}
                                </span>
                              </div>
                            ) : (
                              <button type="button" onClick={() => startDriveLink(statement)} title="Add Google Drive link" aria-label={`Add Google Drive link to Statement ${statement.statementNumber}`}
                                className="mx-auto inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-dashed border-teal-300 bg-white px-3 text-xs font-black text-teal-800 transition hover:border-teal-600 hover:bg-teal-50">
                                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.1.1l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1"/><path d="M14 11a5 5 0 0 0-7.1-.1l-2 2A5 5 0 0 0 12 20l1.1-1.1"/><path d="M19 16v6m-3-3h6"/></svg>
                                Add link
                              </button>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center justify-end gap-1">
                              <button type="button" onClick={() => viewStatement(statement)}
                                className="hidden sm:block rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:border-teal-600 hover:text-teal-700 transition">View</button>
                              {isAdmin && (statement.rowCount > 0 || statement.isManual) && (
                                <select
                                  aria-label={`Export Statement ${statement.statementNumber}`}
                                  value=""
                                  onChange={(event) => {
                                    if (event.target.value) exportStatementFile(statement, event.target.value);
                                    event.target.value = "";
                                  }}
                                  className="min-h-8 cursor-pointer appearance-none rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 transition hover:border-teal-600 hover:text-teal-700 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                                >
                                  <option value="" disabled>Export ▾</option>
                                  <option value="xls">Excel (.xlsx)</option>
                                  <option value="pdf">PDF</option>
                                </select>
                              )}
                              <button type="button" onClick={() => openStatement(statement)}
                                className="rounded-lg border border-teal-700 bg-teal-700 px-2.5 py-1 text-xs font-bold text-white hover:bg-teal-800 transition">Edit</button>
                              {isAdmin && (
                                <button type="button" onClick={() => deleteStatement(statement)}
                                  className="flex items-center justify-center rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-red-600 hover:bg-red-100 transition"
                                  title="Delete statement">
                                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}

          {showStatementWorkspace && !selectedStatement && (
            <Panel id="statement-form-panel" className="lg:col-span-2">
              <h2 className="mb-4 text-lg font-black tracking-tight">Create {truckTypeLabel(entryTruckType)} Statement</h2>
              <form className="grid gap-3 md:grid-cols-2 xl:grid-cols-4" onSubmit={saveStatement}>
                <Field label="Month">
                  <Input type="month" required value={statementForm.month}
                    onChange={async (event) => {
                      const month = event.target.value;
                      setStatementForm((current) => ({ ...current, month }));
                      if (!statementForm.id && month) {
                        try { const statementNumber = await getNextStatementNumber(month); setStatementForm((current) => ({ ...current, month, statementNumber })); }
                        catch (err) { flash(err.message, "error"); }
                      }
                    }} />
                </Field>
                <Field label="Truck Type"><Input value={truckTypeLabel(entryTruckType)} disabled readOnly /></Field>
                <Field label="Statement No"><Input type="number" min="1" required placeholder="Statement number" value={statementForm.statementNumber} onChange={(e) => setStatementForm({ ...statementForm, statementNumber: e.target.value })} /></Field>
                <Field label="Statement Date"><Input type="date" required value={statementForm.statementDate} onChange={(e) => setStatementForm({ ...statementForm, statementDate: e.target.value })} /></Field>
                <div className="flex flex-wrap items-end gap-2 md:col-span-2 xl:col-span-4">
                  <Button type="submit">Create Statement</Button>
                  <Button type="button" variant="secondary" onClick={backToStatementList}>Cancel</Button>
                </div>
              </form>
            </Panel>
          )}

          {selectedStatement && (
            <>
              {/* ── Compact statement info bar ─────────────────────────────── */}
              <div className="lg:col-span-2 rounded-2xl bg-slate-900 px-4 py-3 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <button type="button" onClick={backToStatementList}
                    className="flex items-center gap-1.5 text-sm font-black text-slate-400 hover:text-white transition shrink-0">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5"/><polyline points="12 19 5 12 12 5"/></svg>
                    Back
                  </button>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-black text-white">Stmt {selectedStatement.statementNumber}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-black ${selectedStatement.truckType === "With Crane" ? "bg-teal-500/20 text-teal-300" : "bg-sky-500/20 text-sky-300"}`}>{truckTypeLabel(selectedStatement.truckType)}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-black ${selectedStatement.status === "Draft" ? "bg-amber-500/20 text-amber-300" : selectedStatement.status === "Finished" ? "bg-emerald-500/20 text-emerald-300" : "bg-sky-500/20 text-sky-300"}`}>{selectedStatement.status}</span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span className="text-slate-300 font-bold">{statementRows.length}/30</span>
                    <span className="text-slate-300 font-bold">{totals.qty.toFixed(3)}T</span>
                    <span className="text-white font-black">${money(totals.amount)}</span>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button type="button" onClick={() => setExpandStatementEdit((v) => !v)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-black transition ${expandStatementEdit ? "border-slate-500 bg-slate-700 text-white" : "border-slate-700 text-slate-400 hover:border-slate-500 hover:text-white"}`}>
                      {expandStatementEdit ? "Hide" : "Edit"}
                    </button>
                    {!isDraft && <button type="button" onClick={reopenStatement} className="rounded-lg border border-amber-800 px-3 py-1.5 text-xs font-black text-amber-300 hover:border-amber-600 transition">Reopen</button>}
                    {canFinishStatement && <button type="button" onClick={finishStatement} className="rounded-lg border border-emerald-700 bg-emerald-600 px-3 py-1.5 text-xs font-black text-white hover:bg-emerald-500 transition">Finish</button>}
                  </div>
                </div>
              </div>

              {/* ── Collapsible statement edit form ───────────────────────── */}
              {expandStatementEdit && (
                <Panel className="lg:col-span-2">
                  <h2 className="mb-3 text-base font-black tracking-tight text-slate-700">Statement Details</h2>
                  <form className="grid gap-3 md:grid-cols-2 xl:grid-cols-4" onSubmit={saveStatement}>
                    <Field label="Month">
                      <Input type="month" required value={statementForm.month}
                        onChange={async (event) => {
                          const month = event.target.value;
                          setStatementForm((current) => ({ ...current, month }));
                          if (!statementForm.id && month) {
                            try { const statementNumber = await getNextStatementNumber(month); setStatementForm((current) => ({ ...current, month, statementNumber })); }
                            catch (err) { flash(err.message, "error"); }
                          }
                        }} />
                    </Field>
                    <Field label="Truck Type"><Input value={truckTypeLabel(entryTruckType)} disabled readOnly /></Field>
                    <Field label="Statement No"><Input type="number" min="1" required value={statementForm.statementNumber} onChange={(e) => setStatementForm({ ...statementForm, statementNumber: e.target.value })} /></Field>
                    <Field label="Statement Date"><Input type="date" required value={statementForm.statementDate} onChange={(e) => setStatementForm({ ...statementForm, statementDate: e.target.value })} /></Field>
                    <div className="flex flex-wrap gap-2 md:col-span-2 xl:col-span-4">
                      <Button type="submit">Save Changes</Button>
                      <Button type="button" variant="secondary" onClick={() => setExpandStatementEdit(false)}>Close</Button>
                    </div>
                  </form>
                </Panel>
              )}

              <Panel className="lg:col-span-2">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-black tracking-tight">{isEditingDelivery ? "Edit Delivery Row" : "Delivery Entry"}</h2>
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">
                    Stmt {selectedStatement.statementNumber} · {statementRows.length}/30
                  </span>
                </div>
                <form ref={deliveryFormRef} className="grid gap-3 md:grid-cols-2 xl:grid-cols-4" onSubmit={saveDelivery}>
                  <Field label="Delivery Date">
                    <DeliveryDateInput
                      disabled={!canEditRows}
                      style={activeField === "deliveryDate" ? { backgroundColor: "#fef08a" } : {}}
                      onFocus={() => setActiveField("deliveryDate")}
                      onBlur={() => setActiveField("")}
                      value={deliveryForm.deliveryDate}
                      onChange={(deliveryDate) => setDeliveryForm({ ...deliveryForm, deliveryDate })}
                    />
                  </Field>
                  <Field label={
                    <span className="flex items-center justify-between">
                      <span>Invoice No</span>
                      <span className={`normal-case tracking-normal tabular-nums ${deliveryForm.invoiceNo.length === 10 ? "text-emerald-600" : deliveryForm.invoiceNo.length > 0 ? "text-amber-600" : "text-slate-400"}`}>
                        {deliveryForm.invoiceNo.length}/10
                      </span>
                    </span>
                  }>
                    <Input
                      ref={invoiceInputRef}
                      required
                      disabled={!canEditRows}
                      inputMode="numeric"
                      maxLength="10"
                      pattern="[0-9]{10}"
                      placeholder="10 digit number"
                      style={activeField === "invoiceNo" ? { backgroundColor: "#fef08a" } : {}}
                      onFocus={() => setActiveField("invoiceNo")}
                      onBlur={() => setActiveField("")}
                      value={deliveryForm.invoiceNo}
                      onChange={(e) => {
                        const val = e.target.value.replace(/\D/g, "").slice(0, 10);
                        setDeliveryForm({ ...deliveryForm, invoiceNo: val });
                        if (val.length === 10) truckInputRef.current?.focus();
                      }}
                    />
                  </Field>
                  <Field label="Truck No">
                    <Input
                      ref={truckInputRef}
                      list="delivery-truck-options"
                      required
                      disabled={!canEditRows}
                      placeholder="Type truck"
                      style={activeField === "truckNo" ? { backgroundColor: "#fef08a" } : {}}
                      onFocus={() => setActiveField("truckNo")}
                      onBlur={() => {
                        setActiveField("");
                        if (deliveryForm.truckNo && (truckMissing || truckTypeMismatch)) {
                          setTimeout(() => truckInputRef.current?.focus(), 0);
                        }
                      }}
                      value={deliveryForm.truckNo}
                      onChange={(e) => setDeliveryForm({ ...deliveryForm, truckNo: e.target.value.toUpperCase() })}
                    />
                    <datalist id="delivery-truck-options">
                      {truckOptions.map((truck) => <option key={truck.truckNo} value={truck.truckNo} />)}
                    </datalist>
                  </Field>
                  <Field label="To Location">
                    <Input
                      list="delivery-location-options"
                      required
                      disabled={!canEditRows}
                      placeholder="Type location"
                      style={activeField === "toLocation" ? { backgroundColor: "#fef08a" } : {}}
                      onFocus={() => setActiveField("toLocation")}
                      onBlur={() => setActiveField("")}
                      value={deliveryForm.toLocation}
                      onChange={(e) => {
                        const toLocation = e.target.value;
                        const toProvinceId = inferProvinceId(toLocation) || "";
                        setDeliveryForm({ ...deliveryForm, toLocation, toProvinceId });
                        if (toProvinceId) requestAnimationFrame(() => qtyTonInputRef.current?.focus());
                      }}
                    />
                    <datalist id="delivery-location-options">
                      {locations.map((location) => <option key={location} value={location} />)}
                    </datalist>
                  </Field>
                  <Field label="Destination Province">
                    <Select
                      disabled={!canEditRows || !data.provinceFieldsAvailable}
                      value={deliveryForm.toProvinceId || inferProvinceId(deliveryForm.toLocation) || ""}
                      onChange={(e) => setDeliveryForm({ ...deliveryForm, toProvinceId: e.target.value })}
                    >
                      <option value="">Choose province</option>
                      {provinces.map((province) => <option key={province.id} value={province.id}>{province.name} — {province.km}</option>)}
                    </Select>
                    {!data.provinceFieldsAvailable && <p className="mt-1 text-xs font-medium text-amber-700">Run the province migration to save province selections. Existing location and price behavior is unchanged.</p>}
                  </Field>
                  {isEditingDelivery && (
                    <Field label="From Location">
                      <Select
                        required
                        disabled={!canEditRows}
                        style={activeField === "fromLocation" ? { backgroundColor: "#fef08a" } : {}}
                        onFocus={() => setActiveField("fromLocation")}
                        onBlur={() => setActiveField("")}
                        value={deliveryForm.fromLocation}
                        onChange={(e) => setDeliveryForm({ ...deliveryForm, fromLocation: e.target.value, fromProvinceId: getWarehouseProvinceId(e.target.value) || "" })}
                      >
                        <option value="Warehouse-09">Warehouse-09</option>
                        <option value="GS01">GS01</option>
                      </Select>
                    </Field>
                  )}
                  <Field label="QTY(T)">
                    <Input ref={qtyTonInputRef} type="number" step="0.00001" min="0.00001" max="30" required disabled={!canEditRows} style={qtyTonError ? { borderColor: "#ef4444", backgroundColor: "#fef2f2" } : activeField === "qtyTon" ? { backgroundColor: "#fef08a" } : {}} onFocus={() => setActiveField("qtyTon")} onBlur={() => setActiveField("")} value={deliveryForm.qtyTon} onChange={(e) => setDeliveryForm({ ...deliveryForm, qtyTon: e.target.value })} />
                    {qtyTonError && <div className="mt-1 text-[11px] font-black text-red-600">{qtyTonError}</div>}
                    {selectedPrice && qtyTonValid && (
                      <div className="mt-1 text-[11px] font-black text-teal-700">
                        {Number(deliveryForm.qtyTon).toFixed(3)}T × ${unitMoney(selectedPrice.companyUnitPrice)} = <span className="text-teal-900">${money(Number(deliveryForm.qtyTon) * Number(selectedPrice.companyUnitPrice))}</span>
                      </div>
                    )}
                  </Field>
                  <Field label="Unit Price"><Input disabled value={selectedPrice ? `$${unitMoney(selectedPrice.companyUnitPrice)}` : ""} readOnly /></Field>
                  {(duplicateInvoice || truckMissing || truckTypeMismatch || missingPrice) && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-900 md:col-span-2 xl:col-span-4">
                      {duplicateInvoice && <div>Invoice already exists in Statement {duplicateInvoiceStatement?.statementNumber ?? "unknown"}. Check before saving.</div>}
                      {truckMissing && <div>Truck number does not exist or is inactive.</div>}
                      {truckTypeMismatch && <div>This truck belongs to {truckTypeLabel(selectedTruck.truckType)}, so it cannot be saved inside a {truckTypeLabel(selectedStatement.truckType)} statement.</div>}
                      {missingPrice && <div>No active price found for this location and delivery date. Add the price in Setup before saving.</div>}
                    </div>
                  )}
                  <div className="flex flex-wrap items-end gap-2 md:col-span-2">
                    <Button type="submit" disabled={!canSaveDelivery}>{isEditingDelivery ? "Update Row" : "Save Delivery"}</Button>
                    <Button type="button" variant="secondary" onClick={() => resetDeliveryForm()}>Cancel</Button>
                    {isDraft && (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={finishStatement}
                        disabled={!canFinishStatement}
                        title={canFinishStatement ? "Finish this statement" : "Add at least one delivery row before finishing"}
                      >
                        Finish
                      </Button>
                    )}
                  </div>
                </form>
              </Panel>

          <Panel className="lg:col-span-2">
            <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
              <h2 className="text-lg font-black tracking-tight">Current Statement Rows</h2>
              <div className="flex flex-wrap items-center gap-3 text-sm font-black text-slate-600">
                <span>QTY: {totals.qty.toFixed(4)}T</span>
                <span>Total: ${money(totals.amount)}</span>
                {statementRows.some((r) => r.highlighted) && (
                  <Button type="button" variant="secondary" onClick={clearHighlights}>Clear Highlights</Button>
                )}
              </div>
            </div>
            {(() => {
              const count = statementRows.length;
              const pct = Math.round((count / 30) * 100);
              const barColor = count >= 29 ? "bg-red-500" : count >= 25 ? "bg-amber-400" : "bg-teal-500";
              const textColor = count >= 29 ? "text-red-700" : count >= 25 ? "text-amber-700" : "text-slate-500";
              return (
                <div className="mb-3">
                  <div className="flex items-center justify-between mb-1">
                    <span className={`text-xs font-black ${textColor}`}>
                      {count} / 30 rows {count >= 29 ? "— Full! Start a new statement." : count >= 25 ? "— Almost full" : ""}
                    </span>
                    <span className="text-xs font-bold text-slate-400">{pct}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div className={`h-full rounded-full transition-all duration-300 ${barColor}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })()}
            <div className="overflow-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[1100px] border-collapse bg-white text-sm">
                <thead className="bg-slate-900 text-white">
                  <tr>
                    {["No", "Delivery Date", "Invoice Number", "Truck Number", "Type of Truck", "From Location", "To Location", "QTY(T)", "Unit Price", "Total Amount"].map((heading) => (
                      <th key={heading} className="border-b border-slate-800 px-3 py-3 text-left font-black">{heading}</th>
                    ))}
                    <th className="border-b border-slate-800 px-3 py-3 text-left font-black">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {statementRows.map((row, index) => (
                    <tr key={row.id} className={`border-b border-slate-100 transition ${deliveryForm.id === row.id ? "bg-teal-50" : row.highlighted ? "bg-yellow-100" : "odd:bg-white even:bg-slate-50 hover:bg-sky-50"}`}>
                      <td className="px-3 py-3">{index + 1}</td>
                      <td className="px-3 py-3 text-center">{formatDate(row.deliveryDate)}</td>
                      <td className="px-3 py-3">{row.invoiceNo}</td>
                      <td className="px-3 py-3 font-bold">{row.truckNo}</td>
                      <td className="px-3 py-3">{truckTypeLabel(row.truckType)}</td>
                      <td className="px-3 py-3">{row.fromLocation}</td>
                      <td className="px-3 py-3">{row.toLocation}</td>
                      <td className="px-3 py-3 text-right font-bold">{Number(row.qtyTon).toFixed(5)}T</td>
                      <td className="px-3 py-3 text-right">$ {unitMoney(row.companyUnitPrice)}</td>
                      <td className="px-3 py-3 text-right font-bold">$ {money(row.companyTotalAmount)}</td>
                      <td className="px-3 py-3">
                        <div className="flex gap-2">
                          <Button type="button" variant="secondary" onClick={() => editDelivery(row)} disabled={!isDraft}>Edit</Button>
                          <Button type="button" variant="danger" onClick={() => deleteDelivery(row)} disabled={!isDraft}>Delete</Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
            </>
          )}
        </main>
  );
}
