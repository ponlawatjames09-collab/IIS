import { ServiceJob } from './types';
import { callGoogleBridge, shouldUseBridge } from './googleBridgeClient';

export const HEADERS = [
  "Job Number", "Call Date", "Job Status", "PM Cycle", "Job Type", 
  "Hospital Name", "Department", "Equipment Name", "Serial Number", "Equipment Type", 
  "Problem Description", "Safety Q1", "Safety Q2", "Customer Name", "Customer Phone", 
  "Building Floor", "Engineer Name", "Service Date", "Warranty Status", "Remark", 
  "Document Status", "Revenue", "Cost", "Product", "Is Repair", "Is Complain", "Spare Parts", "Spare Part Serial/12NC", "Spare Part Description", "Spare Part Remark", "Billing Status", "Engineer 2", "Engineer 3", "Engineer 4", "Spare Parts 2", "Spare Part 2 Serial/12NC", "Spare Part 2 Description", "Spare Part 2 Remark", "Travel Time Start", "Travel Time Stop", "Process Time Start", "Process Time Stop", "Process Description", "Spare Parts 3", "Invoice", "เลขที่สัญญา", "ชื่อเจ้าหน้าที่วางบิล", "เบอร์โทร", "Spare Part 3 Serial/12NC", "Spare Part 3 Description", "Spare Part 3 Remark", "Status Work"
];

export const MONTHS_2026 = [
  "JAN2026", "FEB2026", "MAR2026", "APR2026", "MAY2026", "JUN2026",
  "JUL2026", "AUG2026", "SEP2026", "OCT2026", "NOV2026", "DEC2026"
];

export const MONTHS_2027 = [
  "JAN2027", "FEB2027", "MAR2027", "APR2027", "MAY2027", "JUN2027",
  "JUL2027", "AUG2027", "SEP2027", "OCT2027", "NOV2027", "DEC2027"
];

export const MONTHS = MONTHS_2026;
export const ALL_MONTHS = [...MONTHS_2026, ...MONTHS_2027];

// ==========================================================
// Dual-Mode Google Sheets Transport + Cache + Quota Retry
// ==========================================================

interface ValuesResponse {
  ok: boolean;
  status: number;
  values: any[][];
  error?: string;
}

interface MutationResponse {
  ok: boolean;
  status: number;
  error?: string;
  updatedRange?: string;
}

const META_CACHE_TTL_MS = 120_000;
const VALUES_CACHE_TTL_MS = 45_000;
const STALE_FALLBACK_MAX_MS = 10 * 60_000;

interface CacheEntry<T> {
  timestamp: number;
  data: T;
}

const readCache = new Map<string, CacheEntry<any>>();
const inFlightReads = new Map<string, Promise<any>>();

export const invalidateSpreadsheetCache = (spreadsheetId?: string): void => {
  if (!spreadsheetId) {
    readCache.clear();
    return;
  }
  const prefix = `|${spreadsheetId}|`;
  for (const key of Array.from(readCache.keys())) {
    if (key.includes(prefix)) {
      readCache.delete(key);
    }
  }
};

const isQuotaError = (status: number, message?: string): boolean => {
  if (status === 429) return true;
  const m = String(message || '').toLowerCase();
  return m.includes('quota exceeded') || m.includes('rate limit') || m.includes('too many requests');
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const runWithDedupeAndRetry = async <T>(
  cacheKey: string,
  ttlMs: number,
  executor: () => Promise<T>,
  shouldCacheResult: (val: T) => boolean = () => true,
  isQuotaFailureResult?: (val: T) => boolean
): Promise<T> => {
  const now = Date.now();
  const cached = readCache.get(cacheKey);
  if (cached && now - cached.timestamp < ttlMs) {
    return cached.data as T;
  }

  const existingInFlight = inFlightReads.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight as Promise<T>;
  }

  const task = (async () => {
    const delays = [1400, 3000, 5500];
    let lastError: any = null;
    let lastResult: T | undefined;

    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        const result = await executor();
        if (isQuotaFailureResult && isQuotaFailureResult(result)) {
          lastResult = result;
          if (attempt < delays.length) {
            await sleep(delays[attempt] + Math.floor(Math.random() * 400));
            continue;
          }
          if (cached && Date.now() - cached.timestamp < STALE_FALLBACK_MAX_MS) {
            return cached.data as T;
          }
          return result;
        }
        if (shouldCacheResult(result)) {
          readCache.set(cacheKey, { timestamp: Date.now(), data: result });
        }
        return result;
      } catch (err: any) {
        lastError = err;
        const status = err?.status || (String(err?.message || '').includes('429') ? 429 : 0);
        if (isQuotaError(status, err?.message) && attempt < delays.length) {
          await sleep(delays[attempt] + Math.floor(Math.random() * 400));
          continue;
        }
        if (isQuotaError(status, err?.message) && cached && Date.now() - cached.timestamp < STALE_FALLBACK_MAX_MS) {
          return cached.data as T;
        }
        throw err;
      }
    }

    if (lastResult !== undefined) return lastResult;
    throw lastError;
  })();

  inFlightReads.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inFlightReads.delete(cacheKey);
  }
};

const sheetsCreateSpreadsheet = async (
  title: string,
  sheetTitles: string[],
  headers: string[],
  accessToken: string
): Promise<string> => {
  if (shouldUseBridge(accessToken)) {
    const res = await callGoogleBridge<{ spreadsheetId: string }>('createSpreadsheet', {
      title,
      sheetTitles,
      headers
    });
    if (!res.ok || !res.data?.spreadsheetId) {
      throw new Error(`Failed to create spreadsheet: ${res.error || `HTTP ${res.status}`}`);
    }
    return res.data.spreadsheetId;
  }

  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      properties: { title },
      sheets: sheetTitles.map(t => ({ properties: { title: t } }))
    })
  });

  if (!createRes.ok) {
    const errTxt = await createRes.text();
    throw new Error(`Failed to create spreadsheet: ${errTxt}`);
  }

  const createdSheet = await createRes.json();
  const spreadsheetId = createdSheet.spreadsheetId;

  const batchRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      valueInputOption: 'RAW',
      data: sheetTitles.map(m => ({
        range: `${m}!A1:AZ1`,
        values: [headers]
      }))
    })
  });

  if (!batchRes.ok) {
    const errTxt = await batchRes.text();
    throw new Error(`Failed to set spreadsheet headers: ${errTxt}`);
  }

  return spreadsheetId;
};

const sheetsGetMeta = async (spreadsheetId: string, accessToken: string): Promise<{ sheets: Array<{ properties: { title: string } }> }> => {
  const modeKey = shouldUseBridge(accessToken) ? 'bridge' : 'oauth';
  const cacheKey = `meta|${spreadsheetId}|${modeKey}`;

  return runWithDedupeAndRetry(
    cacheKey,
    META_CACHE_TTL_MS,
    async () => {
      if (shouldUseBridge(accessToken)) {
        const res = await callGoogleBridge<{ sheets: Array<{ properties: { title: string } }> }>('getMetadata', { spreadsheetId });
        if (!res.ok || !res.data) {
          const err: any = new Error(
            res.error
              ? `Google Sheets Bridge (${res.status}): ${res.error}`
              : `Failed to fetch spreadsheet metadata. Code: ${res.status}`
          );
          err.status = res.status;
          throw err;
        }
        return res.data;
      }

      const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${accessToken}` }
      });
      if (!metaRes.ok) {
        let errMsg = `Code: ${metaRes.status}`;
        try {
          const errJson = await metaRes.json();
          if (errJson.error && errJson.error.message) errMsg += ` - ${errJson.error.message}`;
        } catch {}
        const err: any = new Error(`Failed to fetch spreadsheet metadata. ${errMsg}. If you get 403, please make sure the Google Sheets API is enabled for this project and you have access to the sheet.`);
        err.status = metaRes.status;
        throw err;
      }
      return await metaRes.json();
    }
  );
};

const sheetsGetValues = async (spreadsheetId: string, rawRange: string, accessToken: string): Promise<ValuesResponse> => {
  const modeKey = shouldUseBridge(accessToken) ? 'bridge' : 'oauth';
  const cacheKey = `values|${spreadsheetId}|${modeKey}|${rawRange}`;

  return runWithDedupeAndRetry<ValuesResponse>(
    cacheKey,
    VALUES_CACHE_TTL_MS,
    async () => {
      if (shouldUseBridge(accessToken)) {
        const res = await callGoogleBridge<{ values?: any[][] }>('getValues', { spreadsheetId, range: rawRange });
        return {
          ok: res.ok,
          status: res.status,
          values: res.data?.values || [],
          error: res.error
        };
      }

      const encoded = encodeURIComponent(rawRange);
      const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encoded}`, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${accessToken}` }
      });
      if (!res.ok) {
        let errText = `Code: ${res.status}`;
        try {
          const errJson = await res.json();
          if (errJson.error?.message) errText += ` - ${errJson.error.message}`;
        } catch {}
        return { ok: false, status: res.status, values: [], error: errText };
      }
      const data = await res.json();
      return { ok: true, status: 200, values: data.values || [] };
    },
    (val) => val.ok,
    (val) => !val.ok && isQuotaError(val.status, val.error)
  );
};

/**
 * Always reads live values directly from Google Sheets (bypasses TTL readCache).
 * Used when computing unique Job Numbers or verifying concurrent writes.
 */
const sheetsGetValuesFresh = async (spreadsheetId: string, rawRange: string, accessToken: string): Promise<ValuesResponse> => {
  if (shouldUseBridge(accessToken)) {
    const res = await callGoogleBridge<{ values?: any[][] }>('getValues', { spreadsheetId, range: rawRange });
    return {
      ok: res.ok,
      status: res.status,
      values: res.data?.values || [],
      error: res.error
    };
  }

  const encoded = encodeURIComponent(rawRange);
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encoded}`, {
    method: 'GET',
    headers: { 'Authorization': `Bearer ${accessToken}` }
  });
  if (!res.ok) {
    let errText = `Code: ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson.error?.message) errText += ` - ${errJson.error.message}`;
    } catch {}
    return { ok: false, status: res.status, values: [], error: errText };
  }
  const data = await res.json();
  return { ok: true, status: 200, values: data.values || [] };
};

const sheetsBatchGetValues = async (
  spreadsheetId: string,
  rawRanges: string[],
  accessToken: string
): Promise<{ valueRanges: Array<{ range?: string; values?: any[][] }> }> => {
  if (rawRanges.length === 0) return { valueRanges: [] };

  const modeKey = shouldUseBridge(accessToken) ? 'bridge' : 'oauth';
  const cacheKey = `batch|${spreadsheetId}|${modeKey}|${rawRanges.join(',')}`;

  return runWithDedupeAndRetry(
    cacheKey,
    VALUES_CACHE_TTL_MS,
    async () => {
      if (shouldUseBridge(accessToken)) {
        const res = await callGoogleBridge<{ valueRanges?: Array<{ range?: string; values?: any[][] }> }>('batchGetValues', {
          spreadsheetId,
          ranges: rawRanges
        });
        if (!res.ok || !res.data) {
          const err: any = new Error(`Failed to fetch values from Google Sheet ranges. Code: ${res.status}${res.error ? ` - ${res.error}` : ''}`);
          err.status = res.status;
          throw err;
        }
        return { valueRanges: res.data.valueRanges || [] };
      }

      const rangesQuery = rawRanges.map(r => encodeURIComponent(r)).join('&ranges=');
      const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?ranges=${rangesQuery}`, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${accessToken}` }
      });
      if (!res.ok) {
        let errText = `Code: ${res.status}`;
        try {
          const errJson = await res.json();
          if (errJson.error?.message) errText += ` - ${errJson.error.message}`;
        } catch {}
        const err: any = new Error(`Failed to fetch values from Google Sheet ranges. ${errText}`);
        err.status = res.status;
        throw err;
      }
      const data = await res.json();
      return { valueRanges: data.valueRanges || [] };
    }
  );
};

const sheetsAppendValues = async (
  spreadsheetId: string,
  rawRange: string,
  values: any[][],
  accessToken: string
): Promise<MutationResponse> => {
  if (shouldUseBridge(accessToken)) {
    const res = await callGoogleBridge('appendValues', { spreadsheetId, range: rawRange, values });
    if (res.ok) invalidateSpreadsheetCache(spreadsheetId);
    return { ok: res.ok, status: res.status, error: res.error };
  }

  const encoded = encodeURIComponent(rawRange);
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encoded}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ values })
  });
  if (!res.ok) {
    const errText = await res.text();
    return { ok: false, status: res.status, error: errText };
  }
  const data = await res.json();
  invalidateSpreadsheetCache(spreadsheetId);
  return { ok: true, status: 200, updatedRange: data?.updates?.updatedRange };
};

const sheetsUpdateValues = async (
  spreadsheetId: string,
  rawRange: string,
  values: any[][],
  accessToken: string
): Promise<MutationResponse> => {
  if (shouldUseBridge(accessToken)) {
    const res = await callGoogleBridge('updateValues', { spreadsheetId, range: rawRange, values });
    if (res.ok) invalidateSpreadsheetCache(spreadsheetId);
    return { ok: res.ok, status: res.status, error: res.error };
  }

  const encoded = encodeURIComponent(rawRange);
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encoded}?valueInputOption=USER_ENTERED`, {
    method: 'PUT',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ values })
  });
  if (!res.ok) {
    const errText = await res.text();
    return { ok: false, status: res.status, error: errText };
  }
  invalidateSpreadsheetCache(spreadsheetId);
  return { ok: true, status: 200 };
};

