import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Sparkles,
  Send,
  Trash2,
  ExternalLink,
  ShieldAlert,
  Loader2,
  Globe,
  FileText,
  BookOpen,
  Search,
  Mic,
  MicOff,
  PhoneOff,
  Volume2,
} from 'lucide-react';
import { ApiClient } from '../../lib/api';
import { getGeminiHttpUrl, getGeminiLiveWsUrl } from '../../lib/gemini';
import { Report, ChatMessage } from '../../types';
import { KnowledgeHubView } from '../knowledge_hub/KnowledgeHubView';
import { RichClinicalMessage } from '../../components/RichClinicalMessage';

interface ChatViewProps {
  reports: Report[];
  activeReport: Report | null;
  currentLang: string;
  onLanguageChange?: (lang: string) => void;
}

const LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  hi: 'हिंदी (Hindi)',
  hinglish: 'Hinglish',
};

function buildReportContextString(report: Report | null, paramId: string): string {
  if (!report) return '';
  const params = report.parameters || [];
  const filtered = paramId ? params.filter((p) => p.id === paramId) : params;
  const lines = [
    `Report File: ${report.file_name}`,
    `Report Date: ${report.report_date || report.created_at?.slice(0, 10) || 'Unknown'}`,
    report.lab_name ? `Laboratory: ${report.lab_name}` : '',
    'Extracted Parameters:',
    ...filtered.slice(0, 45).map((p) => {
      const rangeStr =
        p.range_low !== undefined && p.range_high !== undefined
          ? `Ref: ${p.range_low}–${p.range_high}`
          : p.reference_range_raw
          ? `Ref: ${p.reference_range_raw}`
          : 'Ref: not printed';
      const valStr =
        p.numeric_value !== undefined && p.numeric_value !== null
          ? `${p.numeric_value} ${p.unit || ''}`.trim()
          : `${p.raw_value || 'N/A'} ${p.unit || ''}`.trim();
      return `- ${p.test_name}: ${valStr} | ${rangeStr} | Status: ${p.classification_status}`;
    }),
  ].filter(Boolean);
  return lines.join('\n');
}

function getWelcomeMessage(lang: string): string {
  if (lang === 'hi') {
    return [
      '## लैबलेंस (LabLens) शैक्षिक सहायक में आपका स्वागत है',
      'मैं आपकी लैब रिपोर्ट को सरल भाषा में समझने में आपकी मदद करता हूँ।',
      '### मैं कैसे मदद कर सकता हूँ',
      '- **टेस्ट का अर्थ**: किसी भी ब्लड या लैब पैरामीटर का स्पष्ट विवरण।',
      '- **रेफरेंस रेंज**: सामान्य सीमा से ऊपर या नीचे होने के गैर-रोग कारण।',
      '- **डॉक्टर के लिए प्रश्न**: अगली अपॉइंटमेंट के लिए तैयार सवाल।',
      '> नोट: AI केवल जानकारी समझाता है; निदान (diagnosis) केवल डॉक्टर करते हैं।',
    ].join('\n');
  }
  if (lang === 'hinglish') {
    return [
      '## Ask LabLens Mein Aapka Swagat Hai',
      'Main aapki laboratory report ko aasaan bhasha mein samajhne mein madad karta hoon.',
      '### Main Kaise Help Kar Sakta Hoon',
      '- **Lab Test Meaning**: Har biomarker ka simple explanation.',
      '- **Reference Range Clarity**: Printed normal range aur non-disease factors.',
      '- **Doctor Visit Questions**: Apne doctor se poochne ke liye smart questions.',
      '> Note: AI sirf educational explanation deta hai — diagnosis sirf doctor karte hain.',
    ].join('\n');
  }
  return [
    '## Welcome to Ask LabLens',
    'I am your evidence-linked laboratory report companion. Ask me about any biomarker, printed reference interval, or how to prepare for your upcoming doctor visit.',
    '### How I Can Help',
    '- **Clear Explanations**: Plain-language breakdowns of CBC, Lipid, LFT, KFT, Thyroid, HbA1c, and Vitamin panels.',
    '- **Context Factors**: Hydration, fasting status, timing, and lab-method factors that influence readings.',
    '- **Visit Preparation**: Focused, clinical questions tailored to your real uploaded reports.',
    '> Medical Safety Doctrine: AI explains. Deterministic rules classify. Doctors diagnose.',
  ].join('\n');
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return window.btoa(binary);
}

