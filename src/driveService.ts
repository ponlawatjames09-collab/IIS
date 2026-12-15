import { callGoogleBridge, getGoogleBridgeConfig, isBridgeToken, shouldUseBridge } from './googleBridgeClient';

export const SMART_SERVICE_IMAGES_FOLDER_ID = '1D63gZYe2e5NYI1JkXLZcOq9b97LPyRVF';

const shouldUseBridgeForDrive = (accessToken?: string | null): boolean => {
  if (!shouldUseBridge(accessToken)) return false;
  return Boolean(getGoogleBridgeConfig().gasWebAppUrl) || isBridgeToken(accessToken);
};

const clearExpiredOAuthToken = () => {
  try {
    sessionStorage.removeItem('oauth_access_token');
    sessionStorage.removeItem('oauth_token_expires_at');
  } catch {}
};

/**
 * Google Drive API service for creating folders and uploading PDF/image reports
 * Supports No-Login Bridge Mode (GAS Execute as: Me / Shared Drive Service Account) and Google OAuth token.
 */

const blobToBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx !== -1 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to encode file to base64'));
    reader.readAsDataURL(blob);
  });

export const createDriveFolder = async (accessToken: string, folderName: string): Promise<string> => {
  if (shouldUseBridgeForDrive(accessToken)) {
    const bridgeRes = await callGoogleBridge<{ id: string }>('createDriveFolder', { folderName });
    if (!bridgeRes.ok || !bridgeRes.data?.id) {
      throw new Error(`Failed to create Drive folder: ${bridgeRes.error || `HTTP ${bridgeRes.status}`}`);
    }
    return bridgeRes.data.id;
  }

  try {
    const res = await fetch('https://www.googleapis.com/drive/v3/files?supportsAllDrives=true', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder'
      })
    });

    if (!res.ok) {
      const errTxt = await res.text();
      throw new Error(`Failed to create Drive folder: ${errTxt}`);
    }

    const data = await res.json();
    return data.id;
  } catch (error) {
    console.error("Error creating Google Drive folder:", error);
    throw error;
  }
};

