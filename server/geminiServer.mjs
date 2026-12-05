import crypto from 'node:crypto';
import http from 'node:http';
import { GoogleGenAI, Modality } from '@google/genai';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || process.env.GEMINI_SERVER_PORT || 8002);
const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const IS_PROD =
  process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER) || Boolean(process.env.PORT);

const ENV_MODEL = (process.env.GEMINI_MODEL || '').trim();
const LIVE_MODEL =
  (process.env.GEMINI_LIVE_MODEL || '').trim() || 'gemini-2.5-flash-native-audio-preview-12-2025';
const SIDECAR_SECRET = (process.env.GEMINI_SIDECAR_SECRET || '').trim();

const BASE_MODEL_CANDIDATES = [
  ...(ENV_MODEL ? [ENV_MODEL] : []),
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
];
const CHAT_MODEL_CANDIDATES = Array.from(new Set(BASE_MODEL_CANDIDATES));
const MAPS_MODEL_CANDIDATES = Array.from(new Set(BASE_MODEL_CANDIDATES));
const EXTRACT_MODEL_CANDIDATES = Array.from(new Set(BASE_MODEL_CANDIDATES));

const PROD_ALLOWED_ORIGINS = [
  'https://lablens-ai-frontend-three.vercel.app',
  'https://lablens-ai-frontend-nlmcqxu8s-dakshmehra817-6203.vercel.app',
];
const DEV_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5173',
];
const PREVIEW_ORIGIN_REGEX = /^https:\/\/lablens-ai-frontend(?:-[a-zA-Z0-9-]+)?\.vercel\.app$/;
const ALLOWED_EXTRACT_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/jpg', 'image/png']);
const MAX_EXTRACT_BASE64_BYTES = 21 * 1024 * 1024;
const WS_MAX_CONNECTIONS_PER_IP = 4;
const WS_SESSION_MAX_MS = 10 * 60 * 1000;

const rateBuckets = new Map();
const activeWsByIp = new Map();