const sheetsClearValues = async (
  spreadsheetId: string,
  rawRange: string,
  accessToken: string
): Promise<MutationResponse> => {
  if (shouldUseBridge(accessToken)) {
    const res = await callGoogleBridge('clearValues', { spreadsheetId, range: rawRange });
    if (res.ok) invalidateSpreadsheetCache(spreadsheetId);
    return { ok: res.ok, status: res.status, error: res.error };
  }

  const encoded = encodeURIComponent(rawRange);
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encoded}:clear`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    }
  });
  if (!res.ok) {
    const errText = await res.text();
    return { ok: false, status: res.status, error: errText };
  }
  invalidateSpreadsheetCache(spreadsheetId);
  return { ok: true, status: 200 };
};

const sheetsAddSheet = async (
  spreadsheetId: string,
  title: string,
  accessToken: string
): Promise<MutationResponse> => {
  if (shouldUseBridge(accessToken)) {
    const res = await callGoogleBridge('addSheet', { spreadsheetId, title });
    if (res.ok) invalidateSpreadsheetCache(spreadsheetId);
    return { ok: res.ok, status: res.status, error: res.error };
  }

  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      requests: [{ addSheet: { properties: { title } } }]
    })
  });
  if (!res.ok) {
    const errText = await res.text();
    return { ok: false, status: res.status, error: errText };
  }
  invalidateSpreadsheetCache(spreadsheetId);
  return { ok: true, status: 200 };
};

export const normalize24hTime = (val: any): string => {
  if (!val) return '';
  const str = String(val).trim();
  if (!str) return '';

  // Case 1: HH:mm (e.g. 13:00, 08:30)
  if (/^\d{1,2}:\d{2}$/.test(str)) {
    const [h, m] = str.split(':');
    return `${h.padStart(2, '0')}:${m}`;
  }

  // Case 2: HH:mm:ss (e.g. 13:00:00)
  if (/^\d{1,2}:\d{2}:\d{2}$/.test(str)) {
    const [h, m] = str.split(':');
    return `${h.padStart(2, '0')}:${m}`;
  }

  // Case 3: 12-hour AM/PM (e.g. 1:00 PM, 01:00:00 PM, 1:30:00 AM)
  const ampmMatch = str.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
  if (ampmMatch) {
    let h = parseInt(ampmMatch[1], 10);
    const m = ampmMatch[2];
    const isPM = ampmMatch[3].toUpperCase() === 'PM';
    if (isPM && h < 12) h += 12;
    if (!isPM && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${m}`;
  }

  // Case 4: 3 or 4 digits without colon (e.g. "830" -> "08:30", "1300" -> "13:00")
  if (/^\d{3,4}$/.test(str)) {
    const padded = str.padStart(4, '0');
    return `${padded.slice(0, 2)}:${padded.slice(2)}`;
  }

  return str;
};

export const normalizeJobStatus = (raw: any): ServiceJob['jobStatus'] => {
  const s = String(raw ?? '').trim();
  if (!s) return '-- Select --';
  const low = s.toLowerCase();
  if (low === 'done' || low === 'donne' || low === 'finished') return 'Done';
  if (low === 'inprogress' || low === 'in progress' || low === 'in-progress') return 'Inprogress';
  if (low === 'pending' || low === 'wait' || low === 'waiting') return 'Pending';
  if (low === 'cancelled' || low === 'canceled' || low === 'cancel') return 'Cancelled';
  if (low === 'sale support' || low === 'salesupport') return 'Sale Support';
  return s as ServiceJob['jobStatus'];
};

export const normalizeWarrantyStatus = (raw: any): ServiceJob['warrantyStatus'] => {
  const s = String(raw ?? '').trim();
  if (!s) return '-- Select --';
  const low = s.toLowerCase();
  if (low === 'guarantee' || low === 'guatantee' || low === 'warranty') return 'Guarantee';
  if (low === 'contract') return 'Contract';
  if (low === 'paid repair' || low === 'paid repairq' || low === 'paidrepair') return 'Paid Repair';
  if (low === 'sale support' || low === 'salesupport') return 'SaleSupport';
  return s as ServiceJob['warrantyStatus'];
};

export const mapRowToJob = (row: any[]): ServiceJob => {
  const rawJobType = row[4] ? String(row[4]).trim() : '-- Select --';
  let jobType = rawJobType;
  let pmTimesTotal = '';

  if (/^pm\s+/i.test(rawJobType)) {
    jobType = 'PM';
    pmTimesTotal = rawJobType.slice(2).trim();
  } else if (/^(pm|cm|ib|fco|ortho)$/i.test(rawJobType)) {
    const upper = rawJobType.toUpperCase();
    jobType = upper === 'ORTHO' ? 'Ortho' : upper;
  }

  return {
    jobNumber: row[0] ? String(row[0]).trim() : '',
    callDate: row[1] ? String(row[1]).trim() : '',
    jobStatus: normalizeJobStatus(row[2]),
    pmCycle: row[3] ? String(row[3]).trim() : '',
    jobType: jobType as any,
    pmTimesTotal: pmTimesTotal,
    hospitalName: row[5] ? String(row[5]).trim() : '',
    department: row[6] ? String(row[6]).trim() : '',
    equipmentName: row[7] ? String(row[7]).trim() : '',
    serialNumber: row[8] ? String(row[8]).trim() : '',
    equipmentType: row[9] ? String(row[9]).trim() : '',
    problemDescription: row[10] ? String(row[10]) : '',
    safetyQ1: (row[11] || 'N/A') as any,
    safetyQ2: (row[12] || 'N/A') as any,
    customerName: row[13] ? String(row[13]).trim() : '',
    customerPhone: row[14] ? String(row[14]).trim() : '',
    buildingFloor: row[15] ? String(row[15]).trim() : '',
    engineerName: row[16] ? String(row[16]).trim() : '',
    serviceDate: row[17] ? String(row[17]).trim() : '',
    warrantyStatus: normalizeWarrantyStatus(row[18]),
    remark: row[19] ? String(row[19]) : '',
    documentStatus: row[20] ? String(row[20]).trim() : '',
    revenue: row[21] ? Number(row[21]) || 0 : 0,
    cost: row[22] ? Number(row[22]) || 0 : 0,
    product: row[23] ? String(row[23]) : '',
    isRepair: String(row[24]).toUpperCase() === 'TRUE',
    isComplain: String(row[25]).toUpperCase() === 'TRUE',
    spareParts: row[26] ? String(row[26]) : '',
    sparePartSerial: row[27] ? String(row[27]) : '',
    sparePartDescription: row[28] ? String(row[28]) : '',
    sparePartRemark: row[29] ? String(row[29]) : '',
    billingStatus: row[30] ? String(row[30]) : '',
    engineer2: row[31] ? String(row[31]) : '',
    engineer3: row[32] ? String(row[32]) : '',
    engineer4: row[33] ? String(row[33]) : '',
    spareParts2: row[34] ? String(row[34]) : '',
    sparePartSerial2: row[35] ? String(row[35]) : '',
    sparePartDescription2: row[36] ? String(row[36]) : '',
    sparePartRemark2: row[37] ? String(row[37]) : '',
    travelTimeStart: normalize24hTime(row[38] || row[42] || ''),
    travelTimeStop: normalize24hTime(row[39] || row[43] || ''),
    processTimeStart: normalize24hTime(row[40] || row[44] || ''),
    processTimeStop: normalize24hTime(row[41] || row[45] || ''),
    processDescription: row[42] ? String(row[42]) : (row[46] ? String(row[46]) : ''),
    spareParts3: row[43] ? String(row[43]) : '',
    invoiceNumber: row[44] ? String(row[44]) : '',
    contractNumber: row[45] ? String(row[45]) : '',
    billingOfficerName: row[46] ? String(row[46]) : '',
    billingOfficerPhone: row[47] ? String(row[47]) : '',
    sparePartSerial3: row[48] ? String(row[48]) : '',
    sparePartDescription3: row[49] ? String(row[49]) : '',
    sparePartRemark3: row[50] ? String(row[50]) : '',
    statusWork: row[51] ? (String(row[51]).trim() as ServiceJob['statusWork']) : '',
  };
};

export const mapJobToRow = (job: ServiceJob): any[] => {
  const jobTypeStr = (job.jobType === 'PM' && job.pmTimesTotal) 
    ? `PM ${job.pmTimesTotal}` 
    : job.jobType;

  return [
    job.jobNumber,
    job.callDate,
    job.jobStatus,
    job.pmCycle,
    jobTypeStr,
    job.hospitalName,
    job.department,
    job.equipmentName,
    job.serialNumber,
    job.equipmentType,
    job.problemDescription,
    job.safetyQ1,
    job.safetyQ2,
    job.customerName,
    job.customerPhone,
    job.buildingFloor,
    job.engineerName,
    job.serviceDate,
    job.warrantyStatus,
    job.remark,
    job.documentStatus,
    job.revenue,
    job.cost,
    job.product,
    job.isRepair ? 'TRUE' : 'FALSE',
    job.isComplain ? 'TRUE' : 'FALSE',
    job.spareParts,
    job.sparePartSerial,
    job.sparePartDescription,
    job.sparePartRemark,
    job.billingStatus || '',
    job.engineer2 || '',
    job.engineer3 || '',
    job.engineer4 || '',
    job.spareParts2 || '',
    job.sparePartSerial2 || '',
    job.sparePartDescription2 || '',
    job.sparePartRemark2 || '',
    normalize24hTime(job.travelTimeStart) || '',
    normalize24hTime(job.travelTimeStop) || '',
    normalize24hTime(job.processTimeStart) || '',
    normalize24hTime(job.processTimeStop) || '',
    job.processDescription || '',
    job.spareParts3 || '',
    job.invoiceNumber || '',
    job.contractNumber || '',
    job.billingOfficerName || '',
    job.billingOfficerPhone || '',
    job.sparePartSerial3 || '',
    job.sparePartDescription3 || '',
    job.sparePartRemark3 || '',
    job.statusWork || ''
  ];
};

/**
 * Creates a brand new Spreadsheet in Google Drive with monthly tabs (2026 & 2027) and standard headers.
 */
export const createSpreadsheet = async (accessToken: string): Promise<string> => {
  return await sheetsCreateSpreadsheet("Call Center Record / FR-SV-04; Rev.00", ALL_MONTHS, HEADERS, accessToken);
};

/**
 * Tests connection to a spreadsheet by reading A1:Z1.
 */
export const testSheetsConnection = async (
  spreadsheetId: string,
  accessToken: string
): Promise<string[]> => {
  const res = await sheetsGetValues(spreadsheetId, 'A1:Z1', accessToken);
  if (!res.ok) {
    throw new Error(`Failed to test Sheets connection. ${res.error || `Code: ${res.status}`}`);
  }
  return res.values && res.values[0] ? res.values[0] : [];
};