export const uploadPDFToDrive = async (
  accessToken: string,
  pdfBlob: Blob,
  filename: string,
  parentFolderId?: string
): Promise<{ id: string; webViewLink: string }> => {
  if (shouldUseBridgeForDrive(accessToken)) {
    const base64Data = await blobToBase64(pdfBlob);
    const bridgeRes = await callGoogleBridge<{ id: string; webViewLink: string }>('uploadFile', {
      name: filename,
      mimeType: 'application/pdf',
      base64Data,
      parentFolderId
    });
    if (!bridgeRes.ok || !bridgeRes.data) {
      throw new Error(`Failed to upload PDF: ${bridgeRes.error || `HTTP ${bridgeRes.status}`}`);
    }
    return bridgeRes.data;
  }

  try {
    const metadata: any = {
      name: filename,
      mimeType: 'application/pdf',
    };

    if (parentFolderId) {
      metadata.parents = [parentFolderId];
    }

    const boundary = 'foo_bar_boundary';
    const metadataPart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`;
    const arrayBuffer = await pdfBlob.arrayBuffer();
    const pdfData = new Uint8Array(arrayBuffer);

    const beforePart = new TextEncoder().encode(metadataPart + `--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`);
    const afterPart = new TextEncoder().encode(`\r\n--${boundary}--`);

    const multipartBlob = new Blob([beforePart, pdfData, afterPart], { type: `multipart/related; boundary=${boundary}` });

    const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body: multipartBlob
    });

    if (!res.ok) {
      if (res.status === 401) {
        clearExpiredOAuthToken();
        throw new Error('เซสชัน Google Sign-In เดิมหมดอายุแล้ว (401) — กรุณารีเฟรชหน้าเว็บเพื่อใช้งานโหมด No-Login อัตโนมัติ');
      }
      const errTxt = await res.text();
      throw new Error(`Failed to upload PDF: ${errTxt}`);
    }

    return await res.json();
  } catch (error) {
    console.error("Error uploading PDF to Google Drive:", error);
    throw error;
  }
};

const compressImageIfNeeded = async (file: File): Promise<{ blob: Blob; name: string; mimeType: string }> => {
  const mime = file.type || 'image/jpeg';
  // Only compress large raster images > 1.2 MB (handles phone camera photos cleanly)
  if (!mime.startsWith('image/') || file.size <= 1.2 * 1024 * 1024 || mime === 'image/gif') {
    return { blob: file, name: file.name, mimeType: mime };
  }

  try {
    const imgUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = imgUrl;
      });

      const MAX_DIM = 1600;
      let { width, height } = img;
      if (width > MAX_DIM || height > MAX_DIM) {
        if (width >= height) {
          height = Math.round((height * MAX_DIM) / width);
          width = MAX_DIM;
        } else {
          width = Math.round((width * MAX_DIM) / height);
          height = MAX_DIM;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return { blob: file, name: file.name, mimeType: mime };
      ctx.drawImage(img, 0, 0, width, height);

      const outBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.85)
      );
      if (!outBlob) return { blob: file, name: file.name, mimeType: mime };

      const baseName = file.name.replace(/\.[^.]+$/, '');
      return { blob: outBlob, name: `${baseName}.jpg`, mimeType: 'image/jpeg' };
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  } catch {
    return { blob: file, name: file.name, mimeType: mime };
  }
};

export const uploadImageToDrive = async (
  accessToken: string,
  imageFile: File,
  parentFolderId: string = SMART_SERVICE_IMAGES_FOLDER_ID
): Promise<{ id: string; webViewLink: string }> => {
  const targetFolderId = parentFolderId || SMART_SERVICE_IMAGES_FOLDER_ID;
  const prepared = await compressImageIfNeeded(imageFile);

  if (shouldUseBridgeForDrive(accessToken)) {
    const base64Data = await blobToBase64(prepared.blob);
    const bridgeRes = await callGoogleBridge<{ id: string; webViewLink: string }>('uploadFile', {
      name: prepared.name,
      mimeType: prepared.mimeType,
      base64Data,
      parentFolderId: targetFolderId
    });
    if (!bridgeRes.ok || !bridgeRes.data) {
      throw new Error(`Failed to upload Image: ${bridgeRes.error || `HTTP ${bridgeRes.status}`}`);
    }
    return bridgeRes.data;
  }

  try {
    const metadata: any = {
      name: prepared.name,
      mimeType: prepared.mimeType,
      parents: [targetFolderId]
    };
    const boundary = 'foo_bar_boundary';
    const metadataPart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`;

    const arrayBuffer = await prepared.blob.arrayBuffer();
    const imageData = new Uint8Array(arrayBuffer);

    const beforePart = new TextEncoder().encode(metadataPart + `--${boundary}\r\nContent-Type: ${prepared.mimeType}\r\n\r\n`);
    const afterPart = new TextEncoder().encode(`\r\n--${boundary}--`);

    const multipartBlob = new Blob([beforePart, imageData, afterPart], { type: `multipart/related; boundary=${boundary}` });
    const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body: multipartBlob
    });
    if (!res.ok) {
      if (res.status === 401) {
        clearExpiredOAuthToken();
        throw new Error('เซสชัน Google Sign-In เดิมหมดอายุแล้ว (401) — กรุณารีเฟรชหน้าเว็บ 1 ครั้งเพื่อให้ระบบใช้ Apps Script Bridge แบบไม่ต้อง Login Mail (หรือกด Sign In ใหม่)');
      }
      const errTxt = await res.text();
      throw new Error(`Failed to upload Image: ${errTxt}`);
    }
    return await res.json();
  } catch (error) {
    console.error("Error uploading Image to Google Drive:", error);
    throw error;
  }
};

export const JOB_SHEET_CALLCENTER_FOLDER_ID = '1zxQDhrN2qLTKenqCUDVWXOsBWXOToUll';

export interface DrivePdfFile {
  id: string;
  name: string;
  mimeType?: string;
  webViewLink?: string;
  modifiedTime?: string;
}

