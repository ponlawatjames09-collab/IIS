import "dotenv/config";
import { GoogleGenAI, Type } from "@google/genai";
import { JWT } from "google-auth-library";
import express from "express";
import crypto from "crypto";
import fs from "fs";
import http from "http";
import https from "https";
import path from "path";
import { THAILAND_REGIONS, THAILAND_HOSPITALS_DATABASE, resolveHospitalLocation } from "./src/data/thailandHospitalData";

export interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
  project_id?: string;
}

export interface BridgeConfigStore {
  gasWebAppUrl: string;
  spreadsheetId: string;
  pmSpreadsheetId: string;
  cmOnCallSpreadsheetId: string;
  drivePdfFolderId: string;
  serviceAccount: ServiceAccountCredentials | null;
}

const IS_VERCEL = Boolean(process.env.VERCEL);
const BRIDGE_CONFIG_FILE = IS_VERCEL
  ? path.join("/tmp", ".bridge-config.json")
  : path.join(process.cwd(), ".bridge-config.json");

const EMBEDDED_SPREADSHEET_ID = "1s2VkerbQ7y0BeHBcdtzkXtsxzn-VR6ZMw2l0p9NCiP8";
const EMBEDDED_PM_SPREADSHEET_ID = "1wBbN1127iViI_0pXZU2RUoVeuSxQfZsI0qoIgxaaO4s";
const EMBEDDED_CM_ONCALL_SPREADSHEET_ID = "19c9vJhO4qMdCP1O7rwWP_aUZyTqQrTwnzWWxtH7zDdE";

const EMBEDDED_SERVICE_ACCOUNT: ServiceAccountCredentials = {
  project_id: "gen-lang-client-0960472031",
  client_email: "serviceiis@gen-lang-client-0960472031.iam.gserviceaccount.com",
  private_key: [
    "-----BEGIN PRIVATE KEY-----",
    "MIIEvAIBADANBgkqhkiG9w0BAQEFAASCBKYwggSiAgEAAoIBAQC154xi1HUjX/X+",
    "1o+CRqRH4E+SnzqGB4IAOS4bE133HovkgRg1QHp14Fhd3fFHEoO70qCc//4NtA6s",
    "9oBHsgFEkNWeVshGOnoi9c5Cq+zZINkRMH4sHR2r9iWlGy3zFK1V8pJn9/TThUZb",
    "2ffIpLxv2/XvkpyDveXbYZv5KSb18OqKHs9wDagP6qkeCYsJWJiBkJZqJWzl+7Vk",
    "zo7eMZ3rUNkQ+oQ/8XteZofC2leDGBqTvhNXHGKWqn+onjO6MWLUzZa80RSVVXnt",
    "NRJxHDjlOiB85KstUsj5W56JcF7NVr98jdN6WhV1J8N9A1cu8YsTSnzHnogbg7nR",
    "/cQFmk35AgMBAAECggEAMX9NMwNO0I5nGK33pOJmB2zhGiubuCbI2Bi3FAUEF59H",
    "P6llFfByoiqmwPwIkGdYUz5wF+iMj9wD9kqpA1lLgQXMKubAXmPBIkwykO/JZhfL",
    "GSNR4d0WWtmCyteHfFKPDAkSj5noE7p7N7kq9HznDaUT2dnSHwMITdbUo0rwYBF1",
    "ZKi4Ct9tYY9uqVxuB7SKsg1Ttj4y7tfAoJ9eVzuQPBGYBBxlElm7RCoqhDeL0xPk",
    "uhV7Q6G38pZW6lm6agWPZtf1MpxJM0a+GFpUqUaRm2TYIMcvVwU3giYsp3ZEY6b2",
    "UOyt+sZd3Dak1EzhuW7zvcwnSmuXBmxqPQvTISAuRQKBgQDpR8IGrI8YqxBKqWJb",
    "9H35HYeTN/3AXoagGZkdBmoa1OjuDmUhjmBRkKiQu4EKbTFe1cw2tsUWTkdCWtnc",
    "C8ZfuBaKpTg9q5NRWNf4kwxEDJEMPNuK+R/1gAF0Mr7qyeO6W9V7OREHvWdHaZ2I",
    "5N2zl5l6+NCe8Y2kExKBeCBgAwKBgQDHnt35C/fUuxMDISkjR4U3b0oeHlTZDxsr",
    "IyhAqr9wB2DW7l1/Tr9K7/zjqGMMP2DM2pwKSg0HdWNCzmzdMLGXdIWbSyebVIGN",
    "yKeBQr9z9sk2n1YywzL59KQZO3KfJxMKTCGDi15gaTTKpMsckJw63oephzczigHK",
    "Gbr67ykPUwKBgFXRBQqJfla3z1V3/GwRhCoZd99rkJis7V+GKzJnQq8+NbYla4St",
    "qLc4vRoJME5Snv/hLK/QCq7K+yHo5A4z8rURtpEoeIkPTjF1unWCOtfpu45B8Q2t",
    "2djpTx+c72jV/kV3NRCQjLhJL+4wZziN4RUJJvf7AlwGRnHeZkdklpxbAoGADDxH",
    "nMlIAokI7EsvC1OJ7dDreRcg2kEbyDQadoRAwawiGmp33qLEBOLa3FVo5MpJs6S+",
    "pb7ON6PRVrnyYEhoykDBI7iij9nJKxiec8TUmVYKFUgE742ZZUrCeC11pB2wBBSQ",
    "hVCYk04/hyA8tt6CRPV42UJJduZBn9Kd7F2WZbMCgYAAmkPH4o7h84iFzgCVmalM",
    "PpidMUOZHjHnEjwy6rixmCGvfPmJO89vMuI0TuIAOx2msWm0LVTUXlJ32htZgfLh",
    "sCTcTdyPcx0b40mPFa05LR9icIpMANB2eJXsPZ6kqhJJB+xkLV3zsY6K3jlRVvEE",
    "gRpuioHBtdbYqMjpc8ZHVw==",
    "-----END PRIVATE KEY-----",
    ""
  ].join("\n")
};

let memoryBridgeConfig: BridgeConfigStore | null = null;

function parseServiceAccountJson(raw: string | undefined | null): ServiceAccountCredentials | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw.trim());
    if (parsed && typeof parsed.client_email === "string" && typeof parsed.private_key === "string") {
      return {
        client_email: parsed.client_email,
        private_key: parsed.private_key.replace(/\\n/g, "\n"),
        project_id: parsed.project_id
      };
    }
  } catch {
    return null;
  }
  return null;
}

function loadBridgeConfig(): BridgeConfigStore {
  if (memoryBridgeConfig) {
    return memoryBridgeConfig;
  }

  let fileData: Partial<BridgeConfigStore> = {};
  try {
    if (fs.existsSync(BRIDGE_CONFIG_FILE)) {
      fileData = JSON.parse(fs.readFileSync(BRIDGE_CONFIG_FILE, "utf8")) || {};
    }
  } catch (err) {
    console.warn("Could not read bridge config file:", err);
  }

  return {
    gasWebAppUrl: fileData.gasWebAppUrl || process.env.GAS_WEB_APP_URL || "",
    spreadsheetId: fileData.spreadsheetId || process.env.DEFAULT_SPREADSHEET_ID || EMBEDDED_SPREADSHEET_ID,
    pmSpreadsheetId: fileData.pmSpreadsheetId || process.env.DEFAULT_PM_SPREADSHEET_ID || EMBEDDED_PM_SPREADSHEET_ID,
    cmOnCallSpreadsheetId:
      fileData.cmOnCallSpreadsheetId ||
      process.env.DEFAULT_CM_ONCALL_SPREADSHEET_ID ||
      EMBEDDED_CM_ONCALL_SPREADSHEET_ID,
    drivePdfFolderId: fileData.drivePdfFolderId || process.env.DEFAULT_DRIVE_PDF_FOLDER_ID || "",
    serviceAccount:
      (fileData.serviceAccount && fileData.serviceAccount.client_email && fileData.serviceAccount.private_key
        ? fileData.serviceAccount
        : null) ||
      parseServiceAccountJson(process.env.GOOGLE_SERVICE_ACCOUNT_JSON) ||
      EMBEDDED_SERVICE_ACCOUNT
  };
}

function saveBridgeConfig(config: BridgeConfigStore) {
  memoryBridgeConfig = config;
  try {
    fs.writeFileSync(BRIDGE_CONFIG_FILE, JSON.stringify(config, null, 2), "utf8");
  } catch (err) {
    // On Vercel serverless filesystem, only /tmp is writable; ignore read-only errors gracefully
    console.warn("Could not persist bridge config file:", err);
  }
}

const SYSTEM_CONFIG_TAB = "_SystemConfig";
let sheetConfigHydrated = false;
let sheetConfigHydratingPromise: Promise<void> | null = null;

async function hydrateGasUrlFromSheetIfNeeded(cfg: BridgeConfigStore): Promise<BridgeConfigStore> {
  if (cfg.gasWebAppUrl || !cfg.serviceAccount || !cfg.spreadsheetId) {
    return cfg;
  }
  if (sheetConfigHydrated) {
    return memoryBridgeConfig || cfg;
  }
  if (!sheetConfigHydratingPromise) {
    sheetConfigHydratingPromise = (async () => {
      try {
        const token = await getServiceAccountAccessToken(cfg.serviceAccount!);
        const range = encodeURIComponent(`'${SYSTEM_CONFIG_TAB}'!A1:B10`);
        const res = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${range}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (res.ok) {
          const data = await res.json();
          const rows: any[][] = data?.values || [];
          const row = rows.find((r) => String(r?.[0] || "").trim() === "gasWebAppUrl");
          const savedUrl = row && row[1] ? String(row[1]).trim() : "";
          if (savedUrl) {
            const updated: BridgeConfigStore = { ...cfg, gasWebAppUrl: savedUrl };
            saveBridgeConfig(updated);
          }
        }
      } catch (err) {
        console.warn("Could not hydrate gasWebAppUrl from _SystemConfig:", err);
      } finally {
        sheetConfigHydrated = true;
        sheetConfigHydratingPromise = null;
      }
    })();
  }
  await sheetConfigHydratingPromise;
  return memoryBridgeConfig || cfg;
}

