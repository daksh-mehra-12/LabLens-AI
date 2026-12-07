import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.join(__dirname, 'backend');
const frontendDir = path.join(__dirname, 'frontend');
const geminiServerPath = path.join(__dirname, 'server', 'geminiServer.mjs');
const viteBin = path.join(frontendDir, 'node_modules', 'vite', 'bin', 'vite.js');
const venvPython = path.join(backendDir, '.venv', 'bin', 'python');
const venvPip = path.join(backendDir, '.venv', 'bin', 'pip');

let backendProc = null;
let geminiProc = null;
let frontendProc = null;
let npmInstallProc = null;
let pyBootstrapProc = null;
let bootstrapServer = null;
let isShuttingDown = false;
let backendRestartAttempts = 0;

function runAsync(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: 'inherit',
      ...options,
    });
    if (options.onSpawn) options.onSpawn(child);
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited with code ${code}`));
    });
  });
}

function checkPythonDeps(pythonBin) {
  return new Promise((resolve) => {
    const child = spawn(
      pythonBin,
      [
        '-c',
        "import importlib.util, sys; mods = ['uvicorn','fastapi','sqlalchemy','reportlab','pypdf','PIL','multipart']; sys.exit(0 if all(importlib.util.find_spec(m) for m in mods) else 1)",
      ],
      { stdio: 'ignore' }
    );
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve(false);
    }, 15000);
    child.on('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}

async function waitForBackendReady(maxWaitMs = 15000) {
  const deadline = Date.now() + maxWaitMs;
  while (!isShuttingDown && Date.now() < deadline) {
    if (await isBackendHealthy()) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return await isBackendHealthy();
}

function isBackendHealthy() {
  return new Promise((resolve) => {
    const req = http.get('http://127.0.0.1:8001/health', { timeout: 1500 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.end();
  });
}

function freePort8001() {
  try {
    execSync("pkill -9 -f 'uvicorn app.main:app' 2>/dev/null || true", { stdio: 'ignore' });
  } catch {
    // ignore
  }
}

function freePort3000Vite() {
  try {
    execSync("pkill -9 -f 'vite/bin/vite.js' 2>/dev/null || true", { stdio: 'ignore' });
  } catch {
    // ignore
  }
}

function startBootstrapHttpServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url && req.url.startsWith('/api')) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'starting', message: 'LabLens services are initializing...' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta http-equiv="refresh" content="3" />
  <title>LabLens AI — Starting</title>
  <style>
    body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
      background:#020914; color:#e2f8ff; font-family:system-ui,-apple-system,sans-serif; }
    .box { text-align:center; padding:32px; border-radius:16px; border:1px solid rgba(0,229,255,0.22);
      background:rgba(4,17,30,0.88); max-width:380px; }
    h1 { margin:0 0 8px; font-size:20px; letter-spacing:-0.02em; }
    p { margin:0; font-size:13px; color:#94c5d4; line-height:1.5; }
  </style>
</head>
<body>
  <div class="box">
    <h1>LabLens AI</h1>
    <p>Preparing workspace dependencies. This page will load automatically in a few seconds...</p>
  </div>
</body>
</html>`);
    });
    server.on('error', (err) => {
      console.warn('[LabLens] Bootstrap HTTP server notice:', err?.message || err);
      resolve(null);
    });
    server.listen(3000, '0.0.0.0', () => {
      console.log('[LabLens] Listening on 0.0.0.0:3000 while frontend packages finish installing...');
      bootstrapServer = server;
      resolve(server);
    });
  });
}

function closeBootstrapHttpServer() {
  return new Promise((resolve) => {
    if (!bootstrapServer) {
      resolve();
      return;
    }
    const srv = bootstrapServer;
    bootstrapServer = null;
    srv.close(() => resolve());
  });
}

function spawnVite() {
  if (isShuttingDown) return;
  freePort3000Vite();
  console.log('[LabLens] Starting Vite React Frontend on 0.0.0.0:3000...');
  frontendProc = spawn(
    process.execPath,
    [viteBin, '--host', '0.0.0.0', '--port', '3000'],
    {
      cwd: frontendDir,
      stdio: 'inherit',
      env: { ...process.env },
    }
  );
  frontendProc.on('exit', (code) => {
    if (!isShuttingDown && code !== 0) {
      console.warn(`[LabLens] Vite process exited unexpectedly (code: ${code}). Restarting...`);
      setTimeout(() => {
        if (!isShuttingDown && fs.existsSync(viteBin)) {
          spawnVite();
        }
      }, 1500);
    }
  });
}

async function ensureFrontendRunning(backendReadyPromise) {
  if (fs.existsSync(viteBin)) {
    // If FastAPI is still binding port 8001 on a cold start, serve a fast bootstrap page on 3000
    // so the container healthcheck passes immediately and Vite never proxies into ECONNREFUSED.
    if (!(await isBackendHealthy())) {
      await startBootstrapHttpServer();
      await Promise.race([
        backendReadyPromise,
        new Promise((r) => setTimeout(r, 15000)),
      ]);
      if (isShuttingDown) return;
      await closeBootstrapHttpServer();
    }
    spawnVite();
    return;
  }

  // Bind port 3000 immediately so platform healthchecks pass right away on cold starts
  await startBootstrapHttpServer();

  console.log('[LabLens] Installing frontend dependencies in background...');
  try {
    let hasBun = false;
    try {
      execSync('command -v bun', { stdio: 'ignore' });
      hasBun = true;
    } catch {
      hasBun = false;
    }

    if (hasBun) {
      await runAsync('bun', ['install'], {
        cwd: frontendDir,
        onSpawn: (c) => {
          npmInstallProc = c;
        },
      });
    } else {
      await runAsync(
        'npm',
        ['--prefix', 'frontend', 'install', '--no-audit', '--no-fund', '--prefer-offline'],
        {
          cwd: __dirname,
          onSpawn: (c) => {
            npmInstallProc = c;
          },
        }
      );
    }
    npmInstallProc = null;
  } catch (err) {
    npmInstallProc = null;
    console.error('[LabLens] Failed to install frontend dependencies:', err?.message || err);
    return;
  }

  if (isShuttingDown) return;
  await closeBootstrapHttpServer();
  if (fs.existsSync(viteBin)) {
    spawnVite();
  }
}

