import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Send,
  MessageSquare,
  ExternalLink,
  ShieldAlert,
  Loader2,
  Globe,
} from 'lucide-react';
import { ApiClient } from '../lib/api';
import { Report, ChatMessage } from '../types';
import { RichClinicalMessage } from './RichClinicalMessage';

interface ChatAssistantProps {
  activeReport: Report | null;
  currentLang: string;
  onLanguageChange?: (lang: string) => void;
}

function buildCompactContext(report: Report | null, paramId: string): string {
  if (!report) return '';
  const params = report.parameters || [];
  const filtered = paramId ? params.filter((p) => p.id === paramId) : params;
  return [
    `Report: ${report.file_name} (${report.report_date || ''})`,
    ...filtered.slice(0, 30).map((p) => {
      const val =
        p.numeric_value !== undefined && p.numeric_value !== null
          ? `${p.numeric_value} ${p.unit || ''}`.trim()
          : `${p.raw_value || 'N/A'} ${p.unit || ''}`.trim();
      return `- ${p.test_name}: ${val} [${p.classification_status}]`;
    }),
  ].join('\n');
}

function getCompactGreeting(lang: string): string {
  if (lang === 'hi') {
    return '## नमस्ते! LabLens सहायक तैयार है\n### मैं क्या समझा सकता हूँ\n- आपकी रिपोर्ट के टेस्ट और रेफरेंस रेंज का आसान अर्थ।\n- डॉक्टर से पूछने के लिए सटीक प्रश्न।';
  }
  if (lang === 'hinglish') {
    return '## Hello! LabLens Assistant Ready Hai\n### Main Kya Explain Kar Sakta Hoon\n- Aapki report ke parameters aur printed normal range ka simple matlab.\n- Doctor visit ke liye smart questions.';
  }
  return '## LabLens Educational Assistant\n### How I Can Help\n- Explain laboratory test terminology and printed reference ranges.\n- Prepare focused questions for your doctor visit.';
}

