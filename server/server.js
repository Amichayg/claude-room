'use strict';

/**
 * Claude Room server
 * ------------------
 * - Serves the web UI (public/).
 * - Opens a real PTY per browser tab and launches Claude Code in it (xterm <-> node-pty).
 * - Exposes POST /activity, which Claude Code's hooks call. Each activity is
 *   broadcast over the same WebSocket so the Three.js room can move 3D Claude.
 *
 * Hardened so a bad launch command (e.g. `claude` not on PATH) shows a message
 * in the terminal instead of crashing the whole server.
 */

const path = require('path');
const http = require('http');
const fs = require('fs');
const { execSync } = require('child_process');
const express = require('express');
const { WebSocketServer } = require('ws');
const pty = require('node-pty');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.CLAUDE_ROOM_PORT) || 4179;
// Command launched inside the terminal. Override with CLAUDE_ROOM_CMD (e.g. "bash").
const LAUNCH_CMD = process.env.CLAUDE_ROOM_CMD || 'claude';
const LAUNCH_ARGS = process.env.CLAUDE_ROOM_ARGS
  ? process.env.CLAUDE_ROOM_ARGS.split(' ').filter(Boolean)
  : [];

// Never let an unexpected throw take the server down — it's a dev tool.
process.on('uncaughtException', (e) => process.stderr.write(`  ! uncaughtException: ${(e && e.stack) || e}\n`));
process.on('unhandledRejection', (e) => process.stderr.write(`  ! unhandledRejection: ${e}\n`));

// ---- robust PATH + command resolution ------------------------------------
// GUI-launched shells and `npm start` often have a thinner PATH than your
// interactive terminal, so `claude` (in ~/.local/bin) may be invisible.
const HOME = process.env.HOME || process.env.USERPROFILE || '';
const EXTRA_PATHS = [
  path.join(HOME, '.local', 'bin'),
  path.join(HOME, 'bin'),
  '/opt/homebrew/bin',
  '/usr/local/bin',
  '/usr/bin', '/bin', '/usr/sbin', '/sbin',
];
const MERGED_PATH = [...new Set([...(process.env.PATH || '').split(':'), ...EXTRA_PATHS])]
  .filter(Boolean)
  .join(':');