export const listDriveFolderPdfs = async (
  accessToken: string | null | undefined,
  folderId: string = JOB_SHEET_CALLCENTER_FOLDER_ID
): Promise<{ folderName?: string; files: DrivePdfFile[] }> => {
  const targetFolderId = (folderId || JOB_SHEET_CALLCENTER_FOLDER_ID).trim();

  if (shouldUseBridgeForDrive(accessToken)) {
    const bridgeRes = await callGoogleBridge<{ folderName?: string; files?: DrivePdfFile[] }>('listDriveFiles', {
      folderId: targetFolderId
    });
    if (!bridgeRes.ok || !bridgeRes.data) {
      throw new Error(bridgeRes.error || `Failed to list Google Drive files (HTTP ${bridgeRes.status})`);
    }
    return {
      folderName: bridgeRes.data.folderName,
      files: bridgeRes.data.files || []
    };
  }

  try {
    const headers = { Authorization: `Bearer ${accessToken}` };
    const metaRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(targetFolderId)}?fields=id,name,mimeType&supportsAllDrives=true`,
      { headers }
    );
    if (!metaRes.ok) {
      if (metaRes.status === 401 || metaRes.status === 403 || metaRes.status === 404) {
        const fallback = await callGoogleBridge<{ folderName?: string; files?: DrivePdfFile[] }>('listDriveFiles', {
          folderId: targetFolderId
        });
        if (fallback.ok && fallback.data) {
          return { folderName: fallback.data.folderName, files: fallback.data.files || [] };
        }
        throw new Error(fallback.error || `ไม่สามารถเข้าถึงโฟลเดอร์ Google Drive (HTTP ${metaRes.status})`);
      }
      const errTxt = await metaRes.text();
      throw new Error(`Failed to read Google Drive folder: ${errTxt}`);
    }
    const folderMeta = await metaRes.json();

    const listChildren = async (parentId: string): Promise<DrivePdfFile[]> => {
      const collected: DrivePdfFile[] = [];
      let pageToken: string | undefined = undefined;
      do {
        const q = encodeURIComponent(`'${parentId}' in parents and trashed = false`);
        const fields = encodeURIComponent('nextPageToken,files(id,name,mimeType,webViewLink,modifiedTime)');
        const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
        const res = await fetch(
          `https://www.googleapis.com/drive/v3/files?q=${q}&supportsAllDrives=true&includeItemsFromAllDrives=true&pageSize=1000&fields=${fields}${tokenParam}`,
          { headers }
        );
        if (!res.ok) {
          const errTxt = await res.text();
          throw new Error(`Failed to list files in Drive folder: ${errTxt}`);
        }
        const data = await res.json();
        if (Array.isArray(data.files)) {
          collected.push(...data.files);
        }
        pageToken = data.nextPageToken;
      } while (pageToken);
      return collected;
    };

    const topEntries = await listChildren(targetFolderId);
    const isPdf = (f: DrivePdfFile) => f.mimeType === 'application/pdf' || /\.pdf$/i.test(f.name || '');
    const isFolder = (f: DrivePdfFile) => f.mimeType === 'application/vnd.google-apps.folder';

    const pdfFiles = topEntries.filter(isPdf);
    const subFolders = topEntries.filter(isFolder).slice(0, 24);
    if (subFolders.length > 0) {
      const subLists = await Promise.all(
        subFolders.map(async (sf) => {
          try {
            return (await listChildren(sf.id)).filter(isPdf);
          } catch {
            return [];
          }
        })
      );
      subLists.forEach((arr) => pdfFiles.push(...arr));
    }

    return {
      folderName: folderMeta.name,
      files: pdfFiles
    };
  } catch (error) {
    console.error('Error listing Google Drive PDFs:', error);
    throw error;
  }
};

const HOSPITAL_STOP_WORDS = new Set([
  'hospital',
  'hopital',
  'hosp',
  'medical',
  'center',
  'centre',
  'clinic',
  'international',
  'memorial',
  'signed',
  'รพ',
  'โรงพยาบาล',
  'ศูนย์'
]);

const normalizeJobNum = (val?: string | null): string => {
  const clean = String(val || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!clean) return '';
  if (/^\d+$/.test(clean)) {
    return clean.replace(/^0+/, '') || '0';
  }
  return clean;
};

const normalizeJobTypeToken = (val?: string | null): string => {
  const s = String(val || '').trim().toUpperCase();
  if (!s || s === '-- SELECT --') return '';
  if (s.startsWith('PM')) return 'PM';
  if (s.startsWith('CM')) return 'CM';
  if (s.startsWith('IB')) return 'IB';
  if (s.startsWith('FCO')) return 'FCO';
  if (s.startsWith('ORTHO')) return 'ORTHO';
  return s;
};