export const ChatAssistant: React.FC<ChatAssistantProps> = ({
  activeReport,
  currentLang,
  onLanguageChange,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [selectedLang, setSelectedLang] = useState(currentLang || 'en');
  const [messages, setMessages] = useState<
    Array<{
      role: 'user' | 'assistant';
      content: string;
      sources?: Array<{
        source_id: string;
        name: string;
        organization: string;
        url: string;
      }>;
    }>
  >(() => [
    {
      role: 'assistant',
      content: getCompactGreeting(currentLang || 'en'),
      sources: [
        {
          source_id: 'MEDLINEPLUS_OVERVIEW',
          name: 'MedlinePlus How to Understand Lab Results',
          organization: 'National Library of Medicine (NIH)',
          url: 'https://medlineplus.gov/lab-tests/how-to-understand-your-lab-results/',
        },
      ],
    },
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [selectedParamId, setSelectedParamId] = useState<string>('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (currentLang && currentLang !== selectedLang) {
      setSelectedLang(currentLang);
    }
  }, [currentLang]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  const handleLangChange = (nextLang: string) => {
    setSelectedLang(nextLang);
    onLanguageChange?.(nextLang);
    setMessages((prev) => {
      if (prev.length === 1 && prev[0].role === 'assistant') {
        return [{ ...prev[0], content: getCompactGreeting(nextLang) }];
      }
      return prev;
    });
  };

  const handleSendMessage = async (customMessage?: string) => {
    const textToSend = customMessage || input;
    if (!textToSend.trim() || isLoading) return;

    const userMsg = textToSend.trim();
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', content: userMsg }]);
    setIsLoading(true);

    try {
      const history: ChatMessage[] = messages
        .filter((_, idx) => idx > 0)
        .map((m) => ({ role: m.role, content: m.content }));

      let replied = false;
      try {
        const res = await fetch('/api/gemini/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: userMsg,
            history,
            language: selectedLang,
            reportContext: buildCompactContext(activeReport, selectedParamId),
            useGoogleSearch: false,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          setMessages((prev) => [
            ...prev,
            {
              role: 'assistant',
              content: data.reply,
              sources: Array.isArray(data.sources) ? data.sources : [],
            },
          ]);
          replied = true;
        }
      } catch {
        // Fallback to backend chat
      }

      if (!replied) {
        const context: any = {};
        if (activeReport) {
          context.report_id = activeReport.id;
          if (selectedParamId) context.parameter_id = selectedParamId;
        }
        const response = await ApiClient.sendChatMessage(
          userMsg,
          history,
          Object.keys(context).length > 0 ? context : undefined,
          selectedLang
        );
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: response.reply,
            sources: response.sources,
          },
        ]);
      }
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: `## Connection Issue\n${err.message || 'Please check your connection and try again.'}`,
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const quickPrompts =
    selectedLang === 'hi'
      ? ['यह टेस्ट क्या मापता है?', 'डॉक्टर से क्या पूछें?', 'रिपोर्ट सारांश']
      : selectedLang === 'hinglish'
      ? ['Yeh test kya measure karta hai?', 'Doctor se kya poochein?', 'Report summary']
      : ['What does this test measure?', 'What questions should I ask my doctor?', 'Explain out-of-range markers'];

  return (
    <div className="fixed bottom-5 right-5 z-40">
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          title="Open LabLens Educational Assistant"
          aria-label="Open LabLens Educational Assistant"
          className="group relative flex items-center justify-center w-12 h-12 rounded-2xl bg-[#18181C] text-zinc-200 shadow-[0_14px_34px_rgba(0,0,0,0.65)] border border-white/[0.14] hover:border-white/[0.26] hover:bg-[#222228] hover:text-white active:scale-95 transition-all cursor-pointer"
        >
          <MessageSquare className="w-5 h-5 text-zinc-200" />
        </button>
      )}

      {isOpen && (
        <div className="w-[92vw] sm:w-[440px] h-[590px] max-h-[85vh] flex flex-col rounded-2xl bg-[#121215] border border-white/[0.10] shadow-[0_32px_90px_rgba(0,0,0,0.85)] overflow-hidden">
          {/* Header with High-Contrast Visible Language Selector */}
          <div className="p-3.5 bg-[#0F0F11] border-b border-white/[0.08] flex items-center justify-between gap-2 text-white">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-white/[0.07] border border-white/[0.1] flex items-center justify-center text-zinc-200 shrink-0">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-white text-xs sm:text-sm truncate">
                  LabLens Assistant
                </h3>
                <div className="text-[10px] text-zinc-400 font-mono truncate">
                  Structured Headings · Educational Only
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <div className="flex items-center bg-white/[0.07] border border-white/[0.12] rounded-lg px-2 py-1 text-[11px] text-white font-medium">
                <Globe className="w-3.5 h-3.5 text-zinc-300 mr-1 shrink-0" />
                <select
                  aria-label="Assistant language"
                  value={selectedLang}
                  onChange={(e) => handleLangChange(e.target.value)}
                  className="bg-transparent text-white font-medium focus:outline-none cursor-pointer [&>option]:bg-[#141417] [&>option]:text-white"
                >
                  <option value="en">English</option>
                  <option value="hi">हिंदी (Hindi)</option>
                  <option value="hinglish">Hinglish</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Close Assistant"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {activeReport && activeReport.parameters && activeReport.parameters.length > 0 && (
            <div className="px-3.5 py-2 bg-[#141417] border-b border-white/[0.08] flex items-center justify-between text-[11px]">
              <span className="text-zinc-400 truncate max-w-[160px]">
                Report: <span className="text-white font-mono font-medium">{activeReport.file_name}</span>
              </span>
              <div className="flex items-center gap-1.5">
                <span className="text-zinc-400 font-medium">Focus:</span>
                <select
                  value={selectedParamId}
                  onChange={(e) => setSelectedParamId(e.target.value)}
                  className="bg-white/[0.06] text-white border border-white/[0.11] rounded-md px-1.5 py-0.5 text-[10.5px] font-medium focus:outline-none [&>option]:bg-[#141417]"
                >
                  <option value="">All Parameters</option>
                  {activeReport.parameters.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.test_name} ({p.classification_status})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="px-3.5 py-1.5 bg-[#0F0F11]/80 border-b border-white/[0.07] flex items-center gap-1.5 text-[10.5px] text-zinc-400 font-medium">
            <ShieldAlert className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
            <span>AI explains. Deterministic rules classify. Doctors diagnose.</span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3.5 text-xs bg-[#0A0A0B]">
            {messages.map((msg, index) => (
              <div
                key={index}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs ${
                    msg.role === 'user'
                      ? 'bg-white text-zinc-950 font-medium rounded-tr-none'
                      : 'bg-[#0E1522] border border-white/[0.09] text-zinc-100 rounded-tl-none'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
                  ) : (
                    <RichClinicalMessage content={msg.content} compact />
                  )}

                  {msg.sources && msg.sources.length > 0 && (
                    <div className="mt-2.5 pt-2 border-t border-white/[0.08] space-y-1">
                      <div className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider font-mono">
                        Sources
                      </div>
                      {msg.sources.map((src, sIdx) => (
                        <a
                          key={sIdx}
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1 text-[10.5px] text-zinc-300 font-medium hover:underline"
                        >
                          <span>{src.name}</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {isLoading && (
              <div className="flex items-center gap-2 text-xs text-zinc-400 p-2">
                <Loader2 className="w-4 h-4 text-zinc-300 animate-spin" />
                <span className="italic">Preparing structured explanation…</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="px-3 py-2 bg-[#0F0F11] border-t border-white/[0.07] flex gap-1.5 overflow-x-auto">
            {quickPrompts.map((prompt, pIdx) => (
              <button
                key={pIdx}
                type="button"
                onClick={() => void handleSendMessage(prompt)}
                disabled={isLoading}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.10] border border-white/[0.10] text-[10.5px] text-zinc-200 font-medium cursor-pointer transition-colors"
              >
                {prompt}
              </button>
            ))}
          </div>

          <div className="p-3 bg-[#121215] border-t border-white/[0.08] flex items-center gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendMessage();
                }
              }}
              placeholder={
                selectedLang === 'hi'
                  ? 'अपनी रिपोर्ट या टेस्ट के बारे में पूछें…'
                  : selectedLang === 'hinglish'
                  ? 'Apni report ya test ke baare mein poochein…'
                  : 'Ask about report terminology or doctor questions…'
              }
              className="flex-1 bg-white/[0.05] border border-white/[0.11] focus:border-zinc-400 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none"
              disabled={isLoading}
            />
            <button
              type="button"
              onClick={() => void handleSendMessage()}
              disabled={isLoading || !input.trim()}
              className="p-2 rounded-xl bg-white text-zinc-950 disabled:opacity-40 hover:bg-white cursor-pointer transition-colors"
              aria-label="Send message"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