function resolveCmd(cmd) {
  if (cmd.includes('/')) return cmd; // already a path
  for (const dir of MERGED_PATH.split(':')) {
    const p = path.join(dir, cmd);
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch (_) { /* keep looking */ }
  }
  // last resort: ask a login shell (loads the user's full profile/PATH)
  try {
    const shell = process.env.SHELL || '/bin/zsh';
    const out = execSync(`${shell} -lic 'command -v ${cmd}'`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim().split('\n').filter(Boolean).pop();
    if (out && out.startsWith('/')) return out;
  } catch (_) { /* ignore */ }
  return null; // not found
}

const RESOLVED_CMD = resolveCmd(LAUNCH_CMD);

// ---- web app --------------------------------------------------------------
const app = express();
app.use(express.json({ limit: '512kb' }));
app.use(express.static(path.join(ROOT, 'public')));
app.get('/favicon.ico', (_req, res) => res.status(204).end());

const clients = new Set();
function broadcast(obj) {
  const msg = JSON.stringify(obj);
  for (const ws of clients) {
    if (ws.readyState === ws.OPEN) {
      try { ws.send(msg); } catch (_) { /* ignore */ }
    }
  }
}

// Last known activity, so a freshly-connected tab can sync immediately.
let lastActivity = { type: 'activity', stage: 'spawn', tool: null, ts: Date.now() };

// Hooks POST here. Keep it forgiving: never error back at Claude.
app.post('/activity', (req, res) => {
  const body = req.body || {};
  const stage = typeof body.stage === 'string' ? body.stage : null;
  if (stage) {
    lastActivity = {
      type: 'activity',
      stage,
      tool: body.tool || null,
      detail: body.detail || null,
      ts: body.ts || Date.now(),
    };
    broadcast(lastActivity);
    process.stdout.write(`  ⟶ activity: ${stage}${body.tool ? ` (${body.tool})` : ''}\n`);
  }
  res.json({ ok: true });
});

app.get('/health', (_req, res) =>
  res.json({ ok: true, port: PORT, cwd: ROOT, cmd: RESOLVED_CMD || LAUNCH_CMD, resolved: !!RESOLVED_CMD })
);

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  clients.add(ws);

  const send = (obj) => {
    if (ws.readyState === ws.OPEN) {
      try { ws.send(JSON.stringify(obj)); } catch (_) { /* ignore */ }
    }
  };

  // Sync the new tab to the current activity right away.
  send(lastActivity);

  // If the command couldn't be found, tell the user in the terminal and stop —
  // but keep the server (and websocket) alive so the room still works.
  if (!RESOLVED_CMD) {
    send({
      type: 'output',
      data:
        `\r\n\x1b[31m✗ Could not find "${LAUNCH_CMD}" on PATH.\x1b[0m\r\n\r\n` +
        `   Install the Claude Code CLI, or set a command explicitly, e.g.:\r\n` +
        `   \x1b[36mCLAUDE_ROOM_CMD=$(which claude) npm start\x1b[0m\r\n` +
        `   (or \x1b[36mCLAUDE_ROOM_CMD=bash npm start\x1b[0m for a plain shell)\r\n`,
    });
    ws.on('close', () => clients.delete(ws));
    ws.on('error', () => clients.delete(ws));
    return;
  }

  let term;
  try {
    term = pty.spawn(RESOLVED_CMD, LAUNCH_ARGS, {
      name: 'xterm-256color',
      cols: 100,
      rows: 30,
      cwd: ROOT,
      env: {
        ...process.env,
        PATH: MERGED_PATH,
        CLAUDE_ROOM_PORT: String(PORT),
        TERM: 'xterm-256color',
      },
    });
  } catch (err) {
    send({
      type: 'output',
      data: `\r\n\x1b[31m✗ Failed to launch "${RESOLVED_CMD}":\x1b[0m ${err && err.message}\r\n`,
    });
    ws.on('close', () => clients.delete(ws));
    ws.on('error', () => clients.delete(ws));
    return;
  }

  term.onData((data) => send({ type: 'output', data }));
  term.onExit(({ exitCode }) => send({ type: 'exit', code: exitCode }));

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw.toString()); } catch (_) { return; }
    if (m.type === 'input' && typeof m.data === 'string') {
      try { term.write(m.data); } catch (_) { /* ignore */ }
    } else if (m.type === 'resize') {
      const cols = Math.max(2, Math.min(500, m.cols | 0));
      const rows = Math.max(1, Math.min(300, m.rows | 0));
      try { term.resize(cols, rows); } catch (_) { /* ignore */ }
    }
  });

  const cleanup = () => {
    clients.delete(ws);
    try { term.kill(); } catch (_) { /* ignore */ }
  };
  ws.on('close', cleanup);
  ws.on('error', cleanup);
});

server.listen(PORT, () => {
  const cmdLine = RESOLVED_CMD
    ? `${RESOLVED_CMD} ${LAUNCH_ARGS.join(' ')}`.trim()
    : `\x1b[31m${LAUNCH_CMD} (NOT FOUND on PATH)\x1b[0m`;
  process.stdout.write(
    `\n  🛋  Claude Room\n` +
    `  ───────────────────────────────────────────\n` +
    `  open:       http://localhost:${PORT}\n` +
    `  workspace:  ${ROOT}\n` +
    `  terminal:   ${cmdLine}\n` +
    `  ───────────────────────────────────────────\n\n`
  );
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    process.stderr.write(`\n  ✗ Port ${PORT} is already in use.\n    Stop the other process, or run:  CLAUDE_ROOM_PORT=4180 npm start\n\n`);
    process.exit(1);
  }
  process.stderr.write(`  ! server error: ${err && err.message}\n`);
});
