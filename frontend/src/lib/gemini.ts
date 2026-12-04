/**
 * Resolves HTTP & WebSocket URLs for the optional Node.js Gemini Sidecar (`server/geminiServer.mjs`).
 *
 * - In local Vite dev mode, relative paths (`/api/gemini/*`, `/ws/gemini-live`) are proxied to 127.0.0.1:8002.
 * - In production builds (e.g. Vercel), calls are routed to `VITE_GEMINI_API_URL` / `VITE_GEMINI_WS_URL`
 *   when configured (or relative `/api/gemini/*` only if `VITE_USE_GEMINI_PROXY=true`).
 */

export function getGeminiHttpUrl(path: string): string | null {
  const explicitBase = (import.meta.env.VITE_GEMINI_API_URL || '').trim().replace(/\/+$/, '');
  if (explicitBase) {
    return `${explicitBase}${path}`;
  }
  if (import.meta.env.DEV || import.meta.env.VITE_USE_GEMINI_PROXY === 'true') {
    return path;
  }
  return null;
}

export function getGeminiLiveWsUrl(lang: string): string | null {
  const encodedLang = encodeURIComponent(lang || 'en');
  const explicitWs = (import.meta.env.VITE_GEMINI_WS_URL || '').trim().replace(/\/+$/, '');
  if (explicitWs) {
    return `${explicitWs}/ws/gemini-live?lang=${encodedLang}`;
  }
  const explicitHttp = (import.meta.env.VITE_GEMINI_API_URL || '').trim().replace(/\/+$/, '');
  if (explicitHttp) {
    const wsBase = explicitHttp.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
    return `${wsBase}/ws/gemini-live?lang=${encodedLang}`;
  }
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws/gemini-live?lang=${encodedLang}`;
  }
  return null;
}
