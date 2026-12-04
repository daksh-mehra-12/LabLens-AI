import React, { useState, useEffect, useCallback } from 'react';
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
import { ApiClient } from './lib/api';
import { subscribeFirebaseAuth, signOutFirebase } from './lib/firebase';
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

  // Fetch reports and family profiles when user is authenticated
  const loadReports = useCallback(async (famFilter = selectedFamilyFilter) => {
    try {
      const data = await ApiClient.listReports(famFilter || undefined);
      setReports(data);
      setActiveReport((prev) => {
        if (data.length === 0) return null;
        if (!prev || !data.some((r) => r.id === prev.id)) {
          return data[0];
        }
        return data.find((r) => r.id === prev.id) || data[0];
      });
    } catch {
      // ignore
    }
  }, [selectedFamilyFilter]);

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

  // Authentic Sample Clinical Report Loader
  const handleLoadSyntheticDemo = async (isImperfect: boolean) => {
    setLoading(true);
    setBanner(null);
    try {
      const variant = isImperfect ? 'imperfect' : 'comprehensive';
      const filename = isImperfect
        ? 'City_Diagnostic_Imperfect_Scan_2026.pdf'
        : 'Apex_Comprehensive_Pathology_Report_2026.pdf';

      const blob = await ApiClient.fetchSampleReportPdfBlob(variant);
      const file = new File([blob], filename, { type: 'application/pdf' });

      const formData = new FormData();
      formData.append('file', file);
      formData.append('privacy_mode', 'private_history');
      formData.append('lab_name', isImperfect ? 'City Diagnostic Clinic' : 'Apex Diagnostics & Clinical PathLabs');
      formData.append('report_date', new Date().toISOString().slice(0, 10));
      if (selectedFamilyFilter && selectedFamilyFilter !== 'self') {
        formData.append('family_member_id', selectedFamilyFilter);
      }

      const created = await ApiClient.uploadReport(formData);
      setActiveReport(created);
      await loadReports(selectedFamilyFilter);
      if (isImperfect) {
        setIsQualityRadarOpen(true);
      }
      showBanner('success', `Loaded authentic sample clinical PDF "${filename}".`);
      setCurrentTab('verification');
    } catch (err: any) {
      showBanner('error', `Sample report load failed: ${err.message}`);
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
      await ApiClient.deleteReport(reportId);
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
      <div className="min-h-screen w-full flex items-center justify-center bg-[#020712] text-cyan-200">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-cyan-300 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-mono tracking-widest uppercase text-cyan-200/80">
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
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-[#ECF4F1] via-[#F5FAF8] to-[#E8F2EE] text-[#11221E] font-sans selection:bg-[#0F5C4D]/20 selection:text-[#11221E]">
      {gmpQuotaExceeded && (
        <div
          role="alert"
          className="sticky top-0 z-50 bg-amber-100 border-b border-amber-400 text-amber-950 px-4 py-2.5 text-xs font-medium flex items-center justify-center gap-3 shadow-sm"
        >
          <span>
            This app has reached its daily Google Maps demo limit (100 requests/day). To continue using Maps features right away, switch to your own Google Cloud project — ask me to set up your own Google Maps API key, or visit{' '}
            <a
              href="https://console.cloud.google.com/google/maps-apis/credentials"
              target="_blank"
              rel="noreferrer"
              className="underline font-bold"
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
      <div className="lg:pl-64 flex flex-col flex-1 min-w-0 print-shell-content">
        {/* Elevated Clinical Top Header Bar */}
        <header className="sticky top-0 z-30 border-b border-[#D2E2DC] bg-white/95 shadow-[0_2px_14px_rgba(12,31,28,0.04)] px-4 sm:px-8 py-3 flex items-center justify-between gap-4 print:hidden no-print">
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold text-[#11221E] tracking-tight truncate">
              {pageTitle}
            </h2>
            {activeReport && (currentTab === 'verification' || currentTab === 'results') && (
              <p className="text-[11px] font-mono truncate text-[#0F5C4D]">
                {activeReport.file_name}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {loading && (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#EAF4F0] text-[#0F5C4D] text-xs font-medium">
                <span className="inline-block w-3 h-3 border-2 border-[#0F5C4D] border-t-transparent rounded-full animate-spin" />
                <span className="hidden sm:inline">Processing…</span>
              </div>
            )}

            {/* Family Profile Switcher */}
            {familyMembers.length > 0 && (
              <div className="hidden md:flex items-center bg-[#F4F8F6] border border-[#D4E2DA] rounded-xl px-2.5 py-1.5 text-xs text-[#152420]">
                <Users className="w-3.5 h-3.5 text-[#0F5C4D] mr-1.5 shrink-0" />
                <select
                  value={selectedFamilyFilter}
                  onChange={(e) => setSelectedFamilyFilter(e.target.value)}
                  className="bg-transparent text-[#152420] focus:outline-none cursor-pointer font-medium"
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

            {/* High-Contrast Clearly Labeled Language Selector */}
            <div className="flex items-center gap-1.5 bg-[#EAF4F0] border border-[#0F5C4D]/35 rounded-xl px-3 py-1.5 text-xs text-[#0F5C4D] shadow-2xs">
              <Globe className="w-3.5 h-3.5 text-[#0F5C4D] shrink-0" />
              <span className="hidden md:inline text-[11px] font-bold">Language:</span>
              <select
                value={currentLang}
                onChange={(e) => setCurrentLang(e.target.value)}
                className="bg-transparent text-[#0F5C4D] focus:outline-none cursor-pointer font-bold"
                aria-label="Language selection"
              >
                <option value="en">English</option>
                <option value="hi">हिंदी (Hindi)</option>
                <option value="hinglish">Hinglish</option>
              </select>
            </div>

            {/* Primary Upload CTA */}
            {currentTab !== 'verification' && (
              <button
                type="button"
                onClick={() => setCurrentTab('upload')}
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#0F5C4D] hover:bg-[#0B463B] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>Upload Report</span>
              </button>
            )}

            {/* Return to Live 3D Lock Screen */}
            <button
              type="button"
              onClick={() => {
                setManualLock(true);
                setIsLocked(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0C1F1C] hover:bg-[#14332E] text-teal-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title="Lock workspace and show Live 3D Lock Screen"
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Lock</span>
            </button>
          </div>
        </header>

        {/* Inline Status / Validation Banner */}
        {banner && (
          <div className="px-4 sm:px-8 pt-4 max-w-7xl w-full mx-auto">
            <div
              className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
                banner.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <div className="flex items-center gap-2 font-medium">
                {banner.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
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
              onUploadFile={handleUploadFile}
              onSelectReport={handleSelectReport}
              onDeleteReport={handleDeleteReport}
              onDownloadPdf={handleDownloadPdf}
              onLoadSyntheticDemo={handleLoadSyntheticDemo}
              onNavigateTab={(tab) => setCurrentTab(tab)}
              loading={loading}
              userName={currentUser?.full_name}
              selectedFamilyFilter={selectedFamilyFilter}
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
            />
          )}

          {currentTab === 'help' && <HelpView />}
        </main>

        {/* Quiet Clinical Footer */}
        <footer className="border-t border-[#D4E2DA] bg-white py-5 px-4 sm:px-8 text-xs text-[#546A61] print:hidden no-print">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left">
            <div>
              <span className="font-semibold text-[#152420]">LabLens AI</span>
              <span className="mx-2 text-[#B8CEC2]">·</span>
              <span>Understand your laboratory reports and prepare for informed care conversations.</span>
            </div>
            <div className="text-[11px] text-[#6B8077]">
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
