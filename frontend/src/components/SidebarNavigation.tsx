import React, { useState } from 'react';
import {
  LayoutDashboard,
  UploadCloud,
  Activity,
  MessageSquare,
  Compass,
  MapPin,
  HelpCircle,
  Settings,
  LogOut,
  Menu,
  X,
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
      icon: MessageSquare,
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
        className={`relative w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors duration-150 group cursor-pointer ${
          isActive
            ? 'bg-white/[0.08] text-white'
            : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
        }`}
      >
        {isActive && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-1/2 -translate-y-1/2 w-[2.5px] h-4 rounded-r-full bg-emerald-400/85"
          />
        )}
        <Icon
          className={`w-4 h-4 shrink-0 transition-colors ${
            isActive ? 'text-emerald-300' : 'text-zinc-500 group-hover:text-zinc-300'
          }`}
        />
        <span className="truncate whitespace-nowrap">{label}</span>
      </button>
    );
  };

  const SidebarContent = () => (
    <div className="flex flex-col h-full bg-[#0F0F11] text-zinc-100 select-none">
      {/* Crisp Minimal Clinical Brand Header */}
      <div className="h-14 px-4 border-b border-white/[0.07] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-full overflow-hidden border border-white/15 bg-white flex items-center justify-center shrink-0">
            <img
              src={logoImg}
              alt="LabLens"
              className="w-full h-full object-cover scale-105"
            />
          </div>
          <div className="flex items-baseline gap-1.5 min-w-0">
            <span className="font-semibold text-[15px] tracking-[-0.02em] text-white whitespace-nowrap">
              LabLens
            </span>
            <span className="text-[11px] font-medium text-zinc-500">Clinical</span>
          </div>
        </div>
        {/* Understated surgical cross emblem */}
        <span
          aria-hidden="true"
          className="w-5 h-5 rounded-md bg-emerald-500/10 border border-emerald-400/20 flex items-center justify-center shrink-0"
        >
          <svg className="w-2.5 h-2.5 text-emerald-400" viewBox="0 0 12 12" fill="currentColor">
            <rect x="4.75" y="1.5" width="2.5" height="9" rx="0.6" />
            <rect x="1.5" y="4.75" width="9" height="2.5" rx="0.6" />
          </svg>
        </span>
      </div>

      {/* Primary Workspace Navigation */}
      <nav aria-label="Primary navigation" className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto no-scrollbar">
        <div className="px-3 pb-2 text-[11px] font-medium text-zinc-500">
          Workspace
        </div>
        {mainNavItems.map((item) => (
          <NavItem key={item.id} {...item} />
        ))}

        <div className="pt-5 pb-2 px-3 text-[11px] font-medium text-zinc-500">
          Preferences
        </div>
        <button
          type="button"
          onClick={() => handleSelectTab('settings')}
          className={`relative w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
            currentTab === 'settings'
              ? 'bg-white/[0.08] text-white'
              : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
          }`}
        >
          {currentTab === 'settings' && (
            <span
              aria-hidden="true"
              className="absolute left-0 top-1/2 -translate-y-1/2 w-[2.5px] h-4 rounded-r-full bg-emerald-400/85"
            />
          )}
          <Settings className={`w-4 h-4 shrink-0 ${currentTab === 'settings' ? 'text-emerald-300' : 'text-zinc-500'}`} />
          <span className="truncate whitespace-nowrap">Account &amp; Privacy</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('help')}
          className={`relative w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
            currentTab === 'help'
              ? 'bg-white/[0.08] text-white'
              : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
          }`}
        >
          {currentTab === 'help' && (
            <span
              aria-hidden="true"
              className="absolute left-0 top-1/2 -translate-y-1/2 w-[2.5px] h-4 rounded-r-full bg-emerald-400/85"
            />
          )}
          <HelpCircle className={`w-4 h-4 shrink-0 ${currentTab === 'help' ? 'text-emerald-300' : 'text-zinc-500'}`} />
          <span className="truncate whitespace-nowrap">Help &amp; Safety</span>
        </button>
      </nav>

      {/* Clean Footer Account Strip */}
      <div className="p-3 border-t border-white/[0.07]">
        {currentUser && (
          <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-white/[0.07] border border-white/[0.11] flex items-center justify-center text-zinc-100 font-semibold text-xs shrink-0">
                {currentUser.full_name?.charAt(0).toUpperCase() || 'P'}
              </div>
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-zinc-100 truncate leading-tight">
                  {currentUser.full_name}
                </div>
                <div className="text-[11px] text-zinc-500 truncate leading-tight mt-0.5">
                  {currentUser.email}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign out"
              title="Sign out"
              className="p-1.5 rounded-md text-zinc-500 hover:text-rose-400 hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile Top Header Bar */}
      <div className="lg:hidden flex items-center justify-between px-4 h-14 bg-[#0F0F11] border-b border-white/[0.07] z-40 sticky top-0">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-full overflow-hidden border border-white/15 bg-white">
            <img src={logoImg} alt="LabLens" className="w-full h-full object-cover scale-105" />
          </div>
          <span className="font-semibold text-[15px] tracking-tight text-white">LabLens</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(!mobileOpen)}
          className="p-2 rounded-lg text-zinc-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          aria-label="Toggle navigation"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-40 bg-black/70 lg:hidden"
        />
      )}

      {/* Sidebar Rail */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-[#0F0F11] border-r border-white/[0.07] flex flex-col transition-transform duration-200 ease-out lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden absolute top-3.5 right-3.5 p-1.5 text-zinc-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors z-10 cursor-pointer"
          aria-label="Close sidebar"
        >
          <X className="w-4 h-4" />
        </button>

        <SidebarContent />
      </aside>
    </>
  );
};
