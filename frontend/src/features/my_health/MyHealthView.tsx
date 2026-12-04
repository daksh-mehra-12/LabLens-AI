import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  FileText,
  Target,
  GitCompare,
  TrendingUp,
  Users,
  BellRing,
  ShieldAlert,
  X,
  Box,
  CheckCircle2,
  Cloud,
  Bell,
} from 'lucide-react';
import { HealthAlertRule, Report, User as UserType } from '../../types';
import { ApiClient } from '../../lib/api';
import {
  auth,
  subscribeFirebaseAuth,
  signInWithGoogle,
  listBaselineAlertAcks,
  acknowledgeBaselineAlertInCloud,
  formatFirebaseAuthError,
  getFirebaseErrorCode,
} from '../../lib/firebase';
import { syncFirebaseUserToBackend } from '../../lib/authSync';
import { MyReportsView } from '../dashboard/MyReportsView';
import { HealthGoalsView } from './HealthGoalsView';
import { ComparabilityView } from '../comparison/ComparabilityView';
import { HealthTimelineView } from './HealthTimelineView';
import { AlertThresholdsView } from './AlertThresholdsView';
import { HealthAnatomy3DView } from './HealthAnatomy3DView';
import { PrivacyView } from '../privacy/PrivacyView';
import { ConsolidatedPdfExportCard } from './ConsolidatedPdfExportCard';
import {
  detectMultiReportNormalRangeDeviations,
  evaluateAlertRule,
} from '../../utils/healthAlerts';
import { evaluateLongitudinalBaselineAlerts, BaselineAlertItem } from '../../utils/baselineAlerts';

export type MyHealthSubTab =
  | 'reports'
  | 'goals'
  | 'compare'
  | 'timeline'
  | 'alerts'
  | 'atlas3d'
  | 'family'
  | 'reminders';

interface MyHealthViewProps {
  reports: Report[];
  currentUser: UserType | null;
  selectedFamilyFilter?: string;
  onSelectReport: (report: Report, mode: 'verify' | 'results') => void;
  onDeleteReport: (reportId: string) => Promise<void>;
  onDownloadPdf: (reportId: string) => void;
  onNavigateTab: (tab: string) => void;
  onLogout: () => void;
  onFamilyUpdated?: () => Promise<void>;
  defaultSubTab?: MyHealthSubTab;
}