function base64ToInt16Array(b64: string): Int16Array {
  const binary = window.atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

export const ChatView: React.FC<ChatViewProps> = ({
  reports,
  activeReport,
  currentLang,
  onLanguageChange,
}) => {
  const [subTab, setSubTab] = useState<'chat' | 'voice' | 'resources'>('chat');
  const [selectedLang, setSelectedLang] = useState(currentLang || 'en');
  const [useGoogleSearch, setUseGoogleSearch] = useState<boolean>(true);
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
      content: getWelcomeMessage(currentLang || 'en'),
      sources: [
        {
          source_id: 'MEDLINEPLUS_GUIDE',
          name: 'MedlinePlus Guide to Understanding Lab Results',
          organization: 'National Library of Medicine (NIH)',
          url: 'https://medlineplus.gov/lab-tests/how-to-understand-your-lab-results/',
        },
      ],
    },
  ]);

  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [selectedReportId, setSelectedReportId] = useState<string>(
    activeReport?.id || (reports[0]?.id ?? '')
  );
  const [selectedParamId, setSelectedParamId] = useState<string>('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Live Voice Companion (Gemini 3.8 Live) state
  const [voiceState, setVoiceState] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceTranscripts, setVoiceTranscripts] = useState<
    Array<{ speaker: 'user' | 'assistant'; text: string }>
  >([]);
  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeAudioSourcesRef = useRef<AudioBufferSourceNode[]>([]);

  useEffect(() => {
    if (currentLang && currentLang !== selectedLang) {
      setSelectedLang(currentLang);
    }
  }, [currentLang]);

  const handleLanguageSelect = (lang: string) => {
    setSelectedLang(lang);
    onLanguageChange?.(lang);
    // Update welcome greeting if conversation hasn't started yet
    setMessages((prev) => {
      if (prev.length === 1 && prev[0].role === 'assistant') {
        return [{ ...prev[0], content: getWelcomeMessage(lang) }];
      }
      return prev;
    });
  };

  const currentSelectedReport = useMemo(
    () => reports.find((r) => r.id === selectedReportId) || activeReport,
    [reports, selectedReportId, activeReport]
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const stopVoiceSession = () => {
    try {
      wsRef.current?.send(JSON.stringify({ type: 'stop' }));
    } catch {
      // ignore
    }
    try {
      wsRef.current?.close();
    } catch {
      // ignore
    }
    wsRef.current = null;

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }
    activeAudioSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // ignore
      }
    });
    activeAudioSourcesRef.current = [];
    if (outputAudioCtxRef.current) {
      outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }
    nextStartTimeRef.current = 0;
    setVoiceState('idle');
  };

  useEffect(() => {
    return () => {
      stopVoiceSession();
    };
  }, []);

  const playPcm24kChunk = (base64Pcm: string) => {
    if (!outputAudioCtxRef.current) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      outputAudioCtxRef.current = new AudioCtx({ sampleRate: 24000 });
    }
    const ctx = outputAudioCtxRef.current;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const pcm16 = base64ToInt16Array(base64Pcm);
    const float32 = new Float32Array(pcm16.length);
    for (let i = 0; i < pcm16.length; i++) {
      float32[i] = pcm16[i] / 32768;
    }

    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.02, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + audioBuffer.duration;
    activeAudioSourcesRef.current.push(source);
    source.onended = () => {
      activeAudioSourcesRef.current = activeAudioSourcesRef.current.filter((s) => s !== source);
    };
  };

  const startVoiceSession = async () => {
    setVoiceError(null);
    const wsUrl = getGeminiLiveWsUrl(selectedLang);
    if (!wsUrl) {
      setVoiceError(
        'Live Voice Companion requires the Gemini Sidecar service and GEMINI_API_KEY configured with VITE_GEMINI_API_URL (or VITE_GEMINI_WS_URL). Standard text chat remains fully active.'
      );
      setVoiceState('error');
      return;
    }

    setVoiceState('connecting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      micStreamRef.current = stream;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'start',
            language: selectedLang,
            reportContext: buildReportContextString(currentSelectedReport, selectedParamId),
          })
        );
      };

      ws.onmessage = (event) => {
        let msg: any;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === 'ready') {
          setVoiceState('live');
          // Start 16kHz PCM microphone capture
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          const inCtx = new AudioCtx({ sampleRate: 16000 });
          inputAudioCtxRef.current = inCtx;
          const source = inCtx.createMediaStreamSource(stream);
          const processor = inCtx.createScriptProcessor(4096, 1, 1);

          processor.onaudioprocess = (ev) => {
            if (ws.readyState !== WebSocket.OPEN) return;
            const inputData = ev.inputBuffer.getChannelData(0);
            const pcm16 = new Int16Array(inputData.length);
            for (let i = 0; i < inputData.length; i++) {
              const s = Math.max(-1, Math.min(1, inputData[i]));
              pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
            }
            ws.send(
              JSON.stringify({
                type: 'audio',
                data: arrayBufferToBase64(pcm16.buffer),
              })
            );
          };

          source.connect(processor);
          processor.connect(inCtx.destination);
        } else if (msg.type === 'audio' && msg.data) {
          playPcm24kChunk(msg.data);
        } else if (msg.type === 'interrupted') {
          activeAudioSourcesRef.current.forEach((src) => {
            try {
              src.stop();
            } catch {
              // ignore
            }
          });
          activeAudioSourcesRef.current = [];
          nextStartTimeRef.current = 0;
        } else if (msg.type === 'input_transcript' && msg.text) {
          setVoiceTranscripts((prev) => [...prev.slice(-20), { speaker: 'user', text: msg.text }]);
        } else if (msg.type === 'output_transcript' && msg.text) {
          setVoiceTranscripts((prev) => [
            ...prev.slice(-20),
            { speaker: 'assistant', text: msg.text },
          ]);
        } else if (msg.type === 'error') {
          setVoiceError(msg.message || 'Live voice connection encountered an error.');
          setVoiceState('error');
        } else if (msg.type === 'closed') {
          setVoiceState('idle');
        }
      };

      ws.onerror = () => {
        setVoiceError('Could not connect to Live Voice service.');
        setVoiceState('error');
      };
    } catch (err: any) {
      setVoiceError(
        err?.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow microphone access to use Live Voice.'
          : err?.message || 'Unable to start microphone capture.'
      );
      setVoiceState('error');
      stopVoiceSession();
    }
  };

  const handleSendMessage = async (textToSend?: string) => {
    const q = (textToSend || input).trim();
    if (!q || isLoading) return;

    setInput('');
    const newHistory = [...messages, { role: 'user' as const, content: q }];
    setMessages(newHistory);
    setIsLoading(true);

    try {
      const historyPayload: ChatMessage[] = newHistory
        .filter((_, idx) => idx > 0)
        .slice(0, -1)
        .map((m) => ({ role: m.role, content: m.content }));

      const reportContext = buildReportContextString(currentSelectedReport, selectedParamId);

      // Prefer Gemini sidecar chat when configured (Search Grounding + headings + language enforcement)
      let replied = false;
      const geminiChatUrl = getGeminiHttpUrl('/api/gemini/chat');
      if (geminiChatUrl) {
        try {
          const geminiRes = await fetch(geminiChatUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: q,
              history: historyPayload,
              language: selectedLang,
              reportContext,
              useGoogleSearch,
            }),
          });
          if (geminiRes.ok) {
            const data = await geminiRes.json();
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
          // Fall through to deterministic FastAPI medical knowledge backend
        }
      }

      if (!replied) {
        const contextObj: any = {};
        if (selectedReportId) contextObj.report_id = selectedReportId;
        if (selectedParamId) contextObj.parameter_id = selectedParamId;
        const res = await ApiClient.sendChatMessage(q, historyPayload, contextObj, selectedLang);
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: res.reply,
            sources: res.sources,
          },
        ]);
      }
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: `## Connection Notice\nCould not fetch a response right now: ${err.message || 'Please try again.'}`,
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const clearChat = () => {
    setMessages([
      {
        role: 'assistant',
        content: getWelcomeMessage(selectedLang),
      },
    ]);
  };

  const suggestedPrompts = useMemo(() => {
    if (selectedLang === 'hi') {
      return [
        'मेरी रिपोर्ट का पूरा सारांश समझाएं',
        'Hemoglobin (हीमोग्लोबिन) का क्या अर्थ है?',
        'सामान्य टेस्ट वैल्यू क्यों बदल सकती है?',
        'डॉक्टर से कौन से प्रश्न पूछने चाहिए?',
      ];
    }
    if (selectedLang === 'hinglish') {
      return [
        'Meri report ka simple summary samjhao',
        'Hemoglobin aur CBC parameters ka kya matlab hai?',
        'Normal range se bahar aane ke non-disease reasons kya hain?',
        'Doctor se kaun se questions poochne chahiye?',
      ];
    }
    return [
      'Summarize my active report with headings',
      'What does Hemoglobin measure?',
      'Why can a normal lab test fluctuate?',
      'What questions should I ask my doctor?',
    ];
  }, [selectedLang]);

  return (
    <div className="space-y-4">
      {/* Sub-tab Mode Switcher + Always-Visible Language Selector */}
      <div className="bg-white border border-[#D3E2DC] rounded-2xl p-2 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('chat')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              subTab === 'chat'
                ? 'bg-[#0F5C4D] text-white shadow-xs'
                : 'text-[#4C625B] hover:text-[#11221E] hover:bg-[#EAF4F0]'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Ask LabLens Chat</span>
          </button>
          <button
            type="button"
            data-testid="chat-live-voice-tab"
            onClick={() => setSubTab('voice')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              subTab === 'voice'
                ? 'bg-[#0F5C4D] text-white shadow-xs'
                : 'text-[#4C625B] hover:text-[#11221E] hover:bg-[#EAF4F0]'
            }`}
          >
            <Mic className="w-4 h-4" />
            <span>Live Voice Companion</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('resources')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              subTab === 'resources'
                ? 'bg-[#0F5C4D] text-white shadow-xs'
                : 'text-[#4C625B] hover:text-[#11221E] hover:bg-[#EAF4F0]'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>Medical Resources</span>
          </button>
        </div>

        {/* High-Visibility Language Pill Bar */}
        <div
          data-testid="chat-language-selector"
          className="flex items-center gap-1.5 bg-[#EAF4F0] border border-[#0F5C4D]/35 rounded-xl px-2.5 py-1.5"
        >
          <Globe className="w-4 h-4 text-[#0F5C4D] shrink-0" />
          <span className="text-[11px] font-bold text-[#0F5C4D] whitespace-nowrap">Language:</span>
          <div className="flex items-center gap-1">
            {(['en', 'hi', 'hinglish'] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => handleLanguageSelect(code)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  selectedLang === code
                    ? 'bg-[#0F5C4D] text-white shadow-2xs'
                    : 'bg-white text-[#11221E] hover:bg-[#DCECE5]'
                }`}
              >
                {LANGUAGE_LABELS[code]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {subTab === 'resources' ? (
        <KnowledgeHubView />
      ) : subTab === 'voice' ? (
        <div className="rounded-2xl bg-white border border-[#D3E2DC] p-6 sm:p-8 shadow-2xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E4EFEA] pb-4">
            <div>
              <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#0F5C4D]">
                Gemini 3.8 Live · Real-Time Bidirectional Audio
              </div>
              <h2 className="text-xl font-extrabold text-[#11221E] mt-1">
                Hands-Free Voice Report Companion ({LANGUAGE_LABELS[selectedLang]})
              </h2>
              <p className="text-xs text-[#4C625B] mt-1">
                Speak naturally about your laboratory report. LabLens responds aloud with clear explanations in your selected language.
              </p>
            </div>

            {voiceState === 'live' || voiceState === 'connecting' ? (
              <button
                type="button"
                onClick={stopVoiceSession}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer self-start sm:self-auto"
              >
                <PhoneOff className="w-4 h-4" />
                <span>End Voice Session</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startVoiceSession()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F5C4D] hover:bg-[#0B463B] text-white text-xs font-bold cursor-pointer self-start sm:self-auto"
              >
                <Mic className="w-4 h-4" />
                <span>Start Live Voice</span>
              </button>
            )}
          </div>

          {voiceError && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900">
              {voiceError}
            </div>
          )}

          <div className="flex flex-col items-center justify-center py-8 px-4 rounded-2xl bg-[#F4F9F7] border border-[#D3E2DC] text-center space-y-3">
            <div
              className={`w-16 h-16 rounded-full flex items-center justify-center border-2 ${
                voiceState === 'live'
                  ? 'bg-[#0F5C4D] text-white border-[#5eead4] shadow-[0_0_28px_rgba(15,92,77,0.35)]'
                  : 'bg-white text-[#0F5C4D] border-[#C6DBD3]'
              }`}
            >
              {voiceState === 'connecting' ? (
                <Loader2 className="w-7 h-7 animate-spin" />
              ) : voiceState === 'live' ? (
                <Volume2 className="w-7 h-7" />
              ) : (
                <MicOff className="w-7 h-7" />
              )}
            </div>
            <div className="text-sm font-extrabold text-[#11221E]">
              {voiceState === 'live'
                ? 'Listening & Responding Live…'
                : voiceState === 'connecting'
                ? 'Connecting to Live Voice Companion…'
                : 'Ready to Start Voice Session'}
            </div>
            <p className="text-xs text-[#4C625B] max-w-md">
              {currentSelectedReport
                ? `Active context: ${currentSelectedReport.file_name} (${currentSelectedReport.parameters?.length || 0} parameters)`
                : 'General laboratory education mode (upload a report to discuss your personal biomarkers).'}
            </p>
          </div>

          {voiceTranscripts.length > 0 && (
            <div className="space-y-2 max-h-64 overflow-y-auto p-4 rounded-xl bg-[#FAFDFC] border border-[#DCE8E3]">
              <div className="text-[11px] font-mono font-bold uppercase text-[#0F5C4D]">
                Live Transcript
              </div>
              {voiceTranscripts.map((t, idx) => (
                <div
                  key={idx}
                  className={`text-xs p-2.5 rounded-xl ${
                    t.speaker === 'user'
                      ? 'bg-[#0F5C4D] text-white ml-8'
                      : 'bg-white border border-[#D3E2DC] text-[#11221E] mr-8'
                  }`}
                >
                  <span className="font-bold mr-1.5">
                    {t.speaker === 'user' ? 'You:' : 'LabLens:'}
                  </span>
                  {t.text}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="h-[calc(100vh-205px)] min-h-[520px] flex flex-col rounded-2xl bg-white border border-[#D3E2DC] overflow-hidden shadow-2xs">
          {/* Header */}
          <div className="p-4 bg-[#EEF6F3] border-b border-[#D3E2DC] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#0F5C4D] flex items-center justify-center text-white">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-[#11221E]">LabLens Assistant</h2>
                <p className="text-[11px] text-[#0F5C4D] font-mono font-semibold">
                  Structured Clinical Headings · {LANGUAGE_LABELS[selectedLang]}
                </p>
              </div>
            </div>

            {/* Context & Search Grounding Controls */}
            <div className="flex flex-wrap items-center gap-2">
              {reports.length > 0 && (
                <div className="flex items-center gap-1.5 bg-white border border-[#C6DBD3] rounded-xl px-2.5 py-1.5 text-xs">
                  <FileText className="w-3.5 h-3.5 text-[#0F5C4D]" />
                  <select
                    value={selectedReportId}
                    onChange={(e) => {
                      setSelectedReportId(e.target.value);
                      setSelectedParamId('');
                    }}
                    aria-label="Select active report context"
                    className="bg-transparent text-[#11221E] focus:outline-none cursor-pointer max-w-[155px] truncate font-semibold"
                  >
                    {reports.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.file_name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {currentSelectedReport?.parameters && currentSelectedReport.parameters.length > 0 && (
                <div className="flex items-center gap-1 bg-white border border-[#C6DBD3] rounded-xl px-2.5 py-1.5 text-xs">
                  <span className="text-[#4C625B] text-[11px] font-medium">Marker:</span>
                  <select
                    value={selectedParamId}
                    onChange={(e) => setSelectedParamId(e.target.value)}
                    aria-label="Focus specific lab parameter"
                    className="bg-transparent text-[#0F5C4D] focus:outline-none cursor-pointer max-w-[135px] truncate font-bold"
                  >
                    <option value="">All Parameters</option>
                    {currentSelectedReport.parameters.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.test_name} ({p.classification_status})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <button
                type="button"
                onClick={() => setUseGoogleSearch((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                  useGoogleSearch
                    ? 'bg-[#0F5C4D] text-white border-[#0F5C4D]'
                    : 'bg-white text-[#4C625B] border-[#C6DBD3]'
                }`}
                title="Toggle live Google Search medical citation grounding"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Web Citations {useGoogleSearch ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={clearChat}
                className="p-2 rounded-xl text-[#4C625B] hover:text-[#11221E] hover:bg-white border border-transparent hover:border-[#C6DBD3] transition-colors cursor-pointer"
                title="Reset conversation"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Medical Safety Doctrine Banner */}
          <div className="px-4 py-2 bg-[#F6FAF7] border-b border-[#DCE8E3] flex items-center gap-2 text-[11px] text-[#0F5C4D] font-mono font-bold">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-[#0F5C4D]" />
            <span>Medical Doctrine: AI explains. Deterministic rules classify. Doctors diagnose.</span>
          </div>

          {/* Message History */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 bg-white">
            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] sm:max-w-[78%] rounded-2xl p-4 text-[13px] ${
                    msg.role === 'user'
                      ? 'bg-[#0F5C4D] text-white font-medium rounded-tr-none shadow-sm'
                      : 'bg-[#F5FAF8] border border-[#CBE0D8] text-[#11221E] rounded-tl-none shadow-2xs'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
                  ) : (
                    <RichClinicalMessage content={msg.content} />
                  )}

                  {msg.sources && msg.sources.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-[#CBE0D8]">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-[#0F5C4D] mb-1.5 font-bold">
                        Supporting Medical Sources:
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {msg.sources.map((s, sIdx) => (
                          <a
                            key={sIdx}
                            href={s.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-[#C6DBD3] text-[11px] text-[#0F5C4D] font-bold hover:bg-[#EAF4F0]"
                          >
                            <span>
                              {s.name} ({s.organization})
                            </span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {isLoading && (
              <div className="flex items-center gap-2 text-xs text-[#4C625B] p-2">
                <Loader2 className="w-4 h-4 text-[#0F5C4D] animate-spin" />
                <span className="italic">Preparing structured clinical explanation…</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Suggested Prompts */}
          <div className="px-4 py-2.5 bg-[#F4F9F7] border-t border-[#DCE8E3] flex gap-2 overflow-x-auto">
            {suggestedPrompts.map((prompt, pIdx) => (
              <button
                key={pIdx}
                type="button"
                onClick={() => void handleSendMessage(prompt)}
                disabled={isLoading}
                className="shrink-0 px-3.5 py-1.5 rounded-xl bg-white hover:bg-[#EAF4F0] text-xs text-[#11221E] border border-[#C6DBD3] transition-colors cursor-pointer font-semibold"
              >
                {prompt}
              </button>
            ))}
          </div>

          {/* Input Area */}
          <div className="p-4 bg-white border-t border-[#D3E2DC] flex items-center gap-3">
            <textarea
              rows={1}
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
                  ? 'अपनी रिपोर्ट, किसी टेस्ट या डॉक्टर से पूछने वाले प्रश्नों के बारे में लिखें…'
                  : selectedLang === 'hinglish'
                  ? 'Apni report, kisi lab test ya doctor questions ke baare mein poochein…'
                  : 'Ask about lab test meaning, reference ranges, or doctor visit questions…'
              }
              className="flex-1 bg-[#F8FBFA] border border-[#C6DBD3] focus:border-[#0F5C4D] rounded-xl px-4 py-2.5 text-xs text-[#11221E] placeholder:text-[#5B746C] focus:outline-none resize-none font-medium"
              disabled={isLoading}
            />
            <button
              type="button"
              onClick={() => void handleSendMessage()}
              disabled={isLoading || !input.trim()}
              className="p-3 rounded-xl bg-[#0F5C4D] hover:bg-[#0B463B] text-white disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-sm cursor-pointer"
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
