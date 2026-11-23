import React, { useState, useEffect, useMemo } from 'react';
import { Download, FileDown, RefreshCw, Search, AlertCircle } from 'lucide-react';
import { SoftwareDownloadItem } from '../types';
import {
  SOFTWARE_DOWNLOAD_SPREADSHEET_ID,
  fetchSoftwareDownloads,
  resolveDirectDownloadUrl,
} from '../sheetsService';

interface SoftwareDownloadViewProps {
  accessToken: string | null;
}

export default function SoftwareDownloadView({ accessToken }: SoftwareDownloadViewProps) {
  const [items, setItems] = useState<SoftwareDownloadItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const loadFiles = async () => {
    if (!accessToken) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchSoftwareDownloads(SOFTWARE_DOWNLOAD_SPREADSHEET_ID, accessToken);
      setItems(data);
    } catch (err: any) {
      setError(err?.message || 'ไม่สามารถโหลดรายการ Software Download ได้');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadFiles();
  }, [accessToken]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => item.fileName.toLowerCase().includes(q));
  }, [items, searchTerm]);

  return (
    <div className="space-y-4 font-sans max-w-4xl mx-auto" id="software-download-view">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3 select-none">
        <div>
          <h1 className="text-base md:text-lg font-bold text-slate-800 tracking-tight flex items-center gap-2">
            <Download className="w-5 h-5 text-sky-600 shrink-0" />
            <span>Software Download</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            กดที่ชื่อไฟล์ (File Name) เพื่อดาวน์โหลดซอฟต์แวร์ได้ทันที
          </p>
        </div>

        <button
          type="button"
          onClick={loadFiles}
          disabled={isLoading || !accessToken}
          className="min-h-[44px] md:min-h-0 px-3.5 py-2 md:py-1.5 bg-white hover:bg-slate-50 disabled:opacity-50 border border-slate-300 text-slate-700 rounded-lg text-sm md:text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors shrink-0"
        >
          <RefreshCw className={`w-4 h-4 text-sky-600 ${isLoading ? 'animate-spin' : ''}`} />
          <span>รีเฟรชรายการ</span>
        </button>
      </div>

      {/* Search Bar */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="ค้นหาชื่อไฟล์ (File Name)..."
            className="w-full pl-9 pr-3 min-h-[44px] md:min-h-0 py-2 md:py-1.5 bg-slate-50 border border-slate-300 rounded-md text-sm md:text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-sky-500 focus:bg-white focus:border-sky-500"
          />
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="flex items-start gap-2.5 bg-rose-50 border border-rose-200 text-rose-800 p-3 rounded-lg text-xs">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">เกิดข้อผิดพลาดในการโหลดรายการ</p>
            <p className="text-slate-600 mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {/* Download Table (Only File Name displayed) */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-mono text-[10px] uppercase tracking-wider">
                <th className="px-4 py-3 font-bold">File Name</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm text-slate-800">
              {isLoading && items.length === 0 ? (
                <tr>
                  <td className="px-4 py-10 text-center text-slate-400 text-xs">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-sky-500" />
                    กำลังโหลดรายการซอฟต์แวร์...
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td className="px-4 py-10 text-center text-slate-400 text-xs">
                    {searchTerm ? 'ไม่พบชื่อไฟล์ที่ค้นหา' : 'ยังไม่มีรายการไฟล์ในระบบ'}
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const downloadHref = resolveDirectDownloadUrl(item.downloadLink);
                  return (
                    <tr
                      key={`${item.rowIndex}-${item.fileName}`}
                      className="hover:bg-sky-50/50 transition-colors"
                    >
                      <td className="p-0">
                        {downloadHref ? (
                          <a
                            href={downloadHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            download={item.fileName}
                            className="w-full min-h-[52px] px-4 py-3 flex items-center gap-3 text-sky-700 hover:text-sky-900 font-semibold group transition-colors"
                          >
                            <span className="w-9 h-9 rounded-lg bg-sky-50 border border-sky-200 text-sky-600 flex items-center justify-center shrink-0 group-hover:bg-sky-600 group-hover:text-white group-hover:border-sky-600 transition-colors">
                              <FileDown className="w-4 h-4" />
                            </span>
                            <span className="text-sm md:text-[13px] underline decoration-sky-300 underline-offset-4 group-hover:decoration-sky-700 break-all">
                              {item.fileName}
                            </span>
                          </a>
                        ) : (
                          <div className="w-full min-h-[52px] px-4 py-3 flex items-center gap-3 text-slate-400">
                            <span className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 text-slate-400 flex items-center justify-center shrink-0">
                              <FileDown className="w-4 h-4" />
                            </span>
                            <span className="text-sm md:text-[13px] break-all">{item.fileName}</span>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