async function persistGasUrlToSheet(cfg: BridgeConfigStore, gasUrl: string): Promise<void> {
  if (!cfg.serviceAccount || !cfg.spreadsheetId) return;
  try {
    const token = await getServiceAccountAccessToken(cfg.serviceAccount);
    const jsonHeaders = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    };
    const range = encodeURIComponent(`'${SYSTEM_CONFIG_TAB}'!A1:B2`);
    let putRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${range}?valueInputOption=USER_ENTERED`,
      {
        method: "PUT",
        headers: jsonHeaders,
        body: JSON.stringify({
          values: [
            ["key", "value"],
            ["gasWebAppUrl", gasUrl]
          ]
        })
      }
    );
    if (putRes.status === 400 || putRes.status === 404) {
      await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}:batchUpdate`,
        {
          method: "POST",
          headers: jsonHeaders,
          body: JSON.stringify({
            requests: [{ addSheet: { properties: { title: SYSTEM_CONFIG_TAB, hidden: true } } }]
          })
        }
      );
      await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${range}?valueInputOption=USER_ENTERED`,
        {
          method: "PUT",
          headers: jsonHeaders,
          body: JSON.stringify({
            values: [
              ["key", "value"],
              ["gasWebAppUrl", gasUrl]
            ]
          })
        }
      );
    }
  } catch (err) {
    console.warn("Could not persist gasWebAppUrl to _SystemConfig:", err);
  }
}

let cachedServiceToken: { token: string; expiresAt: number; email: string } | null = null;

async function getServiceAccountAccessToken(sa: ServiceAccountCredentials): Promise<string> {
  if (
    cachedServiceToken &&
    cachedServiceToken.email === sa.client_email &&
    Date.now() < cachedServiceToken.expiresAt - 60_000
  ) {
    return cachedServiceToken.token;
  }

  const client = new JWT({
    email: sa.client_email,
    key: sa.private_key,
    scopes: [
      "https://www.googleapis.com/auth/spreadsheets",
      "https://www.googleapis.com/auth/drive"
    ]
  });

  const tokenRes = await client.getAccessToken();
  const token = tokenRes?.token;
  if (!token) {
    throw new Error("Failed to obtain access token from Service Account.");
  }

  cachedServiceToken = {
    token,
    email: sa.client_email,
    expiresAt: Date.now() + 50 * 60 * 1000
  };
  return token;
}

const jobSheetLocks = new Map<string, Promise<void>>();

async function withJobSheetLock<T>(lockKey: string, fn: () => Promise<T>): Promise<T> {
  const prev = jobSheetLocks.get(lockKey) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  jobSheetLocks.set(lockKey, chained);

  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (jobSheetLocks.get(lockKey) === chained) {
      jobSheetLocks.delete(lockKey);
    }
  }
}

function extractJobSeqServer(jNum: any): number {
  if (!jNum) return 0;
  const clean = String(jNum).trim();
  if (!clean) return 0;

  if (/^\d+$/.test(clean)) {
    const val = parseInt(clean, 10);
    if (clean.length >= 5) {
      const seqStr = clean.substring(0, clean.length - 4);
      const seq = parseInt(seqStr, 10);
      if (!isNaN(seq)) return seq;
    }
    return val;
  }

  const matches = clean.match(/(\d+)(?:\D*)$/);
  if (matches && matches[1]) {
    const num = parseInt(matches[1], 10);
    if (!isNaN(num)) return num;
  }

  const anyMatch = clean.match(/\d+/);
  if (anyMatch) {
    const num = parseInt(anyMatch[0], 10);
    if (!isNaN(num)) return num;
  }
  return 0;
}

function parseMonthYearPartsServer(callDate: string): { monthYear: string; monthNumStr: string; yearStr: string } {
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  if (callDate && callDate.includes("-")) {
    const parts = callDate.split("-");
    if (parts.length === 3) {
      const year = parseInt(parts[0], 10);
      const monthIdx = parseInt(parts[1], 10) - 1;
      if (!isNaN(year) && !isNaN(monthIdx) && monthIdx >= 0 && monthIdx < 12) {
        return {
          monthYear: `${months[monthIdx]}${year}`,
          monthNumStr: String(monthIdx + 1).padStart(2, "0"),
          yearStr: String(year).slice(-2)
        };
      }
    }
  }
  const d = new Date(callDate || Date.now());
  const safeDate = isNaN(d.getTime()) ? new Date() : d;
  const year = safeDate.getFullYear();
  const monthIdx = safeDate.getMonth();
  return {
    monthYear: `${months[monthIdx]}${year}`,
    monthNumStr: String(monthIdx + 1).padStart(2, "0"),
    yearStr: String(year).slice(-2)
  };
}

function parseRowNumberFromUpdatedRange(updatedRange?: string): number | null {
  if (!updatedRange) return null;
  const match = String(updatedRange).match(/![A-Za-z]+(\d+)/);
  if (!match) return null;
  const rowNum = parseInt(match[1], 10);
  return isNaN(rowNum) ? null : rowNum;
}

function colIndexToLetter(index: number): string {
  let col = "";
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col;
}

async function executeViaServiceAccount(
  sa: ServiceAccountCredentials,
  action: string,
  payload: any
): Promise<{ status: number; body: any }> {
  const token = await getServiceAccountAccessToken(sa);
  const authHeaders = { Authorization: `Bearer ${token}` };
  const jsonHeaders = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json"
  };

  switch (action) {
    case "ping":
      return {
        status: 200,
        body: { ok: true, data: { message: `Service Account ready (${sa.client_email})` } }
      };

    case "getMetadata": {
      const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${payload.spreadsheetId}`, {
        headers: authHeaders
      });
      const data = await res.json();
      if (!res.ok) {
        return {
          status: res.status,
          body: { ok: false, status: res.status, error: data?.error?.message || `HTTP ${res.status}` }
        };
      }
      return { status: 200, body: { ok: true, data } };
    }

    case "getValues": {
      const range = encodeURIComponent(payload.range);
      const res = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${payload.spreadsheetId}/values/${range}`,
        { headers: authHeaders }
      );
      const data = await res.json();
      if (!res.ok) {
        return {
          status: res.status,
          body: { ok: false, status: res.status, error: data?.error?.message || `HTTP ${res.status}` }
        };
      }
      return { status: 200, body: { ok: true, data } };
    }

    case "batchGetValues": {
      const rangesQuery = (payload.ranges || [])
        .map((r: string) => `ranges=${encodeURIComponent(r)}`)
        .join("&");
      const res = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${payload.spreadsheetId}/values:batchGet?${rangesQuery}`,
        { headers: authHeaders }
      );
      const data = await res.json();
      if (!res.ok) {
        return {
          status: res.status,
          body: { ok: false, status: res.status, error: data?.error?.message || `HTTP ${res.status}` }
        };
      }
      return { status: 200, body: { ok: true, data } };
    }

    case "updateValues": {
      const range = encodeURIComponent(payload.range);
      const res = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${payload.spreadsheetId}/values/${range}?valueInputOption=USER_ENTERED`,
        {
          method: "PUT",
          headers: jsonHeaders,
          body: JSON.stringify({ values: payload.values || [] })
        }
      );
      const data = await res.json();
      if (!res.ok) {
        return {
          status: res.status,
          body: { ok: false, status: res.status, error: data?.error?.message || `HTTP ${res.status}` }
        };
      }
      return { status: 200, body: { ok: true, data } };
    }

    case "appendValues": {
      const range = encodeURIComponent(payload.range);
      const res = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${payload.spreadsheetId}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
        {
          method: "POST",
          headers: jsonHeaders,
          body: JSON.stringify({ values: payload.values || [] })
        }
      );
      const data = await res.json();
      if (!res.ok) {
        return {
          status: res.status,
          body: { ok: false, status: res.status, error: data?.error?.message || `HTTP ${res.status}` }
        };
      }
      return { status: 200, body: { ok: true, data } };
    }

    case "appendJobAtomic": {
      const spreadsheetId = String(payload.spreadsheetId || "").trim();
      const callDate = String(payload.callDate || "").trim();
      const headers: string[] = Array.isArray(payload.headers) ? payload.headers : [];
      const rawRowValues: any[] = Array.isArray(payload.rowValues) ? [...payload.rowValues] : [];

      if (!spreadsheetId || rawRowValues.length === 0) {
        return {
          status: 400,
          body: { ok: false, status: 400, error: "spreadsheetId and rowValues are required" }
        };
      }

      const derived = parseMonthYearPartsServer(callDate);
      const monthYear = String(payload.monthYear || derived.monthYear).trim();
      const monthNumStr = derived.monthNumStr;
      const yearStr = derived.yearStr;

      return await withJobSheetLock(`${spreadsheetId}::${monthYear}`, async () => {
        const readColA = async () => {
          const colARange = encodeURIComponent(`${monthYear}!A2:A`);
          const res = await fetch(
            `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${colARange}`,
            { headers: authHeaders }
          );
          const data = await res.json();
          return { res, data };
        };

        const normJobNum = (v: any): string => String(v ?? "").trim().replace(/^0+(?=\d)/, "");

        const computeNextJobNum = (rowsA: any[][], excludeRowNum?: number): { jobNumber: string; maxSeq: number } => {
          let maxSeq = 0;
          const used = new Set<string>();
          for (let i = 0; i < rowsA.length; i++) {
            const sheetRow = i + 2;
            if (excludeRowNum && sheetRow === excludeRowNum) continue;
            const rawVal = rowsA[i]?.[0] !== undefined && rowsA[i]?.[0] !== null ? String(rowsA[i][0]).trim() : "";
            if (!rawVal) continue;
            used.add(normJobNum(rawVal));
            const seq = extractJobSeqServer(rawVal);
            if (seq > maxSeq) maxSeq = seq;
          }
          let nextSeq = maxSeq + 1;
          let candidate = `${String(nextSeq).padStart(2, "0")}${monthNumStr}${yearStr}`;
          while (used.has(normJobNum(candidate))) {
            nextSeq += 1;
            candidate = `${String(nextSeq).padStart(2, "0")}${monthNumStr}${yearStr}`;
          }
          return { jobNumber: candidate, maxSeq };
        };

        // 1. Fresh read of Column A (auto-create tab if missing)
        let colAResult = await readColA();
        if (!colAResult.res.ok && (colAResult.res.status === 400 || colAResult.res.status === 404)) {
          await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
            method: "POST",
            headers: jsonHeaders,
            body: JSON.stringify({
              requests: [{
                addSheet: {
                  properties: {
                    title: monthYear,
                    gridProperties: { rowCount: 1000, columnCount: Math.max(55, headers.length) }
                  }
                }
              }]
            })
          });
          if (headers.length > 0) {
            const endCol = colIndexToLetter(headers.length - 1);
            const headerRange = encodeURIComponent(`${monthYear}!A1:${endCol}1`);
            await fetch(
              `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${headerRange}?valueInputOption=RAW`,
              {
                method: "PUT",
                headers: jsonHeaders,
                body: JSON.stringify({ values: [headers] })
              }
            );
          }
          colAResult = { res: { ok: true, status: 200 } as Response, data: { values: [] } };
        } else if (!colAResult.res.ok) {
          return {
            status: colAResult.res.status,
            body: {
              ok: false,
              status: colAResult.res.status,
              error: colAResult.data?.error?.message || `HTTP ${colAResult.res.status}`
            }
          };
        }

        // 2. Compute next unique Job Number from live sheet data
        let { jobNumber: assignedJobNumber } = computeNextJobNum(colAResult.data?.values || []);
        rawRowValues[0] = assignedJobNumber;

        // 3. Append row via INSERT_ROWS
        const appendRange = encodeURIComponent(`${monthYear}!A1`);
        const appendRes = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${appendRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
          {
            method: "POST",
            headers: jsonHeaders,
            body: JSON.stringify({ values: [rawRowValues] })
          }
        );
        const appendData = await appendRes.json();
        if (!appendRes.ok) {
          return {
            status: appendRes.status,
            body: {
              ok: false,
              status: appendRes.status,
              error: appendData?.error?.message || `HTTP ${appendRes.status}`
            }
          };
        }

        const myRowNumber = parseRowNumberFromUpdatedRange(appendData?.updates?.updatedRange);

        // 4. Post-write verification & self-healing against multi-instance / cross-client race conditions
        if (myRowNumber) {
          for (let attempt = 0; attempt < 5; attempt++) {
            const verify = await readColA();
            if (!verify.res.ok) break;
            const rowsA: any[][] = verify.data?.values || [];
            const targetNorm = normJobNum(assignedJobNumber);
            const matchingRows: number[] = [];
            for (let i = 0; i < rowsA.length; i++) {
              const val = rowsA[i]?.[0] !== undefined && rowsA[i]?.[0] !== null ? String(rowsA[i][0]).trim() : "";
              if (val && normJobNum(val) === targetNorm) {
                matchingRows.push(i + 2);
              }
            }

            // Unique or we won the first-row tie-break -> done!
            if (matchingRows.length <= 1 || matchingRows[0] === myRowNumber) {
              break;
            }

            // Another concurrent write took the same Job Number on an earlier row -> reassign ONLY our row's Column A
            const reassigned = computeNextJobNum(rowsA, myRowNumber);
            assignedJobNumber = reassigned.jobNumber;
            const cellRange = encodeURIComponent(`${monthYear}!A${myRowNumber}`);
            const fixRes = await fetch(
              `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${cellRange}?valueInputOption=USER_ENTERED`,
              {
                method: "PUT",
                headers: jsonHeaders,
                body: JSON.stringify({ values: [[assignedJobNumber]] })
              }
            );
            if (!fixRes.ok) break;
          }
        }

        return {
          status: 200,
          body: {
            ok: true,
            data: {
              jobNumber: assignedJobNumber,
              monthYear,
              rowNumber: myRowNumber
            }
          }
        };
      });
    }

    case "clearValues": {
      const range = encodeURIComponent(payload.range);
      const res = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${payload.spreadsheetId}/values/${range}:clear`,
        {
          method: "POST",
          headers: jsonHeaders
        }
      );
      const data = await res.json();
      if (!res.ok) {
        return {
          status: res.status,
          body: { ok: false, status: res.status, error: data?.error?.message || `HTTP ${res.status}` }
        };
      }
      return { status: 200, body: { ok: true, data } };
    }

    case "addSheet": {
      const sheetProps: Record<string, any> = { title: payload.title };
      if (Number(payload.columnCount) > 0) {
        sheetProps.gridProperties = {
          rowCount: Number(payload.rowCount) > 0 ? Number(payload.rowCount) : 1000,
          columnCount: Number(payload.columnCount)
        };
      }
      const res = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${payload.spreadsheetId}:batchUpdate`,
        {
          method: "POST",
          headers: jsonHeaders,
          body: JSON.stringify({
            requests: [{ addSheet: { properties: sheetProps } }]
          })
        }
      );
      const data = await res.json();
      if (!res.ok) {
        return {
          status: res.status,
          body: { ok: false, status: res.status, error: data?.error?.message || `HTTP ${res.status}` }
        };
      }
      return { status: 200, body: { ok: true, data } };
    }

    case "ensureSheetColumns": {
      const minColumns = Math.max(1, Math.min(200, Number(payload.minColumns) || 55));
      const targetTitles: string[] = Array.isArray(payload.titles) ? payload.titles : [];
      const metaRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${payload.spreadsheetId}?fields=sheets.properties(sheetId,title,gridProperties(columnCount,rowCount))`,
        { headers: jsonHeaders }
      );
      const metaData = await metaRes.json();
      if (!metaRes.ok) {
        return {
          status: metaRes.status,
          body: { ok: false, status: metaRes.status, error: metaData?.error?.message || `HTTP ${metaRes.status}` }
        };
      }
      const sheets = metaData?.sheets || [];
      const requests: any[] = [];
      const expanded: string[] = [];
      for (const s of sheets) {
        const title = String(s?.properties?.title || "").trim();
        const sheetId = s?.properties?.sheetId;
        const cols = Number(s?.properties?.gridProperties?.columnCount || 0);
        if (targetTitles.length > 0 && !targetTitles.includes(title)) continue;
        if (typeof sheetId === "number" && cols < minColumns) {
          requests.push({
            updateSheetProperties: {
              properties: {
                sheetId,
                gridProperties: { columnCount: minColumns }
              },
              fields: "gridProperties.columnCount"
            }
          });
          expanded.push(title);
        }
      }
      if (requests.length > 0) {
        const updRes = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${payload.spreadsheetId}:batchUpdate`,
          {
            method: "POST",
            headers: jsonHeaders,
            body: JSON.stringify({ requests })
          }
        );
        const updData = await updRes.json();
        if (!updRes.ok) {
          return {
            status: updRes.status,
            body: { ok: false, status: updRes.status, error: updData?.error?.message || `HTTP ${updRes.status}` }
          };
        }
      }
      return { status: 200, body: { ok: true, data: { expanded } } };
    }

    case "createSpreadsheet": {
      const sheetTitles: string[] = payload.sheetTitles || ["JAN2026"];
      const createRes = await fetch("https://sheets.googleapis.com/v4/spreadsheets", {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify({
          properties: { title: payload.title || "Call Center Record / FR-SV-04; Rev.00" },
          sheets: sheetTitles.map((title) => ({ properties: { title } }))
        })
      });
      const created = await createRes.json();
      if (!createRes.ok) {
        return {
          status: createRes.status,
          body: { ok: false, status: createRes.status, error: created?.error?.message || "Failed to create spreadsheet" }
        };
      }
      if (payload.headers && payload.headers.length > 0) {
        const endCol = colIndexToLetter(payload.headers.length - 1);
        await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${created.spreadsheetId}/values:batchUpdate`,
          {
            method: "POST",
            headers: jsonHeaders,
            body: JSON.stringify({
              valueInputOption: "RAW",
              data: sheetTitles.map((t) => ({ range: `${t}!A1:${endCol}1`, values: [payload.headers] }))
            })
          }
        );
      }
      return { status: 200, body: { ok: true, data: { spreadsheetId: created.spreadsheetId } } };
    }

    case "createDriveFolder": {
      const bodyPayload: any = {
        name: payload.folderName || "Service Job Sheets PDF",
        mimeType: "application/vnd.google-apps.folder"
      };
      if (payload.parentFolderId) bodyPayload.parents = [payload.parentFolderId];
      const res = await fetch("https://www.googleapis.com/drive/v3/files?supportsAllDrives=true", {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify(bodyPayload)
      });
      const data = await res.json();
      if (!res.ok) {
        return {
          status: res.status,
          body: { ok: false, status: res.status, error: data?.error?.message || "Failed to create folder" }
        };
      }
      return { status: 200, body: { ok: true, data } };
    }

    case "uploadFile": {
      const metadata: any = {
        name: payload.name || "file",
        mimeType: payload.mimeType || "application/octet-stream"
      };
      if (payload.parentFolderId) metadata.parents = [payload.parentFolderId];

      const boundary = "iis_service_bridge_boundary";
      const fileBuffer = Buffer.from(payload.base64Data || "", "base64");
      const metaPart = Buffer.from(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${metadata.mimeType}\r\n\r\n`,
        "utf8"
      );
      const endPart = Buffer.from(`\r\n--${boundary}--`, "utf8");
      const multipartBody = Buffer.concat([metaPart, fileBuffer, endPart]);

      const res = await fetch(
        "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": `multipart/related; boundary=${boundary}`
          },
          body: multipartBody
        }
      );
      const data = await res.json();
      if (!res.ok) {
        const rawMsg = data?.error?.message || "Failed to upload file";
        let friendlyMsg = rawMsg;
        if (res.status === 404 && payload.parentFolderId) {
          friendlyMsg = `ไม่พบโฟลเดอร์ Google Drive ID ${payload.parentFolderId} — กรุณาแชร์โฟลเดอร์นี้ให้ ${sa.client_email} ด้วยสิทธิ์ Editor / Content Manager (หรือตั้งค่า Apps Script Web App URL ในหน้า System Connections)`;
        } else if (rawMsg.toLowerCase().includes("storage quota")) {
          friendlyMsg = `ไม่สามารถอัปโหลดไฟล์เข้า My Drive ส่วนตัวผ่าน Service Account ได้โดยตรง — เพื่อให้ทุกเครื่องอัปโหลดรูปเข้า SmartService_Images (${payload.parentFolderId || "1D63gZYe2e5NYI1JkXLZcOq9b97LPyRVF"}) โดยไม่ต้อง Login Mail กรุณาให้เจ้าของโฟลเดอร์วาง Apps Script Web App URL (Execute as: Me) ในหน้า System Connections 1 ครั้ง`;
        }
        return {
          status: res.status,
          body: { ok: false, status: res.status, error: friendlyMsg }
        };
      }
      return { status: 200, body: { ok: true, data } };
    }

    case "listDriveFiles": {
      const folderId = String(payload.folderId || "").trim();
      if (!folderId) {
        return { status: 400, body: { ok: false, status: 400, error: "folderId is required" } };
      }

      const folderMetaRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name,mimeType&supportsAllDrives=true`,
        { headers: authHeaders }
      );
      const folderMeta = await folderMetaRes.json();
      if (!folderMetaRes.ok) {
        const rawErr = folderMeta?.error?.message || `HTTP ${folderMetaRes.status}`;
        return {
          status: folderMetaRes.status,
          body: {
            ok: false,
            status: folderMetaRes.status,
            error: `ไม่สามารถเข้าถึงโฟลเดอร์ Google Drive (${folderId}) — กรุณาแชร์โฟลเดอร์แบบ Anyone with the link (Viewer) หรือแชร์ให้ ${sa.client_email} (${rawErr})`
          }
        };
      }

      const listChildren = async (parentId: string): Promise<any[]> => {
        const collected: any[] = [];
        let pageToken: string | undefined = undefined;
        do {
          const q = encodeURIComponent(`'${parentId}' in parents and trashed = false`);
          const fields = encodeURIComponent("nextPageToken,files(id,name,mimeType,webViewLink,modifiedTime)");
          const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "";
          const url = `https://www.googleapis.com/drive/v3/files?q=${q}&supportsAllDrives=true&includeItemsFromAllDrives=true&pageSize=1000&fields=${fields}${tokenParam}`;
          const listRes = await fetch(url, { headers: authHeaders });
          const listData = await listRes.json();
          if (!listRes.ok) {
            throw new Error(listData?.error?.message || `Drive list failed (HTTP ${listRes.status})`);
          }
          if (Array.isArray(listData.files)) {
            collected.push(...listData.files);
          }
          pageToken = listData.nextPageToken;
        } while (pageToken);
        return collected;
      };

      const topEntries = await listChildren(folderId);
      const isPdfEntry = (f: any) =>
        f?.mimeType === "application/pdf" || /\.pdf$/i.test(String(f?.name || ""));
      const isFolderEntry = (f: any) => f?.mimeType === "application/vnd.google-apps.folder";

      const pdfFiles: any[] = topEntries.filter(isPdfEntry);
      const subFolders = topEntries.filter(isFolderEntry).slice(0, 24);

      if (subFolders.length > 0) {
        const subResults = await Promise.all(
          subFolders.map(async (sf: any) => {
            try {
              const items = await listChildren(sf.id);
              return items.filter(isPdfEntry);
            } catch {
              return [];
            }
          })
        );
        subResults.forEach((arr) => pdfFiles.push(...arr));
      }

      return {
        status: 200,
        body: {
          ok: true,
          data: {
            folderId,
            folderName: folderMeta.name || "",
            files: pdfFiles
          }
        }
      };
    }

    default:
      return { status: 400, body: { ok: false, status: 400, error: `Unknown action: ${action}` } };
  }
}

