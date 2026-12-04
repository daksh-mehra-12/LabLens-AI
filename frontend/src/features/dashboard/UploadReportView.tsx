import React, { useState } from 'react';
import {
  UploadCloud,
  Shield,
  Clock,
  CheckCircle2,
  AlertCircle,
  Users,
  FileCheck,
} from 'lucide-react';
import { FamilyMember, Report } from '../../types';

interface UploadReportViewProps {
  onUploadFile: (
    file: File,
    privacyMode: string,
    labName?: string,
    reportDate?: string,
    familyMemberId?: string
  ) => Promise<void>;
  loading: boolean;
  reportsCount: number;
  reports?: Report[];
  familyMembers?: FamilyMember[];
}

export const UploadReportView: React.FC<UploadReportViewProps> = ({
  onUploadFile,
  loading,
  reports = [],
  familyMembers = [],
}) => {
  const [dragActive, setDragActive] = useState(false);
  const [privacyMode, setPrivacyMode] = useState<'private_history' | 'temporary_session'>('private_history');
  const [labName, setLabName] = useState('');
  const [reportDate, setReportDate] = useState('');
  const [familyMemberId, setFamilyMemberId] = useState('self');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validationWarning, setValidationWarning] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [uploadStage, setUploadStage] = useState<number>(0);

  const inspectAndStageFile = async (files: FileList | null) => {
    if (!files || !files[0]) return;
    const file = files[0];
    setValidationWarning(null);
    setDuplicateWarning(null);

    const ext = file.name.includes('.') ? `.${file.name.split('.').pop()?.toLowerCase()}` : '';
    if (!['.pdf', '.jpg', '.jpeg', '.png'].includes(ext)) {
      setValidationWarning(`Unsupported file type "${ext}". Please select a PDF, JPG, JPEG, or PNG medical report.`);
      return;
    }

    if (file.size === 0) {
      setValidationWarning('Blank or empty file selected. Please upload a valid PDF, JPG, or PNG medical report.');
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setValidationWarning('File exceeds the 15 MB maximum upload size limit.');
      return;
    }

    // Check if a report with the same filename or byte size already exists
    const matchingExisting = reports.find(
      (r) => r.file_name.toLowerCase() === file.name.toLowerCase() || (r.file_size_bytes && r.file_size_bytes === file.size)
    );
    if (matchingExisting) {
      setDuplicateWarning(
        `Duplicate Notice: A report matching "${matchingExisting.file_name}" (${matchingExisting.report_date || 'Previously uploaded'}) already exists in your archive. Proceeding will create a new timestamped extraction.`
      );
    }

    setSelectedFile(file);
    setUploadStage(1);
    const stageTimer = window.setTimeout(() => setUploadStage(2), 350);
    try {
      await onUploadFile(file, privacyMode, labName, reportDate, familyMemberId);
    } finally {
      window.clearTimeout(stageTimer);
      setUploadStage(0);
    }
  };

  return (
    <div className="space-y-6 pb-12 max-w-4xl mx-auto">
      {/* Title */}
      <div className="pb-6 border-b border-[#A5BEB0]/60">
        <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-[#E5EEE6] border border-[#A5BEB0] text-[#204D3B] text-[11px] font-mono mb-2 font-bold">
          <UploadCloud className="w-3.5 h-3.5 text-[#204D3B]" />
          SMART MEDICAL REPORT UPLOAD & AUTHENTICITY GATE
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[#25292B] tracking-tight">
          Upload Laboratory Report
        </h1>
        <p className="text-xs sm:text-sm text-[#52635B] mt-1">
          Supports multi-page PDF, Scanned PDF, JPG, JPEG, and PNG across diverse laboratory formats (CBC, LFT, KFT, Lipid Profile, Thyroid, HbA1c, Vitamin Profile). Non-medical files are strictly rejected before admission.
        </p>
      </div>

      {validationWarning && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-300 text-xs text-rose-900 flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{validationWarning}</span>
        </div>
      )}

      {duplicateWarning && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900 flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{duplicateWarning}</span>
        </div>
      )}

      {/* Main Upload Box */}
      <div className="p-6 sm:p-8 rounded-2xl bg-white border border-[#A5BEB0]/60 space-y-6 shadow-xs">
        {/* Privacy Mode Selector */}
        <div>
          <label className="block text-xs font-semibold text-[#25292B] mb-2">Privacy & Retention Mode</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setPrivacyMode('private_history')}
              className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                privacyMode === 'private_history'
                  ? 'bg-[#E5EEE6] border-[#204D3B] text-[#204D3B]'
                  : 'bg-white border-[#A5BEB0] text-[#52635B] hover:border-[#204D3B]/40'
              }`}
            >
              <div className="font-bold text-xs flex items-center gap-1.5 mb-1 text-[#25292B]">
                <Shield className="w-4 h-4 text-[#204D3B]" />
                Private History (Encrypted)
              </div>
              <span className="text-[11px] opacity-90 block text-[#52635B]">
                Saved to your secure patient workspace for historical tracking and comparability trends.
              </span>
            </button>

            <button
              type="button"
              onClick={() => setPrivacyMode('temporary_session')}
              className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                privacyMode === 'temporary_session'
                  ? 'bg-[#E5EEE6] border-[#204D3B] text-[#204D3B]'
                  : 'bg-white border-[#A5BEB0] text-[#52635B] hover:border-[#204D3B]/40'
              }`}
            >
              <div className="font-bold text-xs flex items-center gap-1.5 mb-1 text-[#25292B]">
                <Clock className="w-4 h-4 text-amber-700" />
                Temporary Session (Ephemeral)
              </div>
              <span className="text-[11px] opacity-90 block text-[#52635B]">
                Processed in memory only and completely deleted when the browser window closes.
              </span>
            </button>
          </div>
        </div>

        {/* Metadata Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#25292B] mb-1.5">
              Diagnostic Center / Lab (Auto-detected if blank)
            </label>
            <input
              type="text"
              value={labName}
              onChange={(e) => setLabName(e.target.value)}
              placeholder="e.g. Dr. Lal PathLabs, Metropolis"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#A5BEB0] text-[#25292B] text-xs placeholder:text-[#52635B]/50 focus:outline-none focus:border-[#204D3B]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#25292B] mb-1.5">
              Report Date (Auto-detected if blank)
            </label>
            <input
              type="date"
              value={reportDate}
              onChange={(e) => setReportDate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#A5BEB0] text-[#25292B] text-xs focus:outline-none focus:border-[#204D3B]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#25292B] mb-1.5 flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-[#204D3B]" />
              <span>Assign to Patient Profile</span>
            </label>
            <select
              value={familyMemberId}
              onChange={(e) => setFamilyMemberId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#A5BEB0] text-[#25292B] text-xs font-semibold focus:outline-none focus:border-[#204D3B]"
            >
              <option value="self">Primary Patient (Self)</option>
              {familyMembers.map((fm) => (
                <option key={fm.id} value={fm.id}>
                  {fm.full_name} ({fm.relationship_type})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Upload & Extraction Progress Bar */}
        {(loading || uploadStage > 0) && (
          <div className="p-4 rounded-xl bg-[#E5EEE6]/70 border border-[#204D3B]/30 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-[#204D3B]">
              <span className="flex items-center gap-2">
                <FileCheck className="w-4 h-4 animate-pulse" />
                {uploadStage === 1
                  ? 'Step 1/3: Validating File Header, Size & Authenticity Gate...'
                  : 'Step 2/3: Extracting Parameters, Reference Ranges & Preparing Verification Preview...'}
              </span>
              <span className="font-mono">{uploadStage === 1 ? '40%' : '85%'}</span>
            </div>
            <div className="w-full h-2 rounded-full bg-white overflow-hidden border border-[#A5BEB0]">
              <div
                className="h-full bg-[#204D3B] transition-all duration-300 rounded-full"
                style={{ width: uploadStage === 1 ? '40%' : '85%' }}
              />
            </div>
            {selectedFile && (
              <div className="text-[11px] text-[#52635B] font-mono">
                File: {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
              </div>
            )}
          </div>
        )}

        {/* Drag & Drop File Zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            inspectAndStageFile(e.dataTransfer.files);
          }}
          className={`p-10 border-2 border-dashed rounded-2xl text-center cursor-pointer transition-all ${
            dragActive
              ? 'border-[#204D3B] bg-[#E5EEE6] shadow-sm'
              : 'border-[#A5BEB0] hover:border-[#204D3B] bg-[#E5EEE6]/30'
          }`}
        >
          <input
            type="file"
            id="full-view-file-input"
            className="hidden"
            accept=".pdf,.jpg,.jpeg,.png"
            onChange={(e) => {
              const files = e.target.files;
              inspectAndStageFile(files).finally(() => {
                e.target.value = '';
              });
            }}
          />
          <label htmlFor="full-view-file-input" className="cursor-pointer block">
            <div className="w-16 h-16 rounded-2xl bg-[#E5EEE6] border border-[#A5BEB0] flex items-center justify-center text-[#204D3B] mx-auto mb-4">
              <UploadCloud className="w-8 h-8" />
            </div>
            <span className="text-base font-bold text-[#25292B] block">
              {loading ? 'Processing Document with OCR & Authenticity Pipeline...' : 'Select File or Drop Here'}
            </span>
            <span className="text-xs text-[#52635B] mt-1 block">
              Supports Multi-Page PDF, Scanned PDF, JPG, JPEG, PNG • Max size 15MB
            </span>
            <span className="inline-block mt-4 px-6 py-2.5 rounded-xl bg-[#204D3B] hover:bg-[#204D3B]/90 text-white font-bold text-xs shadow-md transition-all">
              Browse Computer
            </span>
          </label>
        </div>
      </div>

      {/* Authenticity & Safety Assurance Box */}
      <div className="p-5 rounded-2xl bg-white border border-[#A5BEB0]/60 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs shadow-xs">
        <div className="flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-[#204D3B] shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-[#25292B] block">Strict Non-Medical Rejection</span>
            <span className="text-[#52635B]">Resumes, marksheets, invoices, random images, and blank files are blocked automatically.</span>
          </div>
        </div>
        <div className="flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-[#204D3B] shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-[#25292B] block">Zero Fabricated Values</span>
            <span className="text-[#52635B]">Missing reference ranges or ambiguous OCR values are flagged for your manual confirmation.</span>
          </div>
        </div>
        <div className="flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-[#25292B] block">Printed Reference Range Rule</span>
            <span className="text-[#52635B]">Deterministic classification strictly uses the reference interval printed on your actual report.</span>
          </div>
        </div>
      </div>
    </div>
  );
};