export const fetchYearlyJobs = async (
  spreadsheetId: string,
  accessToken: string,
  yearFilter?: string
): Promise<ServiceJob[]> => {
  const metaData = await sheetsGetMeta(spreadsheetId, accessToken);
  const existingSheetTitles = (metaData.sheets || []).map((s: any) => s.properties.title);

  const validMonths = existingSheetTitles.filter((title: string) => {
    const clean = String(title || '').trim();
    const isMonthly = ALL_MONTHS.includes(clean) || /^(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\d{4}$/i.test(clean);
    if (!isMonthly) return false;
    if (yearFilter) {
      return clean.endsWith(yearFilter);
    }
    return true;
  });
  if (validMonths.length === 0) return [];

  const ranges = validMonths.map(m => `${m}!A2:BC`);
  const data = await sheetsBatchGetValues(spreadsheetId, ranges, accessToken);
  if (!data.valueRanges) return [];

  const allJobs: ServiceJob[] = [];
  data.valueRanges.forEach((rangeObj: any) => {
    if (rangeObj.values && rangeObj.values.length > 0) {
      allJobs.push(...rangeObj.values.map(mapRowToJob));
    }
  });

  return allJobs;
};

/**
 * Fetches all jobs for a specific month sheet.
 */
export const fetchMonthlyJobs = async (
  spreadsheetId: string, 
  monthYear: string, // e.g. "JAN2026" or "JAN2027"
  accessToken: string
): Promise<ServiceJob[]> => {
  const res = await sheetsGetValues(spreadsheetId, `${monthYear}!A2:BC`, accessToken);
  if (!res.ok) {
    if (res.status === 404 || res.status === 400) {
      return [];
    }
    throw new Error(`Failed to fetch values from Google Sheet range. ${res.error || `Code: ${res.status}`}`);
  }
  if (!res.values || res.values.length === 0) {
    return [];
  }
  return res.values.map(mapRowToJob);
};

const syncedBillingHeadersSpreadsheets = new Set<string>();
const inFlightYearProvision = new Map<string, Promise<{ created: string[]; headersUpdated: string[]; totalMonths: number }>>();

/**
 * Ensures monthly tabs (e.g. JAN2027-DEC2027) exist in the Call Center Record spreadsheet
 * and that all 52 standard headers (A1:AZ1) are populated cleanly.
 */
export const ensureYearMonthlySheetsAndHeaders = async (
  spreadsheetId: string,
  year: string | number,
  accessToken: string,
  forceCheck = false
): Promise<{ created: string[]; headersUpdated: string[]; totalMonths: number }> => {
  const targetYear = String(year).trim();
  const targetMonths = [
    'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
    'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'
  ].map(m => `${m}${targetYear}`);

  const storageKey = `sheets_provisioned_${targetYear}_${spreadsheetId}`;
  if (!forceCheck) {
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem(storageKey) === 'true') {
        return { created: [], headersUpdated: [], totalMonths: targetMonths.length };
      }
    } catch {}
  }

  const lockKey = `${spreadsheetId}:${targetYear}:${forceCheck ? 'force' : 'auto'}`;
  const existingTask = inFlightYearProvision.get(lockKey);
  if (existingTask) return existingTask;

  const task = (async () => {
    const created: string[] = [];
    const headersUpdated: string[] = [];

    if (forceCheck) {
      invalidateSpreadsheetCache(spreadsheetId);
    }

    const metaData = await sheetsGetMeta(spreadsheetId, accessToken);
    const existingSet = new Set(
      (metaData.sheets || []).map((s: any) => String(s.properties?.title || '').trim())
    );

    const missingMonths = targetMonths.filter(m => !existingSet.has(m));
    const existingTargetMonths = targetMonths.filter(m => existingSet.has(m));

    // Create missing monthly sheets and set full A1:AZ1 headers
    for (const monthTitle of missingMonths) {
      const addRes = await sheetsAddSheet(spreadsheetId, monthTitle, accessToken);
      if (!addRes.ok) {
        const errMsg = String(addRes.error || '').toLowerCase();
        if (!errMsg.includes('already exists')) {
          throw new Error(`ไม่สามารถสร้างแผ่นงาน ${monthTitle} ได้: ${addRes.error || `HTTP ${addRes.status}`}`);
        }
      } else {
        created.push(monthTitle);
      }

      const hdrRes = await sheetsUpdateValues(spreadsheetId, `${monthTitle}!A1:AZ1`, [HEADERS], accessToken);
      if (!hdrRes.ok) {
        throw new Error(`ไม่สามารถเพิ่มหัวตารางในแผ่นงาน ${monthTitle} ได้: ${hdrRes.error || `HTTP ${hdrRes.status}`}`);
      }
      headersUpdated.push(monthTitle);
    }

    // Verify headers on any already-existing target months
    if (existingTargetMonths.length > 0) {
      const ranges = existingTargetMonths.map(m => `${m}!A1:AZ1`);
      const batch = await sheetsBatchGetValues(spreadsheetId, ranges, accessToken);
      const valueRanges = batch.valueRanges || [];

      for (let idx = 0; idx < existingTargetMonths.length; idx++) {
        const monthTitle = existingTargetMonths[idx];
        const row1 = valueRanges[idx]?.values?.[0] || [];
        const firstCol = String(row1[0] || '').trim();
        const atCol = String(row1[45] || '').trim();
        const auCol = String(row1[46] || '').trim();
        const avCol = String(row1[47] || '').trim();
        const azCol = String(row1[51] || '').trim();

        if (!firstCol || row1.length < HEADERS.length || atCol !== HEADERS[45] || auCol !== HEADERS[46] || avCol !== HEADERS[47] || azCol !== HEADERS[51]) {
          // If row 1 has no standard Job Number header, write all 52 headers cleanly
          if (!firstCol || row1.length < 44) {
            const upd = await sheetsUpdateValues(spreadsheetId, `${monthTitle}!A1:AZ1`, [HEADERS], accessToken);
            if (upd.ok) headersUpdated.push(monthTitle);
          } else {
            // Preserve existing A..AS headers while filling AT..AZ
            const updAtAz = await sheetsUpdateValues(
              spreadsheetId,
              `${monthTitle}!AT1:AZ1`,
              [HEADERS.slice(45, 52)],
              accessToken
            );
            if (updAtAz.ok) headersUpdated.push(monthTitle);
          }
        }
      }
    }

    invalidateSpreadsheetCache(spreadsheetId);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(storageKey, 'true');
      }
    } catch {}

    return { created, headersUpdated, totalMonths: targetMonths.length };
  })();

  inFlightYearProvision.set(lockKey, task);
  try {
    return await task;
  } finally {
    inFlightYearProvision.delete(lockKey);
  }
};

export const ensure2027MonthlySheetsAndHeaders = async (
  spreadsheetId: string,
  accessToken: string,
  forceCheck = false
): Promise<{ created: string[]; headersUpdated: string[]; totalMonths: number }> => {
  return ensureYearMonthlySheetsAndHeaders(spreadsheetId, '2027', accessToken, forceCheck);
};

/**
 * Ensures columns AT (เลขที่สัญญา), AU (ชื่อเจ้าหน้าที่วางบิล), and AV (เบอร์โทร)
 * headers exist across all existing monthly tabs (JAN2026-DEC2026 and JAN2027-DEC2027) in the spreadsheet.
 */
export const ensureBillingContactHeadersAllMonths = async (
  spreadsheetId: string,
  accessToken: string
): Promise<void> => {
  if (!spreadsheetId || !accessToken) return;
  if (syncedBillingHeadersSpreadsheets.has(spreadsheetId)) return;

  try {
    const metaData = await sheetsGetMeta(spreadsheetId, accessToken);
    const existingTitles = new Set(
      (metaData.sheets || []).map((s: any) => String(s.properties?.title || '').trim())
    );

    const targetMonths = ALL_MONTHS.filter(m => existingTitles.has(m));
    if (targetMonths.length === 0) {
      syncedBillingHeadersSpreadsheets.add(spreadsheetId);
      return;
    }

    const ranges = targetMonths.map(m => `${m}!AT1:AZ1`);
    const data = await sheetsBatchGetValues(spreadsheetId, ranges, accessToken);
    const valueRanges = data.valueRanges || [];

    const expectedAtToAv = ["เลขที่สัญญา", "ชื่อเจ้าหน้าที่วางบิล", "เบอร์โทร"];
    const expectedAwToAy = ["Spare Part 3 Serial/12NC", "Spare Part 3 Description", "Spare Part 3 Remark"];
    const expectedAz = "Status Work";

    const updatePromises: Promise<any>[] = [];

    targetMonths.forEach((monthTitle, idx) => {
      const row = valueRanges[idx]?.values?.[0] || [];
      const atVal = String(row[0] || '').trim();
      const auVal = String(row[1] || '').trim();
      const avVal = String(row[2] || '').trim();
      const awVal = String(row[3] || '').trim();
      const axVal = String(row[4] || '').trim();
      const ayVal = String(row[5] || '').trim();
      const azVal = String(row[6] || '').trim();

      if (atVal !== expectedAtToAv[0] || auVal !== expectedAtToAv[1] || avVal !== expectedAtToAv[2]) {
        updatePromises.push(
          sheetsUpdateValues(spreadsheetId, `${monthTitle}!AT1:AV1`, [expectedAtToAv], accessToken)
        );
      }

      if (!awVal && !axVal && !ayVal) {
        updatePromises.push(
          sheetsUpdateValues(spreadsheetId, `${monthTitle}!AW1:AY1`, [expectedAwToAy], accessToken)
        );
      }

      if (!azVal) {
        updatePromises.push(
          sheetsUpdateValues(spreadsheetId, `${monthTitle}!AZ1`, [[expectedAz]], accessToken)
        );
      }
    });

    if (updatePromises.length > 0) {
      await Promise.all(updatePromises);
    }

    syncedBillingHeadersSpreadsheets.add(spreadsheetId);
  } catch (err) {
    console.warn('ensureBillingContactHeadersAllMonths skipped:', err);
  }
};

/**
 * Appends a new service job to the correct month's sheet.
 */
export const appendJobToSheet = async (
  spreadsheetId: string,
  job: ServiceJob,
  accessToken: string
): Promise<void> => {
  await ensureBillingContactHeadersAllMonths(spreadsheetId, accessToken);
  const monthYear = getMonthYearFromDate(job.callDate);
  const rowValues = mapJobToRow(job);

  let res = await sheetsAppendValues(spreadsheetId, `${monthYear}!A1`, [rowValues], accessToken);

  if (!res.ok && (res.status === 400 || res.status === 404)) {
    await sheetsAddSheet(spreadsheetId, monthYear, accessToken);
    await sheetsUpdateValues(spreadsheetId, `${monthYear}!A1:AZ1`, [HEADERS], accessToken);
    res = await sheetsAppendValues(spreadsheetId, `${monthYear}!A1`, [rowValues], accessToken);
  }

  if (!res.ok) {
    throw new Error(`Failed to save job log to Google Sheets: ${res.error || `Code: ${res.status}`}`);
  }
};

const parseMonthYearParts = (callDate: string): { monthYear: string; monthNumStr: string; yearStr: string } => {
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  if (callDate && callDate.includes('-')) {
    const parts = callDate.split('-');
    if (parts.length === 3) {
      const year = parseInt(parts[0], 10);
      const monthIdx = parseInt(parts[1], 10) - 1;
      if (!isNaN(year) && !isNaN(monthIdx) && monthIdx >= 0 && monthIdx < 12) {
        return {
          monthYear: `${months[monthIdx]}${year}`,
          monthNumStr: String(monthIdx + 1).padStart(2, '0'),
          yearStr: String(year).slice(-2)
        };
      }
    }
  }
  const dateObj = new Date(callDate || Date.now());
  const safeDate = isNaN(dateObj.getTime()) ? new Date() : dateObj;
  const year = safeDate.getFullYear();
  const monthIdx = safeDate.getMonth();
  return {
    monthYear: `${months[monthIdx]}${year}`,
    monthNumStr: String(monthIdx + 1).padStart(2, '0'),
    yearStr: String(year).slice(-2)
  };
};

const normalizeJobNumKey = (val: any): string =>
  String(val ?? '').trim().replace(/^0+(?=\d)/, '');

const computeNextJobNumberFromColA = (
  rowsA: any[][],
  monthNumStr: string,
  yearStr: string,
  excludeSheetRow?: number
): string => {
  let maxSeq = 0;
  const used = new Set<string>();
  for (let i = 0; i < rowsA.length; i++) {
    const sheetRow = i + 2;
    if (excludeSheetRow && sheetRow === excludeSheetRow) continue;
    const rawVal = rowsA[i]?.[0] !== undefined && rowsA[i]?.[0] !== null ? String(rowsA[i][0]).trim() : '';
    if (!rawVal) continue;
    used.add(normalizeJobNumKey(rawVal));
    const seq = extractSequenceNumber(rawVal);
    if (seq > maxSeq) maxSeq = seq;
  }
  let nextSeq = maxSeq + 1;
  let candidate = `${String(nextSeq).padStart(2, '0')}${monthNumStr}${yearStr}`;
  while (used.has(normalizeJobNumKey(candidate))) {
    nextSeq += 1;
    candidate = `${String(nextSeq).padStart(2, '0')}${monthNumStr}${yearStr}`;
  }
  return candidate;
};

/**
 * Atomically assigns a unique sequential Job Number at save time and appends the job row
 * without risking duplicate Job Numbers or lost rows when multiple users open New Job Entry simultaneously.
 */
export const appendJobAtomicToSheet = async (
  spreadsheetId: string,
  job: ServiceJob,
  accessToken: string
): Promise<ServiceJob> => {
  await ensureBillingContactHeadersAllMonths(spreadsheetId, accessToken);
  const { monthYear, monthNumStr, yearStr } = parseMonthYearParts(job.callDate);
  const baseRowValues = mapJobToRow({ ...job, jobNumber: '' });

  // Bridge / Service Account path: uses server-side FIFO mutex lock (or Apps Script LockService)
  // + fresh Column A read + post-write collision check & self-healing.
  if (shouldUseBridge(accessToken)) {
    const res = await callGoogleBridge<{ jobNumber: string; monthYear: string; rowNumber?: number | null }>(
      'appendJobAtomic',
      {
        spreadsheetId,
        monthYear,
        callDate: job.callDate,
        rowValues: baseRowValues,
        headers: HEADERS
      }
    );
    if (!res.ok || !res.data?.jobNumber) {
      throw new Error(`Failed to save job log to Google Sheets: ${res.error || `Code: ${res.status}`}`);
    }
    invalidateSpreadsheetCache(spreadsheetId);
    return { ...job, jobNumber: String(res.data.jobNumber) };
  }

  // Direct OAuth fallback path: fresh read (no cache) + INSERT_ROWS + post-write collision self-healing
  let colARes = await sheetsGetValuesFresh(spreadsheetId, `${monthYear}!A2:A`, accessToken);
  if (!colARes.ok && (colARes.status === 400 || colARes.status === 404)) {
    await sheetsAddSheet(spreadsheetId, monthYear, accessToken);
    await sheetsUpdateValues(spreadsheetId, `${monthYear}!A1:AZ1`, [HEADERS], accessToken);
    colARes = { ok: true, status: 200, values: [] };
  } else if (!colARes.ok) {
    throw new Error(`Failed to read latest Job Number from Google Sheets: ${colARes.error || `Code: ${colARes.status}`}`);
  }

  let assignedJobNumber = computeNextJobNumberFromColA(colARes.values || [], monthNumStr, yearStr);
  baseRowValues[0] = assignedJobNumber;

  const appendRes = await sheetsAppendValues(spreadsheetId, `${monthYear}!A1`, [baseRowValues], accessToken);
  if (!appendRes.ok) {
    throw new Error(`Failed to save job log to Google Sheets: ${appendRes.error || `Code: ${appendRes.status}`}`);
  }

  const rowMatch = appendRes.updatedRange?.match(/![A-Za-z]+(\d+)/);
  const myRowNumber = rowMatch ? parseInt(rowMatch[1], 10) : null;

  if (myRowNumber && !isNaN(myRowNumber)) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const verify = await sheetsGetValuesFresh(spreadsheetId, `${monthYear}!A2:A`, accessToken);
      if (!verify.ok) break;
      const rowsA = verify.values || [];
      const targetNorm = normalizeJobNumKey(assignedJobNumber);
      const matchingRows: number[] = [];
      for (let i = 0; i < rowsA.length; i++) {
        const val = rowsA[i]?.[0] !== undefined && rowsA[i]?.[0] !== null ? String(rowsA[i][0]).trim() : '';
        if (val && normalizeJobNumKey(val) === targetNorm) {
          matchingRows.push(i + 2);
        }
      }

      if (matchingRows.length <= 1 || matchingRows[0] === myRowNumber) {
        break;
      }

      assignedJobNumber = computeNextJobNumberFromColA(rowsA, monthNumStr, yearStr, myRowNumber);
      const fixRes = await sheetsUpdateValues(
        spreadsheetId,
        `${monthYear}!A${myRowNumber}`,
        [[assignedJobNumber]],
        accessToken
      );
      if (!fixRes.ok) break;
    }
  }

  invalidateSpreadsheetCache(spreadsheetId);
  return { ...job, jobNumber: assignedJobNumber };
};

