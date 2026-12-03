import React, { useState } from 'react';
import {
  LayoutDashboard,
  UploadCloud,
  Activity,
  Sparkles,
  Compass,
  MapPin,
  HelpCircle,
  Settings,
  LogOut,
  Menu,
  X,
  ChevronRight,
} from 'lucide-react';
import { User as UserType } from '../types';
import logoImg from '../assets/lablens_logo.png';

interface SidebarNavigationProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  currentUser: UserType | null;
  onLogout: () => void;
}

export const SidebarNavigation: React.FC<SidebarNavigationProps> = ({
  currentTab,
  setCurrentTab,
  currentUser,
  onLogout,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  // Patient-only 5 primary navigation sections
  const mainNavItems = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard,
      activeMatches: ['dashboard'],
    },
    {
      id: 'upload',
      label: 'Upload & Decode',
      icon: UploadCloud,
      activeMatches: ['upload', 'verification', 'results'],
    },
    {
      id: 'my-health',
      label: 'My Health',
      icon: Activity,
      activeMatches: ['my-health', 'reports', 'goals', 'comparison', 'timeline', 'privacy', 'reminders'],
    },
    {
      id: 'chat',
      label: 'Ask LabLens',
      icon: Sparkles,
      activeMatches: ['chat', 'knowledge'],
    },
    {
      id: 'care-prep',
      label: 'Care & Prep',
      icon: Compass,
      activeMatches: ['care-prep', 'doctor-care', 'visitready', 'trusttrace'],
    },
    {
      id: 'nearby',
      label: 'Nearby Doctors',
      icon: MapPin,
      activeMatches: ['nearby'],
    },
  ];

  const handleSelectTab = (id: string) => {
    setCurrentTab(id);
    setMobileOpen(false);
  };

  const NavItem = ({
    id,
    label,
    icon: Icon,
    activeMatches,
  }: {
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    activeMatches: string[];
  }) => {
    const isActive = activeMatches.includes(currentTab);
    return (
      <button
        type="button"
        onClick={() => handleSelectTab(id)}
        className={`relative w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all duration-150 group cursor-pointer ${
          isActive
            ? 'bg-gradient-to-r from-[#0F6A57] to-[#0C5546] text-white shadow-[0_6px_18px_rgba(15,106,87,0.34)] border border-teal-400/20'
            : 'text-[#C6DDD4] hover:text-white hover:bg-white/6 border border-transparent'
        }`}
      >
        <div className="flex items-center gap-3">
          <Icon
            className={`w-4 h-4 shrink-0 transition-colors ${
              isActive ? 'text-teal-200' : 'text-[#84B3A3] group-hover:text-white'
            }`}
          />
          <span className="truncate whitespace-nowrap">{label}</span>
        </div>

        {isActive && <ChevronRight className="w-3.5 h-3.5 text-teal-200 shrink-0" />}
      </button>
    );
  };

  const SidebarContent = () => (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#071A17] via-[#0A211D] to-[#061412] text-white select-none">
      {/* Branding Header with Live Medical ECG Accent */}
      <div className="p-4 border-b border-white/10">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full overflow-hidden border-2 border-teal-400/50 shadow-[0_0_16px_rgba(45,212,191,0.22)] flex items-center justify-center bg-white shrink-0">
            <img
              src={logoImg}
              alt="LabLens Logo"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5">
              <span className="font-extrabold text-base tracking-tight text-white">LabLens</span>
              <span className="text-[11px] text-teal-300 font-mono font-bold">AI</span>
            </div>
            <span className="text-[11px] text-[#9AC2B5] block truncate">
              Personal Health Companion
            </span>
          </div>
        </div>

        {/* Live Clinical ECG Waveform Signature */}
        <div className="mt-3.5 h-7 w-full overflow-hidden rounded-xl bg-[#051210] border border-teal-400/18 px-2 flex items-center shadow-inner">
          <svg
            viewBox="0 0 220 24"
            className="w-full h-5"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M0 12 L42 12 L52 12 L58 6 L64 19 L72 3 L78 16 L84 12 L134 12 L144 12 L150 7 L156 18 L164 4 L170 15 L176 12 L220 12"
              stroke="rgba(45, 212, 191, 0.22)"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M0 12 L42 12 L52 12 L58 6 L64 19 L72 3 L78 16 L84 12 L134 12 L144 12 L150 7 L156 18 L164 4 L170 15 L176 12 L220 12"
              stroke="#2DD4BF"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="48 200"
              className="ecg-trace-line"
            />
          </svg>
        </div>
      </div>

      {/* Main 5 Patient Navigation Items */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto no-scrollbar">
        <div className="px-2.5 mb-2">
          <span className="text-[11px] font-medium text-[#7FA89B]">
            Patient Workspace
          </span>
        </div>
        {mainNavItems.map((item) => (
          <NavItem key={item.id} {...item} />
        ))}
      </nav>

      {/* Bottom Area: Support, Account Settings, Patient Profile & Sign Out */}
      <div className="p-3 border-t border-white/10 bg-[#081715]/80 space-y-1">
        <button
          type="button"
          onClick={() => handleSelectTab('help')}
          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
            currentTab === 'help'
              ? 'bg-[#0F5C4D] text-white'
              : 'text-[#B4D1C6] hover:text-white hover:bg-white/5'
          }`}
        >
          <HelpCircle className="w-4 h-4 text-[#84B3A3]" />
          <span>Help & Safety</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('settings')}
          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
            currentTab === 'settings'
              ? 'bg-[#0F5C4D] text-white'
              : 'text-[#B4D1C6] hover:text-white hover:bg-white/5'
          }`}
        >
          <Settings className="w-4 h-4 text-[#84B3A3]" />
          <span>Account & Privacy</span>
        </button>

        {/* Patient Profile Card */}
        {currentUser && (
          <div className="mt-2 p-2.5 rounded-xl bg-white/5 border border-white/10 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#0F5C4D] border border-teal-400/40 flex items-center justify-center text-white font-bold text-xs shrink-0">
              {currentUser.full_name?.charAt(0).toUpperCase() || 'P'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white truncate">{currentUser.full_name}</div>
              <div className="text-[11px] text-[#8EB8AA] truncate">
                Personal Health Account
              </div>
            </div>
          </div>
        )}

        {/* Sign Out Button */}
        <button
          type="button"
          onClick={onLogout}
          className="w-full mt-1 flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-rose-300 hover:text-rose-200 hover:bg-rose-500/10 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile Top Header Bar */}
      <div className="lg:hidden flex items-center justify-between px-4 py-3 bg-[#0C1F1C] border-b border-white/10 z-40 sticky top-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-full overflow-hidden border border-teal-400/40 bg-white">
            <img src={logoImg} alt="LabLens" className="w-full h-full object-cover" />
          </div>
          <span className="font-bold text-base text-white">LabLens AI</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(!mobileOpen)}
          className="p-2 rounded-lg text-[#C6DDD4] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          aria-label="Toggle navigation"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs lg:hidden"
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-[#0C1F1C] border-r border-teal-900/50 flex flex-col transition-transform duration-200 ease-out lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden absolute top-4 right-4 p-1.5 text-[#C6DDD4] hover:text-white hover:bg-white/10 rounded-lg transition-colors z-10 cursor-pointer"
          aria-label="Close sidebar"
        >
          <X className="w-4 h-4" />
        </button>

        <SidebarContent />
      </aside>
    </>
  );
};
