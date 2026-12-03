import http from 'node:http';
import { GoogleGenAI, Modality } from '@google/genai';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.GEMINI_SERVER_PORT || 8002);
const HOST = '127.0.0.1';

const CHAT_MODEL_CANDIDATES = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'];
const MAPS_MODEL_CANDIDATES = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'];
const EXTRACT_MODEL_CANDIDATES = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'];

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
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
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

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

async function handleChat(req, res) {
  const ai = createClient();
  if (!ai) {
    return sendJson(res, 503, {
      error: 'GEMINI_API_KEY is not configured on the server.',
      code: 'GEMINI_UNAVAILABLE',
    });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, 400, { error: err.message });
  }

  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message) {
    return sendJson(res, 400, { error: 'Message is required.' });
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
    });
  } catch (err) {
    console.error('[GeminiServer] /api/gemini/chat error:', err?.message || err);
    return sendJson(res, 502, {
      error: err?.message || 'Gemini chat request failed.',
    });
  }
}

async function handleMapsGrounding(req, res) {
  const ai = createClient();
  if (!ai) {
    return sendJson(res, 503, {
      error: 'GEMINI_API_KEY is not configured on the server.',
      code: 'GEMINI_UNAVAILABLE',
    });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, 400, { error: err.message });
  }

  const query = typeof body.query === 'string' ? body.query.trim() : '';
  const lat = Number(body.latitude);
  const lng = Number(body.longitude);

  if (!query) {
    return sendJson(res, 400, { error: 'Query is required.' });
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
    });
  } catch (err) {
    console.error('[GeminiServer] /api/gemini/maps-grounding error:', err?.message || err);
    return sendJson(res, 502, {
      error: err?.message || 'Gemini Maps grounding request failed.',
    });
  }
}

async function handleExtractReport(req, res) {
  const ai = createClient();
  if (!ai) {
    return sendJson(res, 503, {
      error: 'GEMINI_API_KEY is not configured on the server.',
      code: 'GEMINI_UNAVAILABLE',
    });
  }

  let body;
  try {
    // Allow up to 22 MB JSON payload to accommodate base64-encoded PDFs up to 15 MB
    body = await readJsonBody(req, 22 * 1024 * 1024);
  } catch (err) {
    return sendJson(res, 400, { error: err.message });
  }

  const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64.trim() : '';
  const mimeType = typeof body.mimeType === 'string' && body.mimeType.trim()
    ? body.mimeType.trim()
    : 'application/pdf';

  if (!fileBase64) {
    return sendJson(res, 400, { error: 'fileBase64 is required.' });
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
    return sendJson(res, 200, { ...parsed, model: usedModel });
  } catch (err) {
    console.error('[GeminiServer] /api/gemini/extract-report error:', err?.message || err);
    return sendJson(res, 502, {
      error: err?.message || 'Multimodal report extraction failed.',
    });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/api/gemini/health') {
    return sendJson(res, 200, {
      ok: true,
      configured: Boolean(process.env.GEMINI_API_KEY),
      model: 'gemini-4-hydrogen',
      liveModel: 'gemini-3.8-live',
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/gemini/chat') {
    return handleChat(req, res);
  }

  if (req.method === 'POST' && url.pathname === '/api/gemini/maps-grounding') {
    return handleMapsGrounding(req, res);
  }

  if (req.method === 'POST' && url.pathname === '/api/gemini/extract-report') {
    return handleExtractReport(req, res);
  }

  return sendJson(res, 404, { error: 'Not found' });
});

const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url || '/', `http://${HOST}:${PORT}`);
  if (url.pathname === '/ws/gemini-live') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request, url);
    });
  } else {
    socket.destroy();
  }
});

wss.on('connection', async (ws, _req, url) => {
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
          model: 'gemini-3.8-live',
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