/**
 * Updates an existing job row in the correct month's sheet.
 */
export const updateJobInSheet = async (
  spreadsheetId: string,
  originalMonthYear: string,
  rowIdx: number, // 0-indexed index in the retrieved list (row number in sheet is rowIdx + 2)
  job: ServiceJob,
  accessToken: string
): Promise<void> => {
  await ensureBillingContactHeadersAllMonths(spreadsheetId, accessToken);
  const currentMonthYear = getMonthYearFromDate(job.callDate);

  if (originalMonthYear !== currentMonthYear) {
    await appendJobToSheet(spreadsheetId, job, accessToken);
    await clearRowInSheet(spreadsheetId, originalMonthYear, rowIdx, accessToken);
  } else {
    const sheetRowNumber = rowIdx + 2;
    const rowValues = mapJobToRow(job);
    const range = `${currentMonthYear}!A${sheetRowNumber}:BC${sheetRowNumber}`;
    const res = await sheetsUpdateValues(spreadsheetId, range, [rowValues], accessToken);

    if (!res.ok) {
      throw new Error(`Failed to update job: ${res.error || `Code: ${res.status}`}`);
    }
  }
};

/**
 * Clears/cancels a row in the sheet
 */
export const clearRowInSheet = async (
  spreadsheetId: string,
  monthYear: string,
  rowIdx: number,
  accessToken: string
): Promise<void> => {
  const sheetRowNumber = rowIdx + 2;
  const range = `${monthYear}!A${sheetRowNumber}:BC${sheetRowNumber}`;
  const res = await sheetsClearValues(spreadsheetId, range, accessToken);

  if (!res.ok) {
    throw new Error(`Failed to clear row: ${res.error || `Code: ${res.status}`}`);
  }
};

/**
 * Helper to extract the sequence number from any Job Number format.
 */
export const extractSequenceNumber = (jNum: string): number => {
  if (!jNum) return 0;
  const clean = String(jNum).trim();
  if (clean === '') return 0;

  // 1. If it's a simple number (e.g. "1", "42", "100")
  if (/^\d+$/.test(clean)) {
    const val = parseInt(clean, 10);
    // If it's 5 or more digits, it's likely [seq][MM][YY] format (e.g. "010726")
    if (clean.length >= 5) {
      const seqStr = clean.substring(0, clean.length - 4);
      const seq = parseInt(seqStr, 10);
      if (!isNaN(seq)) return seq;
    }
    return val;
  }

  // 2. If it has prefixes/suffixes like "PM-01", "JOB-102", "CM26-003"
  // Try to find the last group of digits
  const matches = clean.match(/(\d+)(?:\D*)$/);
  if (matches && matches[1]) {
    const num = parseInt(matches[1], 10);
    if (!isNaN(num)) return num;
  }

  // 3. Fallback: find any number in the string
  const anyMatch = clean.match(/\d+/);
  if (anyMatch) {
    const num = parseInt(anyMatch[0], 10);
    if (!isNaN(num)) return num;
  }

  return 0;
};

/**
 * Generates the next sequential Job Number for a given Call Date.
 * Format: [seq][MM][YY] e.g. 010126 (01 is work sequence, 01 is month, 26 is year)
 */
export const generateNextJobNumber = async (
  spreadsheetId: string,
  callDate: string,
  accessToken: string,
  localJobs?: ServiceJob[]
): Promise<string> => {
  let monthNumStr = '01';
  let yearStr = '26';
  
  if (callDate && callDate.includes('-')) {
    const parts = callDate.split('-');
    if (parts.length === 3) {
      monthNumStr = parts[1].padStart(2, '0');
      yearStr = parts[0].substring(2);
    }
  } else {
    const dateObj = new Date(callDate || Date.now());
    monthNumStr = String(dateObj.getMonth() + 1).padStart(2, '0');
    yearStr = String(dateObj.getFullYear()).substring(2);
  }

  const monthYear = getMonthYearFromDate(callDate); // "JAN2026"

  // 1. Always fetch latest Column A directly from spreadsheet (bypass read cache)
  const colARes = await sheetsGetValuesFresh(spreadsheetId, `${monthYear}!A2:A`, accessToken);
  const existingJobNums = (colARes.ok ? colARes.values : []).map(r => (r?.[0] ? String(r[0]) : ''));
  const existingJobs: Array<{ jobNumber: string }> = existingJobNums.map(jobNumber => ({ jobNumber }));
  
  // 2. Combine spreadsheet jobs with local unsaved state jobs to avoid race condition/propagation latency
  const allJobs = [...existingJobs];
  if (localJobs && localJobs.length > 0) {
    localJobs.forEach(localJob => {
      const localMonthYear = getMonthYearFromDate(localJob.callDate);
      if (localMonthYear === monthYear) {
        // Only append if it's not already in the sheet (by checking jobNumber)
        const alreadyInSheet = existingJobs.some(ej => ej.jobNumber === localJob.jobNumber);
        if (!alreadyInSheet && localJob.jobNumber) {
          allJobs.push(localJob);
        }
      }
    });
  }
  
  let maxSeq = 0;
  allJobs.forEach(job => {
    const seq = extractSequenceNumber(job.jobNumber);
    if (seq > maxSeq) {
      maxSeq = seq;
    }
  });

  const nextSeq = maxSeq + 1;
  const nextSeqStr = String(nextSeq).padStart(2, '0');
  
  return `${nextSeqStr}${monthNumStr}${yearStr}`;
};

/**
 * Helper to convert date "YYYY-MM-DD" to monthly sheet tab name e.g. "JAN2026"
 */
export const getMonthYearFromDate = (dateStr: string): string => {
  if (!dateStr) return "JAN2026";
  if (dateStr.includes('-')) {
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      const year = parseInt(parts[0], 10);
      const monthIdx = parseInt(parts[1], 10) - 1; // 0-indexed
      const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
      if (!isNaN(monthIdx) && monthIdx >= 0 && monthIdx < 12) {
        return `${months[monthIdx]}${year}`;
      }
    }
  }
  const date = new Date(dateStr);
  const monthIdx = date.getMonth();
  const year = date.getFullYear();
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  return `${months[monthIdx]}${year}`;
};

/**
 * Fetches CMStatus records from CMStatus sheet.
 */
export const fetchCMStatusRecords = async (
  spreadsheetId: string,
  accessToken: string
): Promise<import('./types').CMStatusRecord[]> => {
  const res = await sheetsGetValues(spreadsheetId, "'CM Record'!A2:K", accessToken);
  if (!res.ok) {
    if (res.status === 400 || res.status === 404) {
      let tabs: string[] = [];
      try { tabs = await fetchSpreadsheetTabs(spreadsheetId, accessToken); } catch {}
      throw new Error("Tab 'CM Record' not found. Available tabs in this sheet are: " + tabs.join(", ") + (res.error ? `. Details: ${res.error}` : ''));
    }
    throw new Error(`Failed to fetch CMStatus records. ${res.error || `Code: ${res.status}`}`);
  }
  if (!res.values || res.values.length === 0) {
    return [];
  }
  return res.values.map((row: any[], index: number) => ({
    hospital: row[0] ? String(row[0]) : '',
    namecontract: row[1] ? String(row[1]) : '',
    phonecontract: row[2] ? String(row[2]) : '',
    equipment: row[3] ? String(row[3]) : '',
    problem: row[4] ? String(row[4]) : '',
    image: row[5] ? String(row[5]) : '',
    status: row[6] ? String(row[6]) : 'Pending',
    warranty: row[7] ? String(row[7]) : '',
    reportDate: row[8] ? String(row[8]) : '',
    engineer: row[9] ? String(row[9]) : '',
    serialNumber: row[10] ? String(row[10]) : '',
    ibDate: row[11] ? String(row[11]) : '',
    expiryDate: row[12] ? String(row[12]) : '',
    rowIndex: index + 2,
  }));
};

/**
 * Appends a CMStatus record to CMStatus sheet.
 */
export const appendCMStatusRecord = async (
  spreadsheetId: string,
  accessToken: string,
  record: import('./types').CMStatusRecord
): Promise<void> => {
  const values = [
    [
      record.hospital,
      record.namecontract,
      record.phonecontract,
      record.equipment,
      record.problem,
      record.image,
      record.status || 'Repair request',
      record.warranty || '',
      record.reportDate || '',
      record.engineer || '',
      record.serialNumber || ''
    ]
  ];

  let res = await sheetsAppendValues(spreadsheetId, "'CM Record'!A1", values, accessToken);

  if (!res.ok && (res.status === 400 || res.status === 404)) {
    const createSheetRes = await sheetsAddSheet(spreadsheetId, 'CM Record', accessToken);
    if (createSheetRes.ok) {
      await sheetsUpdateValues(
        spreadsheetId,
        "'CM Record'!A1:K1",
        [["Hospital", "Contact Name", "Contact Phone", "Equipment", "Problem", "Image URL", "Status", "Warranty", "Report Date", "Engineer", "Serial Number"]],
        accessToken
      );
      res = await sheetsAppendValues(spreadsheetId, "'CM Record'!A1", values, accessToken);
    }
  }

  if (!res.ok) {
    throw new Error(`Failed to append CMStatus record. ${res.error || `Code: ${res.status}`}`);
  }
};

export const updateCMStatusRecord = async (
  spreadsheetId: string,
  accessToken: string,
  rowIndex: number,
  record: import("./types").CMStatusRecord
): Promise<void> => {
  const values = [
    [
      record.hospital,
      record.namecontract,
      record.phonecontract,
      record.equipment,
      record.problem,
      record.image,
      record.status || "Repair request",
      record.warranty || "",
      record.reportDate || "",
      record.engineer || "",
      record.serialNumber || ""
    ]
  ];
  const res = await sheetsUpdateValues(spreadsheetId, `'CM Record'!A${rowIndex}:K${rowIndex}`, values, accessToken);
  if (!res.ok) {
    throw new Error(`Failed to update CMStatus record. ${res.error || `Code: ${res.status}`}`);
  }
};

const PM_FLEET_MONTH_ORDER = [
  "jan", "feb", "mar", "apr", "may", "jun",
  "jul", "aug", "sep", "oct", "nov", "dec"
];

