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
  { color: '#0D9488', label: 'Teal highlight', ringClass: 'bg-zinc-200' },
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

  const selectedParam = report.parameters?.find((p) => p.id === selectedParamId);

  const startEdit = (param: ReportParameter) => {
    setEditingParamId(param.id);
    setEditValue(param.numeric_value !== undefined && param.numeric_value !== null ? String(param.numeric_value) : param.raw_value || '');
    setEditUnit(param.unit || '');
    setEditRange(param.reference_range_raw || '');
  };

  const saveEdit = async (paramId: string) => {
    await onUpdateParameter(paramId, {
      numeric_value: parseFloat(editValue) || null,
      unit: editUnit,
      reference_range_raw: editRange,
      reason: editReason,
    });
    setEditingParamId(null);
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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-5 border-b border-white/[0.09] gap-4">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to uploads"
            className="p-2.5 rounded-xl bg-[#141417]/90 hover:bg-white/[0.08] text-white border border-white/[0.10] transition-colors shadow-2xs cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-2xl font-extrabold text-white tracking-tight">
                OCR Verification Workspace
              </h2>
              <span className="text-[11px] px-2.5 py-0.5 rounded-lg bg-white/[0.05] text-zinc-300 border border-white/[0.10] font-bold">
                Side-by-Side Audit
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-1">
              File: <span className="text-white font-mono font-semibold">{report.file_name}</span> · Highlight regions on the scan and confirm values before viewing results.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onProceedToResults}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#232329] hover:bg-[#2C2C33] text-white font-bold text-xs shadow-sm transition-colors cursor-pointer"
        >
          <span>View Verified Results</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Main Side-by-Side Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Pane: Original Report Viewer with Interactive Canvas Highlight Overlay (5 cols) */}
        <div className="lg:col-span-5">
          <div className="bg-[#141417]/90 p-4 sm:p-5 rounded-2xl border border-white/[0.09] shadow-sm sticky top-20 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-white flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-zinc-300" />
                Report Viewer
              </span>
              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded-lg bg-white/[0.03] border border-white/[0.09] p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewerMode('document')}
                    disabled={!filePreviewUrl && !filePreviewLoading}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-40 ${
                      viewerMode === 'document'
                        ? 'bg-[#141417]/90 text-zinc-300 shadow-2xs'
                        : 'text-zinc-400 hover:text-white'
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
                        ? 'bg-[#141417]/90 text-zinc-300 shadow-2xs'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <TableProperties className="w-3 h-3" />
                    <span>OCR Sheet</span>
                  </button>
                </div>
                <span className="text-[10px] text-zinc-400 font-mono tabular-nums">
                  {annotations.length > 0 ? `${annotations.length} mark${annotations.length !== 1 ? 's' : ''}` : ''}
                </span>
              </div>
            </div>

            {/* Canvas Highlight Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl bg-white/[0.03] border border-white/[0.09]">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setHighlightMode(false)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    !highlightMode
                      ? 'bg-[#232329] text-white shadow-2xs'
                      : 'text-zinc-400 hover:bg-white/[0.10]'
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
                      ? 'bg-[#232329] text-white shadow-2xs'
                      : 'text-zinc-400 hover:bg-white/[0.10]'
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
                      ? 'bg-[#232329] text-white shadow-2xs'
                      : 'text-zinc-400 hover:bg-white/[0.10]'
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
                        ? 'ring-2 ring-offset-1 ring-white scale-110'
                        : 'opacity-75 hover:opacity-100'
                    }`}
                  />
                ))}
                <div className="w-px h-4 bg-white/[0.12] mx-0.5" />
                <button
                  type="button"
                  onClick={handleUndoHighlight}
                  disabled={annotations.length === 0}
                  aria-label="Undo last highlight"
                  title="Undo last highlight"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.10] disabled:opacity-35 transition-colors cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleClearHighlights}
                  disabled={annotations.length === 0}
                  aria-label="Clear all highlights"
                  title="Clear all highlights"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/20 disabled:opacity-35 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {highlightMode && (
              <div className="px-3 py-1.5 rounded-lg bg-amber-500/12 border border-amber-400/25 text-[11px] text-amber-200 font-medium">
                Highlight mode active ({highlightTool === 'pen' ? 'drag to mark text' : 'drag to draw box'}). Switch to <strong>Select</strong> to click rows.
              </div>
            )}

            {/* Scanned Document View Container with Canvas Overlay */}
            <div className="relative w-full h-[520px] bg-white/[0.03] border border-white/[0.10] rounded-xl overflow-hidden shadow-inner">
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
                  <div className="relative z-10 w-full h-full overflow-auto bg-white/[0.03] flex items-start justify-center p-3 pb-14">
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
                    className="relative z-10 w-full h-full border-0 bg-[#141417]/90"
                  />
                )
              ) : (
                <div className="relative z-10 w-full h-full overflow-y-auto p-5 pb-16 font-mono text-[11px] select-none text-white">
                  <div className="border-b border-white/[0.10] pb-2 mb-4 flex justify-between items-center text-zinc-400">
                    <span className="font-bold text-zinc-300">{report.lab_name || 'DIAGNOSTIC PATHOLOGY LAB'}</span>
                    <span className="tabular-nums">DATE: {report.report_date || 'Recent'}</span>
                  </div>

                  <div className="grid grid-cols-12 font-bold text-zinc-400 border-b border-white/[0.08] pb-1.5 mb-2 text-[10px]">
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
                              ? 'bg-white/[0.04] border-2 border-white/[0.18] text-white font-bold shadow-2xs'
                              : 'hover:bg-white/[0.10] border border-transparent'
                          }`}
                        >
                          <div className="col-span-5 truncate font-semibold text-white">{p.test_name}</div>
                          <div className="col-span-2 text-right font-bold text-zinc-300 tabular-nums">
                            {p.numeric_value !== undefined && p.numeric_value !== null ? p.numeric_value : p.raw_value}
                          </div>
                          <div className="col-span-2 text-center text-zinc-400">{p.unit || '-'}</div>
                          <div className="col-span-3 text-right text-zinc-400 truncate tabular-nums">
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
                <div className="absolute bottom-3 left-3 right-3 z-30 p-2.5 rounded-lg bg-[#141417]/95 backdrop-blur-xs border border-white/[0.14] text-[10px] text-white flex items-center justify-between shadow-sm pointer-events-none">
                  <span className="font-mono text-zinc-400 truncate pr-2">
                    Line:{' '}
                    <b className="text-zinc-300">
                      {selectedParam.test_name} = {selectedParam.raw_value || selectedParam.numeric_value}{' '}
                      {selectedParam.unit || ''}
                    </b>
                  </span>
                  <span className="font-bold text-zinc-300 shrink-0">Spatial Locked</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Pane: Extracted Fields & Verification Controls (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between text-xs text-zinc-400 px-1 font-semibold">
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
                    ? 'border-white/[0.18] shadow-sm bg-[#141417]/90 ring-2 ring-white/15'
                    : 'bg-[#141417]/90 border-white/[0.09] hover:border-white/[0.22]/50 shadow-2xs'
                }`}
              >
                <div className="flex items-start justify-between gap-4 mb-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-base font-bold text-white">{param.test_name}</h4>
                      {param.section_panel && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/[0.05] border border-white/[0.10] text-zinc-300 font-semibold">
                          {param.section_panel}
                        </span>
                      )}
                      {param.is_duplicate && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-500/12 border border-rose-400/25 text-rose-300">
                          Duplicate Detected
                        </span>
                      )}
                      {isVerified && !hasLowConfidence ? (
                        <span className="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-400/25 text-emerald-300">
                          <CheckCircle2 className="w-3 h-3" />
                          Verified
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-500/12 border border-amber-400/25 text-amber-300">
                          <AlertCircle className="w-3 h-3" />
                          Needs Verification
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-400 font-mono mt-1">
                      Original Printed:{' '}
                      <strong className="text-white">
                        "{param.raw_text || `${param.raw_value ?? param.numeric_value ?? ''} ${param.unit ?? ''} (Ref: ${param.reference_range_raw || 'Missing'})`}"
                      </strong>
                    </p>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="text-[10px] text-zinc-400 block mb-0.5 font-medium">OCR Confidence</span>
                    <span
                      className={`text-xs font-mono font-bold tabular-nums ${
                        hasLowConfidence ? 'text-rose-400' : 'text-zinc-300'
                      }`}
                    >
                      {Math.round(conf * 100)}%
                    </span>
                  </div>
                </div>

                {isEditing ? (
                  <div className="mt-4 p-4 rounded-xl bg-white/[0.03] border border-white/[0.10] space-y-3">
                    <div className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                      <Edit3 className="w-3.5 h-3.5" />
                      Manual Field Correction (Recorded in Immutable Audit Log)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] text-zinc-400 font-bold mb-1">Numeric Value</label>
                        <input
                          type="text"
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          className="w-full bg-[#141417]/90 border border-white/[0.10] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-zinc-400 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-zinc-400 font-bold mb-1">Unit</label>
                        <input
                          type="text"
                          value={editUnit}
                          onChange={(e) => setEditUnit(e.target.value)}
                          className="w-full bg-[#141417]/90 border border-white/[0.10] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-zinc-400 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-zinc-400 font-bold mb-1">Printed Ref Range</label>
                        <input
                          type="text"
                          value={editRange}
                          onChange={(e) => setEditRange(e.target.value)}
                          placeholder="e.g. 12.0 - 15.5"
                          className="w-full bg-[#141417]/90 border border-white/[0.10] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-zinc-400 font-mono"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 font-bold mb-1">Reason for Revision</label>
                      <input
                        type="text"
                        value={editReason}
                        onChange={(e) => setEditReason(e.target.value)}
                        className="w-full bg-[#141417]/90 border border-white/[0.10] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-zinc-400"
                      />
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setEditingParamId(null)}
                        className="px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => saveEdit(param.id)}
                        className="px-4 py-1.5 rounded-lg bg-[#232329] text-white font-bold text-xs hover:bg-[#2C2C33] cursor-pointer"
                      >
                        Save & Reclassify
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-3 p-3 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs">
                    <div>
                      <span className="text-zinc-400 text-[10px] block font-semibold">Result Value</span>
                      <span className="font-bold text-white font-mono text-sm tabular-nums">
                        {param.numeric_value !== undefined && param.numeric_value !== null
                          ? param.numeric_value
                          : param.raw_value || '-'}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-400 text-[10px] block font-semibold">Unit</span>
                      <span className="font-semibold text-white font-mono">{param.unit || 'Missing'}</span>
                    </div>
                    <div>
                      <span className="text-zinc-400 text-[10px] block font-semibold">Printed Range</span>
                      <span className="font-semibold text-white font-mono tabular-nums">
                        {param.reference_range_raw || 'Missing (Unclassified)'}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-400 text-[10px] block font-semibold">Deterministic Rule</span>
                      <span
                        className={`font-bold ${
                          param.classification_status === 'In Range'
                            ? 'text-zinc-300'
                            : param.classification_status === 'Below Range' ||
                              param.classification_status === 'Above Range'
                            ? 'text-amber-300'
                            : 'text-zinc-400'
                        }`}
                      >
                        {param.classification_status}
                      </span>
                    </div>
                  </div>
                )}

                {param.corrections && param.corrections.length > 0 && (
                  <div className="mt-2 text-[11px] text-zinc-400 flex items-center gap-1.5 bg-white/[0.03] p-2 rounded-lg border border-white/[0.09]">
                    <History className="w-3.5 h-3.5 text-zinc-300" />
                    <span>
                      Revised {param.corrections.length} time(s): '{param.corrections[0].field_name}' changed from '
                      {param.corrections[0].old_value}' to '{param.corrections[0].new_value}'.
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.10]">
                  <button
                    type="button"
                    onClick={() => startEdit(param)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.05] text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                    Correct Field
                  </button>
                  <button
                    type="button"
                    onClick={() => onVerifyParameter(param.id)}
                    className={`flex items-center gap-1 px-4 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      isVerified
                        ? 'bg-white/[0.05] text-zinc-300 border border-white/[0.10]'
                        : 'bg-[#232329] hover:bg-[#2C2C33] text-white shadow-2xs'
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
