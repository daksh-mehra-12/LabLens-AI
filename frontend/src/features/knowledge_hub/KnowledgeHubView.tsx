import React, { useState, useEffect } from 'react';
import { BookOpen, Search, ExternalLink, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { MedicalKnowledgeEntry } from '../../types';
import { ApiClient } from '../../lib/api';

export const KnowledgeHubView: React.FC = () => {
  const [entries, setEntries] = useState<MedicalKnowledgeEntry[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEntry, setSelectedEntry] = useState<MedicalKnowledgeEntry | null>(null);

  useEffect(() => {
    const fetchKb = async () => {
      try {
        const res = await ApiClient.getKnowledgeTests();
        setEntries(res);
        if (res.length > 0) setSelectedEntry(res[0]);
      } catch {
        // ignore
      }
    };
    fetchKb();
  }, []);

  const filteredEntries = entries.filter((e) => {
    const q = searchQuery.toLowerCase();
    const title = (e.test_name || e.display_name || '').toLowerCase();
    const aliasList = e.verified_aliases || e.aliases || [];
    return (
      title.includes(q) ||
      aliasList.some((a) => a.toLowerCase().includes(q)) ||
      (e.definition || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8 pb-12">
      {/* Header */}
      <div className="border-b border-white/[0.10] pb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.11] text-zinc-300 text-[11px] font-mono mb-2 font-bold">
            <BookOpen className="w-3.5 h-3.5 text-zinc-300" />
            PEER-REVIEWED CLINICAL GLOSSARY
          </div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            Medical Knowledge & Authoritative Sources Hub
          </h2>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1">
            Curated patient-friendly definitions and reference guidelines verified against official clinical repositories.
          </p>
        </div>

        {/* Search */}
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search test or alias (e.g. Hb, FBS)..."
            className="w-full bg-[#141417]/90 border border-white/[0.11] rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400"
          />
        </div>
      </div>

      {/* Main Grid: Sidebar list + Detail View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left List (4 cols) */}
        <div className="lg:col-span-4 space-y-3">
          <span className="text-xs font-bold text-zinc-400 uppercase tracking-wider block mb-2 font-mono">
            Vetted Analytes ({filteredEntries.length})
          </span>

          <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
            {filteredEntries.map((e) => {
              const isSelected = selectedEntry?.canonical_code === e.canonical_code;
              const aliasList = e.verified_aliases || e.aliases || [];
              return (
                <div
                  key={e.canonical_code}
                  onClick={() => setSelectedEntry(e)}
                  className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                    isSelected
                      ? 'bg-[#232329] border-white/[0.18] text-white shadow-sm'
                      : 'bg-[#141417]/90 border-white/[0.10] text-white hover:bg-white/[0.08]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`text-sm font-bold ${isSelected ? 'text-white' : 'text-white'}`}>
                      {e.test_name || e.display_name}
                    </span>
                    <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded font-bold ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : 'bg-white/[0.05] text-zinc-300 border border-white/[0.11]'
                    }`}>
                      {e.review_status || 'Approved'}
                    </span>
                  </div>
                  <div className={`text-[11px] mt-1 truncate ${isSelected ? 'text-white/80' : 'text-zinc-400'}`}>
                    Aliases: {aliasList.join(', ')}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Detail Pane (8 cols) */}
        <div className="lg:col-span-8">
          {selectedEntry ? (
            <div className="p-6 sm:p-8 rounded-2xl bg-[#141417]/90 border border-white/[0.10] space-y-6 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-white/[0.08] gap-2">
                <div>
                  <h3 className="text-2xl font-bold text-white">{selectedEntry.test_name}</h3>
                  <p className="text-xs text-zinc-400 font-mono mt-0.5 font-semibold">
                    Canonical Code: {selectedEntry.canonical_code} • Last Reviewed: {selectedEntry.last_reviewed}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-emerald-300 bg-emerald-500/12 px-3 py-1.5 rounded-xl border border-emerald-400/30 font-bold">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>Curated & Approved</span>
                </div>
              </div>

              {/* Definition */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-zinc-300 uppercase tracking-wider font-mono">
                  Clinical Definition & Purpose
                </h4>
                <p className="text-sm text-white leading-relaxed">
                  {selectedEntry.definition}
                </p>
                <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.10] text-xs text-white">
                  <span className="font-bold text-zinc-300">Test Purpose: </span>
                  {selectedEntry.test_purpose}
                </div>
              </div>

              {/* Clinical Nuances: High & Low */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-amber-500/12 border border-amber-400/30 space-y-1.5">
                  <span className="text-xs font-bold text-amber-300 block">Above Reference Range</span>
                  <p className="text-xs text-white leading-relaxed">
                    {selectedEntry.clinical_significance_high}
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.11] space-y-1.5">
                  <span className="text-xs font-bold text-zinc-300 block">Below Reference Range</span>
                  <p className="text-xs text-white leading-relaxed">
                    {selectedEntry.clinical_significance_low}
                  </p>
                </div>
              </div>

              {/* Official Sources & Citations */}
              <div className="pt-4 border-t border-white/[0.08] space-y-3">
                <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                  Traceable Authoritative Medical Sources
                </h4>
                <div className="space-y-2">
                  {selectedEntry.sources?.map((s) => (
                    <div
                      key={s.source_id}
                      className="p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.09] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <div className="text-xs font-bold text-white">{s.name}</div>
                        <div className="text-[11px] text-zinc-400">{s.organization} • {s.trust_tier}</div>
                        <p className="text-[11px] text-zinc-400 mt-0.5">{s.description}</p>
                      </div>
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#141417]/90 hover:bg-[#2C2C33] hover:text-white text-zinc-300 border border-white/[0.11] text-xs font-bold transition-all shrink-0 shadow-2xs"
                      >
                        <span>Open MedlinePlus Guide</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-center py-24 text-zinc-400 text-xs">Select an analyte to view verified clinical details.</div>
          )}
        </div>
      </div>
    </div>
  );
};