export const fetchPMFleetAndScheduleRecords = async (
  spreadsheetId: string,
  accessToken: string
): Promise<{
  scheduleRecords: import('./types').PMScheduleItem[];
  fleetSummary: import('./types').PMFleetSummary;
}> => {
  const sheets = [
    "IIS All PM C-Arm",
    "IIS All PM Ultrasound",
    "PM Contract C-Arm",
    "PM Contract Ultrasound"
  ];

  const now = new Date();
  const currentYearNum = now.getFullYear();
  const currentMonthIdx = now.getMonth();
  const currentMonthKey = currentYearNum * 12 + currentMonthIdx;
  const asOfMonthLabel = now.toLocaleString('en-US', { month: 'short' });
  const asOfLabel = `${asOfMonthLabel} ${currentYearNum}+`;

  const formatMonthKeyLabel = (key: number): string | undefined => {
    if (key < 0) return undefined;
    const y = Math.floor(key / 12);
    const m = key % 12;
    const mLabel = PM_FLEET_MONTH_ORDER[m];
    if (!mLabel) return undefined;
    return `${mLabel.charAt(0).toUpperCase() + mLabel.slice(1)} ${y}`;
  };

  const allRecords: import('./types').PMScheduleItem[] = [];
  const bySheet: import('./types').PMFleetSheetStat[] = [];

  interface MachineAggregate {
    category: 'C-Arm' | 'Ultrasound';
    sn: string;
    normSn: string;
    hospitalName: string;
    model: string;
    region: string;
    inWarrantySheet: boolean;
    inContractSheet: boolean;
    hasActivePM: boolean;
    hasActiveWarranty: boolean;
    hasActiveContract: boolean;
    maxWarrantyPmKey: number;
    maxContractPmKey: number;
    maxActivePmKey: number;
    warrantyExpiryText: string;
    warrantyTypeText: string;
    paymentConditionText: string;
  }
  const uniqueMachines = new Map<string, MachineAggregate>();
  let totalRowsScanned = 0;
  let missingSnRowsCount = 0;

  let sheetResponses: Array<{ sheet: string; res: ValuesResponse }> = [];
  try {
    const metaData = await sheetsGetMeta(spreadsheetId, accessToken);
    const existingSet = new Set((metaData.sheets || []).map((s: any) => String(s.properties?.title || '').trim()));
    const targetSheets = sheets.filter(s => existingSet.has(s));
    if (targetSheets.length > 0) {
      const batch = await sheetsBatchGetValues(
        spreadsheetId,
        targetSheets.map(s => `'${s}'!A1:ZZ`),
        accessToken
      );
      sheetResponses = targetSheets.map((sheet, idx) => ({
        sheet,
        res: {
          ok: true,
          status: 200,
          values: batch.valueRanges?.[idx]?.values || []
        }
      }));
    }
  } catch (batchErr) {
    console.warn('Batch PM fetch failed, falling back to per-sheet fetch:', batchErr);
    sheetResponses = await Promise.all(
      sheets.map(async (sheet) => {
        try {
          const res = await sheetsGetValues(spreadsheetId, `'${sheet}'!A1:ZZ`, accessToken);
          return { sheet, res };
        } catch (err) {
          console.warn(`Error fetching PM sheet ${sheet}:`, err);
          return { sheet, res: { ok: false, status: 500, values: [] } as ValuesResponse };
        }
      })
    );
  }

  for (const { sheet, res } of sheetResponses) {
    if (!res.ok) {
      console.warn(`Skipping sheet ${sheet}. Status: ${res.status}`);
      continue;
    }
    const rows = res.values || [];
    if (rows.length < 3) continue;

    let monthRowIndex = -1;
    let monthStartCol = -1;

    let hospitalCol = -1;
    let snCol = -1;
    let modelCol = -1;
    let warrantyCol = -1;
    let paymentCol = -1;
    let warrantyPeriodCol = -1;
    let warrantyExpiryCol = -1;
    let timesTotalCol = -1;
    let regionCol = -1;

    for (let r = 0; r < Math.min(rows.length, 10); r++) {
      const row = rows[r];
      if (!row) continue;
      for (let c = 0; c < row.length; c++) {
        const val = String(row[c] || '').trim().toLowerCase();

        if (val === 'jan' || val === 'january') {
          const nextVal = String(row[c + 1] || '').trim().toLowerCase();
          if (nextVal === 'feb' || nextVal === 'february') {
            if (monthRowIndex === -1) {
              monthRowIndex = r;
              monthStartCol = c;
            }
          }
        }

        if (val.includes('hospital') && hospitalCol === -1 && r < 5) hospitalCol = c;
        if ((val.includes('s/n') || val === 'sn' || val.includes('serial')) && snCol === -1 && r < 5) snCol = c;
        if ((val === 'model' || val === 'system') && modelCol === -1 && r < 5) modelCol = c;
        if ((val.includes('warranty') || val.includes('contract')) && warrantyCol === -1 && r < 5) warrantyCol = c;
        if ((val.includes('payment') || val.includes('remark') || val === 'type') && paymentCol === -1 && r < 5) paymentCol = c;
        if ((val.includes('ระยะเวลา') || val.includes('period')) && warrantyPeriodCol === -1 && r < 5) warrantyPeriodCol = c;
        if ((val.includes('หมดประกัน') || val.includes('expire') || val.includes('expiry')) && warrantyExpiryCol === -1 && r < 5) warrantyExpiryCol = c;
        if ((val === 'size' || val.includes('times') || val.includes('total') || val.includes('ครั้ง')) && timesTotalCol === -1 && r < 5) timesTotalCol = c;
        if ((val.includes('ภาค') || val === 'region') && regionCol === -1 && r < 5) regionCol = c;
      }
    }

    if (hospitalCol === -1) hospitalCol = 0;
    if (snCol === -1) snCol = 1;
    if (modelCol === -1) modelCol = 2;
    if (warrantyCol === -1) warrantyCol = 7;
    if (paymentCol === -1) paymentCol = 8;
    if (warrantyPeriodCol === -1) warrantyPeriodCol = 5;
    if (warrantyExpiryCol === -1) warrantyExpiryCol = 6;
    if (timesTotalCol === -1) timesTotalCol = 3;

    if (monthRowIndex === -1) {
      monthRowIndex = 2;
      monthStartCol = 9;
    }

    const yearRowIndex = Math.max(0, monthRowIndex - 1);
    const yearRow = rows[yearRowIndex] || [];
    const monthRow = rows[monthRowIndex] || [];

    let currentYear = "";
    const colYearMap: Record<number, string> = {};
    const colYearNumMap: Record<number, number> = {};
    const colMonthIdxMap: Record<number, number> = {};

    for (let col = monthStartCol; col < monthRow.length; col++) {
      if (yearRow && yearRow[col]) {
        const text = String(yearRow[col]);
        const yearMatch = text.match(/20\d\d|25\d\d/);
        if (yearMatch) currentYear = yearMatch[0];
      }
      if (!currentYear && monthRow[col]) {
        const text = String(monthRow[col]);
        const yearMatch = text.match(/20\d\d|25\d\d/);
        if (yearMatch) currentYear = yearMatch[0];
      }
      colYearMap[col] = currentYear;
      let yearNum = Number(currentYear) || 0;
      if (yearNum >= 2400) yearNum -= 543;
      colYearNumMap[col] = yearNum;

      const rawMonthLower = monthRow[col] ? String(monthRow[col]).trim().toLowerCase().slice(0, 3) : '';
      colMonthIdxMap[col] = PM_FLEET_MONTH_ORDER.indexOf(rawMonthLower);
    }

    const sheetCategory: 'C-Arm' | 'Ultrasound' = sheet.includes('C-Arm') ? 'C-Arm' : 'Ultrasound';
    const sheetPlanGroup: 'Warranty' | 'Contract' = sheet.startsWith('PM Contract') ? 'Contract' : 'Warranty';
    let sheetTotalMachines = 0;
    let sheetActiveMachines = 0;

    for (let i = monthRowIndex + 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.length === 0) continue;

      const hospitalName = row[hospitalCol] ? String(row[hospitalCol]).trim() : '';
      const trimmedHospLower = hospitalName.toLowerCase();
      if (!trimmedHospLower || trimmedHospLower === "hospital name" || trimmedHospLower === "hospital") continue;

      const sn = row[snCol] ? String(row[snCol]).trim() : '';
      const model = row[modelCol] ? String(row[modelCol]).trim() : '';
      let region = regionCol !== -1 && row[regionCol] ? String(row[regionCol]).trim() : '';

      const normRegion = region.toLowerCase();
      if (normRegion.includes('central')) region = 'Central';
      else if (normRegion.includes('north') && !normRegion.includes('east')) region = 'North';
      else if (normRegion.includes('south')) region = 'South';
      else if (normRegion.includes('east') && !normRegion.includes('north')) region = 'Eastern';
      else if (normRegion.includes('west')) region = 'Western';
      else if (normRegion.includes('northeast')) region = 'Northeastern';

      const warrantyType = row[warrantyCol] ? String(row[warrantyCol]).trim() : '';
      const paymentCondition = row[paymentCol] ? String(row[paymentCol]).trim() : '';
      const warrantyPeriod = row[warrantyPeriodCol] ? String(row[warrantyPeriodCol]).trim() : '';
      const warrantyExpiry = row[warrantyExpiryCol] ? String(row[warrantyExpiryCol]).trim() : '';

      let pmTimesTotal = "";
      for (let c = row.length - 1; c >= monthStartCol; c--) {
        const val = String(row[c] || '').trim();
        if (val && !isNaN(Number(val))) {
          pmTimesTotal = val;
          break;
        }
      }

      let rowHasActiveFuturePM = false;
      let rowMaxPmKey = -1;

      for (let col = monthStartCol; col < row.length; col++) {
        const iteration = row[col] ? String(row[col]).trim() : '';
        if (iteration) {
          let year = colYearMap[col] || '';
          const colYearNum = colYearNumMap[col] || 0;
          const colMIdx = colMonthIdxMap[col] ?? -1;

          if (colYearNum > 0 && colMIdx >= 0) {
            const pmKey = colYearNum * 12 + colMIdx;
            if (pmKey > rowMaxPmKey) rowMaxPmKey = pmKey;
          }

          if (colYearNum > currentYearNum || (colYearNum === currentYearNum && colMIdx >= currentMonthIdx)) {
            rowHasActiveFuturePM = true;
          }

          const rawMonth = monthRow[col] ? String(monthRow[col]).trim() : '';
          if (rawMonth.length >= 3) {
            let month = rawMonth.substring(0, 3);
            month = month.charAt(0).toUpperCase() + month.slice(1).toLowerCase();

            if (!year) year = currentYearNum.toString();

            let equipmentCategory: "C-Arm" | "Ultrasound" | "Other" = "Other";
            if (sheet.includes('C-Arm')) equipmentCategory = "C-Arm";
            else if (sheet.includes('Ultrasound')) equipmentCategory = "Ultrasound";
            else {
              const cArmModels = ['bv', 'zenition', 'veradius', 'c-arm', 'pulsera', 'endura'];
              const modelLower = model.toLowerCase();
              if (cArmModels.some(m => modelLower.includes(m))) {
                equipmentCategory = "C-Arm";
              } else if (modelLower) {
                equipmentCategory = "Ultrasound";
              }
            }

            allRecords.push({
              sheetName: sheet,
              hospitalName,
              sn,
              model,
              iteration,
              pmTimesTotal,
              warrantyType,
              region,
              paymentCondition,
              warrantyPeriod,
              warrantyExpiry,
              month,
              year,
              equipmentCategory
            });
          }
        }
      }

      sheetTotalMachines++;
      totalRowsScanned++;
      if (rowHasActiveFuturePM) sheetActiveMachines++;

      const normSn = sn
        .replace(/^(s\/n|sn)\s*[:：\-]?\s*/i, '')
        .replace(/\s+/g, '')
        .toLowerCase();
      const hasValidSn = normSn.length >= 3 && normSn !== 'n/a' && normSn !== 'na' && normSn !== 'none' && normSn !== '-';
      if (!hasValidSn) missingSnRowsCount++;
      const machineKey = hasValidSn ? `${sheetCategory}::${normSn}` : `${sheet}::row::${i}`;

      const existing = uniqueMachines.get(machineKey);
      if (!existing) {
        uniqueMachines.set(machineKey, {
          category: sheetCategory,
          sn: sn || '-',
          normSn: hasValidSn ? normSn : '',
          hospitalName,
          model,
          region: region || 'ไม่ระบุภาค',
          inWarrantySheet: sheetPlanGroup === 'Warranty',
          inContractSheet: sheetPlanGroup === 'Contract',
          hasActivePM: rowHasActiveFuturePM,
          hasActiveWarranty: sheetPlanGroup === 'Warranty' && rowHasActiveFuturePM,
          hasActiveContract: sheetPlanGroup === 'Contract' && rowHasActiveFuturePM,
          maxWarrantyPmKey: sheetPlanGroup === 'Warranty' ? rowMaxPmKey : -1,
          maxContractPmKey: sheetPlanGroup === 'Contract' ? rowMaxPmKey : -1,
          maxActivePmKey: rowHasActiveFuturePM ? rowMaxPmKey : -1,
          warrantyExpiryText: warrantyExpiry,
          warrantyTypeText: warrantyType,
          paymentConditionText: paymentCondition,
        });
      } else {
        if (sheetPlanGroup === 'Warranty') {
          existing.inWarrantySheet = true;
          if (rowMaxPmKey > existing.maxWarrantyPmKey) existing.maxWarrantyPmKey = rowMaxPmKey;
          if (rowHasActiveFuturePM) existing.hasActiveWarranty = true;
        }
        if (sheetPlanGroup === 'Contract') {
          existing.inContractSheet = true;
          if (rowMaxPmKey > existing.maxContractPmKey) existing.maxContractPmKey = rowMaxPmKey;
          if (rowHasActiveFuturePM) existing.hasActiveContract = true;
          // Prefer Contract sheet's metadata as latest status when transitioning from Warranty
          if (hospitalName) existing.hospitalName = hospitalName;
          if (model) existing.model = model;
          if (region) existing.region = region;
          if (warrantyType) existing.warrantyTypeText = warrantyType;
          if (paymentCondition) existing.paymentConditionText = paymentCondition;
          if (warrantyExpiry) existing.warrantyExpiryText = warrantyExpiry;
        }
        if (rowHasActiveFuturePM) {
          existing.hasActivePM = true;
          if (rowMaxPmKey > existing.maxActivePmKey) existing.maxActivePmKey = rowMaxPmKey;
        }
        if (!existing.sn || existing.sn === '-') existing.sn = sn || '-';
        if (!existing.hospitalName && hospitalName) existing.hospitalName = hospitalName;
        if (!existing.model && model) existing.model = model;
        if ((existing.region === 'ไม่ระบุภาค' || !existing.region) && region) existing.region = region;
        if (!existing.warrantyExpiryText && warrantyExpiry) existing.warrantyExpiryText = warrantyExpiry;
        if (!existing.warrantyTypeText && warrantyType) existing.warrantyTypeText = warrantyType;
        if (!existing.paymentConditionText && paymentCondition) existing.paymentConditionText = paymentCondition;
      }
    }

    bySheet.push({
      sheetName: sheet,
      category: sheetCategory,
      planGroup: sheetPlanGroup,
      totalMachines: sheetTotalMachines,
      activeMachines: sheetActiveMachines,
      expiredMachines: Math.max(0, sheetTotalMachines - sheetActiveMachines)
    });
  }

  let totalCArm = 0;
  let totalUltrasound = 0;
  let activeCArm = 0;
  let activeUltrasound = 0;
  let activeWarrantyCArm = 0;
  let activeWarrantyUltrasound = 0;
  let activeContractCArm = 0;
  let activeContractUltrasound = 0;

  const createEmptyConversion = (): import('./types').PMFleetConversionBreakdown => ({
    warrantyOriginTotal: 0,
    stillInWarranty: 0,
    warrantyEndedTotal: 0,
    convertedToContract: 0,
    convertedActiveContract: 0,
    convertedExpiredContract: 0,
    notRenewed: 0,
    conversionRatePct: 0,
    directContractTotal: 0,
    directContractActive: 0,
    directContractExpired: 0,
  });

  const convAll = createEmptyConversion();
  const convCArm = createEmptyConversion();
  const convUS = createEmptyConversion();

  const upcomingExpiry = {
    within3Months: { total: 0, warranty: 0, contract: 0, cArm: 0, ultrasound: 0 },
    within4To6Months: { total: 0, warranty: 0, contract: 0, cArm: 0, ultrasound: 0 },
  };

  const regionMap = new Map<string, {
    region: string;
    total: number;
    active: number;
    warrantyEnded: number;
    convertedToContract: number;
    notRenewed: number;
  }>();

  const modelMap = new Map<string, {
    model: string;
    category: 'C-Arm' | 'Ultrasound';
    total: number;
    active: number;
    convertedToContract: number;
    notRenewed: number;
  }>();

  const machines: import('./types').PMFleetMachineDetail[] = [];

  uniqueMachines.forEach((m) => {
    const isCArm = m.category === 'C-Arm';
    const targetConv = isCArm ? convCArm : convUS;

    if (isCArm) {
      totalCArm++;
      if (m.hasActivePM) {
        activeCArm++;
        if (m.hasActiveContract) activeContractCArm++;
        else if (m.hasActiveWarranty) activeWarrantyCArm++;
      }
    } else {
      totalUltrasound++;
      if (m.hasActivePM) {
        activeUltrasound++;
        if (m.hasActiveContract) activeContractUltrasound++;
        else if (m.hasActiveWarranty) activeWarrantyUltrasound++;
      }
    }

    let lifecycleStatus: import('./types').PMFleetLifecycleStatus;
    if (m.inWarrantySheet) {
      convAll.warrantyOriginTotal++;
      targetConv.warrantyOriginTotal++;

      if (m.hasActiveWarranty && !m.hasActiveContract) {
        lifecycleStatus = 'active_warranty';
        convAll.stillInWarranty++;
        targetConv.stillInWarranty++;
      } else {
        convAll.warrantyEndedTotal++;
        targetConv.warrantyEndedTotal++;

        if (m.inContractSheet) {
          convAll.convertedToContract++;
          targetConv.convertedToContract++;
          if (m.hasActiveContract) {
            lifecycleStatus = 'warranty_to_contract_active';
            convAll.convertedActiveContract++;
            targetConv.convertedActiveContract++;
          } else {
            lifecycleStatus = 'warranty_to_contract_expired';
            convAll.convertedExpiredContract++;
            targetConv.convertedExpiredContract++;
          }
        } else {
          lifecycleStatus = 'warranty_not_renewed';
          convAll.notRenewed++;
          targetConv.notRenewed++;
        }
      }
    } else {
      convAll.directContractTotal++;
      targetConv.directContractTotal++;
      if (m.hasActiveContract) {
        lifecycleStatus = 'direct_contract_active';
        convAll.directContractActive++;
        targetConv.directContractActive++;
      } else {
        lifecycleStatus = 'direct_contract_expired';
        convAll.directContractExpired++;
        targetConv.directContractExpired++;
      }
    }

    const relevantMaxKey = m.hasActivePM
      ? (m.hasActiveContract && m.maxContractPmKey >= 0 ? m.maxContractPmKey : m.maxActivePmKey)
      : Math.max(m.maxContractPmKey, m.maxWarrantyPmKey);
    const monthsUntilExpiry = relevantMaxKey >= 0 ? relevantMaxKey - currentMonthKey : null;

    if (m.hasActivePM && monthsUntilExpiry !== null && monthsUntilExpiry >= 0) {
      if (monthsUntilExpiry <= 2) {
        upcomingExpiry.within3Months.total++;
        if (m.hasActiveContract) upcomingExpiry.within3Months.contract++;
        else upcomingExpiry.within3Months.warranty++;
        if (isCArm) upcomingExpiry.within3Months.cArm++;
        else upcomingExpiry.within3Months.ultrasound++;
      } else if (monthsUntilExpiry <= 5) {
        upcomingExpiry.within4To6Months.total++;
        if (m.hasActiveContract) upcomingExpiry.within4To6Months.contract++;
        else upcomingExpiry.within4To6Months.warranty++;
        if (isCArm) upcomingExpiry.within4To6Months.cArm++;
        else upcomingExpiry.within4To6Months.ultrasound++;
      }
    }

    // Region stats
    const regKey = m.region || 'ไม่ระบุภาค';
    if (!regionMap.has(regKey)) {
      regionMap.set(regKey, {
        region: regKey,
        total: 0,
        active: 0,
        warrantyEnded: 0,
        convertedToContract: 0,
        notRenewed: 0,
      });
    }
    const regStat = regionMap.get(regKey)!;
    regStat.total++;
    if (m.hasActivePM) regStat.active++;
    if (
      lifecycleStatus === 'warranty_to_contract_active' ||
      lifecycleStatus === 'warranty_to_contract_expired'
    ) {
      regStat.warrantyEnded++;
      regStat.convertedToContract++;
    } else if (lifecycleStatus === 'warranty_not_renewed') {
      regStat.warrantyEnded++;
      regStat.notRenewed++;
    }

    // Model stats
    const cleanModel = m.model ? m.model.trim() : 'ไม่ระบุรุ่น';
    const modelKey = `${m.category}::${cleanModel.toLowerCase()}`;
    if (!modelMap.has(modelKey)) {
      modelMap.set(modelKey, {
        model: cleanModel,
        category: m.category,
        total: 0,
        active: 0,
        convertedToContract: 0,
        notRenewed: 0,
      });
    }
    const mStat = modelMap.get(modelKey)!;
    mStat.total++;
    if (m.hasActivePM) mStat.active++;
    if (
      lifecycleStatus === 'warranty_to_contract_active' ||
      lifecycleStatus === 'warranty_to_contract_expired'
    ) {
      mStat.convertedToContract++;
    } else if (lifecycleStatus === 'warranty_not_renewed') {
      mStat.notRenewed++;
    }

    machines.push({
      sn: m.sn,
      normSn: m.normSn,
      hospitalName: m.hospitalName,
      model: cleanModel,
      category: m.category,
      region: regKey,
      lifecycleStatus,
      inWarrantySheet: m.inWarrantySheet,
      inContractSheet: m.inContractSheet,
      hasActiveWarranty: m.hasActiveWarranty,
      hasActiveContract: m.hasActiveContract,
      lastWarrantyPmLabel: formatMonthKeyLabel(m.maxWarrantyPmKey),
      lastContractPmLabel: formatMonthKeyLabel(m.maxContractPmKey),
      lastActivePmLabel: formatMonthKeyLabel(m.maxActivePmKey),
      monthsUntilExpiry,
      warrantyExpiryText: m.warrantyExpiryText || undefined,
      warrantyTypeText: m.warrantyTypeText || undefined,
      paymentConditionText: m.paymentConditionText || undefined,
    });
  });

  const finalizeRate = (c: import('./types').PMFleetConversionBreakdown) => {
    c.conversionRatePct = c.warrantyEndedTotal > 0
      ? Math.round((c.convertedToContract / c.warrantyEndedTotal) * 1000) / 10
      : 0;
  };
  finalizeRate(convAll);
  finalizeRate(convCArm);
  finalizeRate(convUS);

  const byRegion: import('./types').PMFleetRegionStat[] = Array.from(regionMap.values())
    .map(r => ({
      ...r,
      conversionRatePct: r.warrantyEnded > 0
        ? Math.round((r.convertedToContract / r.warrantyEnded) * 1000) / 10
        : 0,
    }))
    .sort((a, b) => b.total - a.total);

  const topModels: import('./types').PMFleetModelStat[] = Array.from(modelMap.values())
    .map(m => {
      const ended = m.convertedToContract + m.notRenewed;
      return {
        ...m,
        conversionRatePct: ended > 0 ? Math.round((m.convertedToContract / ended) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.total - a.total)
    .slice(0, 10);

  const totalMachines = totalCArm + totalUltrasound;
  const activeTotal = activeCArm + activeUltrasound;
  const expiredCArm = Math.max(0, totalCArm - activeCArm);
  const expiredUltrasound = Math.max(0, totalUltrasound - activeUltrasound);
  const expiredTotal = expiredCArm + expiredUltrasound;

  return {
    scheduleRecords: allRecords,
    fleetSummary: {
      asOfLabel,
      totalMachines,
      totalCArm,
      totalUltrasound,
      activeTotal,
      activeCArm,
      activeUltrasound,
      activeWarrantyTotal: activeWarrantyCArm + activeWarrantyUltrasound,
      activeWarrantyCArm,
      activeWarrantyUltrasound,
      activeContractTotal: activeContractCArm + activeContractUltrasound,
      activeContractCArm,
      activeContractUltrasound,
      expiredTotal,
      expiredCArm,
      expiredUltrasound,
      bySheet,
      totalRowsScanned,
      deduplicatedRowsCount: Math.max(0, totalRowsScanned - totalMachines),
      missingSnRowsCount,
      conversion: {
        all: convAll,
        cArm: convCArm,
        ultrasound: convUS,
      },
      upcomingExpiry,
      byRegion,
      topModels,
      machines,
    }
  };
};

export const fetchPMScheduleRecords = async (
  spreadsheetId: string,
  accessToken: string
): Promise<import('./types').PMScheduleItem[]> => {
  const { scheduleRecords } = await fetchPMFleetAndScheduleRecords(spreadsheetId, accessToken);
  return scheduleRecords;
};


/**
 * Fetches CM Record Warranty records from All QR Code Service ('CM Record Warranty' A:N).
 */
export const fetchCMOnCallRecords = async (
  spreadsheetId: string,
  accessToken: string
): Promise<import('./types').CMStatusRecord[]> => {
  const res = await sheetsGetValues(spreadsheetId, "'CM Record Warranty'!A1:Z", accessToken);
  if (!res.ok) {
    if (res.status === 400 || res.status === 404) {
      let tabs: string[] = [];
      try { tabs = await fetchSpreadsheetTabs(spreadsheetId, accessToken); } catch {}
      throw new Error("Tab 'CM Record Warranty' not found. Available tabs in this sheet are: " + tabs.join(", ") + (res.error ? `. Details: ${res.error}` : ''));
    }
    throw new Error(`Failed to fetch CM Record Warranty records. ${res.error || `Code: ${res.status}`}`);
  }
  if (!res.values || res.values.length <= 1) {
    return [];
  }

  const headerRow = (res.values[0] || []).map((h: any) =>
    String(h || '').trim().toLowerCase().replace(/[\s_/-]+/g, '')
  );
  const findCol = (aliases: string[], fallbackIdx: number) => {
    for (const alias of aliases) {
      const idx = headerRow.indexOf(alias);
      if (idx !== -1) return idx;
    }
    return fallbackIdx;
  };

  const colDateTime = findCol(['datetime'], 0);
  const colHospital = findCol(['hospital'], 1);
  const colContactName = findCol(['contactname', 'namecontract'], 2);
  const colContactPhone = findCol(['contactphone', 'phonecontract', 'phone'], 3);
  const colEquipment = findCol(['equipment'], 4);
  const colSerial = findCol(['serialnumber', 'sn', 'serial'], 5);
  const colIbDate = findCol(['ibdate'], 6);
  const colExpiryDate = findCol(['expirydate'], 7);
  const colProblem = findCol(['problem'], 8);
  const colReportDate = findCol(['reportdate'], 9);
  const colEngineer = findCol(['engineer'], 10);
  const colImage = findCol(['imageurl', 'image'], 11);
  const colWarranty = findCol(['warranty'], 12);
  const colStatus = findCol(['status'], 13);

  const records: import('./types').CMStatusRecord[] = [];
  for (let i = 1; i < res.values.length; i++) {
    const row = res.values[i] || [];
    const hasAnyValue = row.some((cell: any) => String(cell ?? '').trim() !== '');
    if (!hasAnyValue) continue;

    const cell = (idx: number) => (row[idx] !== undefined && row[idx] !== null ? String(row[idx]).trim() : '');
    records.push({
      dateTime: cell(colDateTime),
      hospital: cell(colHospital),
      namecontract: cell(colContactName),
      phonecontract: cell(colContactPhone),
      equipment: cell(colEquipment),
      serialNumber: cell(colSerial),
      ibDate: cell(colIbDate),
      expiryDate: cell(colExpiryDate),
      problem: cell(colProblem),
      reportDate: cell(colReportDate),
      engineer: cell(colEngineer),
      image: cell(colImage),
      warranty: cell(colWarranty),
      status: cell(colStatus) || 'Repair request',
      rowIndex: i + 1,
    });
  }
  return records;
};

/**
 * Appends a CM Record Warranty row following sheet columns A:N.
 */
export const appendCMOnCallRecord = async (
  spreadsheetId: string,
  accessToken: string,
  record: import('./types').CMStatusRecord
): Promise<void> => {
  const dateTimeStr =
    record.dateTime ||
    new Date().toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', hour12: false });

  const values = [
    [
      dateTimeStr,
      record.hospital || '',
      record.namecontract || '',
      record.phonecontract || '',
      record.equipment || '',
      record.serialNumber || '',
      record.ibDate || '',
      record.expiryDate || '',
      record.problem || '',
      record.reportDate || '',
      record.engineer || '',
      record.image || '',
      record.warranty || '',
      record.status || 'Repair request'
    ]
  ];

  let res = await sheetsAppendValues(spreadsheetId, "'CM Record Warranty'!A1", values, accessToken);
  if (!res.ok && (res.status === 400 || res.status === 404)) {
    const createSheetRes = await sheetsAddSheet(spreadsheetId, 'CM Record Warranty', accessToken);
    if (createSheetRes.ok) {
      await sheetsUpdateValues(
        spreadsheetId,
        "'CM Record Warranty'!A1:N1",
        [["Date/Time", "Hospital", "Contact Name", "ContactPhone", "Equipment", "Serial Number", "IB Date", "Expiry Date", "Problem", "Report Date", "Engineer", "Image URL", "Warranty", "Status"]],
        accessToken
      );
      res = await sheetsAppendValues(spreadsheetId, "'CM Record Warranty'!A1", values, accessToken);
    }
  }
  if (!res.ok) {
    throw new Error(`Failed to append CM Record Warranty row. ${res.error || `Code: ${res.status}`}`);
  }
};

/**
 * Updates an existing CM Record Warranty row (columns A:N).
 */
export const updateCMOnCallRecord = async (
  spreadsheetId: string,
  accessToken: string,
  rowIndex: number,
  record: import("./types").CMStatusRecord
): Promise<void> => {
  const dateTimeStr =
    record.dateTime ||
    new Date().toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', hour12: false });

  const values = [
    [
      dateTimeStr,
      record.hospital || '',
      record.namecontract || '',
      record.phonecontract || '',
      record.equipment || '',
      record.serialNumber || '',
      record.ibDate || '',
      record.expiryDate || '',
      record.problem || '',
      record.reportDate || '',
      record.engineer || '',
      record.image || '',
      record.warranty || '',
      record.status || 'Repair request'
    ]
  ];
  const res = await sheetsUpdateValues(spreadsheetId, `'CM Record Warranty'!A${rowIndex}:N${rowIndex}`, values, accessToken);
  if (!res.ok) {
    throw new Error(`Failed to update CM Record Warranty row. ${res.error || `Code: ${res.status}`}`);
  }
};

export const fetchSpreadsheetTabs = async (spreadsheetId: string, accessToken: string): Promise<string[]> => {
  try {
    const data = await sheetsGetMeta(spreadsheetId, accessToken);
    return (data.sheets || []).map((s: any) => s.properties.title);
  } catch (error) {
    console.error("fetchSpreadsheetTabs error:", error);
    return [];
  }
};

export const QUOTATION_STATUS_OPTIONS = [
  'ดำเนินการแล้ว',
  'กำลังดำเนินการ',
  'ไม่อนุมัติ'
] as const;

export type QuotationStatus = (typeof QUOTATION_STATUS_OPTIONS)[number];

export const normalizeQuotationStatus = (raw?: string): QuotationStatus | 'ยังไม่ระบุ' => {
  const s = String(raw || '').trim();
  if (!s) return 'ยังไม่ระบุ';
  if (s === 'ดำเนินการแล้ว' || s.includes('ดำเนินการแล้ว')) return 'ดำเนินการแล้ว';
  if (s === 'ไม่อนุมัติ' || s.includes('ไม่อนุมัติ')) return 'ไม่อนุมัติ';
  if (s === 'กำลังดำเนินการ' || s.includes('กำลังดำเนินการ')) return 'กำลังดำเนินการ';
  return 'ยังไม่ระบุ';
};

export const extractQuotationMonthYear = (
  dateStr?: string,
  fallbackText?: string
): { key: string; sortKey: number; monthNum: number; year: number } => {
  const raw = String(dateStr || '').trim();
  const normalizeYr = (yRaw: number): number => {
    if (yRaw > 2400) return yRaw - 543;
    if (yRaw < 100) return yRaw >= 60 ? (yRaw + 2500) - 543 : 2000 + yRaw;
    return yRaw;
  };

  const build = (m: number, yRaw: number) => {
    if (m < 1 || m > 12) return null;
    const y = normalizeYr(yRaw);
    const mm = String(m).padStart(2, '0');
    return { key: `${mm}/${y}`, sortKey: y * 100 + m, monthNum: m, year: y };
  };

  if (raw) {
    const iso = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (iso) {
      const res = build(parseInt(iso[2], 10), parseInt(iso[1], 10));
      if (res) return res;
    }

    const dmy = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
    if (dmy) {
      const p0 = parseInt(dmy[1], 10);
      const p1 = parseInt(dmy[2], 10);
      const p2 = parseInt(dmy[3], 10);
      const m = p0 > 12 ? p1 : p1 > 12 ? p0 : p1;
      const res = build(m, p2);
      if (res) return res;
    }

    const my = raw.match(/^(\d{1,2})[-/.](\d{4})$/);
    if (my) {
      const res = build(parseInt(my[1], 10), parseInt(my[2], 10));
      if (res) return res;
    }

    const thaiMonths: Array<{ keys: string[]; m: number }> = [
      { keys: ['มกราคม', 'ม.ค.', 'jan'], m: 1 },
      { keys: ['กุมภาพันธ์', 'ก.พ.', 'feb'], m: 2 },
      { keys: ['มีนาคม', 'มี.ค.', 'mar'], m: 3 },
      { keys: ['เมษายน', 'เม.ย.', 'apr'], m: 4 },
      { keys: ['พฤษภาคม', 'พ.ค.', 'may'], m: 5 },
      { keys: ['มิถุนายน', 'มิ.ย.', 'jun'], m: 6 },
      { keys: ['กรกฎาคม', 'ก.ค.', 'jul'], m: 7 },
      { keys: ['สิงหาคม', 'ส.ค.', 'aug'], m: 8 },
      { keys: ['กันยายน', 'ก.ย.', 'sep'], m: 9 },
      { keys: ['ตุลาคม', 'ต.ค.', 'oct'], m: 10 },
      { keys: ['พฤศจิกายน', 'พ.ย.', 'nov'], m: 11 },
      { keys: ['ธันวาคม', 'ธ.ค.', 'dec'], m: 12 }
    ];
    const low = raw.toLowerCase();
    for (const tm of thaiMonths) {
      if (tm.keys.some(k => low.includes(k))) {
        const yMatch = raw.match(/(\d{4})/) || raw.match(/(\d{2})$/);
        const yVal = yMatch ? parseInt(yMatch[1], 10) : 2026;
        const res = build(tm.m, yVal);
        if (res) return res;
      }
    }
  }

  if (fallbackText) {
    const qMatch = fallbackText.match(/20(2\d)[-_]?([01]\d)/);
    if (qMatch) {
      const res = build(parseInt(qMatch[2], 10), parseInt(`20${qMatch[1]}`, 10));
      if (res) return res;
    }
  }

  return { key: 'Unknown', sortKey: 0, monthNum: 0, year: 0 };
};

const syncedQuotationHeaderSpreadsheets = new Set<string>();

const ensureQuotationSheetAndStatusHeader = async (
  spreadsheetId: string,
  accessToken: string,
  createIfMissing = false
): Promise<void> => {
  const sheetName = 'Quotations';
  if (syncedQuotationHeaderSpreadsheets.has(spreadsheetId)) return;

  try {
    const metaData = await sheetsGetMeta(spreadsheetId, accessToken);
    const existingSheetTitles = (metaData.sheets || []).map((s: any) => s.properties.title);
    if (!existingSheetTitles.includes(sheetName)) {
      if (!createIfMissing) return;
      await sheetsAddSheet(spreadsheetId, sheetName, accessToken);
      await sheetsUpdateValues(
        spreadsheetId,
        `${sheetName}!A1:K1`,
        [["ชื่อไฟล์", "วันที่", "เลขที่", "ชื่องาน", "รายละเอียด", "จำนวนเงินรวมทั้งสิ้น", "ประเภทงาน", "โอกาสได้งาน (%)", "ID", "ชื่อลูกค้า", "สถานะ"]],
        accessToken
      );
      syncedQuotationHeaderSpreadsheets.add(spreadsheetId);
      return;
    }

    const headerRes = await sheetsGetValues(spreadsheetId, `${sheetName}!A1:K1`, accessToken);
    const row1 = headerRes.values?.[0] || [];
    const currentK1 = row1[10] ? String(row1[10]).trim() : '';
    if (currentK1 !== 'สถานะ') {
      await sheetsUpdateValues(spreadsheetId, `${sheetName}!K1`, [['สถานะ']], accessToken);
    }
    syncedQuotationHeaderSpreadsheets.add(spreadsheetId);
  } catch (err) {
    console.warn("ensureQuotationSheetAndStatusHeader warning:", err);
  }
};

/**
 * Appends a quotation to the "Quotations" sheet.
 */
export const appendQuotation = async (
  spreadsheetId: string,
  data: any,
  accessToken: string
): Promise<void> => {
  const sheetName = 'Quotations';
  await ensureQuotationSheetAndStatusHeader(spreadsheetId, accessToken, true);

  const rowValues = [
    data.fileName || '',
    data.date || '',
    data.quotationNumber || '',
    data.jobName || '',
    data.description || '',
    data.totalAmount || '',
    data.jobType || '',
    data.winRate || '',
    data.id || new Date().getTime().toString(),
    data.customerName || '',
    data.status || 'กำลังดำเนินการ'
  ];

  const res = await sheetsAppendValues(spreadsheetId, `${sheetName}!A1`, [rowValues], accessToken);
  if (!res.ok) {
    throw new Error(res.error || 'Failed to save quotation to Google Sheets');
  }
};

export interface QuotationRecord {
  fileName: string;
  date: string;
  quotationNumber: string;
  jobName: string;
  description: string;
  totalAmount: number;
  jobType: string;
  winRate: number;
  id: string;
  rowIndex: number;
  customerName?: string;
  status?: string;
}

export const fetchQuotations = async (
  spreadsheetId: string,
  accessToken: string,
  forceRefresh = false
): Promise<QuotationRecord[]> => {
  const sheetName = 'Quotations';
  if (forceRefresh) {
    invalidateSpreadsheetCache(spreadsheetId);
  }
  const res = await sheetsGetValues(spreadsheetId, `${sheetName}!A1:K1000`, accessToken);

  if (!res.ok) {
    if (res.status === 400 || res.status === 404) return [];
    throw new Error(res.error || 'Failed to fetch quotations');
  }

  const allRows = res.values || [];
  if (allRows.length === 0) return [];

  const headerRow = allRows[0] || [];
  const currentK1 = headerRow[10] ? String(headerRow[10]).trim() : '';
  if (currentK1 === 'สถานะ') {
    syncedQuotationHeaderSpreadsheets.add(spreadsheetId);
  } else if (!syncedQuotationHeaderSpreadsheets.has(spreadsheetId)) {
    syncedQuotationHeaderSpreadsheets.add(spreadsheetId);
    sheetsUpdateValues(spreadsheetId, `${sheetName}!K1`, [['สถานะ']], accessToken).catch(() => {});
  }

  const rows = allRows.slice(1);
  return rows
    .map((row: any[], index: number) => ({
      fileName: row[0] ? String(row[0]) : '',
      date: row[1] ? String(row[1]) : '',
      quotationNumber: row[2] ? String(row[2]) : '',
      jobName: row[3] ? String(row[3]) : '',
      description: row[4] ? String(row[4]) : '',
      totalAmount: row[5] !== undefined && row[5] !== '' ? parseFloat(String(row[5]).replace(/[^0-9.-]+/g, "")) || 0 : 0,
      jobType: row[6] ? String(row[6]) : 'PM',
      winRate: row[7] !== undefined && row[7] !== '' ? parseInt(String(row[7]), 10) || 0 : 0,
      id: row[8] ? String(row[8]) : '',
      customerName: row[9] ? String(row[9]) : '',
      status: row[10] ? String(row[10]).trim() : '',
      rowIndex: index + 2
    }))
    .filter((q: QuotationRecord) => Boolean(q.fileName || q.date || q.quotationNumber || q.jobName || q.customerName || q.totalAmount || q.id));
};

export const updateQuotationWinRate = async (
  spreadsheetId: string,
  rowIndex: number,
  winRate: number,
  jobType: string,
  accessToken: string,
  status?: string
): Promise<void> => {
  const sheetName = 'Quotations';
  await ensureQuotationSheetAndStatusHeader(spreadsheetId, accessToken, false);

  const range = `${sheetName}!G${rowIndex}:H${rowIndex}`;
  const res = await sheetsUpdateValues(spreadsheetId, range, [[jobType, winRate]], accessToken);

  if (!res.ok) {
    throw new Error(res.error || 'Failed to update quotation data');
  }

  if (status !== undefined) {
    const statusRange = `${sheetName}!K${rowIndex}`;
    const statusRes = await sheetsUpdateValues(spreadsheetId, statusRange, [[status]], accessToken);
    if (!statusRes.ok) {
      throw new Error(statusRes.error || 'Failed to update quotation status');
    }
  }
};

export const updateQuotationStatus = async (
  spreadsheetId: string,
  rowIndex: number,
  status: string,
  accessToken: string
): Promise<void> => {
  const sheetName = 'Quotations';
  await ensureQuotationSheetAndStatusHeader(spreadsheetId, accessToken, false);
  const res = await sheetsUpdateValues(spreadsheetId, `${sheetName}!K${rowIndex}`, [[status]], accessToken);
  if (!res.ok) {
    throw new Error(res.error || 'Failed to update quotation status');
  }
};


// ---------------- Dispatch Schedule ---------------- //
export const fetchDispatchRecords = async (spreadsheetId: string, accessToken: string): Promise<import('./types').DispatchRecord[]> => {
  const sheetName = 'Work Plan';
  try {
    const res = await sheetsGetValues(spreadsheetId, `'${sheetName}'!A2:G`, accessToken);
    if (!res.ok) {
      console.warn('Could not fetch Dispatch records, status:', res.status);
      return [];
    }
    if (!res.values) return [];

    return res.values.map((row: any[], index: number) => ({
      id: row[0] || '',
      date: row[1] || '',
      engineer: row[2] || '',
      taskTitle: row[3] || '',
      location: row[4] || '',
      remark: row[5] || '',
      status: row[6] || 'Pending',
      rowIndex: index + 2
    })).filter((r: any) => r.id !== '');
  } catch (err) {
    console.error(err);
    return [];
  }
};

export const appendDispatchRecord = async (spreadsheetId: string, accessToken: string, record: import('./types').DispatchRecord): Promise<void> => {
  const sheetName = 'Work Plan';
  try {
    const metaData = await sheetsGetMeta(spreadsheetId, accessToken);
    const existingSheetTitles = (metaData.sheets || []).map((s: any) => s.properties.title);
    if (!existingSheetTitles.includes(sheetName)) {
      await sheetsAddSheet(spreadsheetId, sheetName, accessToken);
      await sheetsUpdateValues(
        spreadsheetId,
        `'${sheetName}'!A1:G1`,
        [['ID', 'Date', 'Engineer', 'Task', 'Location', 'Remark', 'Status']],
        accessToken
      );
    }
  } catch (err) {
    console.warn("appendDispatchRecord meta warning:", err);
  }

  const values = [[record.id, record.date, record.engineer, record.taskTitle, record.location, record.remark, record.status]];
  const res = await sheetsAppendValues(spreadsheetId, `'${sheetName}'!A1`, values, accessToken);
  if (!res.ok) {
    throw new Error(res.error || 'Failed to save dispatch record');
  }
};

export const deleteDispatchRecord = async (spreadsheetId: string, accessToken: string, rowIndex: number): Promise<void> => {
  const sheetName = 'Work Plan';
  const range = `'${sheetName}'!A${rowIndex}:G${rowIndex}`;
  const values = [['', '', '', '', '', '', '']];
  const res = await sheetsUpdateValues(spreadsheetId, range, values, accessToken);
  if (!res.ok) {
    throw new Error(res.error || 'Failed to delete dispatch record');
  }
};

export const updateDispatchRecord = async (spreadsheetId: string, accessToken: string, record: import('./types').DispatchRecord): Promise<void> => {
  if (!record.rowIndex) return;
  const sheetName = 'Work Plan';
  const range = `'${sheetName}'!A${record.rowIndex}:G${record.rowIndex}`;
  const values = [[record.id, record.date, record.engineer, record.taskTitle, record.location, record.remark, record.status]];
  const res = await sheetsUpdateValues(spreadsheetId, range, values, accessToken);
  if (!res.ok) {
    throw new Error(res.error || 'Failed to update dispatch record');
  }
};

// ==========================================
// PM ASSIGNMENTS
// ==========================================

export const fetchPMAssignmentsFromSheet = async (spreadsheetId: string, accessToken: string): Promise<Record<string, string>> => {
  const sheetName = 'PM_Assignments';
  const metaData = await sheetsGetMeta(spreadsheetId, accessToken);
  const hasSheet = (metaData.sheets || []).some((s: any) => s.properties.title === sheetName);

  if (!hasSheet) {
    await sheetsAddSheet(spreadsheetId, sheetName, accessToken);
    await sheetsUpdateValues(
      spreadsheetId,
      `${sheetName}!A1:C1`,
      [["RecordKey", "EngineerName", "UpdatedAt"]],
      accessToken
    );
    return {};
  }

  const res = await sheetsGetValues(spreadsheetId, `${sheetName}!A2:C`, accessToken);
  if (!res.ok) {
    throw new Error(res.error || `Failed to load ${sheetName}`);
  }

  const rows = res.values || [];
  const assignments: Record<string, string> = {};

  rows.forEach((row: any[]) => {
    const key = row[0];
    const engineer = row[1];
    if (key && engineer !== undefined) {
      if (engineer === '') {
        delete assignments[key];
      } else {
        assignments[key] = engineer;
      }
    }
  });

  return assignments;
};

export const updatePMAssignmentsInSheet = async (spreadsheetId: string, accessToken: string, recordKey: string, engineerName: string): Promise<void> => {
  const sheetName = 'PM_Assignments';
  const timestamp = new Date().toISOString();
  const res = await sheetsAppendValues(spreadsheetId, `${sheetName}!A1`, [[recordKey, engineerName, timestamp]], accessToken);
  if (!res.ok) {
    throw new Error(res.error || 'Failed to update PM assignment');
  }
};

// ==========================================
// IRRS - เบิก/คืน สินค้า (PM All -> IRRS)
// ==========================================

const IRRS_SHEET_NAME = 'IRRS';
const IRRS_HEADERS = [
  "IRRS-ID", "day", "time", "sparepart", "hospital",
  "product", "equipment", "serial", "waybill", "engineer", "dayreturn", "QR"
];

export const formatLocalDateYMD = (d: Date = new Date()): string => {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

export const formatLocalTimeHMS = (d: Date = new Date()): string => {
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mi}:${ss}`;
};

export const generateNextIRRSId = (
  existingRecords: import('./types').IRRSRecord[],
  now: Date = new Date()
): string => {
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yy = String(now.getFullYear()).slice(-2);
  const mmyy = `${mm}${yy}`;

  let maxSeq = 0;
  const regex = new RegExp(`^IRRS(\\d{3,})${mmyy}$`, 'i');
  for (const rec of existingRecords) {
    const id = (rec.irrsId || '').trim();
    const match = id.match(regex);
    if (match) {
      const seqNum = parseInt(match[1], 10);
      if (!isNaN(seqNum) && seqNum > maxSeq) {
        maxSeq = seqNum;
      }
    }
  }
  const nextSeq = String(maxSeq + 1).padStart(3, '0');
  return `IRRS${nextSeq}${mmyy}`;
};

export const fetchIRRSRecords = async (
  spreadsheetId: string,
  accessToken: string
): Promise<import('./types').IRRSRecord[]> => {
  const res = await sheetsGetValues(spreadsheetId, `'${IRRS_SHEET_NAME}'!A2:L`, accessToken);
  if (!res.ok) {
    if (res.status === 400 || res.status === 404) {
      return [];
    }
    throw new Error(`Failed to fetch IRRS records. ${res.error || `Code: ${res.status}`}`);
  }
  if (!res.values || res.values.length === 0) {
    return [];
  }
  return res.values
    .map((row: any[], index: number) => ({
      irrsId: row[0] ? String(row[0]).trim() : '',
      day: row[1] ? String(row[1]).trim() : '',
      time: row[2] ? String(row[2]).trim() : '',
      sparepart: row[3] ? String(row[3]).trim() : '',
      hospital: row[4] ? String(row[4]).trim() : '',
      product: row[5] ? String(row[5]).trim() : '',
      equipment: row[6] ? String(row[6]).trim() : '',
      serial: row[7] ? String(row[7]).trim() : '',
      waybill: row[8] ? String(row[8]).trim() : '',
      engineer: row[9] ? String(row[9]).trim() : '',
      dayreturn: row[10] ? String(row[10]).trim() : '',
      qr: row[11] ? String(row[11]).trim() : '',
      rowIndex: index + 2,
    }))
    .filter((r) => r.irrsId !== '');
};

export const appendIRRSRecord = async (
  spreadsheetId: string,
  accessToken: string,
  input: {
    sparepart: string;
    hospital: string;
    product: string;
    equipment: string;
    serial: string;
    waybill: string;
    engineer: string;
  },
  qrOriginUrl: string
): Promise<import('./types').IRRSRecord> => {
  // Fetch latest records right at save time so the running IRRS-ID never collides
  let latestRecords: import('./types').IRRSRecord[] = [];
  try {
    latestRecords = await fetchIRRSRecords(spreadsheetId, accessToken);
  } catch {
    latestRecords = [];
  }

  const now = new Date();
  const irrsId = generateNextIRRSId(latestRecords, now);
  const day = formatLocalDateYMD(now);
  const time = formatLocalTimeHMS(now);
  const cleanOrigin = qrOriginUrl.replace(/\/+$/, '');
  const qrUrl = `${cleanOrigin}/?irrsId=${encodeURIComponent(irrsId)}`;

  const values = [[
    irrsId,
    day,
    time,
    input.sparepart.trim(),
    input.hospital.trim(),
    input.product.trim(),
    input.equipment.trim(),
    input.serial.trim(),
    input.waybill.trim(),
    input.engineer.trim(),
    '',
    qrUrl
  ]];

  let res = await sheetsAppendValues(spreadsheetId, `'${IRRS_SHEET_NAME}'!A1`, values, accessToken);

  if (!res.ok && (res.status === 400 || res.status === 404)) {
    const createRes = await sheetsAddSheet(spreadsheetId, IRRS_SHEET_NAME, accessToken);
    if (createRes.ok) {
      await sheetsUpdateValues(
        spreadsheetId,
        `'${IRRS_SHEET_NAME}'!A1:L1`,
        [IRRS_HEADERS],
        accessToken
      );
      res = await sheetsAppendValues(spreadsheetId, `'${IRRS_SHEET_NAME}'!A1`, values, accessToken);
    }
  }

  if (!res.ok) {
    throw new Error(`Failed to save IRRS record. ${res.error || `Code: ${res.status}`}`);
  }

  return {
    irrsId,
    day,
    time,
    sparepart: input.sparepart.trim(),
    hospital: input.hospital.trim(),
    product: input.product.trim(),
    equipment: input.equipment.trim(),
    serial: input.serial.trim(),
    waybill: input.waybill.trim(),
    engineer: input.engineer.trim(),
    dayreturn: '',
    qr: qrUrl,
    rowIndex: latestRecords.length + 2
  };
};

export const markIRRSRecordReturned = async (
  spreadsheetId: string,
  accessToken: string,
  record: import('./types').IRRSRecord,
  returnDate: string = formatLocalDateYMD(new Date())
): Promise<string> => {
  let targetRowIndex = record.rowIndex;
  if (!targetRowIndex) {
    const all = await fetchIRRSRecords(spreadsheetId, accessToken);
    const found = all.find((r) => r.irrsId.toUpperCase() === record.irrsId.toUpperCase());
    if (!found || !found.rowIndex) {
      throw new Error(`ไม่พบรายการ ${record.irrsId} ในแผ่นงาน IRRS`);
    }
    targetRowIndex = found.rowIndex;
  }

  const range = `'${IRRS_SHEET_NAME}'!K${targetRowIndex}`;
  const res = await sheetsUpdateValues(spreadsheetId, range, [[returnDate]], accessToken);
  if (!res.ok) {
    throw new Error(`Failed to update return date. ${res.error || `Code: ${res.status}`}`);
  }
  return returnDate;
};

// ==========================================================
// Software Download (Google Sheet ID: 1LNp4PfxP1SboB0Ejkv3WZrNlFG6Y2Q-MkMA1s3u6o8o)
// ==========================================================

export const SOFTWARE_DOWNLOAD_SPREADSHEET_ID = '1LNp4PfxP1SboB0Ejkv3WZrNlFG6Y2Q-MkMA1s3u6o8o';

export const resolveDirectDownloadUrl = (rawUrl: string): string => {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';

  // Allow only safe web protocols
  if (!/^https?:\/\//i.test(trimmed)) return '';

  // Convert Google Drive share/view URLs into direct download links
  const filePathMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (filePathMatch && filePathMatch[1]) {
    return `https://drive.google.com/uc?export=download&id=${filePathMatch[1]}`;
  }

  const openIdMatch = trimmed.match(/drive\.google\.com\/(?:open|uc)\?[^#]*\bid=([a-zA-Z0-9_-]+)/i);
  if (openIdMatch && openIdMatch[1]) {
    return `https://drive.google.com/uc?export=download&id=${openIdMatch[1]}`;
  }

  return trimmed;
};

export const fetchSoftwareDownloads = async (
  spreadsheetId: string = SOFTWARE_DOWNLOAD_SPREADSHEET_ID,
  accessToken: string
): Promise<import('./types').SoftwareDownloadItem[]> => {
  const meta = await sheetsGetMeta(spreadsheetId, accessToken);
  const firstTab = meta.sheets?.[0]?.properties?.title || 'ชีต1';
  const res = await sheetsGetValues(spreadsheetId, `'${firstTab}'!A1:Z500`, accessToken);

  if (!res.ok) {
    throw new Error(`ไม่สามารถดึงรายการ Software Download ได้: ${res.error || `Code ${res.status}`}`);
  }

  const rows = res.values || [];
  if (rows.length <= 1) return [];

  const headers = (rows[0] || []).map((h: any) => String(h || '').trim().toLowerCase());
  const fileNameColIdx = headers.findIndex((h) => h.includes('file') && h.includes('name'));
  const linkColIdx = headers.findIndex(
    (h) => h.includes('link') || h.includes('download') || h.includes('downdoad')
  );

  const fnIdx = fileNameColIdx >= 0 ? fileNameColIdx : 0;
  const lnIdx = linkColIdx >= 0 ? linkColIdx : 1;

  const items: import('./types').SoftwareDownloadItem[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const fileName = row[fnIdx] ? String(row[fnIdx]).trim() : '';
    const downloadLink = row[lnIdx] ? String(row[lnIdx]).trim() : '';
    if (!fileName) continue;
    items.push({
      fileName,
      downloadLink,
      rowIndex: i + 1,
    });
  }

  return items;
};
