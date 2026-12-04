import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  Edit3,
  AlertCircle,
  ArrowRight,
  Eye,
  ShieldCheck,
  History,
  ArrowLeft,
  Highlighter,
  Square,
  MousePointer,
  Undo2,
  Trash2,
  FileText,
  TableProperties,
} from 'lucide-react';
import { Report, ReportParameter } from '../../types';
import { ApiClient } from '../../lib/api';
import {
  PdfHighlightCanvas,
  HighlightAnnotation,
  HighlightTool,
  HighlightColor,
} from './PdfHighlightCanvas';

interface VerificationWorkspaceProps {
  report: Report;
  onUpdateParameter: (paramId: string, data: any) => Promise<void>;
  onVerifyParameter: (paramId: string) => Promise<void>;
  onProceedToResults: () => void;
  onBack: () => void;
}

const HIGHLIGHT_SWATCHES: Array<{ color: HighlightColor; label: string; ringClass: string }> = [
  { color: '#F59E0B', label: 'Amber highlight', ringClass: 'bg-amber-400' },
  { color: '#0D9488', label: 'Teal highlight', ringClass: 'bg-teal-500' },
  { color: '#E11D48', label: 'Rose highlight', ringClass: 'bg-rose-500' },
];

export const VerificationWorkspace: React.FC<VerificationWorkspaceProps> = ({
  report,
  onUpdateParameter,
  onVerifyParameter,
  onProceedToResults,
  onBack,
}) => {
  const [selectedParamId, setSelectedParamId] = useState<string>(
    report.parameters && report.parameters[0] ? report.parameters[0].id : ''
  );
  const [editingParamId, setEditingParamId] = useState<string | null>(null);

  // Canvas Highlight Overlay state
  const [highlightMode, setHighlightMode] = useState<boolean>(false);
  const [highlightTool, setHighlightTool] = useState<HighlightTool>('pen');
  const [highlightColor, setHighlightColor] = useState<HighlightColor>('#F59E0B');
  const [annotations, setAnnotations] = useState<HighlightAnnotation[]>([]);

  // Original uploaded PDF/Image preview state
  const [viewerMode, setViewerMode] = useState<'document' | 'structured'>('document');
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [filePreviewMime, setFilePreviewMime] = useState<string>(report.mime_type || 'application/pdf');
  const [filePreviewLoading, setFilePreviewLoading] = useState<boolean>(false);

  useEffect(() => {
    let activeUrl: string | null = null;
    let cancelled = false;
    setFilePreviewLoading(true);
    setFilePreviewUrl(null);

    ApiClient.fetchReportFileBlob(report.id)
      .then(({ blob, contentType }) => {
        if (cancelled) return;
        activeUrl = URL.createObjectURL(blob);
        setFilePreviewUrl(activeUrl);
        setFilePreviewMime(contentType || report.mime_type || 'application/pdf');
      })
      .catch(() => {
        if (!cancelled) {
          setFilePreviewUrl(null);
          setViewerMode('structured');
        }
      })
      .finally(() => {
        if (!cancelled) setFilePreviewLoading(false);
      });

    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [report.id, report.mime_type]);

  // Edit form state
  const [editValue, setEditValue] = useState<string>('');
  const [editUnit, setEditUnit] = useState<string>('');
  const [editRange, setEditRange] = useState<string>('');
  const [editReason, setEditReason] = useState<string>('User manual verification correction');
  const [savingParamId, setSavingParamId] = useState<string | null>(null);

  const selectedParam = report.parameters?.find((p) => p.id === selectedParamId);

  const startEdit = (param: ReportParameter) => {
    setEditingParamId(param.id);
    setEditValue(param.numeric_value !== undefined && param.numeric_value !== null ? String(param.numeric_value) : param.raw_value || '');
    setEditUnit(param.unit || '');
    setEditRange(param.reference_range_raw || '');
  };

  const saveEdit = async (paramId: string) => {
    setSavingParamId(paramId);
    try {
      const trimmedVal = editValue.trim();
      const parsedVal = trimmedVal === '' ? NaN : Number(trimmedVal);
      await onUpdateParameter(paramId, {
        numeric_value: Number.isFinite(parsedVal) ? parsedVal : null,
        unit: editUnit,
        reference_range_raw: editRange,
        reason: editReason,
      });
      setEditingParamId(null);
    } finally {
      setSavingParamId(null);
    }
  };

  const handleAddAnnotation = (ann: HighlightAnnotation) => {
    setAnnotations((prev) => [...prev, ann]);
  };

  const handleUndoHighlight = () => {
    setAnnotations((prev) => prev.slice(0, -1));
  };

  const handleClearHighlights = () => {
    setAnnotations([]);
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-5 border-b border-[#D3E2DC] gap-4">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to uploads"
            className="p-2.5 rounded-xl bg-white hover:bg-[#E8F3EE] text-[#11221E] border border-[#C6DBD3] transition-colors shadow-2xs cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-2xl font-extrabold text-[#11221E] tracking-tight">
                OCR Verification Workspace
              </h2>
              <span className="text-[11px] px-2.5 py-0.5 rounded-lg bg-[#E8F3EE] text-[#0F5C4D] border border-[#C6DBD3] font-bold">
                Side-by-Side Audit
              </span>
            </div>
            <p className="text-xs text-[#4C625B] mt-1">
              File: <span className="text-[#11221E] font-mono font-semibold">{report.file_name}</span> · Highlight regions on the scan and confirm values before viewing results.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onProceedToResults}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F5C4D] hover:bg-[#0B463B] text-white font-bold text-xs shadow-sm transition-colors cursor-pointer"
        >
          <span>View Verified Results</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Main Side-by-Side Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Pane: Original Report Viewer with Interactive Canvas Highlight Overlay (5 cols) */}
        <div className="lg:col-span-5">
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#D3E2DC] shadow-sm sticky top-20 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#11221E] flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-[#0F5C4D]" />
                Report Viewer
              </span>
              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded-lg bg-[#F3F7F5] border border-[#D3E2DC] p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewerMode('document')}
                    disabled={!filePreviewUrl && !filePreviewLoading}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-40 ${
                      viewerMode === 'document'
                        ? 'bg-white text-[#0F5C4D] shadow-2xs'
                        : 'text-[#4C625B] hover:text-[#11221E]'
                    }`}
                  >
                    <FileText className="w-3 h-3" />
                    <span>PDF / Scan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewerMode('structured')}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                      viewerMode === 'structured'
                        ? 'bg-white text-[#0F5C4D] shadow-2xs'
                        : 'text-[#4C625B] hover:text-[#11221E]'
                    }`}
                  >
                    <TableProperties className="w-3 h-3" />
                    <span>OCR Sheet</span>
                  </button>
                </div>
                <span className="text-[10px] text-[#4C625B] font-mono tabular-nums">
                  {annotations.length > 0 ? `${annotations.length} mark${annotations.length !== 1 ? 's' : ''}` : ''}
                </span>
              </div>
            </div>

            {/* Canvas Highlight Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl bg-[#F3F7F5] border border-[#D3E2DC]">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setHighlightMode(false)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    !highlightMode
                      ? 'bg-[#0F5C4D] text-white shadow-2xs'
                      : 'text-[#4C625B] hover:bg-white'
                  }`}
                  title="Select parameter rows"
                >
                  <MousePointer className="w-3.5 h-3.5" />
                  <span>Select</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHighlightMode(true);
                    setHighlightTool('pen');
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    highlightMode && highlightTool === 'pen'
                      ? 'bg-[#0F5C4D] text-white shadow-2xs'
                      : 'text-[#4C625B] hover:bg-white'
                  }`}
                  title="Freehand highlight pen"
                >
                  <Highlighter className="w-3.5 h-3.5" />
                  <span>Highlight</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHighlightMode(true);
                    setHighlightTool('box');
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    highlightMode && highlightTool === 'box'
                      ? 'bg-[#0F5C4D] text-white shadow-2xs'
                      : 'text-[#4C625B] hover:bg-white'
                  }`}
                  title="Draw highlight box"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Box</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {HIGHLIGHT_SWATCHES.map((swatch) => (
                  <button
                    key={swatch.color}
                    type="button"
                    aria-label={swatch.label}
                    onClick={() => {
                      setHighlightColor(swatch.color);
                      setHighlightMode(true);
                    }}
                    className={`w-5 h-5 rounded-full ${swatch.ringClass} transition-transform cursor-pointer ${
                      highlightColor === swatch.color
                        ? 'ring-2 ring-offset-1 ring-[#11221E] scale-110'
                        : 'opacity-75 hover:opacity-100'
                    }`}
                  />
                ))}
                <div className="w-px h-4 bg-[#C6DBD3] mx-0.5" />
                <button
                  type="button"
                  onClick={handleUndoHighlight}
                  disabled={annotations.length === 0}
                  aria-label="Undo last highlight"
                  title="Undo last highlight"
                  className="p-1.5 rounded-lg text-[#4C625B] hover:text-[#11221E] hover:bg-white disabled:opacity-35 transition-colors cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleClearHighlights}
                  disabled={annotations.length === 0}
                  aria-label="Clear all highlights"
                  title="Clear all highlights"
                  className="p-1.5 rounded-lg text-[#4C625B] hover:text-rose-600 hover:bg-rose-50 disabled:opacity-35 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {highlightMode && (
              <div className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 font-medium">
                Highlight mode active ({highlightTool === 'pen' ? 'drag to mark text' : 'drag to draw box'}). Switch to <strong>Select</strong> to click rows.
              </div>
            )}

            {/* Scanned Document View Container with Canvas Overlay */}
            <div className="relative w-full h-[520px] bg-[#FAFDFB] border border-[#C6DBD3] rounded-xl overflow-hidden shadow-inner">
              {/* Interactive Canvas Overlay */}
              <PdfHighlightCanvas
                active={highlightMode}
                tool={highlightTool}
                color={highlightColor}
                annotations={annotations}
                onAddAnnotation={handleAddAnnotation}
              />

              {/* Underlying Document Content: Original PDF/Image Viewer OR Structured OCR Sheet */}
              {viewerMode === 'document' && filePreviewUrl ? (
                filePreviewMime.startsWith('image/') ? (
                  <div className="relative z-10 w-full h-full overflow-auto bg-slate-50 flex items-start justify-center p-3 pb-14">
                    <img
                      src={filePreviewUrl}
                      alt={`Uploaded report ${report.file_name}`}
                      className="max-w-full h-auto rounded-lg shadow-xs select-none"
                    />
                  </div>
                ) : (
                  <iframe
                    src={`${filePreviewUrl}#toolbar=0&navpanes=0&view=FitH`}
                    title={`PDF viewer for ${report.file_name}`}
                    className="relative z-10 w-full h-full border-0 bg-white"
                  />
                )
              ) : (
                <div className="relative z-10 w-full h-full overflow-y-auto p-5 pb-16 font-mono text-[11px] select-none text-[#11221E]">
                  <div className="border-b border-[#C6DBD3] pb-2 mb-4 flex justify-between items-center text-[#4C625B]">
                    <span className="font-bold text-[#0F5C4D]">{report.lab_name || 'DIAGNOSTIC PATHOLOGY LAB'}</span>
                    <span className="tabular-nums">DATE: {report.report_date || 'Recent'}</span>
                  </div>

                  <div className="grid grid-cols-12 font-bold text-[#4C625B] border-b border-[#DCE8E3] pb-1.5 mb-2 text-[10px]">
                    <div className="col-span-5">INVESTIGATION</div>
                    <div className="col-span-2 text-right">RESULT</div>
                    <div className="col-span-2 text-center">UNITS</div>
                    <div className="col-span-3 text-right">REF RANGE</div>
                  </div>

                  {/* Rows */}
                  <div className="space-y-2 mt-2.5">
                    {report.parameters?.map((p) => {
                      const isSelected = p.id === selectedParamId;
                      return (
                        <button
                          type="button"
                          key={p.id}
                          onClick={() => setSelectedParamId(p.id)}
                          className={`w-full grid grid-cols-12 items-center p-2 rounded-lg text-left cursor-pointer transition-all ${
                            isSelected
                              ? 'bg-[#E3F1EC] border-2 border-[#0F5C4D] text-[#11221E] font-bold shadow-2xs'
                              : 'hover:bg-white border border-transparent'
                          }`}
                        >
                          <div className="col-span-5 truncate font-semibold text-[#11221E]">{p.test_name}</div>
                          <div className="col-span-2 text-right font-bold text-[#0F5C4D] tabular-nums">
                            {p.numeric_value !== undefined && p.numeric_value !== null ? p.numeric_value : p.raw_value}
                          </div>
                          <div className="col-span-2 text-center text-[#4C625B]">{p.unit || '-'}</div>
                          <div className="col-span-3 text-right text-[#4C625B] truncate tabular-nums">
                            {p.reference_range_raw || '-'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Active Spatial Indicator */}
              {selectedParam && (
                <div className="absolute bottom-3 left-3 right-3 z-30 p-2.5 rounded-lg bg-white/95 backdrop-blur-xs border border-[#0F5C4D]/30 text-[10px] text-[#11221E] flex items-center justify-between shadow-sm pointer-events-none">
                  <span className="font-mono text-[#4C625B] truncate pr-2">
                    Line:{' '}
                    <b className="text-[#0F5C4D]">
                      {selectedParam.test_name} = {selectedParam.raw_value || selectedParam.numeric_value}{' '}
                      {selectedParam.unit || ''}
                    </b>
                  </span>
                  <span className="font-bold text-[#0F5C4D] shrink-0">Spatial Locked</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Pane: Extracted Fields & Verification Controls (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between text-xs text-[#4C625B] px-1 font-semibold">
            <span>Compare extracted fields against your report and verify uncertain values</span>
            <span className="font-mono tabular-nums">{report.parameters?.length || 0} Total Fields</span>
          </div>

          {report.parameters?.map((param) => {
            const isSelected = param.id === selectedParamId;
            const isEditing = editingParamId === param.id;
            const isVerified =
              param.verification_status === 'user_verified' ||
              param.verification_status === 'user_corrected' ||
              param.verification_status === 'auto_verified';
            const conf = param.ocr_confidence ?? param.confidence_score ?? 0.9;
            const hasLowConfidence = conf < 0.85 || param.verification_status === 'needs_review';

            return (
              <div
                key={param.id}
                onClick={() => setSelectedParamId(param.id)}
                className={`p-5 rounded-2xl border transition-all ${
                  isSelected
                    ? 'border-[#0F5C4D] shadow-sm bg-white ring-2 ring-[#0F5C4D]/12'
                    : 'bg-white border-[#D3E2DC] hover:border-[#0F5C4D]/50 shadow-2xs'
                }`}
              >
                <div className="flex items-start justify-between gap-4 mb-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-base font-bold text-[#11221E]">{param.test_name}</h4>
                      {param.section_panel && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#E8F3EE] border border-[#C6DBD3] text-[#0F5C4D] font-semibold">
                          {param.section_panel}
                        </span>
                      )}
                      {param.is_duplicate && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-800">
                          Duplicate Detected
                        </span>
                      )}
                      {isVerified && !hasLowConfidence ? (
                        <span className="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800">
                          <CheckCircle2 className="w-3 h-3" />
                          Verified
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800">
                          <AlertCircle className="w-3 h-3" />
                          Needs Verification
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#4C625B] font-mono mt-1">
                      Original Printed:{' '}
                      <strong className="text-[#11221E]">
                        "{param.raw_text || `${param.raw_value ?? param.numeric_value ?? ''} ${param.unit ?? ''} (Ref: ${param.reference_range_raw || 'Missing'})`}"
                      </strong>
                    </p>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="text-[10px] text-[#4C625B] block mb-0.5 font-medium">OCR Confidence</span>
                    <span
                      className={`text-xs font-mono font-bold tabular-nums ${
                        hasLowConfidence ? 'text-rose-600' : 'text-[#0F5C4D]'
                      }`}
                    >
                      {Math.round(conf * 100)}%
                    </span>
                  </div>
                </div>

                {isEditing ? (
                  <div className="mt-4 p-4 rounded-xl bg-[#F3F7F5] border border-[#C6DBD3] space-y-3">
                    <div className="text-xs font-bold text-[#0F5C4D] flex items-center gap-1.5">
                      <Edit3 className="w-3.5 h-3.5" />
                      Manual Field Correction (Recorded in Immutable Audit Log)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] text-[#4C625B] font-bold mb-1">Numeric Value</label>
                        <input
                          type="text"
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          className="w-full bg-white border border-[#C6DBD3] rounded-lg px-2.5 py-1.5 text-xs text-[#11221E] focus:outline-none focus:border-[#0F5C4D] font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#4C625B] font-bold mb-1">Unit</label>
                        <input
                          type="text"
                          value={editUnit}
                          onChange={(e) => setEditUnit(e.target.value)}
                          className="w-full bg-white border border-[#C6DBD3] rounded-lg px-2.5 py-1.5 text-xs text-[#11221E] focus:outline-none focus:border-[#0F5C4D] font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#4C625B] font-bold mb-1">Printed Ref Range</label>
                        <input
                          type="text"
                          value={editRange}
                          onChange={(e) => setEditRange(e.target.value)}
                          placeholder="e.g. 12.0 - 15.5"
                          className="w-full bg-white border border-[#C6DBD3] rounded-lg px-2.5 py-1.5 text-xs text-[#11221E] focus:outline-none focus:border-[#0F5C4D] font-mono"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#4C625B] font-bold mb-1">Reason for Revision</label>
                      <input
                        type="text"
                        value={editReason}
                        onChange={(e) => setEditReason(e.target.value)}
                        className="w-full bg-white border border-[#C6DBD3] rounded-lg px-2.5 py-1.5 text-xs text-[#11221E] focus:outline-none focus:border-[#0F5C4D]"
                      />
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setEditingParamId(null)}
                        className="px-3 py-1.5 rounded-lg text-xs text-[#4C625B] hover:text-[#11221E] font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingParamId === param.id}
                        onClick={() => void saveEdit(param.id)}
                        className="px-4 py-1.5 rounded-lg bg-[#0F5C4D] text-white font-bold text-xs hover:bg-[#0B463B] disabled:opacity-60 cursor-pointer"
                      >
                        {savingParamId === param.id ? 'Saving…' : 'Save & Reclassify'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-3 p-3 rounded-xl bg-[#F6FAF8] border border-[#DCE8E3] text-xs">
                    <div>
                      <span className="text-[#4C625B] text-[10px] block font-semibold">Result Value</span>
                      <span className="font-bold text-[#11221E] font-mono text-sm tabular-nums">
                        {param.numeric_value !== undefined && param.numeric_value !== null
                          ? param.numeric_value
                          : param.raw_value || '-'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#4C625B] text-[10px] block font-semibold">Unit</span>
                      <span className="font-semibold text-[#11221E] font-mono">{param.unit || 'Missing'}</span>
                    </div>
                    <div>
                      <span className="text-[#4C625B] text-[10px] block font-semibold">Printed Range</span>
                      <span className="font-semibold text-[#11221E] font-mono tabular-nums">
                        {param.reference_range_raw || 'Missing (Unclassified)'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#4C625B] text-[10px] block font-semibold">Deterministic Rule</span>
                      <span
                        className={`font-bold ${
                          param.classification_status === 'In Range'
                            ? 'text-[#0F5C4D]'
                            : param.classification_status === 'Below Range' ||
                              param.classification_status === 'Above Range'
                            ? 'text-amber-700'
                            : 'text-[#4C625B]'
                        }`}
                      >
                        {param.classification_status}
                      </span>
                    </div>
                  </div>
                )}

                {param.corrections && param.corrections.length > 0 && (
                  <div className="mt-2 text-[11px] text-[#4C625B] flex items-center gap-1.5 bg-[#F3F7F5] p-2 rounded-lg border border-[#D3E2DC]">
                    <History className="w-3.5 h-3.5 text-[#0F5C4D]" />
                    <span>
                      Revised {param.corrections.length} time(s): '{param.corrections[0].field_name}' changed from '
                      {param.corrections[0].old_value}' to '{param.corrections[0].new_value}'.
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E4EFEA]">
                  <button
                    type="button"
                    onClick={() => startEdit(param)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#F3F7F5] hover:bg-[#E4EFEA] text-[#11221E] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                    Correct Field
                  </button>
                  <button
                    type="button"
                    onClick={() => onVerifyParameter(param.id)}
                    className={`flex items-center gap-1 px-4 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      isVerified
                        ? 'bg-[#E8F3EE] text-[#0F5C4D] border border-[#C6DBD3]'
                        : 'bg-[#0F5C4D] hover:bg-[#0B463B] text-white shadow-2xs'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {isVerified ? 'Confirmed Verified' : 'Verify as Accurate'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
