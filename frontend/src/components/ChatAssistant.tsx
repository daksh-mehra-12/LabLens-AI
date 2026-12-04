import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Send,
  Sparkles,
  ExternalLink,
  ShieldAlert,
  Loader2,
  Globe,
} from 'lucide-react';
import { ApiClient } from '../lib/api';
import { getGeminiHttpUrl } from '../lib/gemini';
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
      const geminiChatUrl = getGeminiHttpUrl('/api/gemini/chat');
      if (geminiChatUrl) {
        try {
          const res = await fetch(geminiChatUrl, {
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
          className="group relative flex items-center justify-center w-12 h-12 rounded-2xl bg-[#0F5C4D] text-white shadow-[0_10px_28px_-6px_rgba(15,92,77,0.55)] border border-[#2ED3B7]/30 hover:bg-[#0B463B] hover:scale-105 active:scale-95 transition-all cursor-pointer"
        >
          <Sparkles className="w-5 h-5 text-[#7CEAD6]" />
        </button>
      )}

      {isOpen && (
        <div className="w-[92vw] sm:w-[440px] h-[590px] max-h-[85vh] flex flex-col rounded-2xl bg-white border border-[#C6DBD3] shadow-2xl overflow-hidden">
          {/* Header with High-Contrast Visible Language Selector */}
          <div className="p-3.5 bg-[#0A342C] border-b border-teal-400/20 flex items-center justify-between gap-2 text-white">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#125B4C] flex items-center justify-center text-teal-200 shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-white text-xs sm:text-sm truncate">
                  LabLens Assistant
                </h3>
                <div className="text-[10px] text-teal-200 font-mono truncate">
                  Structured Headings · Anti-Diagnosis
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Clearly Visible High-Contrast Language Selector */}
              <div className="flex items-center bg-white border border-teal-200 rounded-lg px-2 py-1 text-[11px] text-[#0F5C4D] font-bold shadow-2xs">
                <Globe className="w-3.5 h-3.5 text-[#0F5C4D] mr-1 shrink-0" />
                <select
                  aria-label="Assistant language"
                  value={selectedLang}
                  onChange={(e) => handleLangChange(e.target.value)}
                  className="bg-white text-[#0F5C4D] font-bold focus:outline-none cursor-pointer"
                >
                  <option value="en">English</option>
                  <option value="hi">हिंदी (Hindi)</option>
                  <option value="hinglish">Hinglish</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-lg text-teal-100 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Close Assistant"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {activeReport && activeReport.parameters && activeReport.parameters.length > 0 && (
            <div className="px-3 py-1.5 bg-[#EAF4F0] border-b border-[#CBE0D8] flex items-center justify-between text-[11px]">
              <span className="text-[#4C625B] truncate max-w-[160px]">
                Report: <span className="text-[#11221E] font-mono font-semibold">{activeReport.file_name}</span>
              </span>
              <div className="flex items-center gap-1">
                <span className="text-[#4C625B] font-medium">Focus:</span>
                <select
                  value={selectedParamId}
                  onChange={(e) => setSelectedParamId(e.target.value)}
                  className="bg-white text-[#11221E] border border-[#C6DBD3] rounded px-1.5 py-0.5 text-[10px] font-semibold focus:outline-none"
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

          <div className="px-3 py-1.5 bg-[#F4F9F7] border-b border-[#DCE8E3] flex items-center gap-1.5 text-[10px] text-[#0F5C4D] font-semibold">
            <ShieldAlert className="w-3.5 h-3.5 text-[#0F5C4D] shrink-0" />
            <span>AI explains. Deterministic rules classify. Doctors diagnose.</span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3.5 text-xs bg-[#FAFDFC]">
            {messages.map((msg, index) => (
              <div
                key={index}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs shadow-2xs ${
                    msg.role === 'user'
                      ? 'bg-[#0F5C4D] text-white font-medium rounded-tr-none'
                      : 'bg-white border border-[#CBE0D8] text-[#11221E] rounded-tl-none'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
                  ) : (
                    <RichClinicalMessage content={msg.content} compact />
                  )}

                  {msg.sources && msg.sources.length > 0 && (
                    <div className="mt-2.5 pt-2 border-t border-[#DCE8E3] space-y-1">
                      <div className="text-[10px] font-bold text-[#0F5C4D] uppercase tracking-wider font-mono">
                        Sources:
                      </div>
                      {msg.sources.map((src, sIdx) => (
                        <a
                          key={sIdx}
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1 text-[10px] text-[#0F5C4D] font-semibold hover:underline"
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
              <div className="flex items-center gap-2 text-xs text-[#4C625B] p-2">
                <Loader2 className="w-4 h-4 text-[#0F5C4D] animate-spin" />
                <span className="italic">Preparing structured explanation…</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="px-3 py-2 bg-[#EEF6F3] border-t border-[#DCE8E3] flex gap-1.5 overflow-x-auto">
            {quickPrompts.map((prompt, pIdx) => (
              <button
                key={pIdx}
                type="button"
                onClick={() => void handleSendMessage(prompt)}
                disabled={isLoading}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-white hover:bg-[#EAF4F0] border border-[#C6DBD3] text-[10.5px] text-[#11221E] font-semibold cursor-pointer"
              >
                {prompt}
              </button>
            ))}
          </div>

          <div className="p-3 bg-white border-t border-[#DCE8E3] flex items-center gap-2">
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
              className="flex-1 bg-[#F4F8F6] border border-[#C6DBD3] focus:border-[#0F5C4D] rounded-xl px-3 py-2 text-xs text-[#11221E] placeholder:text-[#5B746C] focus:outline-none"
              disabled={isLoading}
            />
            <button
              type="button"
              onClick={() => void handleSendMessage()}
              disabled={isLoading || !input.trim()}
              className="p-2 rounded-xl bg-[#0F5C4D] text-white disabled:opacity-40 hover:bg-[#0B463B] cursor-pointer"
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