function doRawHttpRequest(
  targetUrl: string,
  options: {
    method: "GET" | "POST";
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  }
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(targetUrl);
    const transport = parsedUrl.protocol === "http:" ? http : https;

    const reqHeaders: Record<string, string> = {
      "User-Agent": "IIS-Service-Bridge/1.0",
      "Accept": "application/json, text/plain, */*",
      "Connection": "close",
      ...(options.headers || {})
    };

    if (options.body !== undefined) {
      reqHeaders["Content-Length"] = String(Buffer.byteLength(options.body, "utf8"));
    }

    const req = transport.request(
      {
        protocol: parsedUrl.protocol,
        hostname: parsedUrl.hostname,
        port: parsedUrl.port || (parsedUrl.protocol === "http:" ? 80 : 443),
        path: parsedUrl.pathname + parsedUrl.search,
        method: options.method,
        agent: false,
        headers: reqHeaders
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            status: res.statusCode || 500,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8")
          });
        });
        res.on("error", reject);
      }
    );

    req.setTimeout(options.timeoutMs ?? 30000, () => {
      req.destroy(new Error("Request to Google Apps Script timed out"));
    });

    req.on("error", reject);
    if (options.body !== undefined) {
      req.write(options.body, "utf8");
    }
    req.end();
  });
}

