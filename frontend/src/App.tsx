import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { SidebarNavigation } from './components/SidebarNavigation';
import { LoginPage } from './features/auth/LoginPage';
import { PatientDashboard } from './features/dashboard/PatientDashboard';
import { UploadReportView } from './features/dashboard/UploadReportView';
import { VerificationWorkspace } from './features/verification/VerificationWorkspace';
import { ResultsView } from './features/results/ResultsView';
import { ChatView } from './features/chat/ChatView';
import { HelpView } from './features/help/HelpView';
import { PrivacyView } from './features/privacy/PrivacyView';
import { MyHealthView } from './features/my_health/MyHealthView';
import { DoctorAndCareView } from './features/doctor_care/DoctorAndCareView';
import { TrustTraceModal } from './features/trusttrace/TrustTraceModal';
import { QualityRadarModal } from './features/quality_radar/QualityRadarModal';
import { VisitReadyModal } from './features/visitready/VisitReadyModal';
import { ChatAssistant } from './components/ChatAssistant';
import { CriticalMarkerToast } from './components/CriticalMarkerToast';
import {
  CriticalReportAlert,
  detectUnacknowledgedCriticalAlerts,
  loadAcknowledgedAlertKeys,
  saveAcknowledgedAlertKeys,
  loadBackgroundMonitorEnabled,
  saveBackgroundMonitorEnabled,
} from './utils/criticalMarkerMonitor';
import { ApiClient } from './lib/api';
import {
  auth,
  subscribeFirebaseAuth,
  signOutFirebase,
  listCloudReports,
  saveCloudReportInCloud,
  deleteCloudReportInCloud,
  updateUserPreferredLanguageInCloud,
} from './lib/firebase';
import {
  isManuallyLocked,
  setManualLock,
  syncFirebaseUserToBackend,
  saveLastEmail,
} from './lib/authSync';
import { User, Report, ReportParameter, TrustTraceData, FamilyMember } from './types';
import { Globe, UploadCloud, Users, AlertCircle, CheckCircle2, X, Lock } from 'lucide-react';