function getConfiguredOrigins() {
  const configured = [
    ...PROD_ALLOWED_ORIGINS,
    ...(!IS_PROD ? DEV_ALLOWED_ORIGINS : []),
    ...(process.env.FRONTEND_URL || '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean),
    ...(process.env.CORS_ORIGINS || '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  ];
  return configured;
}

function isOriginAllowed(reqOrigin) {
  if (!reqOrigin) return false;
  const normalized = reqOrigin.trim().replace(/\/+$/, '');
  return getConfiguredOrigins().includes(normalized) || PREVIEW_ORIGIN_REGEX.test(normalized);
}

function resolveAllowedOrigin(reqOrigin) {
  if (reqOrigin && isOriginAllowed(reqOrigin)) {
    return reqOrigin.trim().replace(/\/+$/, '');
  }
  return PROD_ALLOWED_ORIGINS[0];
}

function hasValidSidecarSecret(req) {
  if (!SIDECAR_SECRET) return false;
  const raw = req.headers['x-sidecar-secret'];
  const headerVal = typeof raw === 'string' ? raw.trim() : '';
  if (!headerVal) return false;
  const a = Buffer.from(headerVal, 'utf8');
  const b = Buffer.from(SIDECAR_SECRET, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function resolveClientIp(req) {
  const cfIp = typeof req.headers['cf-connecting-ip'] === 'string' ? req.headers['cf-connecting-ip'].trim() : '';
  if (cfIp) return cfIp;
  const xff = typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'] : '';
  if (xff) {
    const parts = xff.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return req.socket?.remoteAddress || 'unknown';
}

function isRateLimited(scope, ip, limit, windowMs = 60_000) {
  if (rateBuckets.size >= 10_000) {
    rateBuckets.clear();
  }
  const key = `${scope}:${ip}`;
  const now = Date.now();
  const prev = rateBuckets.get(key) || [];
  const active = prev.filter((ts) => now - ts < windowMs);
  if (active.length >= limit) {
    rateBuckets.set(key, active);
    return true;
  }
  active.push(now);
  rateBuckets.set(key, active);
  return false;
}

async function generateWithFallback(ai, models, contents, config) {
  let lastErr = null;
  for (const model of models) {
    try {
      const response = await ai.models.generateContent({ model, contents, config });
      return { response, model };
    } catch (err) {
      lastErr = err;
      const msg = String(err?.message || err || '');
      const isTransient =
        /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|not found|404/i.test(msg);
      if (!isTransient) throw err;
    }
  }
  throw lastErr || new Error('All Gemini model candidates are temporarily unavailable.');
}

function createClient() {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (process.env.GEMINI_AISTUDIO_HEADER === 'true') {
    return new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return new GoogleGenAI({ apiKey });
}

function getLanguageDirective(lang) {
  if (lang === 'hi') {
    return (
      'CRITICAL LANGUAGE RULE: Write your ENTIRE response in clear, natural Hindi (Devanagari script — हिंदी). ' +
      'Every heading (##), subheading (###), explanation, bullet point, and doctor question MUST be in Hindi (you may keep standard lab test abbreviations like HbA1c, LDL, TSH in parentheses for clarity).'
    );
  }
  if (lang === 'hinglish') {
    return (
      'CRITICAL LANGUAGE RULE: Write your ENTIRE response in friendly, clear Hinglish (Hindi written in Roman/Latin script mixed with simple medical terms, e.g. "Aapke report mein...", "## Report Ka Summary", "### Doctor Se Poochein"). ' +
      'Every heading, subheading, and bullet must follow Hinglish style.'
    );
  }
  return 'CRITICAL LANGUAGE RULE: Write your entire response in clear, accessible English.';
}

function buildClinicalSystemInstruction(lang, reportContext) {
  const langRule = getLanguageDirective(lang);
  const contextBlock = reportContext
    ? `\n\nACTIVE PATIENT REPORT CONTEXT (use ONLY these real values; NEVER invent values not listed here):\n${reportContext}`
    : '\n\nNo specific lab report values were attached to this message. Give general evidence-based laboratory education without inventing patient numbers.';

  return [
    'You are LabLens Educational Companion, an evidence-based laboratory report explainer.',
    'SAFETY DOCTRINE: AI explains. Deterministic rules classify. Doctors diagnose. NEVER diagnose a disease, NEVER prescribe or adjust medications, and NEVER fabricate lab measurements.',
    langRule,
    'FORMATTING RULES (STRICT):',
    '- Always organize your answer using clean Markdown headings (`## Main Section`) and subheadings (`### Subsection`).',
    '- Typical structure: `## Overview` (or translated equivalent), `### Key Biomarker Explanation`, `### Common Non-Disease Factors`, and `### Questions to Ask Your Doctor`.',
    '- Use concise bullet lists (`- **Bold Term**: clear explanation`) for readability.',
    '- Keep paragraphs short (2-3 sentences max) and empathetic.',
    contextBlock,
  ].join('\n');
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload, reqOrigin = '') {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin',
  };
  if (reqOrigin && isOriginAllowed(reqOrigin)) {
    headers['Access-Control-Allow-Origin'] = resolveAllowedOrigin(reqOrigin);
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-Sidecar-Secret';
  }
  res.writeHead(statusCode, headers);
  res.end(JSON.stringify(payload));
}

async function handleChat(req, res, origin = '') {
  const ai = createClient();
  if (!ai) {
    return sendJson(res, 503, {
      error: 'GEMINI_API_KEY is not configured on the server.',
      code: 'GEMINI_UNAVAILABLE',
    }, origin);
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, 400, { error: err.message }, origin);
  }

  const message = typeof body.message === 'string' ? body.message.trim().slice(0, 2000) : '';
  if (!message) {
    return sendJson(res, 400, { error: 'Message is required.' }, origin);
  }

  const lang = ['en', 'hi', 'hinglish'].includes(body.language) ? body.language : 'en';
  const useSearch = Boolean(body.useGoogleSearch);
  const history = Array.isArray(body.history) ? body.history.slice(-10) : [];
  const reportContext =
    typeof body.reportContext === 'string' ? body.reportContext.slice(0, 6000) : '';

  const contents = [];
  for (const item of history) {
    if (!item || typeof item.content !== 'string' || !item.content.trim()) continue;
    contents.push({
      role: item.role === 'assistant' || item.role === 'model' ? 'model' : 'user',
      parts: [{ text: item.content.slice(0, 3000) }],
    });
  }
  contents.push({ role: 'user', parts: [{ text: message }] });

  const config = {
    systemInstruction: buildClinicalSystemInstruction(lang, reportContext),
    temperature: 0.35,
  };
  if (useSearch) {
    config.tools = [{ googleSearch: {} }];
  }

  try {
    let result;
    let groundedSuccess = false;
    if (useSearch) {
      try {
        result = await generateWithFallback(ai, CHAT_MODEL_CANDIDATES, contents, config);
        groundedSuccess = true;
      } catch (searchErr) {
        console.warn('[GeminiServer] Google Search grounding unavailable, retrying standard chat:', searchErr?.message || searchErr);
        const fallbackConfig = { ...config };
        delete fallbackConfig.tools;
        result = await generateWithFallback(ai, CHAT_MODEL_CANDIDATES, contents, fallbackConfig);
      }
    } else {
      result = await generateWithFallback(ai, CHAT_MODEL_CANDIDATES, contents, config);
    }

    const { response, model: usedModel } = result;
    const reply = response.text || '';
    const groundingChunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const webSources = [];
    const seen = new Set();
    for (const chunk of groundingChunks) {
      const web = chunk?.web;
      if (web?.uri && !seen.has(web.uri)) {
        seen.add(web.uri);
        webSources.push({
          source_id: `WEB_${webSources.length + 1}`,
          name: web.title || 'Verified Medical Web Reference',
          organization: (() => {
            try {
              return new URL(web.uri).hostname.replace(/^www\./, '');
            } catch {
              return 'Web Grounding';
            }
          })(),
          url: web.uri,
          trust_tier: 'web_grounding',
          description: 'Retrieved via Google Search Grounding',
        });
      }
    }

    return sendJson(res, 200, {
      reply,
      sources: webSources,
      grounded: groundedSuccess && webSources.length > 0,
      model: usedModel,
      language: lang,
    }, origin);
  } catch (err) {
    console.error('[GeminiServer] /api/gemini/chat error:', err?.message || err);
    return sendJson(res, 502, {
      error: err?.message || 'Gemini chat request failed.',
    }, origin);
  }
}

async function handleMapsGrounding(req, res, origin = '') {
  const ai = createClient();
  if (!ai) {
    return sendJson(res, 503, {
      error: 'GEMINI_API_KEY is not configured on the server.',
      code: 'GEMINI_UNAVAILABLE',
    }, origin);
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, 400, { error: err.message }, origin);
  }

  const query = typeof body.query === 'string' ? body.query.trim().slice(0, 400) : '';
  const lat = Number(body.latitude);
  const lng = Number(body.longitude);

  if (!query) {
    return sendJson(res, 400, { error: 'Query is required.' }, origin);
  }

  const config = {
    systemInstruction:
      'You are a healthcare facility navigator using Google Maps grounding. Recommend real, verified nearby hospitals, clinics, or diagnostic specialists relevant to the user query and coordinates. Structure your answer with crisp Markdown headings (`##` and `###`) and concise bullet points. Never diagnose conditions.',
    tools: [{ googleMaps: {} }],
  };

  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    config.toolConfig = {
      retrievalConfig: {
        latLng: { latitude: lat, longitude: lng },
      },
    };
  }

  try {
    const { response, model: usedModel } = await generateWithFallback(
      ai,
      MAPS_MODEL_CANDIDATES,
      query,
      config
    );

    const text = response.text || '';
    const groundingChunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const places = [];
    const seen = new Set();

    for (const chunk of groundingChunks) {
      const m = chunk?.maps;
      if (m && (m.uri || m.title)) {
        const key = m.uri || m.title;
        if (!seen.has(key)) {
          seen.add(key);
          places.push({
            title: m.title || 'Healthcare Facility',
            uri: m.uri || '',
            placeId: m.placeId || '',
          });
        }
      }
    }

    return sendJson(res, 200, {
      reply: text,
      places,
      model: usedModel,
    }, origin);
  } catch (err) {
    console.error('[GeminiServer] /api/gemini/maps-grounding error:', err?.message || err);
    return sendJson(res, 502, {
      error: err?.message || 'Gemini Maps grounding request failed.',
    }, origin);
  }
}

async function handleExtractReport(req, res, origin = '') {
  if ((SIDECAR_SECRET || IS_PROD) && !hasValidSidecarSecret(req)) {
    return sendJson(res, 403, { error: 'Forbidden: internal sidecar authentication required.' }, origin);
  }

  const ai = createClient();
  if (!ai) {
    return sendJson(res, 503, {
      error: 'GEMINI_API_KEY is not configured on the server.',
      code: 'GEMINI_UNAVAILABLE',
    }, origin);
  }

  let body;
  try {
    // Allow up to 22 MB JSON payload to accommodate base64-encoded PDFs up to 15 MB
    body = await readJsonBody(req, 22 * 1024 * 1024);
  } catch (err) {
    return sendJson(res, 400, { error: err.message }, origin);
  }

  const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64.trim() : '';
  const mimeType = typeof body.mimeType === 'string' && body.mimeType.trim()
    ? body.mimeType.trim().toLowerCase()
    : 'application/pdf';

  if (!fileBase64 || fileBase64.length > MAX_EXTRACT_BASE64_BYTES) {
    return sendJson(res, 400, { error: 'Valid fileBase64 within size limit is required.' }, origin);
  }
  if (!ALLOWED_EXTRACT_MIMES.has(mimeType)) {
    return sendJson(res, 400, { error: 'Unsupported MIME type for extraction.' }, origin);
  }

  const prompt = [
    'You are a strict Clinical Pathology OCR & Document Authenticity Engine.',
    '1. First, determine if this document/image is an authentic medical laboratory or health report.',
    '   - If it is clearly a Resume/CV, Academic Marksheet/Transcript, Commercial Tax Invoice, Boarding Pass, or Random Non-Medical Photo, set is_medical_report=false and explain in rejection_reason.',
    '   - If it IS a medical lab report, blood test, pathology report, urine/thyroid/lipid/CBC/biochemistry/health checkup report (even if formatted with multi-column tables, method notes, or scanned pages), set is_medical_report=true.',
    '2. Extract ALL printed laboratory test parameters accurately from EVERY page of the document.',
    '   - NEVER invent or guess missing numeric values or reference ranges. If a reference range is not printed for a test, set reference_range_raw to null.',
    '   - Preserve exact numeric values and units as printed (e.g., "13.8", "g/dL", "12.0 - 15.5", "< 100", "Up to 200").',
    'Return ONLY valid JSON matching this schema:',
    '{',
    '  "is_medical_report": boolean,',
    '  "rejection_reason": string | null,',
    '  "lab_name": string | null,',
    '  "report_date": "YYYY-MM-DD" | null,',
    '  "extracted_text_summary": string,',
    '  "parameters": [',
    '    {',
    '      "test_name": string,',
    '      "raw_value": string,',
    '      "unit": string | null,',
    '      "reference_range_raw": string | null,',
    '      "raw_text": string,',
    '      "ocr_confidence": number',
    '    }',
    '  ]',
    '}',
  ].join('\n');

  const contents = [
    {
      role: 'user',
      parts: [
        { inlineData: { mimeType, data: fileBase64 } },
        { text: prompt },
      ],
    },
  ];

  const config = {
    responseMimeType: 'application/json',
    temperature: 0.0,
  };

  try {
    const { response, model: usedModel } = await generateWithFallback(
      ai,
      EXTRACT_MODEL_CANDIDATES,
      contents,
      config
    );

    const rawText = (response.text || '').trim();
    const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const parsed = JSON.parse(cleaned || '{}');
    return sendJson(res, 200, { ...parsed, model: usedModel }, origin);
  } catch (err) {
    console.error('[GeminiServer] /api/gemini/extract-report error:', err?.message || err);
    return sendJson(res, 502, {
      error: err?.message || 'Multimodal report extraction failed.',
    }, origin);
  }
}

const server = http.createServer(async (req, res) => {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  const internalAuthorized = hasValidSidecarSecret(req);
  if (req.method === 'OPTIONS') {
    if (!origin || !isOriginAllowed(origin)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Origin not allowed.' }));
      return;
    }
    res.writeHead(204, {
      'Access-Control-Allow-Origin': resolveAllowedOrigin(origin),
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sidecar-Secret',
      'Access-Control-Max-Age': '600',
      Vary: 'Origin',
    });
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/health' || url.pathname === '/api/gemini/health')) {
    return sendJson(res, 200, {
      ok: true,
      service: 'LabLens Gemini AI Sidecar',
      configured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
      model: CHAT_MODEL_CANDIDATES[0],
      liveModel: LIVE_MODEL,
    }, origin);
  }

  if (origin && !isOriginAllowed(origin) && !internalAuthorized) {
    return sendJson(res, 403, { error: 'Origin not allowed.' }, '');
  }

  if (IS_PROD && !origin && !internalAuthorized) {
    return sendJson(res, 403, { error: 'Forbidden: missing authorized origin or internal credential.' }, '');
  }

  const clientIp = resolveClientIp(req);

  if (req.method === 'POST' && url.pathname === '/api/gemini/chat') {
    if (isRateLimited('chat', clientIp, 20)) {
      return sendJson(res, 429, { error: 'Too many chat requests. Please wait a minute and retry.' }, origin);
    }
    return handleChat(req, res, origin);
  }

  if (req.method === 'POST' && url.pathname === '/api/gemini/maps-grounding') {
    if (isRateLimited('maps', clientIp, 15)) {
      return sendJson(res, 429, { error: 'Too many maps requests. Please wait a minute and retry.' }, origin);
    }
    return handleMapsGrounding(req, res, origin);
  }

  if (req.method === 'POST' && url.pathname === '/api/gemini/extract-report') {
    if (isRateLimited('extract', clientIp, 15)) {
      return sendJson(res, 429, { error: 'Too many extraction requests. Please wait a minute and retry.' }, origin);
    }
    return handleExtractReport(req, res, origin);
  }

  return sendJson(res, 404, { error: 'Not found' }, origin);
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url || '/', `http://${HOST}:${PORT}`);
  const origin = typeof request.headers.origin === 'string' ? request.headers.origin : '';
  const internalAuthorized = hasValidSidecarSecret(request);
  const originOk = isOriginAllowed(origin) || internalAuthorized || (!IS_PROD && !origin);
  const clientIp = resolveClientIp(request);
  const currentWsCount = activeWsByIp.get(clientIp) || 0;

  if (url.pathname !== '/ws/gemini-live') {
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  if (!originOk) {
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  if (currentWsCount >= WS_MAX_CONNECTIONS_PER_IP) {
    socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit('connection', ws, request, url);
  });
});

wss.on('connection', async (ws, req, url) => {
  const clientIp = resolveClientIp(req);
  activeWsByIp.set(clientIp, (activeWsByIp.get(clientIp) || 0) + 1);
  const sessionTimer = setTimeout(() => {
    try {
      ws.close(1000, 'Session timeout');
    } catch {
      // ignore
    }
  }, WS_SESSION_MAX_MS);
  const ai = createClient();
  if (!ai) {
    ws.send(JSON.stringify({ type: 'error', message: 'GEMINI_API_KEY is not configured.' }));
    ws.close();
    return;
  }

  const lang = url.searchParams.get('lang') || 'en';
  let liveSession = null;
  let closed = false;

  const safeSend = (obj) => {
    if (!closed && ws.readyState === 1) {
      ws.send(JSON.stringify(obj));
    }
  };

  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString('utf8'));
    } catch {
      return;
    }

    if (msg.type === 'start' && !liveSession) {
      const selectedLang = ['en', 'hi', 'hinglish'].includes(msg.language) ? msg.language : lang;
      const reportContext =
        typeof msg.reportContext === 'string' ? msg.reportContext.slice(0, 4000) : '';
      const systemText = [
        'You are LabLens Live Voice Companion, a calm, clear laboratory report educational guide.',
        'AI explains. Deterministic rules classify. Doctors diagnose. Never diagnose or prescribe.',
        getLanguageDirective(selectedLang),
        'Speak naturally in short, helpful sentences suited for voice conversation.',
        reportContext ? `Active report context:\n${reportContext}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      try {
        liveSession = await ai.live.connect({
          model: LIVE_MODEL,
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
            },
            systemInstruction: systemText,
            inputAudioTranscription: {},
            outputAudioTranscription: {},
          },
          callbacks: {
            onopen: () => {
              safeSend({ type: 'ready' });
            },
            onmessage: (serverMsg) => {
              const sc = serverMsg?.serverContent;
              if (!sc) return;

              if (sc.interrupted) {
                safeSend({ type: 'interrupted' });
              }

              if (sc.inputTranscription?.text) {
                safeSend({ type: 'input_transcript', text: sc.inputTranscription.text });
              }

              if (sc.outputTranscription?.text) {
                safeSend({ type: 'output_transcript', text: sc.outputTranscription.text });
              }

              const parts = sc.modelTurn?.parts || [];
              for (const part of parts) {
                if (part?.inlineData?.data && part?.inlineData?.mimeType?.startsWith('audio/pcm')) {
                  safeSend({
                    type: 'audio',
                    data: part.inlineData.data,
                    mimeType: part.inlineData.mimeType,
                  });
                }
              }

              if (sc.turnComplete) {
                safeSend({ type: 'turn_complete' });
              }
            },
            onerror: (err) => {
              safeSend({
                type: 'error',
                message: err?.message || 'Live voice session encountered an error.',
              });
            },
            onclose: () => {
              safeSend({ type: 'closed' });
            },
          },
        });
      } catch (err) {
        safeSend({
          type: 'error',
          message: err?.message || 'Unable to connect to Gemini Live Audio.',
        });
      }
      return;
    }

    if (msg.type === 'audio' && liveSession && typeof msg.data === 'string') {
      try {
        liveSession.sendRealtimeInput({
          audio: {
            data: msg.data,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } catch {
        // ignore dropped frame if closing
      }
      return;
    }

    if (msg.type === 'text' && liveSession && typeof msg.text === 'string' && msg.text.trim()) {
      try {
        liveSession.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: msg.text.trim() }] }],
          turnComplete: true,
        });
      } catch {
        // ignore
      }
      return;
    }

    if (msg.type === 'stop') {
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        liveSession = null;
      }
      ws.close();
    }
  });

  ws.on('close', () => {
    closed = true;
    clearTimeout(sessionTimer);
    const remaining = Math.max(0, (activeWsByIp.get(clientIp) || 1) - 1);
    if (remaining === 0) activeWsByIp.delete(clientIp);
    else activeWsByIp.set(clientIp, remaining);
    if (liveSession) {
      try {
        liveSession.close();
      } catch {
        // ignore
      }
      liveSession = null;
    }
  });
});

server.listen(PORT, HOST, () => {
  console.log(`[LabLens] Gemini AI & Live Voice sidecar listening on http://${HOST}:${PORT}`);
});