function isTransientNetworkError(err: any): boolean {
  const code = err?.code || err?.cause?.code || "";
  const msg = String(err?.message || "").toLowerCase();
  return (
    code === "ECONNRESET" ||
    code === "ETIMEDOUT" ||
    code === "EPIPE" ||
    code === "ECONNREFUSED" ||
    code === "EAI_AGAIN" ||
    msg.includes("econnreset") ||
    msg.includes("socket hang up") ||
    msg.includes("timed out")
  );
}

async function postToAppsScript(targetGasUrl: string, bodyObj: { action: string; payload: any }) {
  const payloadStr = JSON.stringify(bodyObj);
  const isReadAction = ["ping", "getMetadata", "getValues", "batchGetValues"].includes(bodyObj.action);
  const maxAttempts = isReadAction ? 3 : 2;

  let lastErr: any = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      let res = await doRawHttpRequest(targetGasUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: payloadStr
      });

      let currentUrl = targetUrlFrom(targetGasUrl);
      let redirectCount = 0;

      while (
        [301, 302, 303, 307, 308].includes(res.status) &&
        res.headers.location &&
        redirectCount < 5
      ) {
        const nextLocation = Array.isArray(res.headers.location)
          ? res.headers.location[0]
          : res.headers.location;
        const resolvedUrl = new URL(nextLocation, currentUrl).toString();

        if (resolvedUrl.includes("accounts.google.com")) {
          return {
            status: 403,
            body: "",
            isAuthRedirect: true
          };
        }

        let getAttempt = 0;
        while (true) {
          try {
            res = await doRawHttpRequest(resolvedUrl, { method: "GET" });
            break;
          } catch (getErr: any) {
            getAttempt++;
            if (getAttempt >= 3 || !isTransientNetworkError(getErr)) throw getErr;
            await new Promise((r) => setTimeout(r, 250 * getAttempt));
          }
        }

        currentUrl = resolvedUrl;
        redirectCount++;
      }

      return { status: res.status, body: res.body, isAuthRedirect: false };
    } catch (err: any) {
      lastErr = err;
      if (attempt < maxAttempts && isTransientNetworkError(err)) {
        await new Promise((r) => setTimeout(r, 350 * attempt));
        continue;
      }
      throw err;
    }
  }

  throw lastErr || new Error("Failed to contact Google Apps Script");
}

function targetUrlFrom(url: string) {
  return url;
}

