import React, { useState } from 'react';
import { ReportStatusTab } from './ReportStatusTab';
import { ReportRecordDetail } from '../api/reportStatusApi';

type ActiveTab = 'dashboard' | 'official-matrix' | 'draft-upload' | 'ai-review';

export const MonitoringLogsDashboard: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');

  const handlePrintReview = (record: ReportRecordDetail) => {
    console.log('Printing review for:', record.title);
    window.print();
  };

  if (activeTab === 'official-matrix') {
    return (
      <div className="space-y-4 bg-[#060d18] min-h-screen p-4 md:p-6 text-slate-100">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 transition-colors"
          >
            ← Back to Operation and Monitoring Logs
          </button>
        </div>

        <ReportStatusTab onPrintReview={handlePrintReview} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#060d18] text-slate-100 flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-4xl space-y-5">
        <h1 className="text-center text-sm md:text-base font-bold tracking-wider uppercase text-emerald-400">
          Community Service-Oriented Regional Report - Operation and Monitoring Logs
        </h1>

        {/* Dashboard Area Banner */}
        <div className="w-full rounded-xl bg-gradient-to-r from-teal-700 to-cyan-700 px-5 py-3.5 flex items-center justify-between text-white shadow">
          <div className="flex items-center gap-2.5 font-semibold text-sm">
            <span className="h-3 w-3 rotate-45 border-2 border-lime-300 inline-block" />
            <span>Dashboard Area</span>
          </div>
          <span className="text-xs md:text-sm font-semibold">
            What Data is Stored Here?
          </span>
        </div>

        {/* 1. Regional Draft Upload */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => setActiveTab('draft-upload')}
            className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#081220] hover:border-slate-600 px-5 py-4 text-left transition"
          >
            <span className="flex items-center gap-3.5 font-bold text-white">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-800/90 text-slate-300 text-lg">
                +
              </span>
              Regional Draft Upload
            </span>
            <span className="text-slate-400 text-lg">→</span>
          </button>

          <div className="flex items-center rounded-xl border border-slate-800/80 bg-[#07101c] px-5 py-4 text-xs font-bold tracking-wider uppercase text-slate-200">
            Regional Self-Check CSOP Reports
          </div>
        </div>

        {/* 2. Official Matrix Tab (Triggers ReportStatusTab) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => setActiveTab('official-matrix')}
            aria-label="Official Matrix Tab"
            className="flex items-center gap-3.5 rounded-xl border border-lime-400/70 bg-[#081522] hover:bg-[#0c1e30] px-5 py-4 text-left font-bold text-white shadow-[0_0_20px_rgba(163,230,53,0.12)] transition cursor-pointer"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-lime-400 text-slate-950 font-extrabold">
              ✓
            </span>
            <span>Official Matrix Tab</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('official-matrix')}
            className="flex items-center rounded-xl border border-lime-300 bg-lime-400 hover:bg-lime-300 px-5 py-4 text-left text-sm font-bold text-slate-950 shadow-[0_0_24px_rgba(163,230,53,0.35)] transition cursor-pointer"
          >
            Final, human-validated records
          </button>
        </div>

        {/* 3. Intelligent Data Review Tab */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => setActiveTab('ai-review')}
            className="flex items-center gap-3.5 rounded-xl border border-slate-800 bg-[#081220] hover:border-slate-600 px-5 py-4 text-left font-bold text-white transition"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-800/90 text-slate-300 text-sm">
              AI
            </span>
            <span>Intelligent Data Review Tab</span>
          </button>

          <div className="flex items-center rounded-xl border border-slate-800/80 bg-[#07101c] px-5 py-4 text-sm font-semibold text-slate-200">
            AI previews, cross-references, draft summaries
          </div>
        </div>

        {activeTab !== 'dashboard' && (
          <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-300 flex items-center justify-between">
            <span>Selected section: <strong>{activeTab}</strong></span>
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className="text-emerald-400 underline"
            >
              Reset
            </button>
          </div>
        )}
      </div>
    </div>
  );
};