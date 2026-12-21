import { createServer } from "node:http";
import { readFile, writeFile, mkdir, rename, readdir, unlink, mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import ExcelJS from "exceljs";
import { locationReportWorkbook } from "./lib/location-report-export.js";
import {
  money, unitMoney, formatDotDate, currentLocalDate, slug, numericMonthFilePart, monthLabel, truckTypeLabel, statementExportFileName, accountingWorkbook, salaryWorkbook, salaryPdf, monthlyTruckPerformance, priceComparisonWorkbook, priceComparisonPdf, dashboardExport, statementDeadlineWorkbook, statementDeadlinePdf, buildZip, drawRect, drawText, readJpegInfo, buildPdf, tablePdf, statementPdf, dashboardPdf,
  PDF_PAGE_WIDTH, PDF_PAGE_HEIGHT, PDF_PAGE_MARGIN
} from "./lib/exports.js";
import { sendJson, sendText, readBody, parseQuery } from "./lib/http.js";
import { isAuthEnabled, safeEqual, hashPassword, verifyPassword, createSession, getSessionRole, getAuthorizedRole, getClientIp, isRateLimited, recordFailedLogin, isAuthorized, requestAuth, clearLoginAttempts, deleteSession, deleteUserSessions, appUsername, appPassword } from "./lib/auth.js";
import { normalizeText, normalizeCode, normalizeLocationName, fromLocationMatchKey, locationMatchKey, locationBaseKey, toNumber, roundMoney, monthFromDate, effectiveDateOf, findEffectivePrice, priceRouteKey, applyEffectivePriceToDelivery, validateQtyTon } from "./lib/calc.js";
import { buildDriveFolderPreview, listGoogleDriveFolderPdfs } from "./lib/google-drive.js";
import { buildMonthlyBundle } from "./lib/monthly-bundle.js";
import { resolveGarageFee } from "./lib/garage-fees.js";
import { cambodiaDateParts, nextMonthlyBundleSchedule, retryDelayMs, scheduledBundleMonth, scheduledCashBalanceMonth } from "./lib/monthly-automation.js";
import { buildRecoveryArchive, inspectRecoveryArchive, recoveryChangeDue } from "./lib/recovery-backup.js";
import { DEFAULT_STATEMENT_DEADLINES, expandStatementDeadlineSchedule, statementDeadlineReminders, validateStatementDeadlineSchedule } from "./lib/statement-delivery.js";
import { getWarehouseProvinceId, inferProvinceId, isProvinceId } from "../shared/provinces.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const frontendDir = path.join(rootDir, "frontend");
const frontendDistDir = path.join(frontendDir, "dist");
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(rootDir, "backend");
const dataFile = path.join(dataDir, "data.json");
const dataTempFile = path.join(dataDir, "data.json.tmp");
const databaseFile = path.join(dataDir, "truck_delivery.db");
const backupDir = path.join(dataDir, "backups");
const recoveryBackupDir = path.join(dataDir, "recovery-backups");
const statementPdfDir = path.join(dataDir, "statement-pdfs");
const maxStatementPdfBytes = 50 * 1024 * 1024;
const port = Number(process.env.PORT || 5058);
const host = process.env.HOST || "0.0.0.0";
// "Production" = the real deployed site (Render sets NODE_ENV=production and RENDER).
// On localhost neither is set, so login stays optional there for convenience.
const isProduction = process.env.NODE_ENV === "production" || Boolean(process.env.RENDER);
let saveQueue = Promise.resolve();
let mutationQueue = Promise.resolve();


const craneCompanyPrices = [
  { toLocation: "Khan Kambol (PP)", distanceKm: 19, companyUnitPrice: 9.98 },
  { toLocation: "Khan Dangkao (PP)", distanceKm: 9, companyUnitPrice: 7.7 },
  { toLocation: "Khan Mean Chey (PP)", distanceKm: 14, companyUnitPrice: 8.08 },
  { toLocation: "Khan Chamkar Morn (PP)", distanceKm: 18, companyUnitPrice: 9.41 },
  { toLocation: "Khan Boeng Keng Kong (PP)", distanceKm: 18, companyUnitPrice: 9.41 },
  { toLocation: "Khan Doun Penh (PP)", distanceKm: 21, companyUnitPrice: 9.6 },
  { toLocation: "Khan 7 Makara (PP)", distanceKm: 21, companyUnitPrice: 9.6 },
  { toLocation: "Khan Tuol Kouk (PP)", distanceKm: 18, companyUnitPrice: 9.5 },
  { toLocation: "Khan Sen Sok (PP)", distanceKm: 24, companyUnitPrice: 9.88 },
  { toLocation: "Khan Russei Keo (PP)", distanceKm: 24, companyUnitPrice: 9.88 },
  { toLocation: "Khan Chba Ampeou (PP)", distanceKm: 20, companyUnitPrice: 8.65 },
  { toLocation: "Khan Posenchey (PP)", distanceKm: 29, companyUnitPrice: 10.26 },
  { toLocation: "Khan Prek Phnov (PP)", distanceKm: 30, companyUnitPrice: 12.26 },
  { toLocation: "Khan Chroy Changvar (PP)", distanceKm: 49, companyUnitPrice: 13.78 },
  { toLocation: "Takhmao (Kandal)", distanceKm: 11, companyUnitPrice: 7.6 },
  { toLocation: "Ang Snuol (Kandal)", distanceKm: 32, companyUnitPrice: 12.07 },
  { toLocation: "Saang (Kandal)", distanceKm: 25, companyUnitPrice: 10.55 },
  { toLocation: "Kandal Stueng (Kandal)", distanceKm: 8, companyUnitPrice: 7.79 },
  { toLocation: "Kien Svay (Kandal)", distanceKm: 27, companyUnitPrice: 10.26 },
  { toLocation: "Ponhea Leu (Kandal)", distanceKm: 53, companyUnitPrice: 13.68 },
  { toLocation: "Muk Kampoul (Kandal)", distanceKm: 47, companyUnitPrice: 13.11 },
  { toLocation: "Khsach Kandal (Kandal)", distanceKm: 50, companyUnitPrice: 13.3 },
  { toLocation: "Koh Thom (Kandal)", distanceKm: 54, companyUnitPrice: 13.78 },
  { toLocation: "Leukdek (Kandal)", distanceKm: 79, companyUnitPrice: 16.44 },
  { toLocation: "Lvea Em (Kandal)", distanceKm: 83, companyUnitPrice: 16.82 },
  { toLocation: "Kanh Chreach (Prey Veng)", distanceKm: 132, companyUnitPrice: 18.81 },
  { toLocation: "Kamchay Mea (Prey Veng)", distanceKm: 145, companyUnitPrice: 19.48 },
  { toLocation: "Mesang (Prey Veng)", distanceKm: 113, companyUnitPrice: 17.77 },
  { toLocation: "Kampong Trabek (Prey Veng)", distanceKm: 96, companyUnitPrice: 16.72 },
  { toLocation: "Svay Antor (Prey Veng)", distanceKm: 116, companyUnitPrice: 18.24 },
  { toLocation: "Baphnom (Prey Veng)", distanceKm: 88, companyUnitPrice: 16.25 },
  { toLocation: "Preah Sdach (Prey Veng)", distanceKm: 96, companyUnitPrice: 16.72 },
  { toLocation: "Sithor Kandal (Prey Veng)", distanceKm: 112, companyUnitPrice: 17.77 },
  { toLocation: "Pea Reang (Prey Veng)", distanceKm: 82, companyUnitPrice: 16.53 },
  { toLocation: "Po Rieng (Prey Veng)", distanceKm: 106, companyUnitPrice: 17.29 },
  { toLocation: "Peam Ro (Prey Veng)", distanceKm: 79, companyUnitPrice: 15.77 },
  { toLocation: "Peam Chor (Prey Veng)", distanceKm: 91, companyUnitPrice: 16.53 },
  { toLocation: "Prey Veng (Prey Veng)", distanceKm: 102, companyUnitPrice: 19.76 },
  { toLocation: "Rum Duol (S.Rieng)", distanceKm: 149, companyUnitPrice: 19.76 },
  { toLocation: "Svay Tiep (S.Rieng)", distanceKm: 158, companyUnitPrice: 20.33 },
  { toLocation: "Svay Rieng (S.Rieng)", distanceKm: 131, companyUnitPrice: 18.72 },
  { toLocation: "Svay Chrum (S.Rieng)", distanceKm: 120, companyUnitPrice: 18.15 },
  { toLocation: "Kompong Ro (S.Rieng)", distanceKm: 158, companyUnitPrice: 20.33 },
  { toLocation: "Bati (Takeo)", distanceKm: 23, companyUnitPrice: 9.88 },
  { toLocation: "Prey Kabas (Takeo)", distanceKm: 52, companyUnitPrice: 11.97 },
  { toLocation: "Angkor Borei (Takeo)", distanceKm: 70, companyUnitPrice: 15.77 },
  { toLocation: "Borei Chulsar (Takeo)", distanceKm: 96, companyUnitPrice: 19 },
  { toLocation: "Koh Andet (Takeo)", distanceKm: 92, companyUnitPrice: 18.81 },
  { toLocation: "Samrong (Takeo)", distanceKm: 38, companyUnitPrice: 12.35 },
  { toLocation: "Daun Keo (Takeo)", distanceKm: 56, companyUnitPrice: 13.78 },
  { toLocation: "Treang (Takeo)", distanceKm: 64, companyUnitPrice: 13.45 },
  { toLocation: "Kirivong (Takeo)", distanceKm: 97, companyUnitPrice: 19 },
  { toLocation: "Tram Kak (Takeo)", distanceKm: 77, companyUnitPrice: 15.39 },
  { toLocation: "Oudong (K.Speu)", distanceKm: 57, companyUnitPrice: 13.97 },
  { toLocation: "Thpong (K.Speu)", distanceKm: 93, companyUnitPrice: 17.39 },
  { toLocation: "Samrong Torng (K.Speu)", distanceKm: 60, companyUnitPrice: 13.97 },
  { toLocation: "Chbar Morn (K.Speu)", distanceKm: 52, companyUnitPrice: 13.4 },
  { toLocation: "Kong Pisei (K.Speu)", distanceKm: 43, companyUnitPrice: 13.68 },
  { toLocation: "Baset (K.Speu)", distanceKm: 62, companyUnitPrice: 15.01 },
  { toLocation: "Kampong Tralach (K.Chhnang)", distanceKm: 89, companyUnitPrice: 17.58 },
  { toLocation: "Kampong Siem (K.Cham)", distanceKm: 135, companyUnitPrice: 20.71 },
  { toLocation: "Batheay (K.Cham)", distanceKm: 81, companyUnitPrice: 16.53 }
];

const noCraneCompanyPrices = [
  { toLocation: "Khan Kambol (PP)", distanceKm: 19, companyUnitPrice: 10.93 },
  { toLocation: "Khan Dangkao (PP)", distanceKm: 9, companyUnitPrice: 8.65 },
  { toLocation: "Khan Mean Chey (PP)", distanceKm: 14, companyUnitPrice: 9.03 },
  { toLocation: "Khan Chamkar Morn (PP)", distanceKm: 18, companyUnitPrice: 10.45 },
  { toLocation: "Khan Boeng Keng Kong (PP)", distanceKm: 18, companyUnitPrice: 10.45 },
  { toLocation: "Khan Doun Penh (PP)", distanceKm: 21, companyUnitPrice: 10.55 },
  { toLocation: "Khan 7 Makara (PP)", distanceKm: 21, companyUnitPrice: 10.55 },
  { toLocation: "Khan Tuol Kouk (PP)", distanceKm: 18, companyUnitPrice: 10.45 },
  { toLocation: "Khan Sen Sok (PP)", distanceKm: 24, companyUnitPrice: 10.83 },
  { toLocation: "Khan Russei Keo (PP)", distanceKm: 24, companyUnitPrice: 10.83 },
  { toLocation: "Khan Chba Ampeou (PP)", distanceKm: 20, companyUnitPrice: 9.6 },
  { toLocation: "Khan Posenchey (PP)", distanceKm: 29, companyUnitPrice: 11.21 },
  { toLocation: "Khan Prek Phnov (PP)", distanceKm: 30, companyUnitPrice: 13.21 },
  { toLocation: "Khan Chroy Changvar (PP)", distanceKm: 49, companyUnitPrice: 14.73 },
  { toLocation: "Takhmao (Kandal)", distanceKm: 11, companyUnitPrice: 8.65 },
  { toLocation: "Ang Snuol (Kandal)", distanceKm: 32, companyUnitPrice: 13.21 },
  { toLocation: "Saang (Kandal)", distanceKm: 25, companyUnitPrice: 11.69 },
  { toLocation: "Kandal Stueng (Kandal)", distanceKm: 8, companyUnitPrice: 8.74 },
  { toLocation: "Kien Svay (Kandal)", distanceKm: 27, companyUnitPrice: 11.4 },
  { toLocation: "Ponhea Leu (Kandal)", distanceKm: 53, companyUnitPrice: 14.82 },
  { toLocation: "Muk Kampoul (Kandal)", distanceKm: 47, companyUnitPrice: 14.35 },
  { toLocation: "Khsach Kandal (Kandal)", distanceKm: 50, companyUnitPrice: 14.54 },
  { toLocation: "Koh Thom (Kandal)", distanceKm: 54, companyUnitPrice: 15.01 },
  { toLocation: "Leukdek (Kandal)", distanceKm: 79, companyUnitPrice: 17.77 },
  { toLocation: "Lvea Em (Kandal)", distanceKm: 83, companyUnitPrice: 18.24 },
  { toLocation: "Kanh Chreach (Prey Veng)", distanceKm: 132, companyUnitPrice: 14.73 },
  { toLocation: "Kamchay Mea (Prey Veng)", distanceKm: 145, companyUnitPrice: 14.73 },
  { toLocation: "Mesang (Prey Veng)", distanceKm: 113, companyUnitPrice: 14.73 },
  { toLocation: "Kampong Trabek (Prey Veng)", distanceKm: 96, companyUnitPrice: 14.73 },
  { toLocation: "Svay Antor (Prey Veng)", distanceKm: 116, companyUnitPrice: 14.73 },
  { toLocation: "Baphnom (Prey Veng)", distanceKm: 88, companyUnitPrice: 14.73 },
  { toLocation: "Preah Sdach (Prey Veng)", distanceKm: 96, companyUnitPrice: 14.73 },
  { toLocation: "Sithor Kandal (Prey Veng)", distanceKm: 112, companyUnitPrice: 14.73 },
  { toLocation: "Pea Reang (Prey Veng)", distanceKm: 82, companyUnitPrice: 14.73 },
  { toLocation: "Po Rieng (Prey Veng)", distanceKm: 106, companyUnitPrice: 14.73 },
  { toLocation: "Peam Ro (Prey Veng)", distanceKm: 79, companyUnitPrice: 14.73 },
  { toLocation: "Peam Chor (Prey Veng)", distanceKm: 91, companyUnitPrice: 14.73 },
  { toLocation: "Prey Veng (Prey Veng)", distanceKm: 102, companyUnitPrice: 14.73 },
  { toLocation: "Rum Duol (S.Rieng)", distanceKm: 149, companyUnitPrice: 14.96 },
  { toLocation: "Svay Tiep (S.Rieng)", distanceKm: 158, companyUnitPrice: 14.96 },
  { toLocation: "Chantrea (S.Rieng)", distanceKm: 170, companyUnitPrice: 14.96 },
  { toLocation: "Svay Rieng (S.Rieng)", distanceKm: 131, companyUnitPrice: 14.96 },
  { toLocation: "Svay Chrum (S.Rieng)", distanceKm: 120, companyUnitPrice: 14.96 },
  { toLocation: "Kompong Ro (S.Rieng)", distanceKm: 158, companyUnitPrice: 14.96 },
  { toLocation: "Bavet (S.Rieng)", distanceKm: 169, companyUnitPrice: 14.96 },
  { toLocation: "Bati (Takeo)", distanceKm: 23, companyUnitPrice: 10.93 },
  { toLocation: "Prey Kabas (Takeo)", distanceKm: 52, companyUnitPrice: 13.21 },
  { toLocation: "Angkor Borei (Takeo)", distanceKm: 70, companyUnitPrice: 17.1 },
  { toLocation: "Borei Chulsar (Takeo)", distanceKm: 96, companyUnitPrice: 19.48 },
  { toLocation: "Koh Andet (Takeo)", distanceKm: 92, companyUnitPrice: 19.29 },
  { toLocation: "Samrong (Takeo)", distanceKm: 38, companyUnitPrice: 13.49 },
  { toLocation: "Daun Keo (Takeo)", distanceKm: 56, companyUnitPrice: 15.01 },
  { toLocation: "Treang (Takeo)", distanceKm: 64, companyUnitPrice: 15.68 },
  { toLocation: "Kirivong (Takeo)", distanceKm: 97, companyUnitPrice: 19.57 },
  { toLocation: "Tram Kak (Takeo)", distanceKm: 77, companyUnitPrice: 16.72 },
  { toLocation: "Kep (Kep)", distanceKm: 151, companyUnitPrice: 20.81 },
  { toLocation: "Damnak Changoer (Kep)", distanceKm: 137, companyUnitPrice: 19.95 },
  { toLocation: "Angkor Chey (Kampot)", distanceKm: 91, companyUnitPrice: 17.39 },
  { toLocation: "Banteay Meas (Kampot)", distanceKm: 106, companyUnitPrice: 18.24 },
  { toLocation: "Chumkiri (Kampot)", distanceKm: 107, companyUnitPrice: 18.34 },
  { toLocation: "Chhouk (Kampot)", distanceKm: 94, companyUnitPrice: 17.67 },
  { toLocation: "Dong Tung (Kampot)", distanceKm: 110, companyUnitPrice: 18.53 },
  { toLocation: "Kampong Trach (Kampot)", distanceKm: 124, companyUnitPrice: 19.19 },
  { toLocation: "Tuek Chhu (Kampot)", distanceKm: 139, companyUnitPrice: 20.14 },
  { toLocation: "Oudong (K.Speu)", distanceKm: 57, companyUnitPrice: 14.25 },
  { toLocation: "Thpong (K.Speu)", distanceKm: 93, companyUnitPrice: 18.81 },
  { toLocation: "Samrong Torng (K.Speu)", distanceKm: 60, companyUnitPrice: 15.2 },
  { toLocation: "Chbar Morn (K.Speu)", distanceKm: 52, companyUnitPrice: 14.63 },
  { toLocation: "Kong Pisei (K.Speu)", distanceKm: 43, companyUnitPrice: 14.82 },
  { toLocation: "Baset (K.Speu)", distanceKm: 62, companyUnitPrice: 16.34 },
  { toLocation: "Oral (K.Speu)", distanceKm: 102, companyUnitPrice: 19.95 },
  { toLocation: "Phnom Srouch (K.Speu)", distanceKm: 70, companyUnitPrice: 16.15 },
  { toLocation: "Kirirom (K.Speu)", distanceKm: 99, companyUnitPrice: 19.76 },
  { toLocation: "Kampong Leng (K.Chhnang)", distanceKm: 231, companyUnitPrice: 25.27 },
  { toLocation: "Chulkiri (K.Chhnang)", distanceKm: 115, companyUnitPrice: 18.72 },
  { toLocation: "Rolear Phiear (K.Chhnang)", distanceKm: 103, companyUnitPrice: 18.05 },
  { toLocation: "Kampong Tralach (K.Chhnang)", distanceKm: 89, companyUnitPrice: 17.39 },
  { toLocation: "Boribo (K.Chhnang)", distanceKm: 142, companyUnitPrice: 20.24 },
  { toLocation: "Tuek Phos (K.Chhnang)", distanceKm: 116, companyUnitPrice: 18.81 },
  { toLocation: "Samaki Meanchey (K.Chhnang)", distanceKm: 75, companyUnitPrice: 16.63 },
  { toLocation: "Santuk (K.Thom)", distanceKm: 158, companyUnitPrice: 20.62 },
  { toLocation: "Stueng Sen (K.Thom)", distanceKm: 175, companyUnitPrice: 21 },
  { toLocation: "Staung (K.Thom)", distanceKm: 238, companyUnitPrice: 22.71 },
  { toLocation: "Kampong Siem (K.Cham)", distanceKm: 135, companyUnitPrice: 18.34 },
  { toLocation: "Chamkar Leu (K.Cham)", distanceKm: 156, companyUnitPrice: 21.09 },
  { toLocation: "Prey Chhor (K.Cham)", distanceKm: 114, companyUnitPrice: 18.72 },
  { toLocation: "Kang Meas (K.Cham)", distanceKm: 160, companyUnitPrice: 21.28 },
  { toLocation: "Srey Santhor (K.Cham)", distanceKm: 70, companyUnitPrice: 16.25 },
  { toLocation: "Cheung Prey (K.Cham)", distanceKm: 107, companyUnitPrice: 18.34 },
  { toLocation: "Batheay (K.Cham)", distanceKm: 81, companyUnitPrice: 16.91 },
  { toLocation: "Kampong Chhnang (K.Chhnang)", distanceKm: 109, companyUnitPrice: 18.43 }
];

const craneDriverPrices = new Map([
  ["Khan Kambol (PP)", 9.28],
  ["Khan Dangkao (PP)", 7],
  ["Khan Mean Chey (PP)", 7.38],
  ["Khan Chamkar Morn (PP)", 8.71],
  ["Khan Boeng Keng Kong (PP)", 8.71],
  ["Khan Doun Penh (PP)", 8.9],
  ["Khan 7 Makara (PP)", 8.9],
  ["Khan Tuol Kouk (PP)", 8.8],
  ["Khan Sen Sok (PP)", 9.18],
  ["Khan Russei Keo (PP)", 9.18],
  ["Khan Chba Ampeou (PP)", 7.95],
  ["Khan Posenchey (PP)", 9.46],
  ["Khan Prek Phnov (PP)", 11.46],
  ["Khan Chroy Changvar (PP)", 12.48],
  ["Takhmao (Kandal)", 7],
  ["Ang Snuol (Kandal)", 11.07],
  ["Saang (Kandal)", 9.85],
  ["Kandal Stueng (Kandal)", 7.14],
  ["Kien Svay (Kandal)", 9.36],
  ["Ponhea Leu (Kandal)", 12.18],
  ["Muk Kampoul (Kandal)", 12.11],
  ["Khsach Kandal (Kandal)", 12.3],
  ["Koh Thom (Kandal)", 12.78],
  ["Leukdek (Kandal)", 14.44],
  ["Lvea Em (Kandal)", 14.82],
  ["Kanh Chreach (Prey Veng)", 16.81],
  ["Kamchay Mea (Prey Veng)", 18.78],
  ["Mesang (Prey Veng)", 17.07],
  ["Kampong Trabek (Prey Veng)", 16.02],
  ["Svay Antor (Prey Veng)", 15.74],
  ["Baphnom (Prey Veng)", 15.25],
  ["Preah Sdach (Prey Veng)", 14.72],
  ["Sithor Kandal (Prey Veng)", 15.77],
  ["Pea Reang (Prey Veng)", 14.53],
  ["Po Rieng (Prey Veng)", 16.29],
  ["Peam Ro (Prey Veng)", 14.77],
  ["Peam Chor (Prey Veng)", 15.53],
  ["Prey Veng (Prey Veng)", 17.76],
  ["Rum Duol (S.Rieng)", 17.76],
  ["Svay Tiep (S.Rieng)", 18.33],
  ["Svay Rieng (S.Rieng)", 16.72],
  ["Svay Chrum (S.Rieng)", 16.15],
  ["Kompong Ro (S.Rieng)", 18.33],
  ["Bati (Takeo)", 9.08],
  ["Prey Kabas (Takeo)", 10.77],
  ["Angkor Borei (Takeo)", 13.77],
  ["Borei Chulsar (Takeo)", 17],
  ["Koh Andet (Takeo)", 15.81],
  ["Samrong (Takeo)", 11.35],
  ["Daun Keo (Takeo)", 12.78],
  ["Treang (Takeo)", 13.35],
  ["Kirivong (Takeo)", 17],
  ["Tram Kak (Takeo)", 13.89],
  ["Oudong (K.Speu)", 12.47],
  ["Thpong (K.Speu)", 15.89],
  ["Samrong Torng (K.Speu)", 12.97],
  ["Chbar Morn (K.Speu)", 12.4],
  ["Kong Pisei (K.Speu)", 12.68],
  ["Baset (K.Speu)", 14.01],
  ["Kampong Tralach (K.Chhnang)", 15.58],
  ["Kampong Siem (K.Cham)", 18.71],
  ["Batheay (K.Cham)", 15.53]
]);

const defaultData = {
  settings: {
    companyName: "N&M LOGISTIC",
    fromName: "Nhep Manith",
    toName: "SLP",
    defaultFromLocation: "Warehouse-09",
    deletePassword: ""
  },
  trucks: [
    { truckNo: "3G-0397", truckType: "With Crane", driverName: "", phone: "", active: true },
    { truckNo: "3B-4693", truckType: "With Crane", driverName: "", phone: "", active: true },
    { truckNo: "3E-0096", truckType: "With Crane", driverName: "", phone: "", active: true },
    { truckNo: "3E-5987", truckType: "With Crane", driverName: "", phone: "", active: true },
    { truckNo: "3F-6390", truckType: "With Crane", driverName: "", phone: "", active: true },
    { truckNo: "3F-5239", truckType: "With Crane", driverName: "", phone: "", active: true },
    { truckNo: "3E-8896", truckType: "Without Crane", driverName: "", phone: "", active: true },
    { truckNo: "3B-9368", truckType: "Without Crane", driverName: "", phone: "", active: true },
    { truckNo: "3A-2230", truckType: "Without Crane", driverName: "", phone: "", active: true }
  ],
  prices: [
    ...craneCompanyPrices.map((price, index) => ({
      id: `crane-company-${index + 1}`,
      fromLocation: "Warehouse-09",
      toLocation: price.toLocation,
      truckType: "With Crane",
      distanceKm: price.distanceKm,
      companyUnitPrice: price.companyUnitPrice,
      truckSalaryUnitPrice: craneDriverPrices.get(price.toLocation) || 0,
      effectiveDate: "2026-01-01",
      active: true
    })),
    ...noCraneCompanyPrices.map((price, index) => ({
      id: `no-crane-company-${index + 1}`,
      fromLocation: "Warehouse-09",
      toLocation: price.toLocation,
      truckType: "Without Crane",
      distanceKm: price.distanceKm,
      companyUnitPrice: price.companyUnitPrice,
      truckSalaryUnitPrice: 0,
      effectiveDate: "2026-01-01",
      active: true
    }))
  ],
  statements: [],
  deliveries: [],
  activity: [],
  monthlyBundleSends: [],
  recoveryBackups: []
};

function baselinePrices() {
  return [
    ...craneCompanyPrices.map((price, index) => ({
      id: `crane-company-${index + 1}`,
      fromLocation: "Warehouse-09",
      toLocation: price.toLocation,
      truckType: "With Crane",
      distanceKm: price.distanceKm,
      companyUnitPrice: price.companyUnitPrice,
      truckSalaryUnitPrice: craneDriverPrices.get(price.toLocation) || 0,
      effectiveDate: "2026-01-01",
      active: true
    })),
    ...noCraneCompanyPrices.map((price, index) => ({
      id: `no-crane-company-${index + 1}`,
      fromLocation: "Warehouse-09",
      toLocation: price.toLocation,
      truckType: "Without Crane",
      distanceKm: price.distanceKm,
      companyUnitPrice: price.companyUnitPrice,
      truckSalaryUnitPrice: 0,
      effectiveDate: "2026-01-01",
      active: true
    }))
  ];
}

let db;

function getDb() {
  if (!db) db = new DatabaseSync(databaseFile);
  return db;
}

function normalizeDataShape(data) {
  data.settings ||= { ...defaultData.settings };
  data.settings.driveFoldersByMonth ||= {};
  data.statements ||= [];
  data.deliveries ||= [];
  data.trucks ||= [];
  data.prices ||= [];
  data.activity ||= [];
  data.truckDeductions ||= [];
  data.driverReportedPayments ||= [];
  data.paymentMonths ||= [];
  data.monthlyBundleSends ||= [];
  data.recoveryBackups ||= [];
  data.settings.cashBalanceAlerts ||= [];
  data.settings.statementDeliveryDeadlines ||= { ...DEFAULT_STATEMENT_DEADLINES };
  data.settings.statementDeliveryReminders ||= [];
  data.prices = data.prices.map((price) => ({
    ...price,
    effectiveDate: price.effectiveDate || `${price.effectiveMonth || "2026-01"}-01`
  }));
  const pricesById = new Map();
  for (const price of data.prices) {
    const existing = pricesById.get(price.id);
    if (!existing || effectiveDateOf(price) >= effectiveDateOf(existing)) {
      pricesById.set(price.id, price);
    }
  }
  data.prices = [...pricesById.values()];
  return data;
}

function statementPdfPath(statementId) {
  const safeId = Buffer.from(String(statementId)).toString("base64url");
  return path.join(statementPdfDir, `${safeId}.pdf`);
}

function normalizeGoogleDriveFileUrl(value) {
  let parsed;
  try {
    parsed = new URL(String(value || "").trim());
  } catch (_) {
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

async function readPdfBody(req) {
  const declaredSize = Number(req.headers["content-length"] || 0);
  if (declaredSize > maxStatementPdfBytes) {
    throw Object.assign(new Error("PDF must be 50 MB or smaller."), { status: 413 });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxStatementPdfBytes) {
      throw Object.assign(new Error("PDF must be 50 MB or smaller."), { status: 413 });
    }
    chunks.push(chunk);
  }
  const buffer = Buffer.concat(chunks);
  if (buffer.length < 5 || buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("Please select a valid PDF file.");
  }
  return buffer;
}

function createSchema(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS trucks (
      truckNo TEXT PRIMARY KEY,
      truckType TEXT NOT NULL,
      driverName TEXT,
      phone TEXT,
      active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS prices (
      id TEXT PRIMARY KEY,
      fromLocation TEXT NOT NULL,
      toLocation TEXT NOT NULL,
      truckType TEXT NOT NULL,
      distanceKm REAL NOT NULL DEFAULT 0,
      companyUnitPrice REAL NOT NULL DEFAULT 0,
      truckSalaryUnitPrice REAL NOT NULL DEFAULT 0,
      effectiveDate TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS statements (
      id TEXT PRIMARY KEY,
      month TEXT NOT NULL,
      statementNumber INTEGER NOT NULL,
      statementDate TEXT NOT NULL,
      truckType TEXT NOT NULL,
      status TEXT NOT NULL,
      paymentMonth TEXT,
      isManual INTEGER NOT NULL DEFAULT 0,
      manualAmount REAL NOT NULL DEFAULT 0,
      scannedPdfOriginalName TEXT,
      drivePdfUrl TEXT,
      drivePdfOriginalName TEXT,
      createdAt TEXT,
      updatedAt TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS statements_month_number_idx ON statements(month, statementNumber);
    CREATE TABLE IF NOT EXISTS payment_months (
      month TEXT PRIMARY KEY,
      received INTEGER NOT NULL DEFAULT 0,
      receivedAt TEXT
    );
    CREATE TABLE IF NOT EXISTS deliveries (
      id TEXT PRIMARY KEY,
      statementId TEXT NOT NULL,
      deliveryDate TEXT NOT NULL,
      invoiceNo TEXT NOT NULL,
      truckNo TEXT NOT NULL,
      truckType TEXT NOT NULL,
      driverName TEXT,
      fromLocation TEXT NOT NULL,
      toLocation TEXT NOT NULL,
      distanceKm REAL NOT NULL DEFAULT 0,
      qtyTon REAL NOT NULL DEFAULT 0,
      companyUnitPrice REAL NOT NULL DEFAULT 0,
      companyTotalAmount REAL NOT NULL DEFAULT 0,
      truckSalaryUnitPrice REAL NOT NULL DEFAULT 0,
      truckSalaryAmount REAL NOT NULL DEFAULT 0,
      status TEXT,
      highlighted INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT,
      updatedAt TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS deliveries_invoice_idx ON deliveries(invoiceNo);
    CREATE TABLE IF NOT EXISTS activity (
      id TEXT PRIMARY KEY,
      message TEXT NOT NULL,
      type TEXT,
      createdAt TEXT
    );
    CREATE TABLE IF NOT EXISTS truck_deductions (
      truckNo TEXT NOT NULL,
      month TEXT NOT NULL,
      loanDeduction REAL NOT NULL DEFAULT 0,
      garageFee REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (truckNo, month)
    );
    CREATE TABLE IF NOT EXISTS driver_reported_payments (
      truckNo TEXT NOT NULL,
      month TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (truckNo, month)
    );
    CREATE TABLE IF NOT EXISTS monthly_bundle_sends (
      month TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      method TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      fileName TEXT,
      fileCount INTEGER NOT NULL DEFAULT 0,
      sentAt TEXT,
      nextAttemptAt TEXT,
      error TEXT,
      updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recovery_backups (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      reason TEXT NOT NULL,
      fingerprint TEXT,
      fileName TEXT,
      fileSize INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL,
      sentAt TEXT,
      verifiedAt TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      nextAttemptAt TEXT,
      error TEXT
    );
  `);
}

function writeDataToDb(data) {
  const database = getDb();
  const normalized = normalizeDataShape(structuredClone(data));
  database.exec("BEGIN");
  try {
    database.exec("DELETE FROM settings; DELETE FROM trucks; DELETE FROM prices; DELETE FROM statements; DELETE FROM deliveries; DELETE FROM activity; DELETE FROM truck_deductions; DELETE FROM driver_reported_payments; DELETE FROM payment_months; DELETE FROM monthly_bundle_sends; DELETE FROM recovery_backups;");
    const insertSetting = database.prepare("INSERT INTO settings (key, value) VALUES (?, ?)");
    for (const [key, value] of Object.entries(normalized.settings)) insertSetting.run(key, JSON.stringify(value));

    const insertTruck = database.prepare("INSERT INTO trucks (truckNo, truckType, driverName, phone, active) VALUES (?, ?, ?, ?, ?)");
    for (const truck of normalized.trucks) insertTruck.run(truck.truckNo, truck.truckType, truck.driverName || "", truck.phone || "", truck.active === false ? 0 : 1);

    const insertPrice = database.prepare(`
      INSERT INTO prices (id, fromLocation, toLocation, truckType, distanceKm, companyUnitPrice, truckSalaryUnitPrice, effectiveDate, active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const price of normalized.prices) {
      insertPrice.run(price.id, price.fromLocation, price.toLocation, price.truckType, toNumber(price.distanceKm), toNumber(price.companyUnitPrice), toNumber(price.truckSalaryUnitPrice), effectiveDateOf(price), price.active === false ? 0 : 1);
    }

    const insertStatement = database.prepare(`
      INSERT INTO statements (id, month, statementNumber, statementDate, truckType, status, paymentMonth, isManual, manualAmount, scannedPdfOriginalName, drivePdfUrl, drivePdfOriginalName, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const statement of normalized.statements) {
      insertStatement.run(statement.id, statement.month, Number(statement.statementNumber), statement.statementDate, statement.truckType, statement.status || "Draft", statement.paymentMonth || null, statement.isManual ? 1 : 0, toNumber(statement.manualAmount), statement.scannedPdfOriginalName || null, statement.drivePdfUrl || null, statement.drivePdfOriginalName || null, statement.createdAt || "", statement.updatedAt || "");
    }

    const availableDeliveryColumns = new Set(database.prepare("PRAGMA table_info(deliveries)").all().map(column => column.name));
    const deliveryColumns = ["id", "statementId", "deliveryDate", "invoiceNo", "truckNo", "truckType", "driverName", "fromLocation", "toLocation", "distanceKm", "qtyTon", "companyUnitPrice", "companyTotalAmount", "truckSalaryUnitPrice", "truckSalaryAmount", "status", "highlighted", "createdAt", "updatedAt"];
    if (availableDeliveryColumns.has("fromProvinceId")) deliveryColumns.push("fromProvinceId");
    if (availableDeliveryColumns.has("toProvinceId")) deliveryColumns.push("toProvinceId");
    const insertDelivery = database.prepare(`INSERT INTO deliveries (${deliveryColumns.join(", ")}) VALUES (${deliveryColumns.map(() => "?").join(", ")})`);
    for (const delivery of normalized.deliveries) {
      const values = [delivery.id, delivery.statementId, delivery.deliveryDate, delivery.invoiceNo, delivery.truckNo, delivery.truckType, delivery.driverName || "", delivery.fromLocation, delivery.toLocation, toNumber(delivery.distanceKm), toNumber(delivery.qtyTon), toNumber(delivery.companyUnitPrice), toNumber(delivery.companyTotalAmount), toNumber(delivery.truckSalaryUnitPrice), toNumber(delivery.truckSalaryAmount), delivery.status || "Draft", delivery.highlighted ? 1 : 0, delivery.createdAt || "", delivery.updatedAt || ""];
      if (availableDeliveryColumns.has("fromProvinceId")) values.push(delivery.fromProvinceId || null);
      if (availableDeliveryColumns.has("toProvinceId")) values.push(delivery.toProvinceId || null);
      insertDelivery.run(...values);
    }

    const insertActivity = database.prepare("INSERT INTO activity (id, message, type, createdAt) VALUES (?, ?, ?, ?)");
    for (const activity of normalized.activity) insertActivity.run(activity.id, activity.message, activity.type || "info", activity.createdAt || "");

    const insertDeduction = database.prepare("INSERT INTO truck_deductions (truckNo, month, loanDeduction, garageFee) VALUES (?, ?, ?, ?)");
    for (const d of (normalized.truckDeductions || [])) insertDeduction.run(d.truckNo, d.month, toNumber(d.loanDeduction), toNumber(d.garageFee));

    const insertReported = database.prepare("INSERT INTO driver_reported_payments (truckNo, month, amount) VALUES (?, ?, ?)");
    for (const r of (normalized.driverReportedPayments || [])) insertReported.run(r.truckNo, r.month, toNumber(r.amount));

    const insertPaymentMonth = database.prepare("INSERT INTO payment_months (month, received, receivedAt) VALUES (?, ?, ?)");
    for (const pm of (normalized.paymentMonths || [])) insertPaymentMonth.run(pm.month, pm.received ? 1 : 0, pm.receivedAt || null);

    const insertMonthlySend = database.prepare(`
      INSERT INTO monthly_bundle_sends (month, status, method, attempts, fileName, fileCount, sentAt, nextAttemptAt, error, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of normalized.monthlyBundleSends) {
      insertMonthlySend.run(item.month, item.status, item.method || "automatic", Number(item.attempts || 0), item.fileName || null,
        Number(item.fileCount || 0), item.sentAt || null, item.nextAttemptAt || null, item.error || null, item.updatedAt || new Date().toISOString());
    }

    const insertRecovery = database.prepare(`
      INSERT INTO recovery_backups (id, status, reason, fingerprint, fileName, fileSize, createdAt, sentAt, verifiedAt, attempts, nextAttemptAt, error)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of normalized.recoveryBackups) {
      insertRecovery.run(item.id, item.status, item.reason, item.fingerprint || null, item.fileName || null, Number(item.fileSize || 0),
        item.createdAt, item.sentAt || null, item.verifiedAt || null, Number(item.attempts || 0), item.nextAttemptAt || null, item.error || null);
    }
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

async function dataFromJsonFile() {
  if (!existsSync(dataFile)) return structuredClone(defaultData);
  const raw = await readFile(dataFile, "utf8");
  return JSON.parse(raw);
}

async function ensureDataStore() {
  await mkdir(dataDir, { recursive: true });
  await mkdir(backupDir, { recursive: true });
  await mkdir(recoveryBackupDir, { recursive: true });
  await mkdir(statementPdfDir, { recursive: true });
  const database = getDb();
  createSchema(database);
  try { database.exec("ALTER TABLE deliveries ADD COLUMN highlighted INTEGER NOT NULL DEFAULT 0"); } catch (_) {}
  try { database.exec("ALTER TABLE statements ADD COLUMN paymentMonth TEXT"); } catch (_) {}
  try { database.exec("ALTER TABLE statements ADD COLUMN isManual INTEGER NOT NULL DEFAULT 0"); } catch (_) {}
  try { database.exec("ALTER TABLE statements ADD COLUMN manualAmount REAL NOT NULL DEFAULT 0"); } catch (_) {}
  try { database.exec("ALTER TABLE statements ADD COLUMN scannedPdfOriginalName TEXT"); } catch (_) {}
  try { database.exec("ALTER TABLE statements ADD COLUMN drivePdfUrl TEXT"); } catch (_) {}
  try { database.exec("ALTER TABLE statements ADD COLUMN drivePdfOriginalName TEXT"); } catch (_) {}
  try { database.exec("CREATE TABLE IF NOT EXISTS payment_months (month TEXT PRIMARY KEY, received INTEGER NOT NULL DEFAULT 0)"); } catch (_) {}
  try { database.exec("ALTER TABLE payment_months ADD COLUMN receivedAt TEXT"); } catch (_) {}
  try { database.exec("CREATE TABLE IF NOT EXISTS monthly_bundle_sends (month TEXT PRIMARY KEY, status TEXT NOT NULL, method TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, fileName TEXT, fileCount INTEGER NOT NULL DEFAULT 0, sentAt TEXT, nextAttemptAt TEXT, error TEXT, updatedAt TEXT NOT NULL)"); } catch (_) {}
  try { database.exec("CREATE TABLE IF NOT EXISTS recovery_backups (id TEXT PRIMARY KEY, status TEXT NOT NULL, reason TEXT NOT NULL, fingerprint TEXT, fileName TEXT, fileSize INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL, sentAt TEXT, verifiedAt TEXT, attempts INTEGER NOT NULL DEFAULT 0, nextAttemptAt TEXT, error TEXT)"); } catch (_) {}
  try { database.exec("CREATE TABLE IF NOT EXISTS recovery_state (key TEXT PRIMARY KEY, value TEXT)"); } catch (_) {}
  try { database.exec("CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, passwordHash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'staff', createdAt TEXT NOT NULL)"); } catch (_) {}
  const hasRows = database.prepare(`
    SELECT
      (SELECT COUNT(*) FROM trucks) +
      (SELECT COUNT(*) FROM prices) +
      (SELECT COUNT(*) FROM statements) +
      (SELECT COUNT(*) FROM deliveries) AS count
  `).get().count;
  if (!hasRows) {
    const sourceData = await dataFromJsonFile();
    writeDataToDb(sourceData);
  }
}

export async function readData() {
  await ensureDataStore();
  const database = getDb();
  const settings = {};
  for (const row of database.prepare("SELECT key, value FROM settings").all()) {
    settings[row.key] = JSON.parse(row.value);
  }
  const deliveryColumns = new Set(database.prepare("PRAGMA table_info(deliveries)").all().map(column => column.name));
  const fromProvinceColumn = deliveryColumns.has("fromProvinceId") ? "fromProvinceId" : "NULL AS fromProvinceId";
  const toProvinceColumn = deliveryColumns.has("toProvinceId") ? "toProvinceId" : "NULL AS toProvinceId";
  return normalizeDataShape({
    settings,
    trucks: database.prepare("SELECT truckNo, truckType, driverName, phone, active FROM trucks ORDER BY truckNo").all().map((row) => ({ ...row, active: Boolean(row.active) })),
    prices: database.prepare("SELECT id, fromLocation, toLocation, truckType, distanceKm, companyUnitPrice, truckSalaryUnitPrice, effectiveDate, active FROM prices ORDER BY truckType, toLocation, effectiveDate").all().map((row) => ({ ...row, active: Boolean(row.active) })),
    statements: database.prepare("SELECT id, month, statementNumber, statementDate, truckType, status, paymentMonth, isManual, manualAmount, scannedPdfOriginalName, drivePdfUrl, drivePdfOriginalName, createdAt, updatedAt FROM statements ORDER BY month, statementNumber").all().map((r) => ({ ...r, isManual: Boolean(r.isManual) })),
    deliveries: database.prepare(`SELECT id, statementId, deliveryDate, invoiceNo, truckNo, truckType, driverName, fromLocation, toLocation, ${fromProvinceColumn}, ${toProvinceColumn}, distanceKm, qtyTon, companyUnitPrice, companyTotalAmount, truckSalaryUnitPrice, truckSalaryAmount, status, highlighted, createdAt, updatedAt FROM deliveries ORDER BY createdAt`).all().map((row) => ({ ...row, highlighted: Boolean(row.highlighted) })),
    activity: database.prepare("SELECT id, message, type, createdAt FROM activity ORDER BY createdAt DESC LIMIT 50").all(),
    truckDeductions: database.prepare("SELECT truckNo, month, loanDeduction, garageFee FROM truck_deductions").all(),
    driverReportedPayments: database.prepare("SELECT truckNo, month, amount FROM driver_reported_payments").all(),
    paymentMonths: database.prepare("SELECT month, received, receivedAt FROM payment_months").all().map((r) => ({ ...r, received: Boolean(r.received) })),
    monthlyBundleSends: database.prepare("SELECT month, status, method, attempts, fileName, fileCount, sentAt, nextAttemptAt, error, updatedAt FROM monthly_bundle_sends ORDER BY month DESC").all(),
    recoveryBackups: database.prepare("SELECT id, status, reason, fingerprint, fileName, fileSize, createdAt, sentAt, verifiedAt, attempts, nextAttemptAt, error FROM recovery_backups ORDER BY createdAt DESC LIMIT 100").all()
  });
}

function addActivity(data, message, type = "info") {
  data.activity ||= [];
  data.activity.unshift({
    id: crypto.randomUUID(),
    message,
    type,
    createdAt: new Date().toISOString()
  });
  data.activity = data.activity.slice(0, 50);
}

function timestampForFile(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate())
  ].join("-") + `T${[pad(date.getHours()), pad(date.getMinutes()), pad(date.getSeconds())].join("-")}`;
}

function backupName(reason = "manual") {
  return `backup-${reason}-${timestampForFile()}.json`;
}

async function createBackup(data, reason = "manual") {
  await mkdir(backupDir, { recursive: true });
  const fileName = backupName(reason);
  const filePath = path.join(backupDir, fileName);
  await writeFile(filePath, JSON.stringify(data, null, 2));
  return fileName;
}

async function ensureDailyBackup(data) {
  await mkdir(backupDir, { recursive: true });
  const todayKey = timestampForFile().slice(0, 10);
  const files = await readdir(backupDir).catch(() => []);
  const alreadyBackedUp = files.some((file) => file.startsWith(`backup-auto-${todayKey}`));
  if (!alreadyBackedUp) {
    await createBackup(data, "auto");
  }
}

function getTelegramConfig() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  return token && chatId ? { token, chatId } : null;
}

async function sendBackupToTelegram(data, label = "Manual Backup") {
  const cfg = getTelegramConfig();
  if (!cfg) return { ok: false, reason: "not_configured" };
  const filename = `nm-logistic-backup-${timestampForFile()}.json`;
  const content = JSON.stringify(data, null, 2);
  const caption = [
    `N&M Logistic — ${label}`,
    `Date: ${new Date().toISOString().slice(0, 10)}`,
    `Statements: ${(data.statements || []).length} | Deliveries: ${(data.deliveries || []).length} | Trucks: ${(data.trucks || []).length}`,
  ].join("\n");
  const form = new FormData();
  form.append("chat_id", cfg.chatId);
  form.append("caption", caption);
  form.append("document", new Blob([content], { type: "application/json" }), filename);
  const res = await fetch(`https://api.telegram.org/bot${cfg.token}/sendDocument`, { method: "POST", body: form, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.description || `Telegram API error ${res.status}`);
  }
  return { ok: true };
}

async function sendFileToTelegram(fileBuffer, filename, caption, mimeType = "application/zip") {
  const cfg = getTelegramConfig();
  if (!cfg) throw new Error("Telegram is not configured.");
  const form = new FormData();
  form.append("chat_id", cfg.chatId);
  form.append("caption", caption);
  form.append("document", new Blob([fileBuffer], { type: mimeType }), filename);
  // Recovery and monthly archives can be large; allow slower deployments to
  // finish uploading before the retry handler treats the send as failed.
  const res = await fetch(`https://api.telegram.org/bot${cfg.token}/sendDocument`, { method: "POST", body: form, signal: AbortSignal.timeout(15 * 60_000) });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.description || `Telegram API error ${res.status}`);
  }
  return { ok: true };
}

async function sendTelegramMessage(text) {
  const cfg = getTelegramConfig();
  if (!cfg) throw new Error("Telegram is not configured.");
  const res = await fetch(`https://api.telegram.org/bot${cfg.token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: cfg.chatId, text })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.description || `Telegram API error ${res.status}`);
  }
  return { ok: true };
}

let statementDeadlineAutomationRunning = false;
async function runStatementDeadlineAutomation(now = new Date()) {
  if (statementDeadlineAutomationRunning || !getTelegramConfig()) return { sent: 0 };
  statementDeadlineAutomationRunning = true;
  let sent = 0;
  try {
    const snapshot = await readData();
    const dueReminders = statementDeadlineReminders(expandStatementDeadlineSchedule(snapshot.settings.statementDeliveryDeadlines), now)
      .filter((item) => Date.parse(item.deadlineAt) > now.getTime());
    for (const reminder of dueReminders) {
      const key = `${reminder.month}:${reminder.hoursBefore}`;
      if ((snapshot.settings.statementDeliveryReminders || []).some((item) => item.key === key && item.status === "sent")) continue;
      let claimed = false;
      await updateData((data) => {
        data.settings.statementDeliveryReminders ||= [];
        const record = data.settings.statementDeliveryReminders.find((item) => item.key === key);
        if (record?.status === "sent") return;
        const nowIso = now.toISOString();
        if (record?.nextAttemptAt && record.nextAttemptAt > nowIso) return;
        if (record?.status === "sending" && Date.parse(record.updatedAt || 0) > now.getTime() - 10 * 60 * 1000) return;
        const next = { key, month: reminder.month, date: reminder.date, hoursBefore: reminder.hoursBefore,
          status: "sending", attempts: Number(record?.attempts || 0) + 1, sentAt: null, nextAttemptAt: null, error: null, updatedAt: nowIso };
        if (record) Object.assign(record, next); else data.settings.statementDeliveryReminders.push(next);
        claimed = true;
      }, { skipDailyBackup: true, skipRecoverySchedule: true });
      if (!claimed) continue;
      const humanDate = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Phnom_Penh", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${reminder.date}T02:00:00Z`));
      try {
        await sendTelegramMessage(["📄 Statement delivery reminder", "", `Deadline: ${humanDate} at 10:00 AM Cambodia time`,
          `Reminder: ${reminder.hoursBefore === 72 ? "3 days" : "10 hours"} before the deadline.`].join("\n"));
        await updateData((data) => {
          const record = data.settings.statementDeliveryReminders?.find((item) => item.key === key);
          if (!record) return;
          record.status = "sent"; record.sentAt = new Date().toISOString(); record.nextAttemptAt = null; record.error = null; record.updatedAt = record.sentAt;
          addActivity(data, `${reminder.month} statement delivery reminder (${reminder.hoursBefore} hours before) sent to Telegram.`, "telegram");
        }, { skipDailyBackup: true, skipRecoverySchedule: true });
        sent += 1;
      } catch (error) {
        await updateData((data) => {
          const record = data.settings.statementDeliveryReminders?.find((item) => item.key === key);
          if (!record) return;
          record.status = "failed"; record.error = String(error.message || error).slice(0, 500);
          record.updatedAt = new Date().toISOString(); record.nextAttemptAt = new Date(now.getTime() + retryDelayMs(record.attempts)).toISOString();
        }, { skipDailyBackup: true, skipRecoverySchedule: true });
        console.error(`Statement deadline reminder failed for ${key}:`, error);
      }
    }
    return { sent };
  } finally {
    statementDeadlineAutomationRunning = false;
  }
}

async function createMonthlyBundle(data, month) {
  const sigPath = path.join(__dirname, "assets", "signature.jpg");
  let signatureImage = null;
  if (existsSync(sigPath)) {
    const buffer = await readFile(sigPath);
    const info = readJpegInfo(buffer);
    if (info) signatureImage = { buffer, width: info.width, height: info.height, components: info.components };
  }
  return buildMonthlyBundle({
    data,
    month,
    signatureImage,
    readUploadedStatementPdf: async (statement) => {
      const filePath = statementPdfPath(statement.id);
      return existsSync(filePath) ? readFile(filePath) : null;
    }
  });
}

function recoveryFingerprint(data) {
  const businessData = {
    settings: data.settings, trucks: data.trucks, prices: data.prices, statements: data.statements,
    deliveries: data.deliveries, truckDeductions: data.truckDeductions,
    driverReportedPayments: data.driverReportedPayments, paymentMonths: data.paymentMonths,
    users: getDb().prepare("SELECT id, username, passwordHash, role FROM users ORDER BY id").all()
  };
  return createHash("sha256").update(JSON.stringify(businessData)).digest("hex");
}

async function createDatabaseSnapshot() {
  const tempDir = await mkdtemp(path.join(tmpdir(), "nm-logistic-recovery-"));
  const snapshotPath = path.join(tempDir, "truck_delivery.db");
  try {
    const escaped = snapshotPath.replaceAll("'", "''");
    getDb().exec(`VACUUM INTO '${escaped}'`);
    return await readFile(snapshotPath);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

async function createRecoveryArchive(data, reason) {
  const statementPdfs = [];
  for (const name of await readdir(statementPdfDir).catch(() => [])) {
    if (!name.endsWith(".pdf")) continue;
    statementPdfs.push({ name, data: await readFile(path.join(statementPdfDir, name)) });
  }
  const archive = await buildRecoveryArchive({ data, database: await createDatabaseSnapshot(), statementPdfs, reason });
  archive.filename = archive.filename.replace(/\.zip$/, `-${crypto.randomUUID()}.zip`);
  const verified = await inspectRecoveryArchive(archive.buffer);
  await usersFromDatabaseBuffer(verified.database);
  await mkdir(recoveryBackupDir, { recursive: true });
  await writeFile(path.join(recoveryBackupDir, archive.filename), archive.buffer);
  const files = (await readdir(recoveryBackupDir)).filter((name) => name.endsWith(".zip")).sort().reverse();
  for (const oldName of files.slice(30)) await unlink(path.join(recoveryBackupDir, oldName)).catch(() => {});
  return archive;
}

let recoveryBackupRunning = false;
let recoveryBackupQueue = Promise.resolve();
const recoveryDeliveriesRunning = new Set();

function recoveryRetryDelayMs(attempts) {
  if (attempts <= 2) return 5 * 60 * 1000;
  if (attempts === 3) return 15 * 60 * 1000;
  return 60 * 60 * 1000;
}

const verifiedRecoveryStatuses = new Set(["sent", "local_only", "delivery_failed"]);

// The last change time is stored in the database so a restart does not drop a pending backup.
function scheduleRecoveryAfterChange() {
  getDb().prepare("INSERT INTO recovery_state (key, value) VALUES ('lastChangeAt', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(new Date().toISOString());
}

function clearRecoveryChange(lastChangeAt) {
  getDb().prepare("DELETE FROM recovery_state WHERE key = 'lastChangeAt' AND value = ?").run(lastChangeAt);
}

function runRecoveryBackup(options = {}) {
  const operation = recoveryBackupQueue.then(() => createVerifiedRecoveryBackup(options));
  recoveryBackupQueue = operation.catch(() => {});
  return operation;
}

async function createVerifiedRecoveryBackup({ reason = "scheduled", force = false } = {}) {
  recoveryBackupRunning = true;
  const id = crypto.randomUUID();
  try {
    const data = await readData();
    const fingerprint = recoveryFingerprint(data);
    const latestVerified = (data.recoveryBackups || []).find((item) => verifiedRecoveryStatuses.has(item.status));
    if (!force && latestVerified?.fingerprint === fingerprint) return { created: false, reason: "unchanged" };
    await updateData((current) => {
      current.recoveryBackups ||= [];
      current.recoveryBackups.unshift({ id, status: "creating", reason, fingerprint, fileName: null, fileSize: 0,
        createdAt: new Date().toISOString(), sentAt: null, verifiedAt: null, attempts: 1, nextAttemptAt: null, error: null });
    }, { skipDailyBackup: true, skipRecoverySchedule: true });

    const freshData = await readData();
    const archive = await createRecoveryArchive(freshData, reason);
    const pendingDelivery = Boolean(getTelegramConfig());
    let record;
    await updateData((current) => {
      record = current.recoveryBackups?.find((item) => item.id === id);
      if (!record) return;
      Object.assign(record, { status: "local_only", fileName: archive.filename, fileSize: archive.buffer.length,
        sentAt: null, verifiedAt: new Date().toISOString(),
        // Keep it out of the scheduler until the initial send finishes.
        nextAttemptAt: null, error: null });
      addActivity(current, `Verified recovery backup created: ${archive.filename} (local).`, "backup");
    }, { skipDailyBackup: true, skipRecoverySchedule: true });
    // Local verification protects deletion; network delivery must not hold that lock.
    if (pendingDelivery && record) {
      void retryRecoveryDelivery(record).catch((error) => console.error("Recovery delivery failed:", error));
    }
    return { created: true, status: "local_only", filename: archive.filename, size: archive.buffer.length };

  } catch (error) {
    await updateData((current) => {
      const record = current.recoveryBackups?.find((item) => item.id === id);
      if (!record) return;
      record.status = "failed";
      record.error = String(error.message || error).slice(0, 500);
      record.nextAttemptAt = new Date(Date.now() + recoveryRetryDelayMs(record.attempts)).toISOString();
      addActivity(current, `Recovery backup failed: ${record.error}`, "error");
    }, { skipDailyBackup: true, skipRecoverySchedule: true });
    throw error;
  } finally {
    recoveryBackupRunning = false;
  }
}

async function retryRecoveryDelivery(record) {
  if (recoveryDeliveriesRunning.has(record.id)) return { created: false, reason: "already_running" };
  recoveryDeliveriesRunning.add(record.id);
  const attempts = Number(record.attempts || 0) + 1;
  try {
    await updateData((current) => {
      const target = current.recoveryBackups?.find((item) => item.id === record.id);
      if (target) Object.assign(target, { attempts, nextAttemptAt: null });
    }, { skipDailyBackup: true, skipRecoverySchedule: true });
    const filePath = path.join(recoveryBackupDir, path.basename(record.fileName || ""));
    const buffer = await readFile(filePath);
    const inspected = await inspectRecoveryArchive(buffer);
    await sendFileToTelegram(buffer, record.fileName,
      `N&M Logistic - Verified Recovery Backup\nRetry delivery\nCreated: ${inspected.manifest.createdAt}\nStatements: ${inspected.manifest.counts.statements} | Deliveries: ${inspected.manifest.counts.deliveries} | PDFs: ${inspected.manifest.counts.statementPdfs}`);
    await updateData((current) => {
      const target = current.recoveryBackups?.find((item) => item.id === record.id);
      if (!target) return;
      Object.assign(target, { status: "sent", attempts, sentAt: new Date().toISOString(), nextAttemptAt: null, error: null });
      addActivity(current, `Recovery backup sent to Telegram after retry: ${record.fileName}.`, "backup");
    }, { skipDailyBackup: true, skipRecoverySchedule: true });
    return { created: false, status: "sent", filename: record.fileName };
  } catch (error) {
    await updateData((current) => {
      const target = current.recoveryBackups?.find((item) => item.id === record.id);
      if (!target) return;
      Object.assign(target, { status: "delivery_failed", attempts, error: String(error.message || error).slice(0, 500),
        nextAttemptAt: new Date(Date.now() + recoveryRetryDelayMs(attempts)).toISOString() });
    }, { skipDailyBackup: true, skipRecoverySchedule: true });
    return { created: false, status: "delivery_failed", filename: record.fileName, error: error.message || String(error) };
  } finally {
    recoveryDeliveriesRunning.delete(record.id);
  }
}

async function runRecoveryScheduleCheck(now = new Date()) {
  const data = await readData();
  const due = (data.recoveryBackups || []).find((item) =>
    (["failed", "delivery_failed"].includes(item.status) || (item.status === "local_only" && item.nextAttemptAt)) &&
    !recoveryDeliveriesRunning.has(item.id) && (!item.nextAttemptAt || item.nextAttemptAt <= now.toISOString()));
  if (!due) {
    const lastChangeAt = getDb().prepare("SELECT value FROM recovery_state WHERE key = 'lastChangeAt'").get()?.value;
    if (!recoveryChangeDue(lastChangeAt, now)) return { created: false, reason: "not_due" };
    if (recoveryBackupRunning) return { created: false, reason: "already_running" };
    clearRecoveryChange(lastChangeAt);
    return runRecoveryBackup({ reason: "after-change" });
  }
  if (["delivery_failed", "local_only"].includes(due.status) && due.fileName && getTelegramConfig()) return retryRecoveryDelivery(due);
  await updateData((current) => {
    const target = current.recoveryBackups?.find((item) => item.id === due.id);
    if (target) target.status = "retrying";
  }, { skipDailyBackup: true, skipRecoverySchedule: true });
  return runRecoveryBackup({ reason: "retry", force: true });
}

let monthlyAutomationRunning = false;
let cashBalanceAlertRunning = false;
const CASH_BALANCE_ALERT_VERSION = 2;

function monthlyCashBalance(data, month) {
  // Statements don't store a total; derive it from their deliveries (or the manual amount).
  const companyHaveToPay = roundMoney((data.statements || [])
    .filter((statement) => statement.paymentMonth === month)
    .reduce((sum, statement) => sum + (statement.isManual
      ? toNumber(statement.manualAmount)
      : (data.deliveries || [])
        .filter((delivery) => delivery.statementId === statement.id)
        .reduce((rowSum, delivery) => rowSum + toNumber(delivery.companyTotalAmount), 0)), 0));
  const activeTruckNos = new Set((data.trucks || []).map((truck) => truck.truckNo));
  const driverPayment = (data.deliveries || [])
    .filter((delivery) => delivery.deliveryDate?.slice(0, 7) === month)
    .filter((delivery) => activeTruckNos.has(delivery.truckNo))
    .reduce((sum, delivery) => sum + Number(delivery.truckSalaryAmount || 0), 0);
  return { companyHaveToPay, driverPayment, balance: companyHaveToPay - driverPayment };
}

async function runCashBalanceAlertAutomation(now = new Date()) {
  if (cashBalanceAlertRunning || !getTelegramConfig()) return { sent: false };
  const month = scheduledCashBalanceMonth(now);
  if (!month) return { sent: false };
  cashBalanceAlertRunning = true;
  try {
    let claimed = false;
    await updateData((data) => {
      data.settings.cashBalanceAlerts ||= [];
      const existing = data.settings.cashBalanceAlerts.find((item) => item.month === month);
      // Alerts sent before CASH_BALANCE_ALERT_VERSION used a $0 company total; resend those once.
      if (existing?.status === "sent" && Number(existing.version || 0) >= CASH_BALANCE_ALERT_VERSION) return;
      const nowIso = now.toISOString();
      if (existing?.nextAttemptAt && existing.nextAttemptAt > nowIso) return;
      if (existing?.status === "sending" && Date.parse(existing.updatedAt || 0) > now.getTime() - 2 * 60 * 60 * 1000) return;
      const record = { month, status: "sending", attempts: Number(existing?.attempts || 0) + 1, sentAt: null, nextAttemptAt: null, error: null, updatedAt: nowIso };
      if (existing) Object.assign(existing, record);
      else data.settings.cashBalanceAlerts.push(record);
      claimed = true;
    }, { skipDailyBackup: true });
    if (!claimed) return { sent: false, month };

    const data = await readData();
    const { companyHaveToPay, driverPayment, balance } = monthlyCashBalance(data, month);
    const [year, numberMonth] = month.split("-");
    const result = balance > 0 ? `You Get: $${money(balance)}` : balance < 0 ? `You Need to Add: $${money(Math.abs(balance))}` : "Balanced: $0.00";
    const message = [
      `📊 ${monthLabel(month)} Cash Balance`,
      "",
      `Company Have to Pay on 05/${numberMonth}/${year.slice(2)}: $${money(companyHaveToPay)}`,
      `Driver Payment: $${money(driverPayment)}`,
      "",
      balance > 0 ? `✅ ${result}` : balance < 0 ? `⚠️ ${result}` : `✅ ${result}`
    ].join("\n");
    await sendTelegramMessage(message);
    await updateData((current) => {
      const record = current.settings.cashBalanceAlerts?.find((item) => item.month === month);
      if (!record) return;
      record.status = "sent";
      record.version = CASH_BALANCE_ALERT_VERSION;
      record.sentAt = new Date().toISOString();
      record.nextAttemptAt = null;
      record.error = null;
      record.updatedAt = record.sentAt;
      addActivity(current, `${month} cash balance alert sent to Telegram.`, "telegram");
    }, { skipDailyBackup: true });
    return { sent: true, month };
  } catch (error) {
    await updateData((data) => {
      const record = data.settings.cashBalanceAlerts?.find((item) => item.month === month);
      if (!record) return;
      record.status = "failed";
      record.error = String(error.message || error).slice(0, 500);
      record.updatedAt = new Date().toISOString();
      record.nextAttemptAt = new Date(Date.now() + retryDelayMs(record.attempts)).toISOString();
      addActivity(data, `${month} cash balance Telegram alert failed: ${record.error}`, "error");
    }, { skipDailyBackup: true });
    console.error(`Cash balance Telegram alert failed for ${month}:`, error);
    return { sent: false, month, error: error.message || String(error) };
  } finally {
    cashBalanceAlertRunning = false;
  }
}

async function markMonthlyBundleSent(month, bundle, method) {
  await updateData((data) => {
    data.monthlyBundleSends ||= [];
    const now = new Date().toISOString();
    const existing = data.monthlyBundleSends.find((item) => item.month === month);
    const record = {
      month, status: "sent", method, attempts: Math.max(1, Number(existing?.attempts || 0)),
      fileName: bundle.filename, fileCount: bundle.files.length, sentAt: now,
      nextAttemptAt: null, error: null, updatedAt: now
    };
    if (existing) Object.assign(existing, record);
    else data.monthlyBundleSends.push(record);
    addActivity(data, `${month} monthly archive sent to Telegram (${bundle.files.length} files, ${method}).`, "telegram");
  }, { skipDailyBackup: true });
}

async function runMonthlyBundleAutomation(now = new Date()) {
  if (monthlyAutomationRunning || !getTelegramConfig()) return { sent: false };
  const month = scheduledBundleMonth(now);
  if (!month) return { sent: false };
  monthlyAutomationRunning = true;
  try {
    let claimed = false;
    await updateData((data) => {
      data.monthlyBundleSends ||= [];
      const existing = data.monthlyBundleSends.find((item) => item.month === month);
      if (existing?.status === "sent") return;
      const nowIso = now.toISOString();
      if (existing?.nextAttemptAt && existing.nextAttemptAt > nowIso) return;
      if (existing?.status === "sending" && Date.parse(existing.updatedAt || 0) > now.getTime() - 2 * 60 * 60 * 1000) return;
      const record = { month, status: "sending", method: "automatic", attempts: Number(existing?.attempts || 0) + 1,
        fileName: existing?.fileName || null, fileCount: Number(existing?.fileCount || 0), sentAt: null,
        nextAttemptAt: null, error: null, updatedAt: nowIso };
      if (existing) Object.assign(existing, record);
      else data.monthlyBundleSends.push(record);
      claimed = true;
    }, { skipDailyBackup: true });
    if (!claimed) return { sent: false, month };

    const data = await readData();
    const bundle = await createMonthlyBundle(data, month);
    await sendFileToTelegram(bundle.buffer, bundle.filename, `${bundle.caption}\nAutomatic delivery: 5th of the month`);
    await markMonthlyBundleSent(month, bundle, "automatic");
    return { sent: true, month };
  } catch (error) {
    await updateData((data) => {
      const record = data.monthlyBundleSends?.find((item) => item.month === month);
      if (!record) return;
      record.status = "failed";
      record.error = String(error.message || error).slice(0, 500);
      record.updatedAt = new Date().toISOString();
      record.nextAttemptAt = new Date(Date.now() + retryDelayMs(record.attempts)).toISOString();
      addActivity(data, `${month} automatic monthly archive failed: ${record.error}`, "error");
    }, { skipDailyBackup: true });
    console.error(`Monthly Telegram automation failed for ${month}:`, error);
    return { sent: false, month, error: error.message || String(error) };
  } finally {
    monthlyAutomationRunning = false;
  }
}

function validateRestoreData(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Backup file is not valid.");
  if (!data.settings || typeof data.settings !== "object") throw new Error("Backup is missing settings.");
  if (!Array.isArray(data.trucks)) throw new Error("Backup is missing trucks.");
  if (!Array.isArray(data.prices)) throw new Error("Backup is missing prices.");
  if (!Array.isArray(data.statements)) throw new Error("Backup is missing statements.");
  if (!Array.isArray(data.deliveries)) throw new Error("Backup is missing deliveries.");
}

async function readRawRequest(req, maxBytes = 200 * 1024 * 1024) {
  const declared = Number(req.headers["content-length"] || 0);
  if (declared > maxBytes) throw Object.assign(new Error("Recovery file is too large."), { status: 413 });
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw Object.assign(new Error("Recovery file is too large."), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function usersFromDatabaseBuffer(buffer) {
  const tempDir = await mkdtemp(path.join(tmpdir(), "nm-logistic-users-"));
  const filePath = path.join(tempDir, "backup.db");
  try {
    await writeFile(filePath, buffer);
    const source = new DatabaseSync(filePath, { readOnly: true });
    try {
      const integrity = Object.values(source.prepare("PRAGMA quick_check").get())[0];
      if (integrity !== "ok") throw new Error(`Recovery database integrity check failed: ${integrity}`);
      const tables = new Set(source.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name));
      for (const required of ["settings", "trucks", "prices", "statements", "deliveries", "users"]) {
        if (!tables.has(required)) throw new Error(`Recovery database is missing the ${required} table.`);
      }
      return source.prepare("SELECT id, username, passwordHash, role, createdAt FROM users").all();
    } finally { source.close(); }
  } finally { await rm(tempDir, { recursive: true, force: true }); }
}

async function restoreRecoveryArchive(buffer) {
  const inspected = await inspectRecoveryArchive(buffer);
  validateRestoreData(inspected.data);
  const current = await readData();
  await createRecoveryArchive(current, "before-restore");
  const users = await usersFromDatabaseBuffer(inspected.database);
  await updateData((data) => {
    for (const key of Object.keys(data)) delete data[key];
    Object.assign(data, inspected.data);
    data.activity ||= [];
    addActivity(data, `Restored verified recovery backup from ${inspected.manifest.createdAt}.`, "backup");
  }, { skipDailyBackup: true, skipRecoverySchedule: true });
  const database = getDb();
  database.exec("BEGIN");
  try {
    database.exec("DELETE FROM users");
    const insert = database.prepare("INSERT INTO users (id, username, passwordHash, role, createdAt) VALUES (?, ?, ?, ?, ?)");
    for (const user of users) insert.run(user.id, user.username, user.passwordHash, user.role, user.createdAt);
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
  for (const name of await readdir(statementPdfDir).catch(() => [])) {
    if (name.endsWith(".pdf")) await unlink(path.join(statementPdfDir, name));
  }
  for (const [name, contents] of Object.entries(inspected.files)) {
    if (!name.startsWith("statement-pdfs/")) continue;
    const fileName = path.basename(name);
    if (!fileName.endsWith(".pdf")) continue;
    await writeFile(path.join(statementPdfDir, fileName), contents);
  }
  return { manifest: inspected.manifest, users: users.length };
}

async function saveData(data) {
  const body = JSON.stringify(data, null, 2);
  saveQueue = saveQueue.then(async () => {
    writeDataToDb(data);
    await writeFile(dataTempFile, body);
    await rename(dataTempFile, dataFile);
  });
  await saveQueue;
}

async function updateData(mutator, options = {}) {
  const operation = mutationQueue.then(async () => {
    const data = await readData();
    if (!options.skipDailyBackup) await ensureDailyBackup(data);
    const result = await mutator(data);
    await saveData(data);
    if (!options.skipRecoverySchedule) scheduleRecoveryAfterChange();
    return result;
  });
  mutationQueue = operation.catch(() => {});
  return operation;
}






function recalculateDeliveriesForPriceRoutes(data, prices) {
  const routeKeys = new Set(prices.map((price) => priceRouteKey(price)));
  let recalculatedDeliveries = 0;
  for (const delivery of data.deliveries) {
    if (!routeKeys.has(priceRouteKey(delivery))) continue;
    if (applyEffectivePriceToDelivery(data, delivery)) recalculatedDeliveries += 1;
  }
  return recalculatedDeliveries;
}

function recalculateAllDeliveries(data) {
  let recalculatedDeliveries = 0;
  for (const delivery of data.deliveries) {
    if (applyEffectivePriceToDelivery(data, delivery)) recalculatedDeliveries += 1;
  }
  return recalculatedDeliveries;
}

function nextStatementNumber(data) {
  const numbers = data.statements.map((statement) => Number(statement.statementNumber || 0));
  return numbers.length ? Math.max(...numbers) + 1 : 1;
}

function statementRowCount(data, statementId) {
  return data.deliveries.filter((delivery) => delivery.statementId === statementId).length;
}

function saveStatement(data, input) {
  const month = normalizeText(input.month);
  const truckType = normalizeText(input.truckType);
  const statementNumber = Number(input.statementNumber);
  const statementDate = normalizeText(input.statementDate);

  if (!month) throw new Error("Month is required.");
  if (!truckType) throw new Error("Truck type is required.");
  if (!statementDate) throw new Error("Statement date is required.");
  if (!Number.isInteger(statementNumber) || statementNumber <= 0) {
    throw new Error("Statement number must be a positive number.");
  }

  const duplicate = data.statements.some(
    (statement) =>
      statement.month === month &&
      Number(statement.statementNumber) === statementNumber &&
      statement.id !== input.id
  );
  if (duplicate) throw new Error("Statement number already exists in this month.");

  const existing = data.statements.find((statement) => statement.id === input.id);
  if (existing && existing.truckType !== truckType && statementRowCount(data, existing.id) > 0) {
    throw new Error("Cannot change truck type after delivery rows are added. Create a separate statement for the other truck type.");
  }

  const statement = {
    id: input.id || crypto.randomUUID(),
    month,
    statementNumber,
    statementDate,
    truckType,
    status: input.status || existing?.status || "Draft",
    scannedPdfOriginalName: existing?.scannedPdfOriginalName || null,
    drivePdfUrl: existing?.drivePdfUrl || null,
    drivePdfOriginalName: existing?.drivePdfOriginalName || null,
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  const index = data.statements.findIndex((item) => item.id === statement.id);
  if (index >= 0) data.statements[index] = statement;
  else data.statements.push(statement);
  return statement;
}

function enrichDelivery(data, input) {
  const statementId = normalizeText(input.statementId);
  const deliveryDate = normalizeText(input.deliveryDate);
  const invoiceNo = normalizeText(input.invoiceNo);
  const truckNo = normalizeCode(input.truckNo);
  const toLocation = normalizeText(input.toLocation);
  const qtyValidation = validateQtyTon(input.qtyTon);
  const qtyTon = qtyValidation.qtyTon;
  const fromLocation = normalizeText(input.fromLocation || data.settings.defaultFromLocation);
  const priceFromLocation = normalizeText(data.settings.defaultFromLocation) || fromLocation;
  const existing = data.deliveries.find((item) => item.id === input.id);
  const fromProvinceId = input.fromProvinceId === undefined
    ? existing?.fromProvinceId || getWarehouseProvinceId(fromLocation)
    : input.fromProvinceId === "" || input.fromProvinceId === null ? null : input.fromProvinceId;
  const toProvinceId = input.toProvinceId === undefined
    ? existing?.toProvinceId || inferProvinceId(toLocation)
    : input.toProvinceId === "" || input.toProvinceId === null ? null : input.toProvinceId;

  if (fromProvinceId !== null && !isProvinceId(fromProvinceId)) throw new Error("Unknown pickup province id.");
  if (toProvinceId !== null && !isProvinceId(toProvinceId)) throw new Error("Unknown destination province id.");
  const statement = data.statements.find((item) => item.id === statementId);
  const truck = data.trucks.find((item) => item.truckNo === truckNo && item.active !== false);

  if (!statementId || !statement) throw new Error("Statement is required.");
  if (statement.status !== "Draft") throw new Error("This statement is finished. Create or select another statement.");
  if (statementRowCount(data, statementId) >= 30 && !input.id) {
    throw new Error("This statement already has 30 rows. Create a new statement.");
  }
  if (!deliveryDate) throw new Error("Delivery date is required.");
  if (!invoiceNo) throw new Error("Invoice number is required.");
  if (!/^\d{1,10}$/.test(invoiceNo)) throw new Error("Invoice number must be 10 digits or fewer.");
  if (!truckNo) throw new Error("Truck number is required.");
  if (!truck) throw new Error("Truck number does not exist.");
  if (truck.truckType !== statement.truckType) {
    throw new Error(`Truck ${truckNo} is ${truckTypeLabel(truck.truckType)}, but this statement is ${truckTypeLabel(statement.truckType)}.`);
  }
  if (monthFromDate(deliveryDate) !== statement.month) {
    throw new Error("Delivery date must be inside the selected statement month.");
  }
  if (!toLocation) throw new Error("To location is required.");
  if (!qtyValidation.valid) throw new Error(qtyValidation.error);

  const duplicate = data.deliveries.some(
    (item) => item.invoiceNo === invoiceNo && item.id !== input.id
  );
  if (duplicate) throw new Error("Invoice number already exists.");

  const price = findEffectivePrice(data, {
    fromLocation: priceFromLocation,
    toLocation,
    truckType: truck.truckType,
    deliveryDate
  });
  if (!price) {
    throw new Error(`No active price found for ${toLocation} (${truckTypeLabel(truck.truckType)}) on ${deliveryDate}.`);
  }

  const companyUnitPrice = toNumber(price.companyUnitPrice);
  const truckSalaryUnitPrice = toNumber(price.truckSalaryUnitPrice);

  return {
    id: input.id || crypto.randomUUID(),
    statementId,
    deliveryDate,
    invoiceNo,
    truckNo,
    truckType: truck.truckType,
    driverName: truck.driverName,
    fromLocation,
    toLocation,
    fromProvinceId: fromProvinceId || null,
    toProvinceId: toProvinceId || null,
    distanceKm: toNumber(price.distanceKm),
    qtyTon,
    companyUnitPrice,
    companyTotalAmount: roundMoney(qtyTon * companyUnitPrice),
    truckSalaryUnitPrice,
    truckSalaryAmount: roundMoney(qtyTon * truckSalaryUnitPrice),
    status: input.status || "Draft",
    highlighted: existing ? true : false,
    createdAt: existing?.createdAt || input.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function filterByMonth(items, month) {
  if (!month) return items;
  return items.filter((item) => item.deliveryDate.slice(0, 7) === month);
}

function filteredDeliveries(data, query) {
  let rows = [...data.deliveries];
  if (query.statementId) rows = rows.filter((item) => item.statementId === query.statementId);
  if (query.month) rows = filterByMonth(rows, query.month);
  if (query.truckNo) rows = rows.filter((item) => item.truckNo === query.truckNo);
  if (query.truckType) rows = rows.filter((item) => item.truckType === query.truckType);
  return rows.sort((a, b) =>
    String(a.deliveryDate || "").localeCompare(String(b.deliveryDate || "")) ||
    String(a.createdAt || "").localeCompare(String(b.createdAt || ""))
  );
}

function statementsWithCounts(data) {
  return data.statements
    .map((statement) => {
      const rows = data.deliveries.filter((delivery) => delivery.statementId === statement.id);
      return {
        ...statement,
        hasScannedPdf: existsSync(statementPdfPath(statement.id)),
        rowCount: rows.length,
        totalQtyTon: roundMoney(rows.reduce((sum, row) => sum + toNumber(row.qtyTon), 0)),
        companyTotalAmount: statement.isManual ? toNumber(statement.manualAmount) : roundMoney(rows.reduce((sum, row) => sum + toNumber(row.companyTotalAmount), 0)),
        truckSalaryAmount: roundMoney(rows.reduce((sum, row) => sum + toNumber(row.truckSalaryAmount), 0))
      };
    })
    .sort((a, b) => a.month.localeCompare(b.month) || Number(a.statementNumber) - Number(b.statementNumber));
}


async function api(req, res, url, role = "admin") {
  const data = await readData();
  const query = parseQuery(url);
  const db = getDb();
  function requireAdmin() {
    if (role !== "admin" && role !== "owner") throw Object.assign(new Error("Admin access required."), { status: 403 });
  }
  function requireOwner() {
    if (role !== "owner") throw Object.assign(new Error("Owner access required."), { status: 403 });
  }
  if (role === "staff" && (url.pathname.startsWith("/api/users") || url.pathname.startsWith("/api/recovery/") || url.pathname.startsWith("/api/backup/"))) {
    throw Object.assign(new Error("Admin access required."), { status: 403 });
  }

  const destructivePostPaths = new Set([
    "/api/prices/delete-nonstandard-format"
  ]);
  const staffDeletePath = url.pathname.startsWith("/api/statements/") || url.pathname.startsWith("/api/deliveries/");
  const needsSafetyRecovery = ((role === "admin" || role === "owner") || staffDeletePath) &&
    (req.method === "DELETE" || (req.method === "POST" && destructivePostPaths.has(url.pathname)));
  if (needsSafetyRecovery) {
    await runRecoveryBackup({ reason: "before-delete", force: url.pathname.startsWith("/api/users/") });
  }

  // Users management (admin only)
  if (req.method === "GET" && url.pathname === "/api/users") {
    requireAdmin();
    const users = db.prepare("SELECT id, username, role, createdAt FROM users ORDER BY createdAt").all().map(user => ({ ...user, protected: false }));
    if (isAuthEnabled()) users.unshift({ id: "owner-config", username: appUsername, role: "owner", createdAt: null, protected: true });
    return sendJson(res, 200, users);
  }
  if (req.method === "POST" && url.pathname === "/api/users") {
    requireAdmin();
    const body = await readBody(req);
    const username = normalizeText(body.username);
    const password = String(body.password || "").trim();
    const userRole = ["owner", "admin"].includes(body.role) ? body.role : "staff";
    if (userRole !== "staff") requireOwner();
    if (!username) throw new Error("Username is required.");
    if (password.length < 6) throw new Error("Password must be at least 6 characters.");
    if (db.prepare("SELECT id FROM users WHERE username = ?").get(username)) throw new Error("Username already exists.");
    const id = `user-${Date.now()}`;
    const passwordHash = await hashPassword(password);
    db.prepare("INSERT INTO users (id, username, passwordHash, role, createdAt) VALUES (?, ?, ?, ?, ?)").run(id, username, passwordHash, userRole, new Date().toISOString());
    scheduleRecoveryAfterChange();
    return sendJson(res, 200, { id, username, role: userRole });
  }
  if (req.method === "PUT" && url.pathname.startsWith("/api/users/") && url.pathname.endsWith("/password")) {
    requireAdmin();
    const id = decodeURIComponent(url.pathname.split("/")[3]);
    if (id === "owner-config") requireOwner();
    const target = db.prepare("SELECT role FROM users WHERE id = ?").get(id);
    if (id !== "owner-config" && !target) throw Object.assign(new Error("User not found."), { status: 404 });
    if (target?.role === "admin") requireOwner();
    const body = await readBody(req);
    const password = String(body.password || "").trim();
    if (password.length < 6) throw new Error("Password must be at least 6 characters.");
    const result = db.prepare("UPDATE users SET passwordHash = ? WHERE id = ?").run(await hashPassword(password), id);
    if (!result.changes) throw Object.assign(new Error("User not found."), { status: 404 });
    deleteUserSessions(id);
    scheduleRecoveryAfterChange();
    return sendJson(res, 200, { ok: true });
  }
  if (req.method === "PUT" && url.pathname.startsWith("/api/users/") && url.pathname.endsWith("/role")) {
    requireOwner();
    const id = decodeURIComponent(url.pathname.split("/")[3]);
    const body = await readBody(req);
    const userRole = ["owner", "admin", "staff"].includes(body.role) ? body.role : "";
    if (!userRole) throw new Error("Choose owner, admin, or staff.");
    const result = db.prepare("UPDATE users SET role = ? WHERE id = ?").run(userRole, id);
    if (!result.changes) throw Object.assign(new Error("User not found."), { status: 404 });
    deleteUserSessions(id);
    scheduleRecoveryAfterChange();
    return sendJson(res, 200, { ok: true, role: userRole });
  }
  if (req.method === "DELETE" && url.pathname.startsWith("/api/users/")) {
    requireAdmin();
    const id = decodeURIComponent(url.pathname.split("/").pop());
    if (id === "owner-config") throw Object.assign(new Error("The owner login is managed through server credentials and cannot be deleted here."), { status: 400 });
    const target = db.prepare("SELECT role FROM users WHERE id = ?").get(id);
    if (!target) throw Object.assign(new Error("User not found."), { status: 404 });
    if (target.role === "owner") throw Object.assign(new Error("Owner accounts cannot be deleted. Change the role first."), { status: 400 });
    if (target.role === "admin") requireOwner();
    db.prepare("DELETE FROM users WHERE id = ?").run(id);
    deleteUserSessions(id);
    scheduleRecoveryAfterChange();
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && url.pathname === "/api/data") {
    const columns = new Set(getDb().prepare("PRAGMA table_info(deliveries)").all().map(column => column.name));
    return sendJson(res, 200, { ...data, statements: statementsWithCounts(data), provinceFieldsAvailable: columns.has("fromProvinceId") && columns.has("toProvinceId") });
  }

  if (req.method === "GET" && url.pathname === "/api/backup/download") {
    requireOwner();
    const fileName = `truck-delivery-backup-${timestampForFile()}.json`;
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}"`
    });
    return res.end(JSON.stringify(data, null, 2));
  }

  if (req.method === "GET" && url.pathname === "/api/recovery/status") {
    requireOwner();
    const runs = data.recoveryBackups || [];
    const lastVerified = runs.find((item) => verifiedRecoveryStatuses.has(item.status)) || null;
    const latest = runs[0] || null;
    let details = null;
    if (lastVerified?.fileName) {
      try {
        const inspected = await inspectRecoveryArchive(await readFile(path.join(recoveryBackupDir, path.basename(lastVerified.fileName))));
        details = { createdAt: inspected.manifest.createdAt, reason: inspected.manifest.reason, counts: inspected.manifest.counts };
      } catch (_) {}
    }
    return sendJson(res, 200, {
      configured: Boolean(getTelegramConfig()),
      protection: lastVerified?.status === "sent" ? "protected" : lastVerified ? "local_only" : "not_protected",
      lastVerified,
      lastSent: runs.find((item) => item.status === "sent") || null,
      failed: latest && ["failed", "delivery_failed"].includes(latest.status) ? latest : null,
      details,
      schedule: "1 hour after the latest change; automatic retry after failure",
      timeZone: "Asia/Phnom_Penh"
    });
  }

  if (req.method === "POST" && url.pathname === "/api/recovery/create") {
    requireOwner();
    const result = await runRecoveryBackup({ reason: "manual", force: true });
    return sendJson(res, 200, result);
  }

  if (req.method === "POST" && url.pathname === "/api/recovery/retry-telegram") {
    requireOwner();
    if (!getTelegramConfig()) throw Object.assign(new Error("Telegram is not configured."), { status: 400 });
    const current = await readData();
    const record = (current.recoveryBackups || []).find((item) =>
      ["delivery_failed", "local_only"].includes(item.status) && item.fileName);
    if (!record) throw Object.assign(new Error("No verified local recovery ZIP is waiting for Telegram delivery."), { status: 404 });
    const result = await retryRecoveryDelivery(record);
    return sendJson(res, result.status === "sent" ? 200 : 502, result);
  }

  if (req.method === "GET" && url.pathname === "/api/recovery/download") {
    requireOwner();
    const requested = path.basename(normalizeText(query.file));
    const available = (await readdir(recoveryBackupDir).catch(() => [])).filter((name) => name.endsWith(".zip")).sort().reverse();
    const fileName = requested || available[0];
    if (!fileName || !available.includes(fileName)) throw Object.assign(new Error("No recovery backup is available."), { status: 404 });
    const buffer = await readFile(path.join(recoveryBackupDir, fileName));
    await inspectRecoveryArchive(buffer);
    res.writeHead(200, { "Content-Type": "application/zip", "Content-Length": buffer.length, "Content-Disposition": `attachment; filename="${fileName}"` });
    return res.end(buffer);
  }

  if (req.method === "PUT" && url.pathname === "/api/recovery/restore") {
    requireOwner();
    if ((req.headers["content-type"] || "").split(";")[0] !== "application/zip") throw new Error("Please select a recovery ZIP file.");
    const result = await restoreRecoveryArchive(await readRawRequest(req));
    return sendJson(res, 200, { ok: true, createdAt: result.manifest.createdAt, users: result.users });
  }

  if (req.method === "POST" && url.pathname === "/api/backup/create") {
    requireOwner();
    const result = await updateData(async (data) => {
      addActivity(data, "Created manual data backup.", "backup");
      const fileName = await createBackup(data, "manual");
      sendBackupToTelegram(data, "Manual Backup").catch(() => {});
      return { fileName };
    });
    return sendJson(res, 200, result);
  }

  if (req.method === "POST" && url.pathname === "/api/backup/send-telegram") {
    requireOwner();
    const cfg = getTelegramConfig();
    if (!cfg) return sendJson(res, 400, { error: "Telegram is not configured. Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID to environment variables." });
    await sendBackupToTelegram(data, "Manual Send");
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && url.pathname === "/api/telegram/status") {
    requireOwner();
    return sendJson(res, 200, { configured: Boolean(getTelegramConfig()) });
  }

  if (req.method === "GET" && url.pathname === "/api/statement-delivery") {
    const overrides = data.settings.statementDeliveryDeadlines || { ...DEFAULT_STATEMENT_DEADLINES };
    const currentYear = cambodiaDateParts(new Date()).year;
    const schedule = expandStatementDeadlineSchedule(overrides, Math.min(2026, currentYear), Math.max(currentYear + 5, ...Object.keys(overrides).map((key) => Number(key.slice(0, 4)))));
    const reminders = data.settings.statementDeliveryReminders || [];
    return sendJson(res, 200, {
      deadlines: schedule,
      overrides,
      reminders,
      configured: Boolean(getTelegramConfig()),
      timeZone: "Asia/Phnom_Penh",
      deadlineTime: "10:00",
      reminderHours: [72, 10]
    });
  }

  if (req.method === "POST" && url.pathname === "/api/statement-delivery/test-telegram") {
    requireOwner();
    if (!getTelegramConfig()) {
      return sendJson(res, 400, { error: "Telegram is not configured for this server." });
    }
    const sentAt = new Date().toISOString();
    const localTime = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Phnom_Penh", dateStyle: "medium", timeStyle: "short"
    }).format(new Date(sentAt));
    await sendTelegramMessage([
      "✅ N&M Logistic Telegram test",
      "Statement Deadline reminders can send messages to this chat.",
      `Test sent: ${localTime} Cambodia time`
    ].join("\n"));
    return sendJson(res, 200, { ok: true, sentAt });
  }

  if (req.method === "PUT" && url.pathname === "/api/statement-delivery") {
    requireAdmin();
    const body = await readBody(req);
    const year = Number(body.year);
    if (!Number.isInteger(year) || year < 2026 || year > 2100) throw new Error("Choose a valid schedule year.");
    const yearDeadlines = validateStatementDeadlineSchedule(body.deadlines);
    if (Object.keys(yearDeadlines).length !== 12 || Object.keys(yearDeadlines).some((month) => Number(month.slice(0, 4)) !== year)) {
      throw new Error("Provide a deadline for all 12 months in the selected year.");
    }
    const updated = await updateData((current) => {
      const previous = current.settings.statementDeliveryDeadlines || {};
      const deadlines = { ...previous };
      const changedMonths = new Set();
      for (let month = 1; month <= 12; month += 1) {
        const monthPart = String(month).padStart(2, "0");
        const key = `${year}-${monthPart}`;
        const defaultDate = DEFAULT_STATEMENT_DEADLINES[`2026-${monthPart}`];
        const inheritedDate = defaultDate ? `${year}-${monthPart}-${defaultDate.slice(-2)}` : "";
        const previousEffective = previous[key] || inheritedDate;
        if (yearDeadlines[key] === inheritedDate) delete deadlines[key];
        else deadlines[key] = yearDeadlines[key];
        if (previousEffective !== yearDeadlines[key]) changedMonths.add(key);
      }
      current.settings.statementDeliveryDeadlines = deadlines;
      current.settings.statementDeliveryReminders = (current.settings.statementDeliveryReminders || [])
        .filter((item) => !changedMonths.has(item.month));
      const currentYear = cambodiaDateParts(new Date()).year;
      return { overrides: deadlines, deadlines: expandStatementDeadlineSchedule(deadlines, Math.min(2026, currentYear), Math.max(currentYear + 5, year, ...Object.keys(deadlines).map((key) => Number(key.slice(0, 4))))) };
    });
    return sendJson(res, 200, updated);
  }

  if (req.method === "GET" && url.pathname === "/api/monthly-automation/status") {
    requireAdmin();
    const sends = [...(data.monthlyBundleSends || [])].sort((a, b) => b.month.localeCompare(a.month));
    const dueMonth = scheduledBundleMonth(new Date());
    const dueRecord = dueMonth ? sends.find((item) => item.month === dueMonth) : null;
    return sendJson(res, 200, {
      configured: Boolean(getTelegramConfig()),
      schedule: "5th day at 9:00 AM",
      timeZone: "Asia/Phnom_Penh",
      next: nextMonthlyBundleSchedule(new Date()),
      pendingMonth: dueMonth && dueRecord?.status !== "sent" ? dueMonth : null,
      last: sends.find((item) => item.status === "sent") || null,
      current: dueRecord || null
    });
  }

  if (req.method === "POST" && url.pathname === "/api/export/monthly-bundle-telegram") {
    requireAdmin();
    if (!getTelegramConfig()) return sendJson(res, 400, { error: "Telegram is not configured." });
    const month = normalizeText(query.month) || currentLocalDate().slice(0, 7);
    const bundle = await createMonthlyBundle(data, month);
    await sendFileToTelegram(bundle.buffer, bundle.filename, bundle.caption);
    await markMonthlyBundleSent(month, bundle, "manual");
    return sendJson(res, 200, { ok: true, filename: bundle.filename, fileCount: bundle.files.length });
  }

  if (req.method === "GET" && url.pathname === "/api/backup/list") {
    requireOwner();
    const files = (await readdir(backupDir).catch(() => []))
      .filter((file) => file.endsWith(".json"))
      .sort((a, b) => b.localeCompare(a));
    return sendJson(res, 200, { files });
  }

  if (req.method === "POST" && url.pathname === "/api/backup/restore") {
    requireOwner();
    const restored = await readBody(req);
    validateRestoreData(restored);
    await updateData(async (data) => {
      await createBackup(data, "before-restore");
      for (const key of Object.keys(data)) delete data[key];
      Object.assign(data, restored);
      data.activity ||= [];
      addActivity(data, "Restored data from backup file.", "backup");
      return { ok: true };
    });
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && url.pathname === "/api/next-statement-number") {
    return sendJson(res, 200, { nextStatementNumber: nextStatementNumber(data) });
  }

  if (req.method === "POST" && url.pathname === "/api/statements") {
    const body = await readBody(req);
    const statement = await updateData((data) => saveStatement(data, body));
    return sendJson(res, 200, statement);
  }

  if (req.method === "GET" && url.pathname === "/api/drive-folder/config") {
    requireAdmin();
    const month = normalizeText(query.month);
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("Select a valid statement month.");
    return sendJson(res, 200, { month, folder: data.settings.driveFoldersByMonth?.[month] || null });
  }

  if (req.method === "DELETE" && url.pathname === "/api/drive-folder/config") {
    requireAdmin();
    const month = normalizeText(query.month);
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("Select a valid statement month.");
    const removed = await updateData((currentData) => {
      currentData.settings.driveFoldersByMonth ||= {};
      const existing = currentData.settings.driveFoldersByMonth[month];
      if (!existing) return null;
      delete currentData.settings.driveFoldersByMonth[month];
      addActivity(currentData, `Disconnected the Google Drive folder for ${monthLabel(month)}.`, "document");
      return existing;
    });
    return sendJson(res, 200, { ok: true, removed });
  }

  if (req.method === "POST" && url.pathname === "/api/drive-folder/preview") {
    requireAdmin();
    const body = await readBody(req);
    const month = normalizeText(body.month);
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("Select a valid statement month.");
    const savedFolder = data.settings.driveFoldersByMonth?.[month];
    const folderUrl = normalizeText(body.folderUrl) || savedFolder?.url;
    if (!folderUrl) throw new Error("Paste the Google Drive folder link for this month.");
    const driveFolder = await listGoogleDriveFolderPdfs(folderUrl);
    const preview = buildDriveFolderPreview({
      files: driveFolder.files,
      statements: data.statements,
      month,
      hasUploadedPdf: (statement) => existsSync(statementPdfPath(statement.id))
    });
    const folderConfig = {
      id: driveFolder.folder.id,
      name: driveFolder.folder.name,
      url: `https://drive.google.com/drive/folders/${driveFolder.folder.id}`,
      updatedAt: new Date().toISOString()
    };
    if (!savedFolder || savedFolder.id !== folderConfig.id || savedFolder.name !== folderConfig.name) {
      await updateData((currentData) => {
        currentData.settings.driveFoldersByMonth ||= {};
        const previous = currentData.settings.driveFoldersByMonth[month];
        currentData.settings.driveFoldersByMonth[month] = folderConfig;
        addActivity(
          currentData,
          `${previous ? "Changed" : "Connected"} the Google Drive folder for ${monthLabel(month)} to ${folderConfig.name}.`,
          "document"
        );
      });
    } else {
      folderConfig.updatedAt = savedFolder.updatedAt || folderConfig.updatedAt;
    }
    return sendJson(res, 200, { folder: driveFolder.folder, savedFolder: folderConfig, ...preview });
  }

  if (req.method === "POST" && url.pathname === "/api/drive-folder/apply") {
    requireAdmin();
    const body = await readBody(req);
    const month = normalizeText(body.month);
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("Select a valid statement month.");
    const folderUrl = normalizeText(body.folderUrl) || data.settings.driveFoldersByMonth?.[month]?.url;
    if (!folderUrl) throw new Error("No Google Drive folder is connected for this month.");
    const driveFolder = await listGoogleDriveFolderPdfs(folderUrl);
    const result = await updateData((currentData) => {
      const preview = buildDriveFolderPreview({
        files: driveFolder.files,
        statements: currentData.statements,
        month,
        hasUploadedPdf: (statement) => existsSync(statementPdfPath(statement.id))
      });
      const linkedStatementNumbers = [];
      const now = new Date().toISOString();
      for (const row of preview.rows.filter((item) => item.status === "ready")) {
        const statement = currentData.statements.find((item) => item.id === row.statementId);
        if (!statement || statement.drivePdfUrl || existsSync(statementPdfPath(statement.id))) continue;
        statement.drivePdfUrl = row.url;
        statement.drivePdfOriginalName = row.name;
        statement.updatedAt = now;
        linkedStatementNumbers.push(Number(statement.statementNumber));
      }
      if (linkedStatementNumbers.length) {
        addActivity(
          currentData,
          `Linked ${linkedStatementNumbers.length} statement PDF${linkedStatementNumbers.length === 1 ? "" : "s"} from Google Drive for ${monthLabel(month)}.`,
          "document"
        );
      }
      return {
        folder: driveFolder.folder,
        linkedCount: linkedStatementNumbers.length,
        linkedStatementNumbers,
        skippedCount: preview.skippedCount
      };
    });
    return sendJson(res, 200, { ok: true, ...result });
  }

  const statementDriveLinkMatch = url.pathname.match(/^\/api\/statements\/([^/]+)\/drive-link$/);
  if (statementDriveLinkMatch && req.method === "POST") {
    const id = decodeURIComponent(statementDriveLinkMatch[1]);
    const body = await readBody(req);
    const drivePdfUrl = normalizeGoogleDriveFileUrl(body.url);
    const rawName = String(body.originalName || "").split(/[\\/]/).pop();
    const drivePdfOriginalName = rawName.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200);
    if (!drivePdfOriginalName.toLowerCase().endsWith(".pdf")) {
      throw new Error("Document name must end with .pdf.");
    }
    const result = await updateData((currentData) => {
      const statement = currentData.statements.find((item) => item.id === id);
      if (!statement) throw Object.assign(new Error("Statement not found."), { status: 404 });
      if (statement.drivePdfUrl) {
        throw Object.assign(new Error("This statement already has a Google Drive PDF link."), { status: 409 });
      }
      statement.drivePdfUrl = drivePdfUrl;
      statement.drivePdfOriginalName = drivePdfOriginalName;
      statement.updatedAt = new Date().toISOString();
      return { drivePdfUrl, drivePdfOriginalName };
    });
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (statementDriveLinkMatch && req.method === "DELETE") {
    const id = decodeURIComponent(statementDriveLinkMatch[1]);
    await updateData((currentData) => {
      const statement = currentData.statements.find((item) => item.id === id);
      if (!statement) throw Object.assign(new Error("Statement not found."), { status: 404 });
      if (!statement.drivePdfUrl) throw Object.assign(new Error("This statement has no Google Drive PDF link."), { status: 404 });
      statement.drivePdfUrl = null;
      statement.drivePdfOriginalName = null;
      statement.updatedAt = new Date().toISOString();
    });
    return sendJson(res, 200, { ok: true });
  }

  const statementPdfMatch = url.pathname.match(/^\/api\/statements\/([^/]+)\/pdf$/);
  if (statementPdfMatch && req.method === "PUT") {
    const id = decodeURIComponent(statementPdfMatch[1]);
    const statement = data.statements.find((item) => item.id === id);
    if (!statement) throw Object.assign(new Error("Statement not found."), { status: 404 });
    if ((req.headers["content-type"] || "").split(";")[0].trim().toLowerCase() !== "application/pdf") {
      throw new Error("Please select a PDF file.");
    }
    const filePath = statementPdfPath(id);
    if (existsSync(filePath)) {
      throw Object.assign(new Error("This statement already has a PDF."), { status: 409 });
    }
    const pdf = await readPdfBody(req);
    let originalName = "Scanned-statement.pdf";
    try {
      const decodedName = decodeURIComponent(String(req.headers["x-file-name"] || ""));
      const cleanName = decodedName.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200);
      if (cleanName.toLowerCase().endsWith(".pdf")) originalName = cleanName;
    } catch (_) {}
    const tempPath = `${filePath}.${crypto.randomUUID()}.tmp`;
    let pdfSaved = false;
    try {
      await writeFile(tempPath, pdf, { flag: "wx" });
      await rename(tempPath, filePath);
      pdfSaved = true;
      await updateData((currentData) => {
        const currentStatement = currentData.statements.find((item) => item.id === id);
        if (!currentStatement) throw new Error("Statement not found.");
        currentStatement.scannedPdfOriginalName = originalName;
        currentStatement.updatedAt = new Date().toISOString();
      });
    } catch (error) {
      await unlink(tempPath).catch(() => {});
      if (pdfSaved) await unlink(filePath).catch(() => {});
      throw error;
    }
    return sendJson(res, 200, { ok: true, originalName });
  }

  if (statementPdfMatch && req.method === "GET") {
    const id = decodeURIComponent(statementPdfMatch[1]);
    const statement = data.statements.find((item) => item.id === id);
    if (!statement) throw Object.assign(new Error("Statement not found."), { status: 404 });
    const filePath = statementPdfPath(id);
    if (!existsSync(filePath)) throw Object.assign(new Error("No PDF has been uploaded for this statement."), { status: 404 });
    const pdf = await readFile(filePath);
    const fileName = `Statement-${statement.statementNumber}-${statement.month}-Scan.pdf`;
    const originalName = statement.scannedPdfOriginalName || fileName;
    res.writeHead(200, {
      "Content-Type": "application/pdf",
      "Content-Length": pdf.length,
      "Content-Disposition": `inline; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(originalName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff"
    });
    return res.end(pdf);
  }

  if (statementPdfMatch && req.method === "DELETE") {
    const id = decodeURIComponent(statementPdfMatch[1]);
    const statement = data.statements.find((item) => item.id === id);
    if (!statement) throw Object.assign(new Error("Statement not found."), { status: 404 });
    const filePath = statementPdfPath(id);
    if (!existsSync(filePath)) throw Object.assign(new Error("This statement has no uploaded PDF."), { status: 404 });
    await unlink(filePath);
    await updateData((currentData) => {
      const currentStatement = currentData.statements.find((item) => item.id === id);
      if (!currentStatement) throw new Error("Statement not found.");
      currentStatement.scannedPdfOriginalName = null;
      currentStatement.updatedAt = new Date().toISOString();
    });
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && url.pathname.startsWith("/api/statements/") && url.pathname.endsWith("/finish")) {
    const id = decodeURIComponent(url.pathname.split("/")[3]);
    const statement = await updateData((data) => {
      const statement = data.statements.find((item) => item.id === id);
      if (!statement) throw new Error("Statement not found.");
      const rows = statementRowCount(data, id);
      if (rows < 1) throw new Error("Cannot finish an empty statement.");
      statement.status = "Finished";
      statement.updatedAt = new Date().toISOString();
      return statement;
    });
    return sendJson(res, 200, statement);
  }

  if (req.method === "POST" && url.pathname.startsWith("/api/statements/") && url.pathname.endsWith("/reopen")) {
    const id = decodeURIComponent(url.pathname.split("/")[3]);
    const statement = await updateData((data) => {
      const statement = data.statements.find((item) => item.id === id);
      if (!statement) throw new Error("Statement not found.");
      statement.status = "Draft";
      statement.updatedAt = new Date().toISOString();
      return statement;
    });
    return sendJson(res, 200, statement);
  }

  if (req.method === "DELETE" && url.pathname === "/api/statements/empty-drafts") {
    const result = await updateData((data) => {
      const emptyDrafts = data.statements.filter(
        (statement) => statement.status === "Draft" && statementRowCount(data, statement.id) === 0
      );
      if (emptyDrafts.length < 1) return { deleted: 0 };
      const emptyDraftIds = new Set(emptyDrafts.map((statement) => statement.id));
      data.statements = data.statements.filter((statement) => !emptyDraftIds.has(statement.id));
      addActivity(data, `Cleaned ${emptyDrafts.length} empty draft statement${emptyDrafts.length > 1 ? "s" : ""}.`, "statement");
      return { deleted: emptyDrafts.length };
    });
    return sendJson(res, 200, result);
  }

  if (req.method === "DELETE" && url.pathname.startsWith("/api/statements/")) {
    requireAdmin();
    const id = decodeURIComponent(url.pathname.split("/").pop());
    await updateData((data) => {
      const statement = data.statements.find((item) => item.id === id);
      if (!statement) throw new Error("Statement not found.");
      const deletePassword = data.settings?.deletePassword || "";
      if (deletePassword) {
        const provided = req.headers["x-delete-password"] || "";
        if (provided !== deletePassword) throw new Error("Incorrect password. You are not authorized to delete statements.");
      }
      data.statements = data.statements.filter((item) => item.id !== id);
      data.deliveries = data.deliveries.filter((item) => item.statementId !== id);
      addActivity(data, `Deleted statement ${statement.statementNumber} (${statement.status}).`, "statement");
      return { ok: true };
    });
    await unlink(statementPdfPath(id)).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && url.pathname.startsWith("/api/statements/") && url.pathname.endsWith("/assign-payment")) {
    requireAdmin();
    const id = decodeURIComponent(url.pathname.split("/")[3]);
    const { paymentMonth } = await readBody(req);
    await updateData((data) => {
      const statement = data.statements.find((item) => item.id === id);
      if (!statement) throw new Error("Statement not found.");
      statement.paymentMonth = paymentMonth || null;
      if (paymentMonth) {
        data.paymentMonths ||= [];
        if (!data.paymentMonths.find((pm) => pm.month === paymentMonth)) {
          data.paymentMonths.push({ month: paymentMonth, received: false });
        }
      }
    });
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && url.pathname === "/api/payment-months/toggle") {
    requireAdmin();
    const { month } = await readBody(req);
    if (!month) throw new Error("month is required.");
    await updateData((data) => {
      data.paymentMonths ||= [];
      const pm = data.paymentMonths.find((item) => item.month === month);
      if (pm) {
        pm.received = !pm.received;
        pm.receivedAt = pm.received ? new Date().toISOString() : null;
      } else data.paymentMonths.push({ month, received: true, receivedAt: new Date().toISOString() });
    });
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && url.pathname === "/api/settings") {
    requireAdmin();
    const body = await readBody(req);
    const settings = await updateData((data) => {
      data.settings = { ...data.settings, ...body };
      return data.settings;
    });
    return sendJson(res, 200, settings);
  }

  if (req.method === "POST" && url.pathname === "/api/trucks") {
    requireAdmin();
    const body = await readBody(req);
    const truck = await updateData((data) => {
      const truck = {
      truckNo: normalizeCode(body.truckNo),
        truckType: normalizeText(body.truckType),
        driverName: normalizeText(body.driverName),
        phone: normalizeText(body.phone),
        active: body.active !== false
      };
      if (!truck.truckNo || !truck.truckType) throw new Error("Truck No and Truck Type are required.");
      const index = data.trucks.findIndex((item) => item.truckNo === truck.truckNo);
      if (index >= 0) data.trucks[index] = truck;
      else data.trucks.push(truck);
      addActivity(data, `${index >= 0 ? "Updated" : "Added"} truck ${truck.truckNo} (${truckTypeLabel(truck.truckType)}).`, "truck");
      return truck;
    });
    return sendJson(res, 200, truck);
  }

  if (req.method === "DELETE" && url.pathname.startsWith("/api/trucks/")) {
    requireAdmin();
    const truckNo = decodeURIComponent(url.pathname.split("/").pop());
    const result = await updateData((data) => {
      const truck = data.trucks.find((item) => item.truckNo === truckNo);
      if (!truck) throw new Error("Truck not found.");
      const hasHistory = data.deliveries.some((delivery) => delivery.truckNo === truckNo);
      if (hasHistory) {
        truck.active = false;
        addActivity(data, `Deactivated truck ${truckNo} because it has delivery history.`, "truck");
        return { ok: true, action: "deactivated" };
      }
      data.trucks = data.trucks.filter((item) => item.truckNo !== truckNo);
      addActivity(data, `Deleted unused truck ${truckNo}.`, "truck");
      return { ok: true, action: "deleted" };
    });
    return sendJson(res, 200, result);
  }

  if (req.method === "POST" && url.pathname === "/api/prices") {
    const body = await readBody(req);
    const price = await updateData((data) => {
      const existingById = body.id ? data.prices.find((item) => item.id === body.id) : null;
      const price = {
        id: body.id || crypto.randomUUID(),
        fromLocation: normalizeText(body.fromLocation || data.settings.defaultFromLocation),
        toLocation: normalizeLocationName(body.toLocation),
        truckType: normalizeText(body.truckType),
        distanceKm: toNumber(body.distanceKm),
        companyUnitPrice: toNumber(body.companyUnitPrice),
        truckSalaryUnitPrice: toNumber(body.truckSalaryUnitPrice),
        effectiveDate: normalizeText(body.effectiveDate || (body.effectiveMonth ? `${body.effectiveMonth}-01` : "2026-01-01")),
        active: body.active !== false
      };
      if (!price.toLocation || !price.truckType) throw new Error("To Location and Truck Type are required.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(price.effectiveDate)) throw new Error("Effective Date is required.");
      const duplicateRoute = data.prices.find((item) =>
        item.id !== price.id &&
        fromLocationMatchKey(item.fromLocation) === fromLocationMatchKey(price.fromLocation) &&
        item.truckType === price.truckType &&
        locationBaseKey(item.toLocation) === locationBaseKey(price.toLocation) &&
        item.toLocation !== price.toLocation &&
        !existingById
      );
      if (duplicateRoute) {
        throw new Error(`Duplicate location is not allowed. "${price.toLocation}" already exists as "${duplicateRoute.toLocation}" for ${truckTypeLabel(price.truckType)}.`);
      }
      const index = data.prices.findIndex((item) =>
        item.id === price.id ||
        (
          fromLocationMatchKey(item.fromLocation) === fromLocationMatchKey(price.fromLocation) &&
          item.toLocation === price.toLocation &&
          item.truckType === price.truckType &&
          effectiveDateOf(item) === price.effectiveDate
        )
      );
      const previous = index >= 0 ? { ...data.prices[index] } : null;
      if (index >= 0) data.prices[index] = price;
      else data.prices.push(price);
      const recalcCount = recalculateDeliveriesForPriceRoutes(data, [price]);
      const priceStr = (v) => `$${Number(v || 0)}`;
      const label = truckTypeLabel(price.truckType);
      let msg;
      if (!previous) {
        msg = `Added ${label} price for ${price.toLocation}: company ${priceStr(price.companyUnitPrice)}, driver ${priceStr(price.truckSalaryUnitPrice)}, effective ${price.effectiveDate}`;
      } else {
        const changes = [];
        if (toNumber(previous.companyUnitPrice) !== toNumber(price.companyUnitPrice)) changes.push(`company ${priceStr(previous.companyUnitPrice)} → ${priceStr(price.companyUnitPrice)}`);
        if (toNumber(previous.truckSalaryUnitPrice) !== toNumber(price.truckSalaryUnitPrice)) changes.push(`driver ${priceStr(previous.truckSalaryUnitPrice)} → ${priceStr(price.truckSalaryUnitPrice)}`);
        const detail = changes.length ? changes.join(", ") : `company ${priceStr(price.companyUnitPrice)}, driver ${priceStr(price.truckSalaryUnitPrice)}`;
        msg = `Updated ${label} price for ${price.toLocation}: ${detail}, effective ${price.effectiveDate}`;
      }
      msg += recalcCount ? `, recalculated ${recalcCount} delivery row${recalcCount > 1 ? "s" : ""}` : "";
      addActivity(data, msg + ".", "price");
      return price;
    });
    return sendJson(res, 200, price);
  }

  if (req.method === "POST" && url.pathname === "/api/recalculate") {
    const result = await updateData((data) => {
      const count = recalculateAllDeliveries(data);
      addActivity(data, `Force-recalculated ${count} delivery row${count !== 1 ? "s" : ""} against current prices.`, "price");
      return { recalculatedDeliveries: count };
    });
    return sendJson(res, 200, result);
  }

  if (req.method === "POST" && url.pathname === "/api/fix-location-names") {
    const result = await updateData((data) => {
      let fixed = 0;
      for (const delivery of data.deliveries) {
        const deliveryKey = locationBaseKey(delivery.toLocation);
        // Find the canonical price list name for this route
        const matchedPrice = data.prices.find(
          (p) =>
            fromLocationMatchKey(p.fromLocation) === fromLocationMatchKey(delivery.fromLocation) &&
            p.truckType === delivery.truckType &&
            locationBaseKey(p.toLocation) === deliveryKey
        );
        if (matchedPrice && matchedPrice.toLocation !== delivery.toLocation) {
          delivery.toLocation = matchedPrice.toLocation;
          delivery.updatedAt = new Date().toISOString();
          fixed += 1;
        }
      }
      // Recalculate driver prices now that location names are corrected
      const recalculated = recalculateAllDeliveries(data);
      if (fixed > 0 || recalculated > 0) {
        addActivity(data, `Fixed ${fixed} delivery location name${fixed !== 1 ? "s" : ""} to match price list, recalculated ${recalculated} driver price${recalculated !== 1 ? "s" : ""}.`, "price");
      }
      return { fixed, recalculated };
    });
    return sendJson(res, 200, result);
  }

  if (req.method === "GET" && url.pathname === "/api/diagnose-driver") {
    const data = await readData();
    const problems = [];
    for (const delivery of data.deliveries) {
      if (toNumber(delivery.truckSalaryUnitPrice) !== 0) continue;
      const allForRoute = data.prices.filter(
        (p) =>
          fromLocationMatchKey(p.fromLocation) === fromLocationMatchKey(delivery.fromLocation) &&
          locationBaseKey(p.toLocation) === locationBaseKey(delivery.toLocation) &&
          p.truckType === delivery.truckType
      );
      const effectivePrice = findEffectivePrice(data, {
        fromLocation: delivery.fromLocation,
        toLocation: delivery.toLocation,
        truckType: delivery.truckType,
        deliveryDate: delivery.deliveryDate
      });
      problems.push({
        toLocation: delivery.toLocation,
        truckType: delivery.truckType,
        deliveryDate: delivery.deliveryDate,
        storedDriverPrice: delivery.truckSalaryUnitPrice,
        effectivePriceFound: effectivePrice ? effectivePrice.truckSalaryUnitPrice : null,
        effectivePriceDate: effectivePrice ? effectiveDateOf(effectivePrice) : null,
        allPricesForRoute: allForRoute.map((p) => ({
          effectiveDate: effectiveDateOf(p),
          driver: p.truckSalaryUnitPrice,
          active: p.active
        }))
      });
    }
    return sendJson(res, 200, { zeroPriceDeliveries: problems.length, problems });
  }

  if (req.method === "GET" && url.pathname === "/api/diagnose-empty-prices") {
    const data = await readData();
    const activeByRoute = new Map();
    for (const price of data.prices) {
      if (price.active === false) continue;
      const key = `${price.fromLocation}||${locationBaseKey(price.toLocation)}||${price.truckType}`;
      const current = activeByRoute.get(key);
      if (!current || effectiveDateOf(price) > effectiveDateOf(current)) {
        activeByRoute.set(key, price);
      }
    }
    const missingDriver = { "With Crane": [], "Without Crane": [] };
    const missingCompany = { "With Crane": [], "Without Crane": [] };
    for (const price of activeByRoute.values()) {
      if (toNumber(price.truckSalaryUnitPrice) === 0) (missingDriver[price.truckType] ||= []).push(price.toLocation);
      if (toNumber(price.companyUnitPrice) === 0) (missingCompany[price.truckType] ||= []).push(price.toLocation);
    }
    for (const key of Object.keys(missingDriver)) missingDriver[key].sort();
    for (const key of Object.keys(missingCompany)) missingCompany[key].sort();
    return sendJson(res, 200, { missingDriver, missingCompany });
  }

  if (req.method === "POST" && url.pathname === "/api/prices/cleanup-zero-driver") {
    const result = await updateData((data) => {
      // Group Without Crane prices by route
      const routes = new Map();
      for (const price of data.prices) {
        if (price.truckType !== "Without Crane") continue;
        const key = `${fromLocationMatchKey(price.fromLocation)}||${locationBaseKey(price.toLocation)}`;
        if (!routes.has(key)) routes.set(key, []);
        routes.get(key).push(price);
      }

      let deleted = 0;
      const stillMissing = [];
      const idsToDelete = new Set();

      for (const entries of routes.values()) {
        entries.sort((a, b) => effectiveDateOf(b).localeCompare(effectiveDateOf(a)));
        const newest = entries[0];

        if (toNumber(newest.truckSalaryUnitPrice) === 0) {
          stillMissing.push(newest.toLocation);
          continue;
        }

        // Delete older entries that have $0 driver price
        for (let i = 1; i < entries.length; i++) {
          const old = entries[i];
          if (toNumber(old.truckSalaryUnitPrice) !== 0) continue;
          // Only delete if no deliveries fall before the newer entry's effective date
          const hasOldDeliveries = data.deliveries.some(
            (d) =>
              fromLocationMatchKey(d.fromLocation) === fromLocationMatchKey(old.fromLocation) &&
              locationBaseKey(d.toLocation) === locationBaseKey(old.toLocation) &&
              d.truckType === old.truckType &&
              d.deliveryDate < effectiveDateOf(newest)
          );
          if (!hasOldDeliveries) {
            idsToDelete.add(old.id);
            deleted += 1;
          }
        }
      }

      if (idsToDelete.size > 0) {
        data.prices = data.prices.filter((p) => !idsToDelete.has(p.id));
      }

      if (deleted > 0 || stillMissing.length > 0) {
        addActivity(
          data,
          `Cleaned up ${deleted} old Without Crane $0-driver price entr${deleted !== 1 ? "ies" : "y"}.${stillMissing.length ? ` ${stillMissing.length} location${stillMissing.length !== 1 ? "s" : ""} still missing driver price.` : ""}`,
          "price"
        );
      }

      return { deleted, stillMissing };
    });
    return sendJson(res, 200, result);
  }

  if (req.method === "POST" && url.pathname === "/api/prices/bulk") {
    const body = await readBody(req);
    const result = await updateData((data) => {
      const priceType = normalizeText(body.priceType || "company");
      const truckType = normalizeText(body.truckType);
      const effectiveDate = normalizeText(body.effectiveDate);
      const fromLocation = normalizeText(body.fromLocation || data.settings.defaultFromLocation);
      const rows = Array.isArray(body.rows) ? body.rows : [];
      if (!["company", "driver"].includes(priceType)) throw new Error("Choose either Company Price or Driver Price for a bulk update.");
      if (!truckType) throw new Error("Truck type is required.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) throw new Error("Effective Date is required.");
      if (rows.length < 1) throw new Error("Paste at least one price row.");

      let added = 0;
      let updated = 0;
      const saved = [];
      const seenRows = new Map();
      for (const row of rows) {
        const pastedLocation = normalizeLocationName(row.rawLocation || row.toLocation);
        const toLocation = normalizeLocationName(row.toLocation || pastedLocation);
        if (!toLocation) throw new Error(`Missing location on row ${row.line || saved.length + 1}.`);
        const rowKey = locationBaseKey(toLocation);
        if (seenRows.has(rowKey)) {
          throw new Error(`Duplicate location in pasted rows: "${toLocation}" also appears on row ${seenRows.get(rowKey)}.`);
        }
        seenRows.set(rowKey, row.line || saved.length + 1);
        const matchedRoute = data.prices.find(
          (price) =>
            fromLocationMatchKey(price.fromLocation) === fromLocationMatchKey(fromLocation) &&
            locationBaseKey(price.toLocation) === locationBaseKey(toLocation) &&
            price.truckType === truckType
        );
        if (!matchedRoute && !/^\s*(KH\.|D\.)/i.test(toLocation)) {
          throw new Error(`Location "${toLocation}" must start with KH. or D. to be created.`);
        }
        const matchedLocation = matchedRoute ? matchedRoute.toLocation : toLocation;
        const currentPrice = findEffectivePrice(data, { fromLocation, toLocation: matchedLocation, truckType, deliveryDate: effectiveDate });
        const distanceKm = row.distanceKm === "" || row.distanceKm == null
          ? toNumber(currentPrice?.distanceKm)
          : toNumber(row.distanceKm);
        const companyUnitPrice =
          priceType === "driver"
            ? toNumber(currentPrice?.companyUnitPrice)
            : toNumber(row.companyUnitPrice);
        const truckSalaryUnitPrice =
          priceType === "company"
            ? toNumber(currentPrice?.truckSalaryUnitPrice)
            : toNumber(row.truckSalaryUnitPrice);
        if (priceType === "company" && companyUnitPrice <= 0) {
          throw new Error(`Company price is required for ${toLocation}.`);
        }
        if (priceType === "driver" && truckSalaryUnitPrice < 0) {
          throw new Error(`Driver price is invalid for ${toLocation}.`);
        }
        const price = {
          id: crypto.randomUUID(),
          fromLocation,
          toLocation: matchedLocation,
          truckType,
          distanceKm,
          companyUnitPrice,
          truckSalaryUnitPrice,
          effectiveDate,
          active: true
        };
        const index = data.prices.findIndex((item) =>
          fromLocationMatchKey(item.fromLocation) === fromLocationMatchKey(price.fromLocation) &&
          item.toLocation === price.toLocation &&
          item.truckType === price.truckType &&
          effectiveDateOf(item) === price.effectiveDate
        );
        if (index >= 0) {
          price.id = data.prices[index].id;
          data.prices[index] = price;
          updated += 1;
        } else {
          data.prices.push(price);
          added += 1;
        }
        saved.push(price);
      }
      if (saved.length < 1) throw new Error("No valid price rows found.");

      const recalculatedDeliveries = recalculateDeliveriesForPriceRoutes(data, saved);

      addActivity(
        data,
        `Bulk updated ${saved.length} ${truckTypeLabel(truckType)} ${priceType} price row${saved.length > 1 ? "s" : ""}, effective ${effectiveDate}${recalculatedDeliveries ? `, recalculated ${recalculatedDeliveries} delivery row${recalculatedDeliveries > 1 ? "s" : ""}` : ""}.`,
        "price"
      );
      return { added, updated, total: saved.length, recalculatedDeliveries };
    });
    return sendJson(res, 200, result);
  }

  if (req.method === "POST" && url.pathname === "/api/prices/delete-nonstandard-format") {
    const result = await updateData(async (data) => {
      await createBackup(data, "before-delete-nonstandard-format");
      const before = data.prices.length;
      data.prices = data.prices.filter((p) => /^\s*(KH\.|D\.)/i.test(p.toLocation));
      const deleted = before - data.prices.length;
      if (deleted > 0) addActivity(data, `Deleted ${deleted} price entries with non-standard location format (not starting with KH. or D.).`, "setup");
      return { deleted };
    });
    return sendJson(res, 200, result);
  }

  if (req.method === "POST" && url.pathname === "/api/prices/normalize-location-spacing") {
    const result = await updateData((data) => {
      let fixedPrices = 0;
      let fixedDeliveries = 0;
      for (const price of data.prices) {
        const normalized = normalizeLocationName(price.toLocation);
        if (normalized !== price.toLocation) {
          price.toLocation = normalized;
          price.updatedAt = new Date().toISOString();
          fixedPrices++;
        }
      }
      for (const delivery of data.deliveries) {
        const normalized = normalizeLocationName(delivery.toLocation);
        if (normalized !== delivery.toLocation) {
          delivery.toLocation = normalized;
          delivery.updatedAt = new Date().toISOString();
          fixedDeliveries++;
        }
      }
      if (fixedPrices > 0 || fixedDeliveries > 0) {
        addActivity(data, `Normalized location spacing: fixed ${fixedPrices} price entries and ${fixedDeliveries} deliveries.`, "setup");
      }
      return { fixedPrices, fixedDeliveries };
    });
    return sendJson(res, 200, result);
  }

  if (req.method === "DELETE" && url.pathname === "/api/prices") {
    requireAdmin();
    const result = await updateData(async (data) => {
      await createBackup(data, "before-clear-prices");
      const deletedCount = data.prices.length;
      data.prices = [];
      addActivity(data, `Cleared ${deletedCount} location price records.`, "setup");
      return { ok: true, deletedCount };
    });
    return sendJson(res, 200, result);
  }

  if (req.method === "DELETE" && url.pathname.startsWith("/api/prices/")) {
    requireAdmin();
    const id = decodeURIComponent(url.pathname.split("/").pop());
    const result = await updateData((data) => {
      const price = data.prices.find((item) => item.id === id);
      if (!price) throw new Error("Price not found.");
      const hasDeliveryHistory = data.deliveries.some(
        (delivery) =>
          fromLocationMatchKey(delivery.fromLocation) === fromLocationMatchKey(price.fromLocation) &&
          delivery.toLocation === price.toLocation &&
          delivery.truckType === price.truckType &&
          delivery.deliveryDate >= effectiveDateOf(price)
      );
      if (hasDeliveryHistory) {
        price.active = false;
        addActivity(data, `Deactivated ${truckTypeLabel(price.truckType)} price for ${price.toLocation}, effective ${effectiveDateOf(price)}, because it may be used by delivery history.`, "price");
        return { ok: true, action: "deactivated" };
      }
      data.prices = data.prices.filter((item) => item.id !== id);
      addActivity(data, `Deleted unused ${truckTypeLabel(price.truckType)} price for ${price.toLocation}, effective ${effectiveDateOf(price)}.`, "price");
      return { ok: true, action: "deleted" };
    });
    return sendJson(res, 200, result);
  }

  if (req.method === "POST" && url.pathname === "/api/deliveries") {
    const body = await readBody(req);
    const provinceFieldsRequested = body.fromProvinceId != null && body.fromProvinceId !== "" || body.toProvinceId != null && body.toProvinceId !== "";
    const provinceColumns = new Set(getDb().prepare("PRAGMA table_info(deliveries)").all().map(column => column.name));
    if (provinceFieldsRequested && !(provinceColumns.has("fromProvinceId") && provinceColumns.has("toProvinceId"))) {
      throw Object.assign(new Error("Run the delivery province migration before saving province selections."), { status: 409 });
    }
    const delivery = await updateData((data) => {
      const delivery = enrichDelivery(data, body);
      const index = data.deliveries.findIndex((item) => item.id === delivery.id);
      if (index >= 0) data.deliveries[index] = delivery;
      else data.deliveries.push(delivery);
      return delivery;
    });
    return sendJson(res, 200, delivery);
  }

  if (req.method === "POST" && url.pathname === "/api/deliveries/clear-highlights") {
    const { statementId } = await readBody(req);
    if (!statementId) throw new Error("statementId is required.");
    await updateData((data) => {
      for (const delivery of data.deliveries) {
        if (delivery.statementId === statementId) delivery.highlighted = false;
      }
    });
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "DELETE" && url.pathname.startsWith("/api/deliveries/")) {
    const id = decodeURIComponent(url.pathname.split("/").pop());
    await updateData((data) => {
      const delivery = data.deliveries.find((item) => item.id === id);
      if (!delivery) throw new Error("Delivery row not found.");
      const statement = data.statements.find((item) => item.id === delivery.statementId);
      if (!statement) throw new Error("Statement not found.");
      if (statement.status !== "Draft") throw new Error("Reopen this statement before deleting delivery rows.");
      data.deliveries = data.deliveries.filter((item) => item.id !== id);
      return { ok: true };
    });
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && url.pathname === "/api/export/locations") {
    requireAdmin();
    const buffer = await locationReportWorkbook(data.deliveries, query.month, query.truckType || "", { search: query.search, location: query.location, truck: query.truck, year: query.year });
    res.writeHead(200, {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="location-report-${query.month}-${query.truckType === "With Crane" ? "crane" : query.truckType === "Without Crane" ? "no-crane" : "all"}.xlsx"`
    });
    return res.end(buffer);
  }

  if (req.method === "GET" && url.pathname === "/api/export/statement-deadlines") {
    const year = Number(query.year);
    if (!Number.isInteger(year) || year < 2026 || year > 2100) throw new Error("Please select a valid deadline year.");
    const schedule = expandStatementDeadlineSchedule(data.settings.statementDeliveryDeadlines || {}, year, year);
    if (query.format === "pdf") {
      res.writeHead(200, {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="statement-deadlines-${year}.pdf"`
      });
      return res.end(statementDeadlinePdf(schedule, year));
    }
    const buffer = await statementDeadlineWorkbook(schedule, year);
    res.writeHead(200, {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="statement-deadlines-${year}.xlsx"`
    });
    return res.end(buffer);
  }

  if (req.method === "GET" && url.pathname === "/api/export/monthly-bundle") {
    const month = normalizeText(query.month) || currentLocalDate().slice(0, 7);
    requireAdmin();
    const bundle = await createMonthlyBundle(data, month);
    res.writeHead(200, {
      "Content-Type": "application/zip",
      "Content-Length": bundle.buffer.length,
      "Content-Disposition": `attachment; filename="${bundle.filename}"`
    });
    return res.end(bundle.buffer);
  }

  if (req.method === "GET" && url.pathname === "/api/export/accounting") {
    const rows = filteredDeliveries(data, query);
    const format = normalizeText(query.format || "xls");
    if (query.statementId && rows.length > 30) {
      throw new Error("A statement export cannot contain more than 30 rows.");
    }
    if (!query.truckType && new Set(rows.map((row) => row.truckType)).size > 1) {
      throw new Error("Please export Crane and No Crane accounting reports separately.");
    }
    if (query.statementId) {
      await updateData((data) => {
        const statement = data.statements.find((item) => item.id === query.statementId);
        if (statement && statement.status === "Finished") {
          statement.status = "Exported";
          statement.updatedAt = new Date().toISOString();
        }
        return statement;
      });
    }
    const statement = query.statementId
      ? data.statements.find((item) => item.id === query.statementId)
      : null;
    const fileName = statementExportFileName(statement, rows);
    const sigPath = path.join(__dirname, "assets", "signature.jpg");
    let sigBuffer = null;
    if (existsSync(sigPath)) {
      const raw = await readFile(sigPath);
      const info = readJpegInfo(raw);
      if (info) sigBuffer = { buffer: raw, width: info.width, height: info.height, components: info.components };
    }
    if (format === "pdf") {
      res.writeHead(200, {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${fileName}.pdf"`
      });
      return res.end(statementPdf(data, rows, sigBuffer));
    }
    const workbookBuffer = await accountingWorkbook(data, rows, sigBuffer?.buffer);
    res.writeHead(200, {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName}.xlsx"`
    });
    return res.end(workbookBuffer);
  }

  if (req.method === "POST" && url.pathname === "/api/truck-deductions") {
    const { truckNo, month, loanDeduction, garageFee } = await readBody(req);
    if (!truckNo || !month) throw new Error("truckNo and month are required.");
    await updateData((data) => {
      data.truckDeductions ||= [];
      const index = data.truckDeductions.findIndex((d) => d.truckNo === truckNo && d.month === month);
      const record = { truckNo, month, loanDeduction: toNumber(loanDeduction), garageFee: resolveGarageFee(truckNo, month, garageFee) };
      if (index >= 0) data.truckDeductions[index] = record;
      else data.truckDeductions.push(record);
    });
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && url.pathname === "/api/driver-reported-payments") {
    const { truckNo, month, amount } = await readBody(req);
    if (!truckNo || !month) throw new Error("truckNo and month are required.");
    const isBlank = amount === "" || amount === null || amount === undefined;
    await updateData((data) => {
      data.driverReportedPayments ||= [];
      const index = data.driverReportedPayments.findIndex((r) => r.truckNo === truckNo && r.month === month);
      if (isBlank) {
        if (index >= 0) data.driverReportedPayments.splice(index, 1);
        return;
      }
      const record = { truckNo, month, amount: toNumber(amount) };
      if (index >= 0) data.driverReportedPayments[index] = record;
      else data.driverReportedPayments.push(record);
    });
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && url.pathname === "/api/export/salary") {
    requireAdmin();
    const rows = filteredDeliveries(data, query);
    if (!query.truckType && !query.truckNo && new Set(rows.map((row) => row.truckType)).size > 1) {
      throw new Error("Please export Crane and No Crane salary reports separately, or select one truck.");
    }
    const format = normalizeText(query.format || "xls");
    const loanDeduction = toNumber(query.loanDeduction);
    const garageFee = query.truckNo ? resolveGarageFee(query.truckNo, query.month, query.garageFee) : toNumber(query.garageFee);
    const truckTypeName = query.truckNo || query.truckType || rows[0]?.truckType || "all";
    const fileName = `driver-payment-${slug(truckTypeName)}-${slug(monthLabel(query.month || rows[0]?.deliveryDate?.slice(0, 7)))}`;
    if (format === "pdf") {
      res.writeHead(200, {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${fileName}.pdf"`
      });
      return res.end(salaryPdf(data, rows, query, loanDeduction, garageFee));
    }
    const workbookBuffer = await salaryWorkbook(data, rows, query, loanDeduction, garageFee);
    res.writeHead(200, {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName}.xlsx"`
    });
    return res.end(workbookBuffer);
  }

  if (req.method === "GET" && url.pathname === "/api/export/dashboard") {
    const month = normalizeText(query.month);
    const format = normalizeText(query.format || "xls");
    const rows = monthlyTruckPerformance(data, month);
    const fileName = `truck-performance-${slug(month || "all")}`;
    if (format === "pdf") {
      res.writeHead(200, {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${fileName}.pdf"`
      });
      return res.end(dashboardPdf(rows, month));
    }
    res.writeHead(200, {
      "Content-Type": "application/vnd.ms-excel; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}.xls"`
    });
    return res.end(dashboardExport(rows, month));
  }

  if (req.method === "GET" && url.pathname === "/api/export/price-comparison") {
    requireAdmin();
    const date = normalizeText(query.date) || currentLocalDate();
    const format = normalizeText(query.format || "xlsx");
    const fileName = `price-comparison-${date}`;
    if (format === "pdf") {
      res.writeHead(200, {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${fileName}.pdf"`
      });
      return res.end(priceComparisonPdf(data, date));
    }
    const workbookBuffer = await priceComparisonWorkbook(data, date);
    res.writeHead(200, {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName}.xlsx"`
    });
    return res.end(workbookBuffer);
  }

  return sendJson(res, 404, { error: "API route not found." });
}

async function staticFile(req, res, url) {
  const staticRoot = existsSync(frontendDistDir) ? frontendDistDir : frontendDir;
  const requested = url.pathname === "/" ? "/index.html" : url.pathname;
  const filePath = path.normalize(path.join(staticRoot, requested));
  if (!filePath.startsWith(staticRoot)) return sendText(res, 403, "Forbidden");

  try {
    const body = await readFile(filePath);
    const ext = path.extname(filePath);
    const contentTypes = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".svg": "image/svg+xml"
    };
    res.writeHead(200, { "Content-Type": contentTypes[ext] || "application/octet-stream" });
    res.end(body);
  } catch {
    if (existsSync(frontendDistDir)) {
      const body = await readFile(path.join(frontendDistDir, "index.html"));
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(body);
    }
    sendText(res, 404, "Not found");
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname === "/api/health") return sendJson(res, 200, { ok: true });
    if (url.pathname === "/api/logo") {
      const logoPath = path.join(__dirname, "assets", "logo.jpg");
      if (existsSync(logoPath)) {
        const buffer = await readFile(logoPath);
        const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47;
        const contentType = isPng ? "image/png" : "image/jpeg";
        res.writeHead(200, { "Content-Type": contentType, "Cache-Control": "public, max-age=3600" });
        return res.end(buffer);
      }
      res.writeHead(404);
      return res.end();
    }
    // Serve static files without auth — React app must load to show login page
    if (!url.pathname.startsWith("/api/")) return await staticFile(req, res, url);

    // Login endpoint — public, no auth required
    if (req.method === "POST" && url.pathname === "/api/auth/login") {
      const body = await readBody(req);
      const ip = getClientIp(req);
      if (isRateLimited(ip)) {
        res.writeHead(429, { "Content-Type": "application/json; charset=utf-8" });
        return res.end(JSON.stringify({ error: "Too many failed attempts. Try again in 15 minutes." }));
      }
      if (!isAuthEnabled()) {
        return sendJson(res, 200, { token: "no-auth", role: "owner" });
      }
      // Check admin (env vars)
      if (safeEqual(body.username || "", appUsername) && safeEqual(body.password || "", appPassword)) {
        clearLoginAttempts(ip);
        return sendJson(res, 200, { token: createSession("owner"), role: "owner" });
      }
      // Check staff users in database
      const db = getDb();
      const dbUser = db.prepare("SELECT id, passwordHash, role FROM users WHERE username = ?").get(String(body.username || ""));
      if (dbUser && await verifyPassword(body.password || "", dbUser.passwordHash)) {
        clearLoginAttempts(ip);
        return sendJson(res, 200, { token: createSession(dbUser.role, dbUser.id), role: dbUser.role });
      }
      recordFailedLogin(ip);
      res.writeHead(401, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(JSON.stringify({ error: "Incorrect username or password." }));
    }

    // Logout endpoint — invalidates session token
    if (req.method === "POST" && url.pathname === "/api/auth/logout") {
      const header = req.headers.authorization || "";
      if (header.startsWith("Bearer ")) deleteSession(header.slice(7));
      return sendJson(res, 200, { ok: true });
    }

    const role = getAuthorizedRole(req);
    if (!role) return requestAuth(res);
    return await api(req, res, url, role);
  } catch (error) {
    const status = error.status || 400;
    return sendJson(res, status, { error: error.message || "Unexpected error." });
  }
});

