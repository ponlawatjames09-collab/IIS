export const GOOGLE_APPS_SCRIPT_MANIFEST = `{
  "timeZone": "Asia/Bangkok",
  "dependencies": {},
  "exceptionLogging": "STACKDRIVER",
  "runtimeVersion": "V8",
  "oauthScopes": [
    "https://www.googleapis.com/auth/spreadsheets",
    "https://www.googleapis.com/auth/drive"
  ],
  "webapp": {
    "executeAs": "USER_DEPLOYING",
    "access": "ANYONE_ANONYMOUS"
  }
}`;

/**
 * Ready-to-deploy Google Apps Script (Code.gs) template for No-Login Real-Time Sync
 * between IIS Call Service and Google Sheets / Google Drive.
 */
export const GOOGLE_APPS_SCRIPT_CODE = `// ==========================================================
// IIS Call Service — Google Apps Script Bridge (Code.gs)
// ขั้นตอนสำคัญ:
// 1) กดเลือกฟังก์ชัน authorizeDriveAccess ด้านบน แล้วกด ▶ Run 1 ครั้ง เพื่อกด Allow สิทธิ์ Google Drive
// 2) กด Deploy > New deployment > Web app
//    Execute as: Me | Who has access: Anyone
// ==========================================================

var DEFAULT_IMAGES_FOLDER_ID = "1D63gZYe2e5NYI1JkXLZcOq9b97LPyRVF";

function authorizeDriveAccess() {
  var folder = DriveApp.getFolderById(DEFAULT_IMAGES_FOLDER_ID);
  var root = DriveApp.getRootFolder();
  Logger.log("Drive Authorized! Folder: " + folder.getName() + " | Root: " + root.getName());
  return {
    ok: true,
    folderId: folder.getId(),
    folderName: folder.getName()
  };
}

function doGet(e) {
  return jsonOut_({
    ok: true,
    service: "IIS Call Service Bridge",
    status: "active",
    timestamp: new Date().toISOString()
  });
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    var req = JSON.parse(raw);
    var action = req.action;
    var payload = req.payload || {};

    switch (action) {
      case "ping":
        var checkFolderId = payload.folderId || DEFAULT_IMAGES_FOLDER_ID;
        try {
          var folder = DriveApp.getFolderById(checkFolderId);
          return jsonOut_({
            ok: true,
            data: {
              message: "Apps Script Bridge + Drive (" + folder.getName() + ") พร้อมใช้งาน!",
              folderName: folder.getName(),
              driveAuthorized: true,
              timestamp: new Date().toISOString()
            }
          });
        } catch (driveErr) {
          return jsonOut_({
            ok: false,
            status: 403,
            error: "Apps Script ยังไม่ได้รับสิทธิ์ Google Drive: " + (driveErr && driveErr.message ? driveErr.message : String(driveErr))
          });
        }

      case "getMetadata":
        return handleGetMetadata_(payload);

      case "getValues":
        return handleGetValues_(payload);

      case "batchGetValues":
        return handleBatchGetValues_(payload);

      case "updateValues":
        return handleUpdateValues_(payload);

      case "appendValues":
        return handleAppendValues_(payload);

      case "appendJobAtomic":
        return handleAppendJobAtomic_(payload);

      case "clearValues":
        return handleClearValues_(payload);

      case "addSheet":
        return handleAddSheet_(payload);

      case "createSpreadsheet":
        return handleCreateSpreadsheet_(payload);

      case "createDriveFolder":
        return handleCreateDriveFolder_(payload);

      case "uploadFile":
        return handleUploadFile_(payload);

      case "listDriveFiles":
        return handleListDriveFiles_(payload);

      default:
        return jsonOut_({ ok: false, status: 400, error: "Unknown action: " + action });
    }
  } catch (err) {
    return jsonOut_({
      ok: false,
      status: 500,
      error: err && err.message ? err.message : String(err)
    });
  }
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function colToIndex_(colStr) {
  var col = String(colStr || "A").toUpperCase();
  var idx = 0;
  for (var i = 0; i < col.length; i++) {
    idx = idx * 26 + (col.charCodeAt(i) - 64);
  }
  return idx - 1; // 0-based
}

function parseA1Range_(ss, rangeStr) {
  var sheetName = null;
  var a1Part = String(rangeStr || "A1").trim();
  var bangIdx = a1Part.indexOf("!");
  if (bangIdx !== -1) {
    sheetName = a1Part.substring(0, bangIdx).trim();
    if (sheetName.charAt(0) === "'" && sheetName.charAt(sheetName.length - 1) === "'") {
      sheetName = sheetName.substring(1, sheetName.length - 1).replace(/''/g, "'");
    }
    a1Part = a1Part.substring(bangIdx + 1).trim();
  }

  var colonParts = a1Part.split(":");
  var startToken = colonParts[0] || "A1";
  var endToken = colonParts.length > 1 ? colonParts[1] : startToken;

  var startMatch = startToken.match(/^([A-Za-z]+)(\\d*)$/);
  var endMatch = endToken.match(/^([A-Za-z]+)?(\\d*)$/);

  var startCol = startMatch ? colToIndex_(startMatch[1]) : 0;
  var startRow = (startMatch && startMatch[2]) ? parseInt(startMatch[2], 10) : 1;

  var endCol = (endMatch && endMatch[1]) ? colToIndex_(endMatch[1]) : null;
  var endRow = (endMatch && endMatch[2]) ? parseInt(endMatch[2], 10) : null;

  var sheet = sheetName ? ss.getSheetByName(sheetName) : ss.getSheets()[0];
  return {
    sheet: sheet,
    sheetName: sheetName || (sheet ? sheet.getName() : ""),
    a1Part: a1Part,
    startCol: startCol,
    startRow: startRow,
    endCol: endCol,
    endRow: endRow
  };
}

function readSheetValues_(ss, rangeStr) {
  var parsed = parseA1Range_(ss, rangeStr);
  if (!parsed.sheet) {
    return { found: false, sheetName: parsed.sheetName, values: [] };
  }

  var sheet = parsed.sheet;
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow === 0 || lastCol === 0) {
    return { found: true, sheetName: parsed.sheetName, values: [] };
  }

  var actualEndRow = parsed.endRow ? Math.min(parsed.endRow, lastRow) : lastRow;
  var actualEndCol = parsed.endCol !== null ? Math.min(parsed.endCol + 1, lastCol) : lastCol;

  if (actualEndRow < parsed.startRow || actualEndCol < parsed.startCol + 1) {
    return { found: true, sheetName: parsed.sheetName, values: [] };
  }

  var numRows = actualEndRow - parsed.startRow + 1;
  var numCols = actualEndCol - parsed.startCol;
  var rawValues = sheet.getRange(parsed.startRow, parsed.startCol + 1, numRows, numCols).getDisplayValues();

  // Trim trailing empty rows and trailing empty cells per row to match Sheets API v4
  var trimmed = rawValues.map(function (row) {
    var lastNonEmpty = -1;
    for (var c = row.length - 1; c >= 0; c--) {
      if (row[c] !== "" && row[c] !== null && row[c] !== undefined) {
        lastNonEmpty = c;
        break;
      }
    }
    return lastNonEmpty === -1 ? [] : row.slice(0, lastNonEmpty + 1);
  });

  var lastValidRow = -1;
  for (var r = trimmed.length - 1; r >= 0; r--) {
    if (trimmed[r].length > 0) {
      lastValidRow = r;
      break;
    }
  }

  return {
    found: true,
    sheetName: parsed.sheetName,
    values: lastValidRow === -1 ? [] : trimmed.slice(0, lastValidRow + 1)
  };
}

function handleGetMetadata_(payload) {
  var ss = SpreadsheetApp.openById(payload.spreadsheetId);
  var sheets = ss.getSheets().map(function (s) {
    return {
      properties: {
        title: s.getName(),
        sheetId: s.getSheetId()
      }
    };
  });
  return jsonOut_({
    ok: true,
    data: {
      spreadsheetId: ss.getId(),
      properties: { title: ss.getName() },
      sheets: sheets
    }
  });
}

function handleGetValues_(payload) {
  var ss = SpreadsheetApp.openById(payload.spreadsheetId);
  var res = readSheetValues_(ss, payload.range);
  if (!res.found) {
    return jsonOut_({
      ok: false,
      status: 404,
      error: "Tab '" + res.sheetName + "' not found"
    });
  }
  return jsonOut_({
    ok: true,
    data: {
      range: payload.range,
      values: res.values
    }
  });
}

function handleBatchGetValues_(payload) {
  var ss = SpreadsheetApp.openById(payload.spreadsheetId);
  var ranges = payload.ranges || [];
  var valueRanges = ranges.map(function (r) {
    var res = readSheetValues_(ss, r);
    return {
      range: r,
      values: res.found ? res.values : []
    };
  });
  return jsonOut_({
    ok: true,
    data: {
      spreadsheetId: ss.getId(),
      valueRanges: valueRanges
    }
  });
}

function handleUpdateValues_(payload) {
  var ss = SpreadsheetApp.openById(payload.spreadsheetId);
  var parsed = parseA1Range_(ss, payload.range);
  if (!parsed.sheet) {
    return jsonOut_({
      ok: false,
      status: 404,
      error: "Tab '" + parsed.sheetName + "' not found"
    });
  }
  var values = payload.values || [];
  if (values.length === 0) {
    return jsonOut_({ ok: true, data: { updatedRows: 0 } });
  }
  var maxCols = 0;
  for (var i = 0; i < values.length; i++) {
    if (values[i].length > maxCols) maxCols = values[i].length;
  }
  var normalized = values.map(function (row) {
    var copy = row.slice();
    while (copy.length < maxCols) copy.push("");
    return copy;
  });

  parsed.sheet
    .getRange(parsed.startRow, parsed.startCol + 1, normalized.length, maxCols)
    .setValues(normalized);

  return jsonOut_({
    ok: true,
    data: { updatedRows: normalized.length }
  });
}

function handleAppendValues_(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = SpreadsheetApp.openById(payload.spreadsheetId);
    var parsed = parseA1Range_(ss, payload.range);
    if (!parsed.sheet) {
      return jsonOut_({
        ok: false,
        status: 404,
        error: "Tab '" + parsed.sheetName + "' not found"
      });
    }
    var values = payload.values || [];
    if (values.length === 0) {
      return jsonOut_({ ok: true, data: { appendedRows: 0 } });
    }
    var maxCols = 0;
    for (var i = 0; i < values.length; i++) {
      if (values[i].length > maxCols) maxCols = values[i].length;
    }
    var normalized = values.map(function (row) {
      var copy = row.slice();
      while (copy.length < maxCols) copy.push("");
      return copy;
    });

    var nextRow = parsed.sheet.getLastRow() + 1;
    parsed.sheet
      .getRange(nextRow, 1, normalized.length, maxCols)
      .setValues(normalized);

    return jsonOut_({
      ok: true,
      data: { appendedRows: normalized.length, startRow: nextRow }
    });
  } finally {
    lock.releaseLock();
  }
}

function extractJobSeqGas_(jNum) {
  if (!jNum) return 0;
  var clean = String(jNum).trim();
  if (!clean) return 0;
  if (/^\\d+$/.test(clean)) {
    if (clean.length >= 5) {
      var seq = parseInt(clean.substring(0, clean.length - 4), 10);
      if (!isNaN(seq)) return seq;
    }
    return parseInt(clean, 10) || 0;
  }
  var matches = clean.match(/(\\d+)(?:\\D*)$/);
  if (matches && matches[1]) return parseInt(matches[1], 10) || 0;
  var anyMatch = clean.match(/\\d+/);
  return anyMatch ? (parseInt(anyMatch[0], 10) || 0) : 0;
}

function handleAppendJobAtomic_(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.openById(payload.spreadsheetId);
    var monthYear = String(payload.monthYear || "").trim();
    var callDate = String(payload.callDate || "").trim();
    var headers = payload.headers || [];
    var rowValues = (payload.rowValues || []).slice();

    var monthNumStr = "01";
    var yearStr = "26";
    if (callDate && callDate.indexOf("-") !== -1) {
      var parts = callDate.split("-");
      if (parts.length === 3) {
        monthNumStr = ("0" + parts[1]).slice(-2);
        yearStr = String(parts[0]).slice(-2);
      }
    } else {
      var d = new Date(callDate || Date.now());
      monthNumStr = ("0" + (d.getMonth() + 1)).slice(-2);
      yearStr = String(d.getFullYear()).slice(-2);
    }

    var sheet = ss.getSheetByName(monthYear);
    if (!sheet) {
      sheet = ss.insertSheet(monthYear);
      if (headers.length > 0) {
        sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      }
    }

    var lastRow = sheet.getLastRow();
    var maxSeq = 0;
    var used = {};
    if (lastRow >= 2) {
      var colA = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
      for (var i = 0; i < colA.length; i++) {
        var rawVal = String(colA[i][0] || "").trim();
        if (!rawVal) continue;
        used[rawVal.replace(/^0+(?=\\d)/, "")] = true;
        var seq = extractJobSeqGas_(rawVal);
        if (seq > maxSeq) maxSeq = seq;
      }
    }

    var nextSeq = maxSeq + 1;
    var jobNumber = (nextSeq < 10 ? "0" + nextSeq : String(nextSeq)) + monthNumStr + yearStr;
    while (used[jobNumber.replace(/^0+(?=\\d)/, "")]) {
      nextSeq += 1;
      jobNumber = (nextSeq < 10 ? "0" + nextSeq : String(nextSeq)) + monthNumStr + yearStr;
    }

    rowValues[0] = jobNumber;
    var nextRow = Math.max(2, lastRow + 1);
    sheet.getRange(nextRow, 1, 1, rowValues.length).setValues([rowValues]);
    SpreadsheetApp.flush();

    return jsonOut_({
      ok: true,
      data: {
        jobNumber: jobNumber,
        monthYear: monthYear,
        rowNumber: nextRow
      }
    });
  } finally {
    lock.releaseLock();
  }
}

function handleClearValues_(payload) {
  var ss = SpreadsheetApp.openById(payload.spreadsheetId);
  var parsed = parseA1Range_(ss, payload.range);
  if (!parsed.sheet) {
    return jsonOut_({ ok: false, status: 404, error: "Tab not found" });
  }
  parsed.sheet.getRange(parsed.a1Part).clearContent();
  return jsonOut_({ ok: true, data: { clearedRange: payload.range } });
}

function handleAddSheet_(payload) {
  var ss = SpreadsheetApp.openById(payload.spreadsheetId);
  var existing = ss.getSheetByName(payload.title);
  if (!existing) {
    existing = ss.insertSheet(payload.title);
  }
  return jsonOut_({
    ok: true,
    data: { title: existing.getName(), sheetId: existing.getSheetId() }
  });
}

function handleCreateSpreadsheet_(payload) {
  var title = payload.title || "Call Center Record / FR-SV-04; Rev.00";
  var sheetTitles = payload.sheetTitles || ["JAN2026"];
  var headers = payload.headers || null;

  var ss = SpreadsheetApp.create(title);
  var defaultSheet = ss.getSheets()[0];
  defaultSheet.setName(sheetTitles[0]);
  if (headers && headers.length > 0) {
    defaultSheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }

  for (var i = 1; i < sheetTitles.length; i++) {
    var s = ss.insertSheet(sheetTitles[i]);
    if (headers && headers.length > 0) {
      s.getRange(1, 1, 1, headers.length).setValues([headers]);
    }
  }

  return jsonOut_({
    ok: true,
    data: { spreadsheetId: ss.getId(), url: ss.getUrl() }
  });
}

function handleCreateDriveFolder_(payload) {
  var folderName = payload.folderName || "Service Job Sheets PDF";
  var parent = payload.parentFolderId ? DriveApp.getFolderById(payload.parentFolderId) : DriveApp;
  var folders = parent.getFoldersByName(folderName);
  var folder = folders.hasNext() ? folders.next() : parent.createFolder(folderName);
  return jsonOut_({
    ok: true,
    data: { id: folder.getId(), name: folder.getName() }
  });
}

function handleUploadFile_(payload) {
  var bytes = Utilities.base64Decode(payload.base64Data);
  var blob = Utilities.newBlob(bytes, payload.mimeType || "application/octet-stream", payload.name || "file");
  var targetFolderId = payload.parentFolderId || "1D63gZYe2e5NYI1JkXLZcOq9b97LPyRVF";
  var file;
  if (targetFolderId) {
    var folder = DriveApp.getFolderById(targetFolderId);
    file = folder.createFile(blob);
  } else {
    file = DriveApp.createFile(blob);
  }
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (sharingErr) {
    // Ignore if domain policy prevents public sharing
  }
  return jsonOut_({
    ok: true,
    data: {
      id: file.getId(),
      name: file.getName(),
      webViewLink: file.getUrl()
    }
  });
}

function handleListDriveFiles_(payload) {
  var folderId = payload && payload.folderId ? String(payload.folderId).trim() : "";
  if (!folderId) {
    return jsonOut_({ ok: false, status: 400, error: "folderId is required" });
  }
  var rootFolder = DriveApp.getFolderById(folderId);
  var collected = [];

  var collectPdfsInFolder_ = function (folder) {
    var files = folder.getFiles();
    while (files.hasNext()) {
      var f = files.next();
      var name = f.getName();
      var mime = f.getMimeType();
      if (mime === "application/pdf" || /\\.pdf$/i.test(name)) {
        collected.push({
          id: f.getId(),
          name: name,
          mimeType: mime,
          webViewLink: f.getUrl(),
          modifiedTime: f.getLastUpdated() ? f.getLastUpdated().toISOString() : ""
        });
      }
    }
  };

  collectPdfsInFolder_(rootFolder);
  var subFolders = rootFolder.getFolders();
  var subCount = 0;
  while (subFolders.hasNext() && subCount < 24) {
    collectPdfsInFolder_(subFolders.next());
    subCount++;
  }

  return jsonOut_({
    ok: true,
    data: {
      folderId: rootFolder.getId(),
      folderName: rootFolder.getName(),
      files: collected
    }
  });
}
`;
