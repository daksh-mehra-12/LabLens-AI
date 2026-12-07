import React, { useState, useEffect } from 'react';
import { CalendarCheck, ShieldCheck, MapPin } from 'lucide-react';
import { Report, ReportParameter } from '../../types';
import { VisitReadyView } from '../visitready/VisitReadyView';
import { TrustTraceView } from '../trusttrace/TrustTraceView';
import { NearbyHealthcareView } from '../nearby/NearbyHealthcareView';

interface DoctorAndCareViewProps {
  reports: Report[];
  activeReport: Report | null;
  onSelectReport: (report: Report) => void;
  onOpenVisitReadyModal: () => void;
  onDownloadPdf: (reportId?: string) => void;
  onSelectParamTrace: (param: ReportParameter) => void;
  defaultSubTab?: 'visitready' | 'trusttrace' | 'nearby';
}

export const DoctorAndCareView: React.FC<DoctorAndCareViewProps> = ({
  reports,
  activeReport,
  onSelectReport,
  onOpenVisitReadyModal,
  onDownloadPdf,
  onSelectParamTrace,
  defaultSubTab = 'visitready',
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'visitready' | 'trusttrace' | 'nearby'>(defaultSubTab);

  useEffect(() => {
    setActiveSubTab(defaultSubTab);
  }, [defaultSubTab]);

  const subTabs = [
    { id: 'visitready' as const, label: 'VisitReady™ Appointment Prep', icon: CalendarCheck },
    { id: 'trusttrace' as const, label: 'TrustTrace™ Data Audit', icon: ShieldCheck },
    { id: 'nearby' as const, label: 'Nearby Doctors & Clinics', icon: MapPin },
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Sub-navigation Segmented Bar */}
      <div className="bg-[#141417]/90 border border-white/[0.09] rounded-2xl p-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {subTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#232329] text-white'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'text-zinc-300' : 'text-zinc-400'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Contents */}
      {activeSubTab === 'visitready' && (
        <VisitReadyView
          reports={reports}
          activeReport={activeReport}
          onSelectReport={onSelectReport}
          onOpenModal={onOpenVisitReadyModal}
          onDownloadPdf={onDownloadPdf}
        />
      )}

      {activeSubTab === 'trusttrace' && (
        <TrustTraceView
          reports={reports}
          activeReport={activeReport}
          onSelectParamTrace={onSelectParamTrace}
        />
      )}

      {activeSubTab === 'nearby' && (
        <NearbyHealthcareView reports={reports} activeReport={activeReport} />
      )}
    </div>
  );
};