// Only boot the HTTP server when run directly (`node backend/server.js`),
// not when this module is imported (e.g. by the test suite).
const isMainModule = import.meta.url === pathToFileURL(process.argv[1] || "").href;
if (isMainModule) {
  // Safety guard: never let the live site run with the front door open.
  // On production, missing credentials would grant every visitor admin access,
  // so refuse to start (crash loudly) instead of silently opening up.
  if (isProduction && !isAuthEnabled()) {
    console.error("FATAL: APP_USERNAME and APP_PASSWORD must be set in production. Refusing to start with login disabled.");
    process.exit(1);
  }

  server.listen(port, host, () => {
    console.log(`Truck Delivery System running at http://${host}:${port}`);
    console.log(`Data directory: ${dataDir}`);
    if (!isAuthEnabled()) console.log("Warning: APP_USERNAME and APP_PASSWORD are not set. Login is disabled (local only).");
    const startupCheck = setTimeout(() => runMonthlyBundleAutomation().catch((error) => console.error("Monthly automation startup check failed:", error)), 15000);
    startupCheck.unref();
    const monthlyCheck = setInterval(() => runMonthlyBundleAutomation().catch((error) => console.error("Monthly automation check failed:", error)), 60 * 60 * 1000);
    monthlyCheck.unref();
    const cashBalanceStartupCheck = setTimeout(() => runCashBalanceAlertAutomation().catch((error) => console.error("Cash balance alert startup check failed:", error)), 15000);
    cashBalanceStartupCheck.unref();
    const cashBalanceCheck = setInterval(() => runCashBalanceAlertAutomation().catch((error) => console.error("Cash balance alert check failed:", error)), 60 * 60 * 1000);
    cashBalanceCheck.unref();
    const recoveryStartupCheck = setTimeout(() => runRecoveryScheduleCheck().catch((error) => console.error("Recovery startup check failed:", error)), 60 * 1000);
    recoveryStartupCheck.unref();
    const recoveryCheck = setInterval(() => runRecoveryScheduleCheck().catch((error) => console.error("Recovery schedule check failed:", error)), 5 * 60 * 1000);
    recoveryCheck.unref();
    const statementDeadlineStartupCheck = setTimeout(() => runStatementDeadlineAutomation().catch((error) => console.error("Statement delivery startup check failed:", error)), 20000);
    statementDeadlineStartupCheck.unref();
    const statementDeadlineCheck = setInterval(() => runStatementDeadlineAutomation().catch((error) => console.error("Statement delivery reminder check failed:", error)), 60 * 1000);
    statementDeadlineCheck.unref();
  });
}