async function ensurePythonEnvReady() {
  const initialBin = fs.existsSync(venvPython) ? venvPython : 'python3';
  if (await checkPythonDeps(initialBin)) {
    return initialBin;
  }

  console.log('[LabLens] Bootstrapping Python backend virtualenv & dependencies...');
  try {
    if (!fs.existsSync(venvPip)) {
      await runAsync(
        'bash',
        [
          '-c',
          'python3 -m venv --without-pip backend/.venv && curl -sSL https://bootstrap.pypa.io/get-pip.py -o /tmp/get-pip.py && backend/.venv/bin/python /tmp/get-pip.py --quiet && rm -f /tmp/get-pip.py',
        ],
        {
          cwd: __dirname,
          onSpawn: (c) => {
            pyBootstrapProc = c;
          },
        }
      );
    }
    await runAsync(
      venvPip,
      ['install', '--no-cache-dir', '-r', 'backend/requirements.txt', 'Pillow'],
      {
        cwd: __dirname,
        onSpawn: (c) => {
          pyBootstrapProc = c;
        },
      }
    );
    pyBootstrapProc = null;
    return venvPython;
  } catch (err) {
    pyBootstrapProc = null;
    console.warn('[LabLens] Python virtualenv bootstrap notice:', err?.message || err);
    return fs.existsSync(venvPython) ? venvPython : 'python3';
  }
}

async function startBackend(resolvedPython) {
  if (isShuttingDown) return;

  const healthy = await isBackendHealthy();
  if (healthy) {
    console.log('[LabLens] FastAPI backend is already running and healthy on 127.0.0.1:8001.');
    return;
  }

  freePort8001();
  const activePython = resolvedPython || (fs.existsSync(venvPython) ? venvPython : 'python3');
  console.log(`[LabLens] Starting FastAPI Backend on 127.0.0.1:8001 using ${activePython}...`);
  backendProc = spawn(
    activePython,
    ['-m', 'uvicorn', 'app.main:app', '--app-dir', backendDir, '--host', '127.0.0.1', '--port', '8001'],
    {
      cwd: backendDir,
      stdio: 'inherit',
      env: { ...process.env, PYTHONUNBUFFERED: '1', PYTHONPATH: backendDir },
    }
  );

  backendProc.on('exit', (code) => {
    if (!isShuttingDown) {
      console.warn(`[LabLens] FastAPI backend process exited (code: ${code}).`);
      if (backendRestartAttempts < 20) {
        backendRestartAttempts += 1;
        freePort8001();
        setTimeout(() => startBackend(activePython), 1500);
      }
    }
  });

  const ready = await waitForBackendReady(15000);
  if (ready) {
    backendRestartAttempts = 0;
    console.log('[LabLens] FastAPI backend is ready on 127.0.0.1:8001.');
  }
}

async function ensureBackendRunning() {
  const pythonBin = await ensurePythonEnvReady();
  if (isShuttingDown) return;
  await startBackend(pythonBin);
}

function freePort8002() {
  try {
    execSync("pkill -9 -f 'server/geminiServer.mjs' 2>/dev/null || true", { stdio: 'ignore' });
  } catch {
    // ignore
  }
}

function spawnGeminiServer() {
  if (isShuttingDown || !fs.existsSync(geminiServerPath)) return;
  freePort8002();
  console.log('[LabLens] Starting Gemini AI & Live Voice sidecar on 127.0.0.1:8002...');
  geminiProc = spawn(process.execPath, [geminiServerPath], {
    cwd: __dirname,
    stdio: 'inherit',
    env: { ...process.env },
  });
  geminiProc.on('exit', (code) => {
    if (!isShuttingDown && code !== 0) {
      console.warn(`[LabLens] Gemini sidecar exited (code: ${code}). Restarting in 2s...`);
      setTimeout(() => {
        if (!isShuttingDown) spawnGeminiServer();
      }, 2000);
    }
  });
}

async function main() {
  // Start backend & Gemini sidecar immediately, then bring up Vite once backend is listening
  const backendPromise = ensureBackendRunning();
  spawnGeminiServer();
  const frontendPromise = ensureFrontendRunning(backendPromise);
  await Promise.all([frontendPromise, backendPromise]);
}

const shutdown = () => {
  isShuttingDown = true;
  if (bootstrapServer) {
    try {
      bootstrapServer.close();
    } catch {
      // ignore
    }
  }
  if (npmInstallProc) npmInstallProc.kill('SIGTERM');
  if (pyBootstrapProc) pyBootstrapProc.kill('SIGTERM');
  if (backendProc) backendProc.kill('SIGTERM');
  if (geminiProc) geminiProc.kill('SIGTERM');
  if (frontendProc) frontendProc.kill('SIGTERM');
  freePort8001();
  freePort8002();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

main();