const normalizeTextForMatch = (val?: string | null): string =>
  String(val || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const parsePdfFileMeta = (fileName: string) => {
  const baseName = String(fileName || '').replace(/\.pdf$/i, '').trim();
  const structuredMatch = baseName.match(/^([A-Za-z0-9-]+)[\s_-]+(PM|CM|IB|FCO|ORTHO)\b[\s_-]*(.*)$/i);
  if (structuredMatch) {
    const restWithoutSigned = structuredMatch[3]
      .replace(/[\s_-]*signed(?:\s*\(\d+\))?$/i, '')
      .trim();
    return {
      jobNumNorm: normalizeJobNum(structuredMatch[1]),
      jobTypeNorm: normalizeJobTypeToken(structuredMatch[2]),
      hospitalCandidate: restWithoutSigned
    };
  }
  return null;
};

export const findMatchingJobSheetPdf = (
  job: Pick<import('./types').ServiceJob, 'jobNumber' | 'jobType' | 'hospitalName'>,
  files: DrivePdfFile[]
): DrivePdfFile | null => {
  if (!files || files.length === 0) return null;

  const jobNumNorm = normalizeJobNum(job.jobNumber);
  const jobTypeNorm = normalizeJobTypeToken(job.jobType);
  const jobHospNorm = normalizeTextForMatch(job.hospitalName);

  if (!jobNumNorm || !jobTypeNorm || !jobHospNorm) return null;

  const jobTokens = jobHospNorm.split(' ').filter(Boolean);
  const jobDistinctive = jobTokens.filter((t) => !HOSPITAL_STOP_WORDS.has(t));
  const effectiveJobTokens = jobDistinctive.length > 0 ? jobDistinctive : jobTokens;

  let bestMatch: { file: DrivePdfFile; score: number; modifiedMs: number } | null = null;

  for (const file of files) {
    const isPdf = file.mimeType === 'application/pdf' || /\.pdf$/i.test(file.name || '');
    if (!isPdf) continue;

    const parsed = parsePdfFileMeta(file.name);
    if (!parsed) continue;
    if (parsed.jobNumNorm !== jobNumNorm) continue;
    if (parsed.jobTypeNorm !== jobTypeNorm) continue;

    const fileHospNorm = normalizeTextForMatch(parsed.hospitalCandidate);
    if (!fileHospNorm) continue;

    let score = 0;

    if (fileHospNorm === jobHospNorm) {
      score = 100;
    } else if (
      Math.min(fileHospNorm.length, jobHospNorm.length) >= 2 &&
      (fileHospNorm.includes(jobHospNorm) || jobHospNorm.includes(fileHospNorm))
    ) {
      score = 90;
    } else {
      const fileTokens = fileHospNorm.split(' ').filter(Boolean);
      const fileDistinctive = fileTokens.filter((t) => !HOSPITAL_STOP_WORDS.has(t));
      const effectiveFileTokens = fileDistinctive.length > 0 ? fileDistinctive : fileTokens;

      let matchedCount = 0;
      for (const jt of effectiveJobTokens) {
        const hasMatch = effectiveFileTokens.some((ft) => {
          if (ft === jt) return true;
          if (jt.length >= 4 && ft.length >= 4) {
            return ft.includes(jt) || jt.includes(ft) || ft.slice(0, 4) === jt.slice(0, 4);
          }
          return false;
        });
        if (hasMatch) matchedCount++;
      }

      const denom = Math.min(effectiveJobTokens.length, effectiveFileTokens.length);
      if (matchedCount > 0 && denom > 0 && matchedCount / denom >= 0.5) {
        score = 70 + Math.round((matchedCount / Math.max(effectiveJobTokens.length, effectiveFileTokens.length)) * 20);
      }
    }

    if (score > 0) {
      const modifiedMs = file.modifiedTime ? Date.parse(file.modifiedTime) || 0 : 0;
      if (
        !bestMatch ||
        score > bestMatch.score ||
        (score === bestMatch.score && modifiedMs > bestMatch.modifiedMs)
      ) {
        bestMatch = { file, score, modifiedMs };
      }
    }
  }

  return bestMatch ? bestMatch.file : null;
};