export const App: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [fbUid, setFbUid] = useState<string | null>(() => auth.currentUser?.uid || null);
  const [isLocked, setIsLocked] = useState<boolean>(() => isManuallyLocked());
  const [currentTab, setCurrentTab] = useState<string>('dashboard');
  const [reports, setReports] = useState<Report[]>([]);
  const [activeReport, setActiveReport] = useState<Report | null>(null);
  const [currentLang, setCurrentLang] = useState<string>('en');
  const [familyMembers, setFamilyMembers] = useState<FamilyMember[]>([]);
  const [selectedFamilyFilter, setSelectedFamilyFilter] = useState<string>('');

  // Modals & Banner state
  const [trustTraceData, setTrustTraceData] = useState<TrustTraceData | null>(null);
  const [isQualityRadarOpen, setIsQualityRadarOpen] = useState(false);
  const [isVisitReadyOpen, setIsVisitReadyOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; message: string } | null>(null);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  // Persistent background critical biomarker monitor state
  const [monitorEnabled, setMonitorEnabled] = useState<boolean>(true);
  const [acknowledgedAlertKeys, setAcknowledgedAlertKeys] = useState<Set<string>>(() => new Set());
  const [lastMonitorCheckAt, setLastMonitorCheckAt] = useState<string | null>(null);
  const lastBgCheckMsRef = useRef<number>(0);

  const monitorUserKey = currentUser?.id || currentUser?.email || '';

  useEffect(() => {
    const onQuota = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const showBanner = useCallback((type: 'error' | 'success', message: string) => {
    setBanner({ type, message });
    setTimeout(() => {
      setBanner((prev) => (prev?.message === message ? null : prev));
    }, 6000);
  }, []);

  // Check persistent JWT token and Firebase cloud auth session on mount
  useEffect(() => {
    let active = true;
    let firebaseUnsub: (() => void) | null = null;

    const initAuth = async () => {
      try {
        if (ApiClient.getToken()) {
          const user = await ApiClient.getMe();
          if (!active) return;
          setCurrentUser(user);
          saveLastEmail(user.email);
          setIsLocked(isManuallyLocked());
          setAuthChecked(true);
          return;
        }
      } catch {
        ApiClient.clearToken();
      }

      // If no active backend JWT (or after a cold restart), auto-restore from Firebase Auth if signed in
      firebaseUnsub = subscribeFirebaseAuth((fbUser) => {
        if (!active) return;
        if (fbUser) {
          syncFirebaseUserToBackend(fbUser)
            .then((syncedUser) => {
              if (!active) return;
              setCurrentUser(syncedUser);
              setIsLocked(isManuallyLocked());
            })
            .catch(() => {
              if (!active) return;
              setIsLocked(true);
            })
            .finally(() => {
              if (active) setAuthChecked(true);
            });
        } else {
          setAuthChecked(true);
        }
      });
    };

    void initAuth();

    return () => {
      active = false;
      if (firebaseUnsub) firebaseUnsub();
    };
  }, []);

  const handleLogout = useCallback(() => {
    ApiClient.clearToken();
    setManualLock(false);
    void signOutFirebase().catch(() => {});
    setCurrentUser(null);
    setReports([]);
    setActiveReport(null);
    setIsLocked(true);
    setCurrentTab('dashboard');
  }, []);

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((fbUser) => {
      setFbUid(fbUser?.uid || null);
    });
    return () => unsub();
  }, []);

  // Fetch reports (merging backend SQLite + Firebase Firestore cloud archive)
  const loadReports = useCallback(async (famFilter = selectedFamilyFilter) => {
    let backendReports: Report[] = [];
    try {
      backendReports = await ApiClient.listReports(famFilter || undefined);
    } catch {
      backendReports = [];
    }

    let merged = backendReports;
    const activeFbUid = fbUid || auth.currentUser?.uid || null;
    if (activeFbUid && !famFilter) {
      try {
        const cloudReports = await listCloudReports(activeFbUid);
        if (cloudReports.length > 0) {
          const seen = new Set(backendReports.map((r) => r.id));
          const cloudOnly = cloudReports.filter((cr) => !seen.has(cr.id));
          merged = [...backendReports, ...cloudOnly];
        }
      } catch {
        // non-blocking cloud archive hydration
      }
    }

    setReports(merged);
    setLastMonitorCheckAt(new Date().toISOString());
    setActiveReport((prev) => {
      if (merged.length > 0 && (!prev || !merged.some((r) => r.id === prev.id))) {
        return merged[0];
      }
      return prev;
    });
  }, [selectedFamilyFilter, fbUid]);

  const loadFamilyMembers = useCallback(async () => {
    try {
      const fam = await ApiClient.listFamilyMembers();
      setFamilyMembers(fam);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (currentUser) {
      loadReports(selectedFamilyFilter);
      loadFamilyMembers();
    }
  }, [currentUser, selectedFamilyFilter, loadReports, loadFamilyMembers]);

  // Hydrate persistent critical marker monitor preferences & seen alerts for the signed-in user
  useEffect(() => {
    if (!monitorUserKey) {
      setAcknowledgedAlertKeys(new Set());
      return;
    }
    setMonitorEnabled(loadBackgroundMonitorEnabled(monitorUserKey));
    setAcknowledgedAlertKeys(loadAcknowledgedAlertKeys(monitorUserKey));
  }, [monitorUserKey]);

  // Cross-tab sync for persistent alert acknowledgements and monitor toggle
  useEffect(() => {
    if (!monitorUserKey) return;
    const handleStorageSync = (e: StorageEvent) => {
      if (!e.key) return;
      if (e.key.includes('lablens_critical_alerts_seen_v1:')) {
        setAcknowledgedAlertKeys(loadAcknowledgedAlertKeys(monitorUserKey));
      } else if (e.key.includes('lablens_critical_monitor_enabled_v1:')) {
        setMonitorEnabled(loadBackgroundMonitorEnabled(monitorUserKey));
      }
    };
    window.addEventListener('storage', handleStorageSync);
    return () => window.removeEventListener('storage', handleStorageSync);
  }, [monitorUserKey]);

  // Persistent background check loop: polls every 30s while visible + re-checks on tab focus/visibility restore
  useEffect(() => {
    if (!currentUser || isLocked || !monitorEnabled) return;

    const triggerBackgroundCheck = (force = false) => {
      if (document.hidden && !force) return;
      const now = Date.now();
      if (!force && now - lastBgCheckMsRef.current < 8000) return;
      lastBgCheckMsRef.current = now;
      void loadReports(selectedFamilyFilter);
    };

    const intervalId = window.setInterval(() => {
      triggerBackgroundCheck(false);
    }, 30000);

    const onFocus = () => triggerBackgroundCheck(false);
    const onVisibility = () => {
      if (!document.hidden) triggerBackgroundCheck(false);
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [currentUser, isLocked, monitorEnabled, selectedFamilyFilter, loadReports]);

  // Deterministically evaluate all loaded reports for unacknowledged out-of-range critical markers
  const criticalAlerts = useMemo<CriticalReportAlert[]>(() => {
    if (!currentUser || isLocked || !monitorEnabled) return [];
    return detectUnacknowledgedCriticalAlerts(reports, acknowledgedAlertKeys);
  }, [currentUser, isLocked, monitorEnabled, reports, acknowledgedAlertKeys]);

  const handleDismissCriticalAlert = useCallback(
    (alertKey: string) => {
      setAcknowledgedAlertKeys((prev) => {
        const next = new Set(prev);
        next.add(alertKey);
        if (monitorUserKey) {
          saveAcknowledgedAlertKeys(monitorUserKey, next);
        }
        return next;
      });
    },
    [monitorUserKey]
  );

  const handleDismissAllCriticalAlerts = useCallback(() => {
    setAcknowledgedAlertKeys((prev) => {
      const next = new Set(prev);
      criticalAlerts.forEach((a) => next.add(a.alertKey));
      if (monitorUserKey) {
        saveAcknowledgedAlertKeys(monitorUserKey, next);
      }
      return next;
    });
  }, [criticalAlerts, monitorUserKey]);

  const handleReviewCriticalAlert = useCallback(
    (alert: CriticalReportAlert) => {
      const matched = reports.find((r) => r.id === alert.reportId);
      if (matched) {
        setActiveReport(matched);
        const needsVerify = matched.parameters?.some(
          (p) =>
            p.classification_status === 'Needs Verification' ||
            p.verification_status === 'needs_review'
        );
        setCurrentTab(needsVerify ? 'verification' : 'results');
      }
      handleDismissCriticalAlert(alert.alertKey);
    },
    [reports, handleDismissCriticalAlert]
  );

  const handleToggleBackgroundMonitor = useCallback(() => {
    setMonitorEnabled((prev) => {
      const next = !prev;
      if (monitorUserKey) {
        saveBackgroundMonitorEnabled(monitorUserKey, next);
      }
      return next;
    });
  }, [monitorUserKey]);

  const handleRunManualMonitorCheck = useCallback(() => {
    lastBgCheckMsRef.current = Date.now();
    void loadReports(selectedFamilyFilter);
  }, [loadReports, selectedFamilyFilter]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [currentTab]);

  // Upload handler
  const handleUploadFile = async (
    file: File,
    privacyMode: string,
    labName?: string,
    reportDate?: string,
    familyMemberId?: string
  ) => {
    setLoading(true);
    setBanner(null);
    try {
      if (!file) {
        throw new Error('Please select a valid PDF, JPG, or PNG medical laboratory report.');
      }

      const ext = file.name.includes('.') ? `.${file.name.split('.').pop()?.toLowerCase()}` : '';
      if (!['.pdf', '.jpg', '.jpeg', '.png'].includes(ext)) {
        throw new Error(`Unsupported file format "${ext || 'unknown'}". Allowed formats: PDF, JPG, JPEG, PNG.`);
      }

      if (file.size === 0) {
        throw new Error('Blank or empty file uploaded. Please upload a valid medical laboratory report.');
      }

      if (file.size > 15 * 1024 * 1024) {
        throw new Error('File exceeds the maximum upload size limit of 15 MB.');
      }

      const formData = new FormData();
      formData.append('file', file);
      formData.append('privacy_mode', privacyMode || 'private_history');
      if (labName && labName.trim()) formData.append('lab_name', labName.trim());
      if (reportDate && reportDate.trim()) formData.append('report_date', reportDate.trim());
      if (familyMemberId && familyMemberId !== 'self') {
        formData.append('family_member_id', familyMemberId);
      }

      const created = await ApiClient.uploadReport(formData);
      setActiveReport(created);
      const activeFbUid = fbUid || auth.currentUser?.uid || null;
      if (activeFbUid) {
        void saveCloudReportInCloud(activeFbUid, created).catch(() => {});
      }
      await loadReports(selectedFamilyFilter);
      showBanner('success', `Successfully decoded "${created.file_name}" (${created.parameters?.length || 0} parameters extracted).`);
      setCurrentTab('verification');
    } catch (err: any) {
      const rawMsg = String(err?.message || 'Unable to validate or decode the uploaded document.');
      const cleanMsg =
        rawMsg.includes('Unexpected token') || rawMsg.includes('<!doctype') || rawMsg.trimStart().startsWith('<')
          ? 'The server returned an unexpected response while validating the file. Please ensure the file is a valid PDF, JPG, or PNG medical report under 15 MB.'
          : rawMsg;
      showBanner('error', `Document Validation & Upload Rejected: ${cleanMsg}`);
    } finally {
      setLoading(false);
    }
  };

  // Update parameter in workspace
  const handleUpdateParameter = async (paramId: string, updateData: any) => {
    if (!activeReport) return;
    try {
      await ApiClient.updateParameter(activeReport.id, paramId, updateData);
      const refreshed = await ApiClient.getReport(activeReport.id);
      setActiveReport(refreshed);
      const activeFbUid = fbUid || auth.currentUser?.uid || null;
      if (activeFbUid) {
        void saveCloudReportInCloud(activeFbUid, refreshed).catch(() => {});
      }
      await loadReports(selectedFamilyFilter);
      showBanner('success', 'Parameter updated and reclassified against printed reference range.');
    } catch (err: any) {
      showBanner('error', `Update failed: ${err.message}`);
    }
  };

  // Verify parameter
  const handleVerifyParameter = async (paramId: string) => {
    if (!activeReport) return;
    try {
      await ApiClient.verifyParameter(activeReport.id, paramId, true);
      const refreshed = await ApiClient.getReport(activeReport.id);
      setActiveReport(refreshed);
      const activeFbUid = fbUid || auth.currentUser?.uid || null;
      if (activeFbUid) {
        void saveCloudReportInCloud(activeFbUid, refreshed).catch(() => {});
      }
      await loadReports(selectedFamilyFilter);
      showBanner('success', 'Parameter confirmed as verified against original report.');
    } catch (err: any) {
      showBanner('error', `Verification failed: ${err.message}`);
    }
  };

  // Select Report
  const handleSelectReport = (report: Report, mode: 'verify' | 'results') => {
    setActiveReport(report);
    setCurrentTab(mode === 'verify' ? 'verification' : 'results');
  };

  // Delete Report
  const handleDeleteReport = async (reportId: string) => {
    try {
      await ApiClient.deleteReport(reportId).catch(() => {});
      const activeFbUid = fbUid || auth.currentUser?.uid || null;
      if (activeFbUid) {
        await deleteCloudReportInCloud(activeFbUid, reportId).catch(() => {});
      }
      if (activeReport?.id === reportId) setActiveReport(null);
      await loadReports(selectedFamilyFilter);
      showBanner('success', 'Report removed from your personal archive.');
    } catch (err: any) {
      showBanner('error', `Delete failed: ${err.message}`);
    }
  };

  // Open TrustTrace
  const handleOpenTrustTrace = async (param: ReportParameter) => {
    if (!activeReport) return;
    try {
      const trace = await ApiClient.getTrustTrace(activeReport.id, param.id);
      setTrustTraceData(trace);
    } catch (err: any) {
      showBanner('error', `Failed to fetch TrustTrace: ${err.message}`);
    }
  };

  // Download PDF
  const handleDownloadPdf = (reportId?: string) => {
    const id = reportId || activeReport?.id;
    if (id) {
      ApiClient.downloadPdf(id).catch((err) => showBanner('error', err.message));
    }
  };

  // Brief verification gate while checking existing persisted session token
  if (!authChecked) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-[#0A0A0B] text-zinc-300">
        <div className="flex flex-col items-center gap-3">
          <div className="w-7 h-7 border-2 border-zinc-700 border-t-zinc-200 rounded-full animate-spin" />
          <span className="text-xs font-medium tracking-wide text-zinc-400">
            Restoring Vault Session…
          </span>
        </div>
      </div>
    );
  }

  // Live 3D Biomedical Background is strictly restricted to the Lock / Sign-In Screen
  if (isLocked || !currentUser) {
    return (
      <LoginPage
        lockedUser={currentUser}
        onUnlockExisting={() => {
          setManualLock(false);
          setIsLocked(false);
        }}
        onSuccess={(user) => {
          setManualLock(false);
          saveLastEmail(user.email);
          setCurrentUser(user);
          setIsLocked(false);
          setCurrentTab('dashboard');
        }}
      />
    );
  }

  const pageTitle = (() => {
    if (currentTab === 'dashboard') return 'Health Overview';
    if (currentTab === 'upload') return 'Upload & Decode';
    if (currentTab === 'verification') return 'OCR Verification';
    if (currentTab === 'results') return 'Decoded Results';
    if (currentTab === 'goals') return 'My Health / Health Goals';
    if (currentTab === 'reminders') return 'My Health / Reminders';
    if (['my-health', 'reports', 'comparison', 'timeline', 'privacy'].includes(currentTab)) {
      return 'My Health';
    }
    if (['chat', 'knowledge'].includes(currentTab)) return 'Ask LabLens';
    if (['care-prep', 'doctor-care', 'visitready', 'trusttrace', 'nearby'].includes(currentTab)) {
      return 'Care & Prep';
    }
    if (currentTab === 'settings') return 'Account & Privacy';
    if (currentTab === 'help') return 'Help & Medical Safety';
    return 'LabLens';
  })();

  return (
    <div className="relative min-h-screen flex flex-col bg-[#0A0A0B] text-zinc-100 font-sans selection:bg-white/20 selection:text-white">
      {gmpQuotaExceeded && (
        <div
          role="alert"
          className="sticky top-0 z-50 bg-amber-500/12 border-b border-amber-400/25 text-amber-100 px-4 py-2.5 text-xs font-medium flex items-center justify-center gap-3"
        >
          <span>
            This app has reached its daily Google Maps demo limit (100 requests/day). To continue using Maps features right away, switch to your own Google Cloud project — ask me to set up your own Google Maps API key, or visit{' '}
            <a
              href="https://console.cloud.google.com/google/maps-apis/credentials"
              target="_blank"
              rel="noreferrer"
              className="underline font-semibold text-amber-200"
            >
              Google Cloud Console
            </a>
            .
          </span>
        </div>
      )}

      {/* Sidebar Navigation */}
      <div className="print:hidden no-print">
        <SidebarNavigation
          currentTab={currentTab}
          setCurrentTab={setCurrentTab}
          currentUser={currentUser}
          onLogout={handleLogout}
        />
      </div>

      {/* Main Content (Offset by sidebar width on desktop) */}
      <div className="relative z-10 lg:pl-64 flex flex-col flex-1 min-w-0 print-shell-content">
        {/* Matte Carbon Architectural Top Bar */}
        <header className="sticky top-0 z-30 h-14 border-b border-white/[0.07] bg-[#0F0F11]/92 backdrop-blur-md px-4 sm:px-8 flex items-center justify-between gap-4 print:hidden no-print">
          <div className="flex items-center gap-2 min-w-0 text-sm">
            <span className="hidden sm:inline text-zinc-500 font-normal">Workspace</span>
            <span className="hidden sm:inline text-zinc-700" aria-hidden="true">/</span>
            <h2 className="font-semibold text-zinc-100 tracking-[-0.01em] truncate">
              {pageTitle}
            </h2>
            {activeReport && (currentTab === 'verification' || currentTab === 'results') && (
              <>
                <span className="text-zinc-700" aria-hidden="true">/</span>
                <span className="text-xs font-mono truncate text-zinc-400 max-w-[220px]">
                  {activeReport.file_name}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {loading && (
              <div className="flex items-center gap-1.5 px-2.5 py-1 text-zinc-300 text-xs font-medium">
                <span className="inline-block w-3 h-3 border-2 border-zinc-600 border-t-zinc-200 rounded-full animate-spin" />
                <span className="hidden sm:inline">Processing…</span>
              </div>
            )}

            {/* Family Profile Switcher */}
            {familyMembers.length > 0 && (
              <div className="hidden md:flex items-center bg-[#18181B] hover:bg-[#1F1F23] border border-white/[0.09] rounded-lg px-2.5 h-8 text-xs text-zinc-200 transition-colors">
                <Users className="w-3.5 h-3.5 text-zinc-400 mr-1.5 shrink-0" />
                <select
                  value={selectedFamilyFilter}
                  onChange={(e) => setSelectedFamilyFilter(e.target.value)}
                  className="bg-transparent text-zinc-200 focus:outline-none cursor-pointer font-medium [&>option]:bg-[#141417] [&>option]:text-zinc-100"
                  aria-label="Profile Filter"
                >
                  <option value="">All Profiles</option>
                  <option value="self">{currentUser?.full_name} (Self)</option>
                  {familyMembers.map((fm) => (
                    <option key={fm.id} value={fm.id}>
                      {fm.full_name} ({fm.relationship_type})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Language Selector */}
            <div className="flex items-center gap-1.5 bg-[#18181B] hover:bg-[#1F1F23] border border-white/[0.09] rounded-lg px-2.5 h-8 text-xs text-zinc-200 transition-colors">
              <Globe className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <select
                value={currentLang}
                onChange={(e) => {
                  const nextLang = e.target.value;
                  setCurrentLang(nextLang);
                  const activeFbUid = fbUid || auth.currentUser?.uid || null;
                  if (activeFbUid) {
                    void updateUserPreferredLanguageInCloud(activeFbUid, nextLang).catch(() => {});
                  }
                }}
                className="bg-transparent text-zinc-200 focus:outline-none cursor-pointer font-medium [&>option]:bg-[#141417] [&>option]:text-zinc-100"
                aria-label="Language selection"
              >
                <option value="en">English</option>
                <option value="hi">हिंदी (Hindi)</option>
                <option value="hinglish">Hinglish</option>
              </select>
            </div>

            {/* Lock Workspace Button */}
            <button
              type="button"
              onClick={() => {
                setManualLock(true);
                setIsLocked(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-[#18181B] hover:bg-[#222227] border border-white/[0.09] text-zinc-200 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title="Lock workspace and return to Lock Screen"
            >
              <Lock className="w-3.5 h-3.5 text-zinc-400" />
              <span className="hidden sm:inline">Lock</span>
            </button>

            {/* Primary CTA */}
            {currentTab !== 'verification' && (
              <button
                type="button"
                onClick={() => setCurrentTab('upload')}
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 h-8 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>Upload Report</span>
              </button>
            )}
          </div>
        </header>

        {/* Inline Status / Validation Banner */}
        {banner && (
          <div className="px-4 sm:px-8 pt-4 max-w-7xl w-full mx-auto">
            <div
              className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
                banner.type === 'error'
                  ? 'bg-rose-500/10 border-rose-400/25 text-rose-200'
                  : 'bg-emerald-500/10 border-emerald-400/25 text-emerald-200'
              }`}
            >
              <div className="flex items-center gap-2 font-medium">
                {banner.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                <span>{banner.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setBanner(null)}
                className="p-1 rounded-lg hover:bg-black/5 transition-colors cursor-pointer"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Dynamic View Container */}
        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          {currentTab === 'dashboard' && (
            <PatientDashboard
              reports={reports}
              onSelectReport={handleSelectReport}
              onDeleteReport={handleDeleteReport}
              onDownloadPdf={handleDownloadPdf}
              onNavigateTab={(tab) => setCurrentTab(tab)}
              loading={loading}
              userName={currentUser?.full_name}
              selectedFamilyFilter={selectedFamilyFilter}
              monitorEnabled={monitorEnabled}
              onToggleMonitor={handleToggleBackgroundMonitor}
              onRunMonitorCheck={handleRunManualMonitorCheck}
              lastMonitorCheckAt={lastMonitorCheckAt}
              activeCriticalAlertCount={criticalAlerts.length}
            />
          )}

          {currentTab === 'upload' && (
            <UploadReportView
              onUploadFile={handleUploadFile}
              loading={loading}
              reportsCount={reports.length}
              reports={reports}
              familyMembers={familyMembers}
            />
          )}

          {currentTab === 'verification' && activeReport && (
            <VerificationWorkspace
              report={activeReport}
              onUpdateParameter={handleUpdateParameter}
              onVerifyParameter={handleVerifyParameter}
              onProceedToResults={() => setCurrentTab('results')}
              onBack={() => setCurrentTab('upload')}
            />
          )}

          {currentTab === 'results' && activeReport && (
            <ResultsView
              report={activeReport}
              currentLang={currentLang}
              onBack={() => setCurrentTab('upload')}
              onOpenTrustTrace={handleOpenTrustTrace}
              onOpenQualityRadar={() => setIsQualityRadarOpen(true)}
              onOpenVisitReady={() => setIsVisitReadyOpen(true)}
              onDownloadPdf={() => handleDownloadPdf()}
            />
          )}

          {/* My Health (Reports, Health Goals, Compare, Timeline, Profile & Reminders) */}
          {['my-health', 'reports', 'goals', 'comparison', 'timeline', 'privacy', 'reminders'].includes(currentTab) && (
            <MyHealthView
              reports={reports}
              currentUser={currentUser}
              selectedFamilyFilter={selectedFamilyFilter}
              onSelectReport={handleSelectReport}
              onDeleteReport={handleDeleteReport}
              onDownloadPdf={handleDownloadPdf}
              onNavigateTab={(tab) => setCurrentTab(tab)}
              onLogout={handleLogout}
              onFamilyUpdated={loadFamilyMembers}
              defaultSubTab={
                currentTab === 'goals'
                  ? 'goals'
                  : currentTab === 'comparison'
                  ? 'compare'
                  : currentTab === 'timeline'
                  ? 'timeline'
                  : currentTab === 'reminders'
                  ? 'reminders'
                  : currentTab === 'privacy'
                  ? 'family'
                  : 'reports'
              }
            />
          )}

          {/* Ask LabLens */}
          {(currentTab === 'chat' || currentTab === 'knowledge') && (
            <ChatView
              reports={reports}
              activeReport={activeReport}
              currentLang={currentLang}
              onLanguageChange={setCurrentLang}
            />
          )}

          {/* Care & Prep (Appointment Prep, Data Audit, Nearby Clinics & Hospitals) */}
          {['care-prep', 'doctor-care', 'visitready', 'trusttrace', 'nearby'].includes(currentTab) && (
            <DoctorAndCareView
              reports={reports}
              activeReport={activeReport}
              onSelectReport={(rep) => setActiveReport(rep)}
              onOpenVisitReadyModal={() => setIsVisitReadyOpen(true)}
              onDownloadPdf={handleDownloadPdf}
              onSelectParamTrace={handleOpenTrustTrace}
              defaultSubTab={
                currentTab === 'trusttrace'
                  ? 'trusttrace'
                  : currentTab === 'nearby'
                  ? 'nearby'
                  : 'visitready'
              }
            />
          )}

          {/* Account & Privacy */}
          {currentTab === 'settings' && (
            <PrivacyView
              currentUser={currentUser}
              initialSubTab="privacy"
              onLogout={handleLogout}
              onFamilyUpdated={loadFamilyMembers}
              monitorEnabled={monitorEnabled}
              onToggleMonitor={handleToggleBackgroundMonitor}
            />
          )}

          {currentTab === 'help' && <HelpView />}
        </main>

        {/* Quiet Carbon Clinical Footer */}
        <footer className="border-t border-white/[0.07] bg-[#0F0F11] py-5 px-4 sm:px-8 text-xs text-zinc-400 print:hidden no-print">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left">
            <div>
              <span className="font-semibold text-zinc-100">LabLens</span>
              <span className="mx-2 text-zinc-700">·</span>
              <span>Understand your laboratory reports and prepare for informed care conversations.</span>
            </div>
            <div className="text-[11px] text-zinc-500">
              Educational companion — not a substitute for professional medical advice.
            </div>
          </div>
        </footer>
      </div>

      {/* Global Patient Modals */}
      <div className="print:hidden no-print">
        <TrustTraceModal
          data={trustTraceData}
          onClose={() => setTrustTraceData(null)}
        />

        {isQualityRadarOpen && activeReport?.radar && (
          <QualityRadarModal
            data={activeReport.radar}
            onClose={() => setIsQualityRadarOpen(false)}
          />
        )}

        {activeReport && (
          <VisitReadyModal
            report={activeReport}
            isOpen={isVisitReadyOpen}
            onClose={() => setIsVisitReadyOpen(false)}
            onDownloadPdf={() => handleDownloadPdf()}
          />
        )}

        {/* Persistent Background Critical Biomarker Alert Toasts */}
        <CriticalMarkerToast
          alerts={criticalAlerts}
          onReviewReport={handleReviewCriticalAlert}
          onDismissAlert={handleDismissCriticalAlert}
          onDismissAll={handleDismissAllCriticalAlerts}
        />

        {/* Floating Evidence-Backed Educational Assistant */}
        <ChatAssistant
          activeReport={activeReport}
          currentLang={currentLang}
          onLanguageChange={setCurrentLang}
        />
      </div>
    </div>
  );
};

export default App;