export const MyHealthView: React.FC<MyHealthViewProps> = ({
  reports,
  currentUser,
  selectedFamilyFilter,
  onSelectReport,
  onDeleteReport,
  onDownloadPdf,
  onNavigateTab,
  onLogout,
  onFamilyUpdated,
  defaultSubTab = 'reports',
}) => {
  const [activeSubTab, setActiveSubTab] = useState<MyHealthSubTab>(defaultSubTab);
  const [focusedAnalyte, setFocusedAnalyte] = useState<string | null>(null);
  const [alertSetupMarkerCode, setAlertSetupMarkerCode] = useState<string | null>(null);
  const [alertRules, setAlertRules] = useState<HealthAlertRule[]>([]);
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(false);
  const [baselineDismissedIds, setBaselineDismissedIds] = useState<Set<string>>(() => {
    try {
      const saved = window.localStorage.getItem('lablens_ack_baseline_alerts');
      return saved ? new Set(JSON.parse(saved) as string[]) : new Set();
    } catch {
      return new Set();
    }
  });
  const [fbUserEmail, setFbUserEmail] = useState<string | null>(() => auth.currentUser?.email || null);
  const [fbUid, setFbUid] = useState<string | null>(() => auth.currentUser?.uid || null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncLoading, setSyncLoading] = useState<boolean>(false);
  const [notifSent, setNotifSent] = useState<boolean>(false);

  useEffect(() => {
    setActiveSubTab(defaultSubTab);
  }, [defaultSubTab]);

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((user) => {
      setFbUid(user?.uid || null);
      setFbUserEmail(user?.email || null);
    });
    return () => unsub();
  }, []);

  // Hydrate cloud-acknowledged baseline alerts from Firestore when signed in with Google
  useEffect(() => {
    if (!fbUid) return;
    let cancelled = false;
    listBaselineAlertAcks(fbUid)
      .then((records) => {
        if (cancelled) return;
        const ackedIds = records
          .filter((r) => r.status === 'acknowledged')
          .map((r) => `${r.reportId}_${r.markerCode}`);
        if (ackedIds.length > 0) {
          setBaselineDismissedIds((prev) => new Set([...prev, ...ackedIds]));
        }
      })
      .catch(() => {
        // ignore if offline
      });
    return () => {
      cancelled = true;
    };
  }, [fbUid]);

  const loadAlertRules = useCallback(async () => {
    try {
      const rules = await ApiClient.listAlertRules(selectedFamilyFilter || undefined);
      setAlertRules(Array.isArray(rules) ? rules : []);
    } catch {
      setAlertRules([]);
    }
  }, [selectedFamilyFilter]);

  useEffect(() => {
    loadAlertRules();
  }, [loadAlertRules, reports.length]);

  const triggeredCustomAlerts = useMemo(
    () =>
      alertRules
        .map((r) => evaluateAlertRule(r, reports))
        .filter((ev) => ev.isTriggered),
    [alertRules, reports]
  );

  const autoMultiDeviations = useMemo(
    () => detectMultiReportNormalRangeDeviations(reports, alertRules, 2),
    [reports, alertRules]
  );

  // Longitudinal baseline-aware normal-range alerts on the newest report
  const baselineAlerts = useMemo<BaselineAlertItem[]>(
    () => evaluateLongitudinalBaselineAlerts(reports),
    [reports]
  );

  const activeBaselineAlerts = useMemo(
    () => baselineAlerts.filter((a) => !baselineDismissedIds.has(a.alertId)),
    [baselineAlerts, baselineDismissedIds]
  );

  const activeAlertCount =
    triggeredCustomAlerts.length + autoMultiDeviations.length + activeBaselineAlerts.length;

  useEffect(() => {
    if (activeAlertCount > 0) {
      setBannerDismissed(false);
    }
  }, [activeAlertCount]);

  const handleAcknowledgeBaselineAlert = async (alert: BaselineAlertItem) => {
    const next = new Set(baselineDismissedIds);
    next.add(alert.alertId);
    setBaselineDismissedIds(next);
    try {
      window.localStorage.setItem('lablens_ack_baseline_alerts', JSON.stringify(Array.from(next)));
    } catch {
      // ignore storage errors
    }

    if (fbUid) {
      try {
        await acknowledgeBaselineAlertInCloud(fbUid, {
          alertId: alert.alertId,
          reportId: alert.reportId,
          markerCode: alert.canonicalCode,
          markerName: alert.testName,
          latestValue: alert.latestValue,
          baselineValue: alert.baselineMedian ?? alert.latestValue,
          unit: alert.unit || '',
          direction: alert.direction,
        });
      } catch {
        // non-blocking cloud sync
      }
    }
  };

  const handleSendBrowserBaselineNotification = async () => {
    if (activeBaselineAlerts.length === 0) return;
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const perm =
        Notification.permission === 'granted'
          ? 'granted'
          : await Notification.requestPermission();
      if (perm === 'granted') {
        const top = activeBaselineAlerts[0];
        new Notification('LabLens Longitudinal Baseline Alert', {
          body: top.summaryMessage,
        });
        setNotifSent(true);
        setTimeout(() => setNotifSent(false), 4000);
      }
    } catch {
      // ignore sandbox frame notification restriction
    }
  };

  const handleInspectTrend = useCallback((canonicalCode: string) => {
    setFocusedAnalyte(canonicalCode);
    setActiveSubTab('timeline');
  }, []);

  const handleOpenAlertSetup = useCallback((canonicalCode: string) => {
    setAlertSetupMarkerCode(canonicalCode);
    setActiveSubTab('alerts');
  }, []);

  const subTabs: Array<{
    id: 'reports' | 'goals' | 'compare' | 'timeline' | 'alerts' | 'atlas3d' | 'family';
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'reports', label: `My Reports (${reports.length})`, icon: FileText },
    { id: 'timeline', label: 'Health Timeline', icon: TrendingUp },
    { id: 'compare', label: 'Compare Reports', icon: GitCompare },
    {
      id: 'alerts',
      label: activeAlertCount > 0 ? `Alerts (${activeAlertCount})` : 'Alert Thresholds',
      icon: BellRing,
    },
    { id: 'atlas3d', label: '3D Health Atlas', icon: Box },
    { id: 'goals', label: 'Health Goals', icon: Target },
    { id: 'family', label: 'Profile & Reminders', icon: Users },
  ];

  const normalizedTab = activeSubTab === 'reminders' ? 'family' : activeSubTab;
  const handleSyncWithGoogle = async () => {
    setSyncError(null);
    setSyncLoading(true);
    try {
      const fbUser = await signInWithGoogle();
      await syncFirebaseUserToBackend(fbUser);
    } catch (err: unknown) {
      const code = getFirebaseErrorCode(err);
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setSyncError(code ? formatFirebaseAuthError(err) : err instanceof Error ? err.message : 'Google cloud sync failed.');
      }
    } finally {
      setSyncLoading(false);
    }
  };

  const primaryBannerMarker =
    activeBaselineAlerts[0]?.canonicalCode ||
    triggeredCustomAlerts[0]?.rule.canonical_code ||
    autoMultiDeviations[0]?.canonical_code ||
    null;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Sub-navigation Segmented Bar + Cloud Sync Pill */}
      <div className="bg-white border border-[#D4E2DA] rounded-2xl p-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {subTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = normalizedTab === tab.id;
            const isAlertHighlight = tab.id === 'alerts' && activeAlertCount > 0 && !isActive;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`myhealth-subtab-${tab.id}`}
                onClick={() => setActiveSubTab(tab.id)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#0F5C4D] text-white'
                    : isAlertHighlight
                    ? 'text-rose-800 bg-rose-50/70 hover:bg-rose-100/80'
                    : 'text-[#4F635B] hover:text-[#152420] hover:bg-[#EFF5F2]'
                }`}
              >
                <Icon
                  className={`w-4 h-4 ${
                    isActive
                      ? 'text-teal-200'
                      : isAlertHighlight
                      ? 'text-rose-700'
                      : 'text-[#546A61]'
                  }`}
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="px-2">
          {fbUserEmail ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#EAF4F0] border border-[#C6DBD3] text-[11px] font-semibold text-[#0F5C4D]">
              <Cloud className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Cloud Sync Active</span>
            </span>
          ) : (
            <button
              type="button"
              disabled={syncLoading}
              onClick={() => void handleSyncWithGoogle()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F4F8F6] hover:bg-[#E5EEE6] border border-[#C6DBD3] text-[11px] font-semibold text-[#0F5C4D] cursor-pointer disabled:opacity-60"
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>{syncLoading ? 'Connecting…' : 'Sync with Google'}</span>
            </button>
          )}
        </div>
      </div>

      {syncError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-center justify-between gap-3"
        >
          <span>{syncError}</span>
          <button
            type="button"
            onClick={() => setSyncError(null)}
            aria-label="Dismiss sync error"
            className="p-1 rounded-lg hover:bg-rose-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Longitudinal Baseline-Aware Threshold Notification Banner */}
      {activeBaselineAlerts.length > 0 && !bannerDismissed && (
        <div
          role="alert"
          data-testid="longitudinal-baseline-alert-banner"
          className="bg-[#FFF9F6] border border-rose-300 rounded-2xl p-4 sm:p-5 space-y-3 shadow-2xs"
        >
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xs sm:text-sm font-extrabold text-[#11221E]">
                    Longitudinal Baseline Alert · {activeBaselineAlerts.length} Parameter
                    {activeBaselineAlerts.length === 1 ? '' : 's'} Outside Normal Range
                  </h3>
                  <span className="px-2 py-0.5 rounded-md bg-rose-700 text-white text-[10px] font-mono font-bold">
                    Latest Report: {activeBaselineAlerts[0].reportDate}
                  </span>
                </div>
                <p className="text-xs text-[#4C625B] mt-1 leading-relaxed">
                  {activeBaselineAlerts[0].summaryMessage}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleSendBrowserBaselineNotification}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-rose-800 text-xs font-bold cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>{notifSent ? 'Alert Sent' : 'Notify Me'}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveSubTab('compare')}
                className="px-3 py-1.5 rounded-lg bg-[#0F5C4D] hover:bg-[#0B463B] text-white text-xs font-bold cursor-pointer"
              >
                Compare Split-Screen
              </button>
              {primaryBannerMarker && (
                <button
                  type="button"
                  onClick={() => handleInspectTrend(primaryBannerMarker)}
                  className="px-3 py-1.5 rounded-lg bg-white border border-[#C6DBD3] hover:bg-[#EAF4F0] text-[#0F5C4D] text-xs font-bold cursor-pointer"
                >
                  Inspect Timeline
                </button>
              )}
              <button
                type="button"
                onClick={() => setBannerDismissed(true)}
                aria-label="Dismiss baseline alert banner"
                className="p-1.5 rounded-lg text-[#52635B] hover:text-[#11221E] hover:bg-rose-100/60 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-rose-200/70">
            {activeBaselineAlerts.slice(0, 3).map((item) => (
              <div
                key={item.alertId}
                className="p-3 rounded-xl bg-white border border-rose-200/80 flex items-start justify-between gap-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-[#11221E] truncate">{item.testName}</span>
                    <span
                      className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded uppercase ${
                        item.severity === 'new_deviation'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {item.severity === 'new_deviation' ? 'New Shift' : 'Persistent'}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-rose-700 font-bold">
                    Now: {item.latestValue} {item.unit}
                    {item.baselineMedian !== null && (
                      <span className="text-[#4C625B] font-normal">
                        {' '}
                        · Baseline: {item.baselineMedian} {item.unit}
                        {item.baselinePctShift !== null
                          ? ` (${item.baselinePctShift >= 0 ? '+' : ''}${item.baselinePctShift}%)`
                          : ''}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleAcknowledgeBaselineAlert(item)}
                  title="Acknowledge alert"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#F4F8F6] hover:bg-emerald-50 text-[#0F5C4D] text-[10px] font-bold shrink-0 cursor-pointer"
                >
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Ack</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab Contents */}
      {normalizedTab === 'reports' && (
        <div className="space-y-6">
          <ConsolidatedPdfExportCard
            reports={reports}
            alertRules={alertRules}
            patientName={currentUser?.full_name}
            selectedFamilyFilter={selectedFamilyFilter}
          />
          <MyReportsView
            reports={reports}
            onSelectReport={onSelectReport}
            onDeleteReport={onDeleteReport}
            onDownloadPdf={onDownloadPdf}
            onNavigateTab={onNavigateTab}
          />
        </div>
      )}

      {normalizedTab === 'goals' && (
        <HealthGoalsView
          reports={reports}
          familyMemberId={selectedFamilyFilter}
          onInspectTrend={handleInspectTrend}
          onNavigateTab={onNavigateTab}
        />
      )}

      {normalizedTab === 'compare' && (
        <ComparabilityView
          reports={reports}
          onInspectTrend={handleInspectTrend}
          onNavigateTab={onNavigateTab}
        />
      )}

      {normalizedTab === 'timeline' && (
        <HealthTimelineView
          reports={reports}
          familyMemberId={selectedFamilyFilter}
          patientName={currentUser?.full_name}
          initialAnalyte={focusedAnalyte}
          alertRules={alertRules}
          onOpenAlertSetup={handleOpenAlertSetup}
          onSelectReport={onSelectReport}
          onNavigateTab={onNavigateTab}
        />
      )}

      {normalizedTab === 'atlas3d' && (
        <HealthAnatomy3DView
          reports={reports}
          onInspectTrend={handleInspectTrend}
          onNavigateTab={onNavigateTab}
        />
      )}

      {normalizedTab === 'alerts' && (
        <AlertThresholdsView
          reports={reports}
          alertRules={alertRules}
          familyMemberId={selectedFamilyFilter}
          initialMarkerCode={alertSetupMarkerCode}
          onRulesChanged={loadAlertRules}
          onInspectTrend={handleInspectTrend}
        />
      )}

      {normalizedTab === 'family' && (
        <PrivacyView
          currentUser={currentUser}
          initialSubTab={activeSubTab === 'reminders' ? 'reminders' : 'history'}
          onLogout={onLogout}
          onFamilyUpdated={onFamilyUpdated}
        />
      )}
    </div>
  );
};
