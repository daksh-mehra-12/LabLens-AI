import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  X,
  Stethoscope,
  Check,
} from 'lucide-react';
import { CriticalReportAlert } from '../utils/criticalMarkerMonitor';

interface CriticalMarkerToastProps {
  alerts: CriticalReportAlert[];
  onReviewReport: (alert: CriticalReportAlert) => void;
  onDismissAlert: (alertKey: string) => void;
  onDismissAll: () => void;
}

export const CriticalMarkerToast: React.FC<CriticalMarkerToastProps> = ({
  alerts,
  onReviewReport,
  onDismissAlert,
  onDismissAll,
}) => {
  if (alerts.length === 0) return null;

  // Show up to 2 stacked clinical toasts at once so the viewport stays uncluttered
  const visibleAlerts = alerts.slice(0, 2);
  const overflowCount = Math.max(0, alerts.length - visibleAlerts.length);

  return (
    <div
      role="region"
      aria-label="Critical biomarker notifications"
      aria-live="assertive"
      data-testid="critical-marker-toast-stack"
      className="fixed bottom-20 right-5 z-50 w-[92vw] max-w-[404px] space-y-2.5 print:hidden no-print"
    >
      {alerts.length > 1 && (
        <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#141417]/95 border border-white/[0.10] text-[11px] text-zinc-400 shadow-lg">
          <span className="font-medium text-zinc-300">
            {alerts.length} reports with out-of-range critical markers
          </span>
          <button
            type="button"
            onClick={onDismissAll}
            className="text-zinc-400 hover:text-white font-medium transition-colors cursor-pointer"
          >
            Acknowledge all
          </button>
        </div>
      )}

      {visibleAlerts.map((alert) => {
        const isCritical = alert.severity === 'critical';
        const topFindings = alert.findings.slice(0, 3);
        const remainingCount = Math.max(0, alert.findings.length - topFindings.length);

        return (
          <div
            key={alert.alertKey}
            role="alert"
            data-testid="critical-marker-toast"
            className={`relative rounded-2xl bg-[#141417]/[0.97] backdrop-blur-xl border shadow-[0_24px_64px_rgba(0,0,0,0.78)] overflow-hidden animate-slide-in ${
              isCritical ? 'border-rose-500/35' : 'border-amber-500/35'
            }`}
          >
            {/* Subtle top clinical severity hairline */}
            <div
              className={`h-[2px] w-full ${
                isCritical
                  ? 'bg-gradient-to-r from-rose-500/80 via-rose-400/50 to-transparent'
                  : 'bg-gradient-to-r from-amber-400/80 via-amber-300/45 to-transparent'
              }`}
            />

            <div className="p-4 space-y-3">
              {/* Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${
                      isCritical
                        ? 'bg-rose-500/12 border-rose-400/30 text-rose-400'
                        : 'bg-amber-500/12 border-amber-400/30 text-amber-400'
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-xs font-semibold ${
                          isCritical ? 'text-rose-300' : 'text-amber-300'
                        }`}
                      >
                        {isCritical
                          ? 'Critical Out-of-Range Marker Alert'
                          : 'Out-of-Range Clinical Marker Detected'}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                      {alert.reportName} · {alert.reportDate}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onDismissAlert(alert.alertKey)}
                  aria-label={`Dismiss alert for ${alert.reportName}`}
                  className="p-1 rounded-lg text-zinc-500 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Flagged Biomarker Readings */}
              <div className="rounded-xl bg-[#0F0F11] border border-white/[0.07] divide-y divide-white/[0.06]">
                {topFindings.map((finding) => {
                  const isHigh = finding.direction === 'Above Range';
                  return (
                    <div
                      key={finding.parameterId}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-100 truncate">
                          {finding.testName}
                        </div>
                        <div className="text-[10.5px] text-zinc-500 truncate">
                          {finding.category} · Ref: {finding.referenceRange}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`inline-flex items-center gap-1 font-mono font-semibold tabular-nums ${
                            finding.severity === 'critical'
                              ? 'text-rose-300'
                              : isHigh
                              ? 'text-rose-300'
                              : 'text-amber-300'
                          }`}
                        >
                          {isHigh ? (
                            <ArrowUp className="w-3 h-3 shrink-0" />
                          ) : (
                            <ArrowDown className="w-3 h-3 shrink-0" />
                          )}
                          <span>
                            {finding.valueDisplay}
                            {finding.unit ? ` ${finding.unit}` : ''}
                          </span>
                        </div>
                        <div className="text-[10px] text-zinc-500">{finding.direction}</div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {remainingCount > 0 && (
                <div className="text-[11px] text-zinc-400 px-0.5">
                  +{remainingCount} additional critical marker{remainingCount === 1 ? '' : 's'} out of range in this report
                </div>
              )}

              {/* Actions */}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => onReviewReport(alert)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <span>Review Report</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDismissAlert(alert.alertKey)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.10] border border-white/[0.10] text-zinc-300 hover:text-white text-xs font-medium transition-colors cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Dismiss</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 text-[10.5px] text-zinc-500 pt-1 border-t border-white/[0.06]">
                <Stethoscope className="w-3.5 h-3.5 text-emerald-400/80 shrink-0" />
                <span>Discuss out-of-range critical findings promptly with a qualified clinician.</span>
              </div>
            </div>
          </div>
        );
      })}

      {overflowCount > 0 && (
        <div className="text-right text-[11px] text-zinc-500 pr-1">
          +{overflowCount} more alert{overflowCount === 1 ? '' : 's'} queued
        </div>
      )}
    </div>
  );
};