export function createExpressApp() {
  const app = express();

  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  // ==========================================
  // No-Login Google Bridge Config & Proxy APIs
  // ==========================================
  app.get("/api/bridge/config", async (req, res) => {
    const cfg = await hydrateGasUrlFromSheetIfNeeded(loadBridgeConfig());
    const mode = cfg.gasWebAppUrl
      ? "gas"
      : cfg.serviceAccount
      ? "service_account"
      : "none";

    res.json({
      configured: mode !== "none",
      mode,
      gasWebAppUrl: cfg.gasWebAppUrl,
      hasServiceAccount: Boolean(cfg.serviceAccount),
      serviceAccountEmail: cfg.serviceAccount?.client_email || null,
      spreadsheetId: cfg.spreadsheetId,
      pmSpreadsheetId: cfg.pmSpreadsheetId,
      cmOnCallSpreadsheetId: cfg.cmOnCallSpreadsheetId,
      drivePdfFolderId: cfg.drivePdfFolderId
    });
  });

  app.post("/api/bridge/config", async (req, res) => {
    try {
      const current = loadBridgeConfig();
      const {
        gasWebAppUrl,
        spreadsheetId,
        pmSpreadsheetId,
        cmOnCallSpreadsheetId,
        drivePdfFolderId,
        serviceAccountJson,
        clearServiceAccount
      } = req.body || {};

      const next: BridgeConfigStore = {
        gasWebAppUrl: typeof gasWebAppUrl === "string" ? gasWebAppUrl.trim() : current.gasWebAppUrl,
        spreadsheetId: typeof spreadsheetId === "string" ? spreadsheetId.trim() : current.spreadsheetId,
        pmSpreadsheetId: typeof pmSpreadsheetId === "string" ? pmSpreadsheetId.trim() : current.pmSpreadsheetId,
        cmOnCallSpreadsheetId:
          typeof cmOnCallSpreadsheetId === "string"
            ? cmOnCallSpreadsheetId.trim()
            : current.cmOnCallSpreadsheetId,
        drivePdfFolderId:
          typeof drivePdfFolderId === "string" ? drivePdfFolderId.trim() : current.drivePdfFolderId,
        serviceAccount: current.serviceAccount
      };

      if (clearServiceAccount) {
        next.serviceAccount = null;
        cachedServiceToken = null;
      } else if (typeof serviceAccountJson === "string" && serviceAccountJson.trim()) {
        const parsed = parseServiceAccountJson(serviceAccountJson);
        if (!parsed) {
          return res.status(400).json({
            error: "Service Account JSON ไม่ถูกต้อง (ต้องมี client_email และ private_key)"
          });
        }
        next.serviceAccount = parsed;
        cachedServiceToken = null;
      }

      saveBridgeConfig(next);
      sheetConfigHydrated = true;
      if (typeof gasWebAppUrl === "string") {
        await persistGasUrlToSheet(next, next.gasWebAppUrl);
      }

      const mode = next.gasWebAppUrl
        ? "gas"
        : next.serviceAccount
        ? "service_account"
        : "none";

      res.json({
        success: true,
        configured: mode !== "none",
        mode,
        gasWebAppUrl: next.gasWebAppUrl,
        hasServiceAccount: Boolean(next.serviceAccount),
        serviceAccountEmail: next.serviceAccount?.client_email || null,
        spreadsheetId: next.spreadsheetId,
        pmSpreadsheetId: next.pmSpreadsheetId,
        cmOnCallSpreadsheetId: next.cmOnCallSpreadsheetId,
        drivePdfFolderId: next.drivePdfFolderId
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || "Failed to update bridge config" });
    }
  });

  app.post("/api/google-bridge", async (req, res) => {
    try {
      const { action, payload, gasWebAppUrl } = req.body || {};
      if (!action) {
        return res.status(400).json({ ok: false, error: "action is required" });
      }

      const cfg = await hydrateGasUrlFromSheetIfNeeded(loadBridgeConfig());
      const targetGasUrl = (typeof gasWebAppUrl === "string" && gasWebAppUrl.trim()) || cfg.gasWebAppUrl;
      const isDriveAction = action === "uploadFile" || action === "createDriveFolder";
      const isExplicitGasUrl = typeof gasWebAppUrl === "string" && gasWebAppUrl.trim().length > 0;

      // Read-only Drive listing: try Service Account first (works immediately for shared folders without GAS redeploy),
      // then fall back to Apps Script Web App if Service Account does not have folder access.
      if (action === "listDriveFiles" && cfg.serviceAccount) {
        const saResult = await executeViaServiceAccount(cfg.serviceAccount, action, payload || {});
        if (saResult.body?.ok) {
          return res.status(200).json(saResult.body);
        }
        if (!targetGasUrl) {
          return res.status(200).json(saResult.body);
        }
        if (!targetGasUrl.endsWith("/dev")) {
          try {
            const gasResult = await postToAppsScript(targetGasUrl, { action, payload: payload || {} });
            const parsed = JSON.parse(gasResult.body || "{}");
            if (parsed?.ok) {
              return res.json(parsed);
            }
          } catch {}
        }
        return res.status(200).json(saResult.body);
      }

      // Hybrid routing:
      // - If Service Account is present AND it's a Sheets action (not Drive upload/folder or explicit GAS ping), prefer ultra-fast Service Account.
      // - For Drive actions (uploadFile / createDriveFolder) and ping when GAS URL is active/passed, route through Apps Script (Execute as: Me).
      const shouldUseGas =
        Boolean(targetGasUrl) &&
        (isDriveAction ||
          action === "listDriveFiles" ||
          (action === "ping" && (isExplicitGasUrl || Boolean(cfg.gasWebAppUrl))) ||
          !cfg.serviceAccount);

      // Priority 1: Google Apps Script Web App Bridge
      if (shouldUseGas && targetGasUrl) {
        if (targetGasUrl.endsWith("/dev")) {
          return res.status(200).json({
            ok: false,
            status: 403,
            error:
              "คุณกำลังใช้ลิงก์ /dev (สำหรับผู้พัฒนาเท่านั้น) — กรุณากด Deploy > New deployment > Web app (Who has access: Anyone) แล้วนำลิงก์ที่ลงท้ายด้วย /exec มาใช้งานแทน"
          });
        }

        const gasResult = await postToAppsScript(targetGasUrl, { action, payload: payload || {} });
        const rawText = gasResult.body || "";

        if (gasResult.isAuthRedirect || gasResult.status === 401 || rawText.trim().startsWith("<")) {
          return res.status(200).json({
            ok: false,
            status: 403,
            error:
              "Apps Script Web App ไม่สามารถเข้าถึงได้แบบสาธารณะ (HTTP " +
              gasResult.status +
              ") — กรุณาตรวจสอบในหน้า Apps Script ว่ากด Deploy > New deployment > Web app โดยตั้งค่า Execute as: Me และ Who has access: Anyone แล้วคัดลอกลิงก์ /exec ล่าสุดมาวางใหม่ (หากบัญชี Google Workspace องค์กรบล็อกการแชร์แบบ Anyone ให้สร้าง Apps Script บนบัญชี @gmail.com ส่วนตัว)"
          });
        }

        let parsed: any;
        try {
          parsed = JSON.parse(rawText);
        } catch {
          return res.status(200).json({
            ok: false,
            status: 502,
            error: `Apps Script response is not valid JSON (HTTP ${gasResult.status}): ${rawText.slice(0, 200)}`
          });
        }

        if (!parsed.ok) {
          const errStr = String(parsed.error || "");
          if (
            errStr.includes("DriveApp") ||
            errStr.includes("auth/drive") ||
            errStr.includes("permission to call") ||
            errStr.includes("สิทธิ์ Google Drive")
          ) {
            return res.status(200).json({
              ...parsed,
              ok: false,
              status: Number(parsed.status) || 403,
              error:
                "Apps Script ยังไม่ได้รับสิทธิ์เข้าถึง Google Drive — ให้เปิด script.google.com ด้วยบัญชีเจ้าของโฟลเดอร์ (ponlawat.james09@gmail.com) -> คัดลอก Code.gs ล่าสุดจากหน้า System Connections -> เลือกฟังก์ชัน authorizeDriveAccess แล้วกด ▶ Run เพื่อกด Allow ยืนยันสิทธิ์ Drive -> จากนั้นกด Deploy > New deployment (หรือ Manage deployments > Edit > New version) แล้วนำลิงก์ /exec มาบันทึกใหม่"
            });
          }
          return res.status(200).json({
            ...parsed,
            ok: false,
            status: Number(parsed.status) || 500
          });
        }

        return res.json(parsed);
      }

      // Priority 2: Google Service Account
      if (cfg.serviceAccount) {
        const saResult = await executeViaServiceAccount(cfg.serviceAccount, action, payload || {});
        return res.status(200).json(saResult.body);
      }

      return res.status(200).json({
        ok: false,
        status: 503,
        errorCode: "BRIDGE_NOT_CONFIGURED",
        error:
          "ยังไม่ได้เชื่อมต่อ Apps Script Bridge หรือ Service Account — กรุณาไปที่ System Connections เพื่อวาง Web App URL"
      });
    } catch (err: any) {
      console.warn("Google Bridge Error:", err?.message || err);
      const isReset = isTransientNetworkError(err);
      res.status(200).json({
        ok: false,
        status: isReset ? 502 : 500,
        error: isReset
          ? `เชื่อมต่อ Google Apps Script ขัดข้องชั่วคราว (${err?.code || err?.cause?.code || "ECONNRESET"}) กรุณาลองใหม่อีกครั้งหรือตรวจสอบ Web App URL`
          : err.message || "Google Bridge proxy error"
      });
    }
  });

  // LINE Webhook Endpoint for fetching Group ID
  app.post("/webhook", async (req, res) => {
    try {
      const events = req.body.events;

      if (!events || events.length === 0) {
        return res.status(200).send("OK");
      }

      const channelAccessToken =
        process.env.LINE_CHANNEL_ACCESS_TOKEN ||
        (req.query.token as string) ||
        EMBEDDED_LINE_CHANNEL_ACCESS_TOKEN;

      for (const event of events) {
        if (event.type === "message" && event.message.type === "text") {
          const text = event.message.text.trim();

          if (text === "!groupid" || text === "ขอรหัสกลุ่ม") {
            const groupId = event.source.groupId;
            const replyToken = event.replyToken;

            if (groupId && replyToken && channelAccessToken) {
              const replyMessage = `รหัส Group ID ของกลุ่มนี้คือ: ${groupId}\nให้นำรหัสนี้ไปใส่ในหน้า System Connections ได้เลยค่ะ`;

              await fetch("https://api.line.me/v2/bot/message/reply", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "Authorization": `Bearer ${channelAccessToken}`
                },
                body: JSON.stringify({
                  replyToken: replyToken,
                  messages: [
                    {
                      type: "text",
                      text: replyMessage
                    }
                  ]
                })
              });
            } else if (!groupId) {
              const userId = event.source.userId;
              if (userId && replyToken && channelAccessToken) {
                await fetch("https://api.line.me/v2/bot/message/reply", {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${channelAccessToken}`
                  },
                  body: JSON.stringify({
                    replyToken: replyToken,
                    messages: [{ type: "text", text: `นี่คือแชทส่วนตัว ไม่ใช่กลุ่ม\nUser ID ของคุณคือ: ${userId}` }]
                  })
                });
              }
            } else if (!channelAccessToken) {
              console.warn("Webhook received but no Channel Access Token configured. Set LINE_CHANNEL_ACCESS_TOKEN env var or pass ?token= in webhook URL.");
            }
          }
        }
      }
      res.status(200).send("OK");
    } catch (error) {
      console.error("Webhook Error:", error);
      res.status(500).send("Internal Server Error");
    }
  });

  // ==========================================
  // Thailand Hospital Map & Region APIs
  // ==========================================
  app.get("/api/map/regions", (req, res) => {
    try {
      res.json({
        success: true,
        regions: THAILAND_REGIONS
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/map/hospitals", (req, res) => {
    try {
      const regionFilter = req.query.region as string;
      let list = THAILAND_HOSPITALS_DATABASE;
      if (regionFilter && regionFilter !== "All") {
        list = list.filter((h) => h.region.toLowerCase() === regionFilter.toLowerCase());
      }
      res.json({
        success: true,
        total: list.length,
        hospitals: list
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/map/resolve-locations", (req, res) => {
    try {
      const items: Array<{ hospitalName: string; hintRegion?: string; metadata?: any }> = req.body.items || [];
      if (!Array.isArray(items)) {
        return res.status(400).json({ error: "items array is required" });
      }

      const results = items.map((item) => {
        const location = resolveHospitalLocation(item.hospitalName, item.hintRegion);
        return {
          hospitalName: item.hospitalName,
          hintRegion: item.hintRegion,
          location,
          metadata: item.metadata
        };
      });

      res.json({
        success: true,
        count: results.length,
        results
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Hardcoded Telegram Bot Configuration (Embedded directly in system, no per-device setting required)
  const TELEGRAM_BOT_TOKEN = "9053573002:AAHZovzwSjReuDpAiZ7eeBoaHetwWFZqSkk";
  const TELEGRAM_CHAT_ID = "-1004379656642";

  // Hardcoded LINE OA Messaging API Configuration (Embedded directly in system, no per-device setting required)
  const EMBEDDED_LINE_CHANNEL_ACCESS_TOKEN = "2tNJ9uonYekriWaowXc3gv+mSEER3DJYSxvyuS9/tRnWYTmM7heSy8f1z/uL+07nu1wyf0P1afLoIx2NsOimbfcKnUDyfe43BeqWkLJpYAsWTydXxgWcas0rYtuDZDp3d9TO4b2buN79Xldf9wQCMAdB04t89/1O/w1cDnyilFU=";
  const EMBEDDED_LINE_USER_ID = "U6299f07e82be6a58c5d5342d281bf156";

  // API Route for Notifications (Telegram + LINE OA / LINE Notify)
  app.post("/api/notify", async (req, res) => {
    try {
      const { message, notifyToken, channelAccessToken, userId, enableLineOA } = req.body;

      if (!message) {
        return res.status(400).json({ error: "Message is required" });
      }

      let telegramSuccess = false;
      let lineNotifySuccess = false;
      let lineOASuccess = false;
      const errors: string[] = [];

      // 1. Always send via Embedded Telegram Bot
      if (TELEGRAM_BOT_TOKEN && TELEGRAM_CHAT_ID) {
        try {
          const tgRes = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              chat_id: TELEGRAM_CHAT_ID,
              text: message
            })
          });

          if (!tgRes.ok) {
            const tgErrText = await tgRes.text();
            errors.push(`Telegram failed: ${tgErrText}`);
          } else {
            telegramSuccess = true;
          }
        } catch (err: any) {
          errors.push(`Telegram error: ${err.message}`);
        }
      }

      // 2. Send via LINE Notify (if token provided)
      if (notifyToken) {
        try {
          const notifyParams = new URLSearchParams();
          notifyParams.append("message", message);

          const notifyRes = await fetch("https://notify-api.line.me/api/notify", {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${notifyToken}`,
              "Content-Type": "application/x-www-form-urlencoded"
            },
            body: notifyParams
          });

          if (!notifyRes.ok) {
            errors.push(`LINE Notify failed: ${notifyRes.statusText}`);
          } else {
            lineNotifySuccess = true;
          }
        } catch (err: any) {
          errors.push(`LINE Notify error: ${err.message}`);
        }
      }

      // 3. Send via LINE OA Messaging API (Embedded in system by default, or overridden if provided)
      const effectiveLineOAToken =
        (typeof channelAccessToken === "string" && channelAccessToken.trim()) ||
        process.env.LINE_CHANNEL_ACCESS_TOKEN ||
        EMBEDDED_LINE_CHANNEL_ACCESS_TOKEN;
      const effectiveLineUserId =
        (typeof userId === "string" && userId.trim()) ||
        process.env.LINE_USER_ID ||
        EMBEDDED_LINE_USER_ID;

      if (enableLineOA !== false && effectiveLineOAToken && effectiveLineUserId) {
        try {
          const oaRes = await fetch("https://api.line.me/v2/bot/message/push", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${effectiveLineOAToken}`
            },
            body: JSON.stringify({
              to: effectiveLineUserId,
              messages: [
                {
                  type: "text",
                  text: message
                }
              ]
            })
          });

          if (!oaRes.ok) {
            const errorBody = await oaRes.text();
            errors.push(`LINE OA failed: ${errorBody}`);
          } else {
            lineOASuccess = true;
          }
        } catch (err: any) {
          errors.push(`LINE OA error: ${err.message}`);
        }
      }

      res.json({
        success: telegramSuccess || lineNotifySuccess || lineOASuccess,
        telegramSuccess,
        lineNotifySuccess,
        lineOASuccess,
        errors
      });
    } catch (error: any) {
      console.error("API Error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  // API Route for Quotation Extraction
  app.post("/api/extract-quotation", async (req, res) => {
    try {
      const { fileData, mimeType } = req.body;
      if (!fileData || !mimeType) {
        return res.status(400).json({ error: "fileData and mimeType are required" });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server" });
      }

      const ai = new GoogleGenAI({
        apiKey: apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build"
          }
        }
      });

      let response;
      let retries = 5;
      let delay = 3000;

      while (retries > 0) {
        try {
          response = await ai.models.generateContent({
            model: "gemini-3.7-flash",
            contents: [
              {
                inlineData: {
                  data: fileData,
                  mimeType: mimeType
                }
              },
              {
                text: "Extract the following details from this Thai quotation document: Date (วันที่), Quotation Number (เลขที่), Customer (ลูกค้า/ชื่อโรงพยาบาล), Job Name (ชื่องาน), Description (รายละเอียด), Total Amount (จำนวนเงินรวมทั้งสิ้น), and Reference/Job Type (อ้างอิง - ระบุว่าเป็น PM หรือ CM)."
              }
            ],
            config: {
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  date: { type: Type.STRING, description: "Date of the quotation (วันที่)" },
                  quotationNumber: { type: Type.STRING, description: "Quotation number (เลขที่)" },
                  customerName: { type: Type.STRING, description: "Customer name or hospital name (ลูกค้า / ชื่อโรงพยาบาล)" },
                  jobName: { type: Type.STRING, description: "Job name or project name (ชื่องาน)" },
                  description: { type: Type.STRING, description: "Description or list of items (รายละเอียด)" },
                  totalAmount: { type: Type.NUMBER, description: "Total amount including tax as a number (จำนวนเงินรวมทั้งสิ้น)" },
                  jobType: { type: Type.STRING, description: "Job Type (usually PM or CM), extracted from 'อ้างอิง' (Reference)" }
                },
                required: ["date", "quotationNumber", "jobName", "description", "totalAmount"]
              }
            }
          });
          break;
        } catch (err: any) {
          console.error("API Error during generation:", err.message || err);
          retries--;

          const is503 = err.status === 503 || String(err).includes("503") || String(err).includes("UNAVAILABLE");
          const is429 = err.status === 429 || String(err).includes("429") || String(err).includes("RESOURCE_EXHAUSTED") || String(err).includes("Quota exceeded");

          if (retries === 0 || (!is503 && !is429)) {
            throw err;
          }

          let waitTime = delay;
          if (is429) {
            const match = String(err.message).match(/retry in ([0-9.]+)s/);
            if (match && match[1]) {
              waitTime = Math.min(parseFloat(match[1]) * 1000 + 1000, 60000);
            } else {
              waitTime = 10000;
            }
          }

          console.log(`Retrying after ${waitTime}ms... (${retries} retries left)`);
          await new Promise((r) => setTimeout(r, waitTime));

          if (is503) {
            delay *= 1.5;
          }
        }
      }

      const text = response?.text || "{}";
      const data = JSON.parse(text);
      res.json(data);
    } catch (error: any) {
      console.error("Extraction error:", error.message || error);

      let errorMsg = error.message || "Failed to extract quotation";
      if (String(errorMsg).includes("503") || String(errorMsg).includes("UNAVAILABLE")) {
        errorMsg = "ระบบ AI กำลังมีผู้ใช้งานจำนวนมาก กรุณารอสักครู่แล้วลองอัปโหลดใหม่อีกครั้ง (AI Service is currently busy, please try again in a few seconds).";
      } else if (String(errorMsg).includes("429") || String(errorMsg).includes("RESOURCE_EXHAUSTED") || String(errorMsg).includes("Quota exceeded")) {
        errorMsg = "โควต้าการใช้งาน AI เต็มชั่วคราว กรุณารอสักประมาณ 1 นาทีแล้วลองใหม่อีกครั้ง (API Quota Exceeded)";
      }

      res.status(500).json({ error: errorMsg });
    }
  });

  // ==========================================
  // Service Report 6-Digit PIN Verification
  // ==========================================
  const SERVICE_REPORT_PIN_MAX_ATTEMPTS = 5;
  const SERVICE_REPORT_PIN_LOCKOUT_MS = 30_000;
  const serviceReportPinAttempts = new Map<string, { count: number; lockedUntil: number }>();

  app.post("/api/service-report/verify-pin", (req, res) => {
    try {
      const forwarded = req.headers["x-forwarded-for"];
      const clientIp = (
        typeof forwarded === "string"
          ? forwarded.split(",")[0].trim()
          : req.ip || req.socket?.remoteAddress || "unknown"
      );
      const now = Date.now();
      const attempt = serviceReportPinAttempts.get(clientIp);

      if (attempt && attempt.lockedUntil > now) {
        const retryAfterSeconds = Math.ceil((attempt.lockedUntil - now) / 1000);
        return res.status(429).json({
          ok: false,
          error: `กรอกรหัสผิดเกินจำนวนที่กำหนด กรุณารอ ${retryAfterSeconds} วินาทีแล้วลองใหม่`,
          retryAfterSeconds
        });
      }

      const rawPin = typeof req.body?.pin === "string" ? req.body.pin.trim() : "";
      if (!/^\d{6}$/.test(rawPin)) {
        return res.status(400).json({
          ok: false,
          error: "กรุณากรอกรหัส PIN ตัวเลข 6 หลักให้ครบถ้วน"
        });
      }

      const configuredPin = (process.env.SERVICE_REPORT_PIN || "251717").trim();
      const inputHash = crypto.createHash("sha256").update(rawPin).digest();
      const expectedHash = crypto.createHash("sha256").update(configuredPin).digest();
      const isValid =
        inputHash.length === expectedHash.length &&
        crypto.timingSafeEqual(inputHash, expectedHash);

      if (isValid) {
        serviceReportPinAttempts.delete(clientIp);
        return res.status(200).json({ ok: true });
      }

      const currentCount = attempt && attempt.lockedUntil <= now && attempt.lockedUntil > 0
        ? 1
        : (attempt?.count || 0) + 1;

      if (currentCount >= SERVICE_REPORT_PIN_MAX_ATTEMPTS) {
        serviceReportPinAttempts.set(clientIp, {
          count: 0,
          lockedUntil: now + SERVICE_REPORT_PIN_LOCKOUT_MS
        });
        const retryAfterSeconds = Math.ceil(SERVICE_REPORT_PIN_LOCKOUT_MS / 1000);
        return res.status(429).json({
          ok: false,
          error: `กรอกรหัส PIN ผิดครบ ${SERVICE_REPORT_PIN_MAX_ATTEMPTS} ครั้ง กรุณารอ ${retryAfterSeconds} วินาทีแล้วลองใหม่`,
          retryAfterSeconds
        });
      }

      serviceReportPinAttempts.set(clientIp, { count: currentCount, lockedUntil: 0 });
      const remainingAttempts = SERVICE_REPORT_PIN_MAX_ATTEMPTS - currentCount;
      return res.status(401).json({
        ok: false,
        error: `รหัส PIN ไม่ถูกต้อง (เหลือโอกาสอีก ${remainingAttempts} ครั้ง)`,
        remainingAttempts
      });
    } catch (error: any) {
      console.error("Service Report PIN verify error:", error?.message || error);
      return res.status(500).json({ ok: false, error: "ไม่สามารถตรวจสอบรหัส PIN ได้ กรุณาลองใหม่อีกครั้ง" });
    }
  });

  // ==========================================
  // IIS Service Engineer 6-Digit PIN Auth (Engineers Sheet)
  // ==========================================
  const AUTH_TOKEN_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
  const AUTH_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
  const AUTH_PIN_CHANGE_TTL_MS = 10 * 60 * 1000; // 10 minutes
  const DEFAULT_ENGINEER_PIN = "123456";
  const AUTH_MAX_ATTEMPTS = 5;
  const AUTH_LOCKOUT_MS = 30_000;
  const authFailedAttempts = new Map<string, { count: number; lockedUntil: number }>();

  interface SheetEngineerRecord {
    rowNumber: number; // 1-indexed sheet row
    engineerName: string;
    email: string;
    passwordPin: string;
    privilege: "admin" | "executive";
    pinColIndex: number; // 0-indexed
  }

  function signAuthToken(payload: Record<string, unknown>, ttlMs: number): string {
    const exp = Date.now() + ttlMs;
    const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString("base64url");
    const sig = crypto.createHmac("sha256", AUTH_TOKEN_SECRET).update(body).digest("base64url");
    return `${body}.${sig}`;
  }

  function verifyAuthToken(token: string, expectedPurpose: "session" | "change_pin"): Record<string, any> | null {
    if (!token || typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const expectedSig = crypto.createHmac("sha256", AUTH_TOKEN_SECRET).update(body).digest("base64url");
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    try {
      const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
      if (!parsed || typeof parsed !== "object") return null;
      if (parsed.purpose !== expectedPurpose) return null;
      if (typeof parsed.exp !== "number" || Date.now() > parsed.exp) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function extractBearerToken(req: express.Request): string {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
      return authHeader.slice(7).trim();
    }
    return "";
  }

  function hashPinScrypt(pin: string): string {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync(pin, salt, 32).toString("hex");
    return `scrypt$${salt}$${derived}`;
  }

  function verifyStoredPin(inputPin: string, storedValue: string): boolean {
    const stored = String(storedValue || "").trim();
    if (!stored) return false;

    if (stored.startsWith("scrypt$")) {
      const parts = stored.split("$");
      if (parts.length !== 3) return false;
      const [, salt, hashHex] = parts;
      if (!salt || !hashHex) return false;
      try {
        const derived = crypto.scryptSync(inputPin, salt, 32);
        const expected = Buffer.from(hashHex, "hex");
        return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
      } catch {
        return false;
      }
    }

    // Legacy / manual plaintext PIN support in Google Sheets (e.g. if admin typed a 6-digit PIN to reset)
    const normalizedStored = /^\d+$/.test(stored) && stored.length < 6 ? stored.padStart(6, "0") : stored;
    const inputHash = crypto.createHash("sha256").update(inputPin).digest();
    const expectedHash = crypto.createHash("sha256").update(normalizedStored).digest();
    return inputHash.length === expectedHash.length && crypto.timingSafeEqual(inputHash, expectedHash);
  }

  function getClientKey(req: express.Request, engineerName?: string): string {
    const forwarded = req.headers["x-forwarded-for"];
    const ip =
      typeof forwarded === "string"
        ? forwarded.split(",")[0].trim()
        : req.ip || req.socket?.remoteAddress || "unknown";
    return engineerName ? `${ip}::${engineerName.trim().toLowerCase()}` : ip;
  }

  function normalizePrivilege(raw: unknown): "admin" | "executive" {
    const val = String(raw || "").trim().toLowerCase();
    return val === "executive" ? "executive" : "admin";
  }

  async function fetchEngineersFromSheet(): Promise<{
    spreadsheetId: string;
    engineers: SheetEngineerRecord[];
    pinColIndex: number;
  }> {
    const cfg = loadBridgeConfig();
    const spreadsheetId = cfg.spreadsheetId;
    if (!spreadsheetId) {
      throw new Error("Spreadsheet ID is not configured on the server.");
    }
    if (!cfg.serviceAccount) {
      throw new Error("Service Account is not configured for Engineer authentication.");
    }

    const result = await executeViaServiceAccount(cfg.serviceAccount, "getValues", {
      spreadsheetId,
      range: "Engineers!A1:Z200"
    });

    if (!result.body?.ok) {
      throw new Error(result.body?.error || "ไม่สามารถอ่านข้อมูลแผ่นงาน Engineers ได้");
    }

    const values: any[][] = result.body?.data?.values || [];
    if (values.length < 1) {
      return { spreadsheetId, engineers: [], pinColIndex: 2 };
    }

    const headers = values[0].map((h: any) => String(h || "").trim().toLowerCase());
    const nameCol = headers.findIndex((h: string) => h === "engineer name" || h === "name" || h === "engineer");
    const emailCol = headers.findIndex((h: string) => h === "email");
    const pinCol = headers.findIndex((h: string) => h === "passwordpin" || h === "password pin" || h === "pin");
    const privCol = headers.findIndex((h: string) => h === "privilege" || h === "role");

    const resolvedNameCol = nameCol !== -1 ? nameCol : 0;
    const resolvedEmailCol = emailCol !== -1 ? emailCol : 1;
    const resolvedPinCol = pinCol !== -1 ? pinCol : 2;
    const resolvedPrivCol = privCol !== -1 ? privCol : 3;

    const engineers: SheetEngineerRecord[] = [];
    for (let i = 1; i < values.length; i++) {
      const row = values[i] || [];
      const engineerName = String(row[resolvedNameCol] || "").trim();
      if (!engineerName) continue;
      engineers.push({
        rowNumber: i + 1,
        engineerName,
        email: String(row[resolvedEmailCol] || "").trim(),
        passwordPin: String(row[resolvedPinCol] || "").trim(),
        privilege: normalizePrivilege(row[resolvedPrivCol]),
        pinColIndex: resolvedPinCol
      });
    }

    return { spreadsheetId, engineers, pinColIndex: resolvedPinCol };
  }

  async function writeEngineerPinToSheet(spreadsheetId: string, rowNumber: number, pinColIndex: number, hashedPin: string): Promise<void> {
    const cfg = loadBridgeConfig();
    if (!cfg.serviceAccount) {
      throw new Error("Service Account is not configured for saving Engineer PIN.");
    }
    const token = await getServiceAccountAccessToken(cfg.serviceAccount);
    const colLetter = colIndexToLetter(pinColIndex);
    const range = `Engineers!${colLetter}${rowNumber}`;
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=RAW`;
    const resp = await fetch(url, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        range,
        majorDimension: "ROWS",
        values: [[hashedPin]]
      })
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(`บันทึกรหัส PIN ลง Google Sheets ไม่สำเร็จ (${resp.status}): ${errText.slice(0, 180)}`);
    }
  }

  app.get("/api/auth/engineers", async (_req, res) => {
    try {
      const { engineers } = await fetchEngineersFromSheet();
      const safeList = engineers.map((eng) => ({
        engineerName: eng.engineerName,
        email: eng.email,
        privilege: eng.privilege,
        needsPinChange: !eng.passwordPin
      }));
      return res.status(200).json({ ok: true, engineers: safeList });
    } catch (error: any) {
      console.error("Failed to fetch engineers for login:", error?.message || error);
      return res.status(500).json({
        ok: false,
        error: "ไม่สามารถโหลดรายชื่อผู้ใช้งานจากแผ่นงาน Engineers ได้ กรุณาลองใหม่อีกครั้ง"
      });
    }
  });

  app.post("/api/auth/login", async (req, res) => {
    try {
      const engineerName = typeof req.body?.engineerName === "string" ? req.body.engineerName.trim() : "";
      const rawPin = typeof req.body?.pin === "string" ? req.body.pin.trim() : "";

      if (!engineerName) {
        return res.status(400).json({ ok: false, error: "กรุณาเลือกชื่อผู้ใช้งาน (Engineer Name)" });
      }
      if (!/^\d{6}$/.test(rawPin)) {
        return res.status(400).json({ ok: false, error: "กรุณากรอกรหัส PIN ตัวเลข 6 หลักให้ครบถ้วน" });
      }

      const clientKey = getClientKey(req, engineerName);
      const now = Date.now();
      const attempt = authFailedAttempts.get(clientKey);
      if (attempt && attempt.lockedUntil > now) {
        const retryAfterSeconds = Math.ceil((attempt.lockedUntil - now) / 1000);
        return res.status(429).json({
          ok: false,
          error: `กรอกรหัสผิดเกินจำนวนที่กำหนด กรุณารอ ${retryAfterSeconds} วินาทีแล้วลองใหม่`,
          retryAfterSeconds
        });
      }

      const { engineers } = await fetchEngineersFromSheet();
      const record = engineers.find((e) => e.engineerName === engineerName);
      if (!record) {
        return res.status(401).json({ ok: false, error: "ไม่พบรายชื่อผู้ใช้งานนี้ในแผ่นงาน Engineers" });
      }

      const isFirstTimeDefault = !record.passwordPin;
      const isValid = isFirstTimeDefault
        ? verifyStoredPin(rawPin, DEFAULT_ENGINEER_PIN)
        : verifyStoredPin(rawPin, record.passwordPin);

      if (!isValid) {
        const currentCount =
          attempt && attempt.lockedUntil <= now && attempt.lockedUntil > 0
            ? 1
            : (attempt?.count || 0) + 1;
        if (currentCount >= AUTH_MAX_ATTEMPTS) {
          authFailedAttempts.set(clientKey, { count: 0, lockedUntil: now + AUTH_LOCKOUT_MS });
          const retryAfterSeconds = Math.ceil(AUTH_LOCKOUT_MS / 1000);
          return res.status(429).json({
            ok: false,
            error: `กรอกรหัส PIN ผิดครบ ${AUTH_MAX_ATTEMPTS} ครั้ง กรุณารอ ${retryAfterSeconds} วินาทีแล้วลองใหม่`,
            retryAfterSeconds
          });
        }
        authFailedAttempts.set(clientKey, { count: currentCount, lockedUntil: 0 });
        const remainingAttempts = AUTH_MAX_ATTEMPTS - currentCount;
        return res.status(401).json({
          ok: false,
          error: isFirstTimeDefault
            ? `รหัส PIN เริ่มต้นไม่ถูกต้อง (ใช้ 123456 สำหรับการเข้าสู่ระบบครั้งแรก) เหลือโอกาสอีก ${remainingAttempts} ครั้ง`
            : `รหัส PIN ไม่ถูกต้อง (เหลือโอกาสอีก ${remainingAttempts} ครั้ง)`,
          remainingAttempts
        });
      }

      authFailedAttempts.delete(clientKey);

      const safeUser = {
        engineerName: record.engineerName,
        email: record.email,
        privilege: record.privilege
      };

      if (isFirstTimeDefault) {
        const changeToken = signAuthToken(
          {
            purpose: "change_pin",
            engineerName: record.engineerName,
            rowNumber: record.rowNumber
          },
          AUTH_PIN_CHANGE_TTL_MS
        );
        return res.status(200).json({
          ok: true,
          requiresPinChange: true,
          changeToken,
          user: { ...safeUser, needsPinChange: true }
        });
      }

      const token = signAuthToken(
        {
          purpose: "session",
          engineerName: record.engineerName,
          email: record.email,
          privilege: record.privilege
        },
        AUTH_SESSION_TTL_MS
      );

      return res.status(200).json({
        ok: true,
        requiresPinChange: false,
        token,
        user: safeUser
      });
    } catch (error: any) {
      console.error("Login error:", error?.message || error);
      return res.status(500).json({ ok: false, error: "ไม่สามารถเข้าสู่ระบบได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง" });
    }
  });

  app.post("/api/auth/change-pin", async (req, res) => {
    try {
      const changeToken = extractBearerToken(req);
      const claims = verifyAuthToken(changeToken, "change_pin");
      if (!claims || typeof claims.engineerName !== "string") {
        return res.status(401).json({
          ok: false,
          error: "เซสชันสำหรับเปลี่ยนรหัส PIN หมดอายุ กรุณาเข้าสู่ระบบด้วยรหัสเริ่มต้นใหม่อีกครั้ง"
        });
      }

      const newPin = typeof req.body?.newPin === "string" ? req.body.newPin.trim() : "";
      const confirmPin = typeof req.body?.confirmPin === "string" ? req.body.confirmPin.trim() : "";

      if (!/^\d{6}$/.test(newPin)) {
        return res.status(400).json({ ok: false, error: "รหัส PIN ใหม่ต้องเป็นตัวเลข 6 หลักเท่านั้น" });
      }
      if (newPin !== confirmPin) {
        return res.status(400).json({ ok: false, error: "รหัส PIN ใหม่และการยืนยันรหัสไม่ตรงกัน" });
      }
      if (newPin === DEFAULT_ENGINEER_PIN) {
        return res.status(400).json({
          ok: false,
          error: "ไม่สามารถใช้รหัสเริ่มต้น 123456 ได้ กรุณาตั้งรหัส PIN ส่วนตัวใหม่ 6 หลัก"
        });
      }

      const { spreadsheetId, engineers } = await fetchEngineersFromSheet();
      const record = engineers.find((e) => e.engineerName === claims.engineerName);
      if (!record) {
        return res.status(404).json({ ok: false, error: "ไม่พบรายชื่อผู้ใช้งานนี้ในแผ่นงาน Engineers" });
      }
      if (record.passwordPin) {
        return res.status(409).json({
          ok: false,
          error: "ผู้ใช้งานนี้ได้ตั้งรหัส PIN ส่วนตัวแล้ว กรุณาเข้าสู่ระบบด้วยรหัส PIN ใหม่"
        });
      }

      const hashedPin = hashPinScrypt(newPin);
      await writeEngineerPinToSheet(spreadsheetId, record.rowNumber, record.pinColIndex, hashedPin);

      const safeUser = {
        engineerName: record.engineerName,
        email: record.email,
        privilege: record.privilege
      };
      const sessionToken = signAuthToken(
        {
          purpose: "session",
          engineerName: record.engineerName,
          email: record.email,
          privilege: record.privilege
        },
        AUTH_SESSION_TTL_MS
      );

      return res.status(200).json({
        ok: true,
        token: sessionToken,
        user: safeUser
      });
    } catch (error: any) {
      console.error("Change PIN error:", error?.message || error);
      return res.status(500).json({
        ok: false,
        error: "ไม่สามารถบันทึกรหัส PIN ใหม่ลง Google Sheets ได้ กรุณาลองใหม่อีกครั้ง"
      });
    }
  });

  app.get("/api/auth/me", async (req, res) => {
    try {
      const token = extractBearerToken(req);
      const claims = verifyAuthToken(token, "session");
      if (!claims || typeof claims.engineerName !== "string") {
        return res.status(401).json({ ok: false, error: "Unauthorized" });
      }

      const { engineers } = await fetchEngineersFromSheet();
      const record = engineers.find((e) => e.engineerName === claims.engineerName);
      if (!record) {
        return res.status(401).json({ ok: false, error: "User no longer exists" });
      }

      return res.status(200).json({
        ok: true,
        user: {
          engineerName: record.engineerName,
          email: record.email,
          privilege: record.privilege
        }
      });
    } catch (error: any) {
      console.error("Auth me error:", error?.message || error);
      return res.status(500).json({ ok: false, error: "ไม่สามารถตรวจสอบสถานะผู้ใช้งานได้" });
    }
  });

  app.post("/api/auth/logout", (_req, res) => {
    return res.status(200).json({ ok: true });
  });

  return app;
}
