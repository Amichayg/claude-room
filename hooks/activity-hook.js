#!/usr/bin/env node
'use strict';

/**
 * Claude Room — activity hook
 * ---------------------------
 * Claude Code runs this on every hook event (see .claude/settings.json).
 * It reads the event JSON from stdin, classifies it into a "stage", and POSTs
 * that stage to the Claude Room server. The server broadcasts it to the browser,
 * where the 3D Claude walks to the matching piece of furniture.
 *
 *   stage      -> station (room.js)        meaning
 *   ---------------------------------------------------------------
 *   thinking   -> couch                    a prompt just arrived; pondering
 *   research   -> computer                 browsing the web (WebSearch/WebFetch)
 *   working    -> computer                 reading/editing/running code
 *   printing   -> printer                  producing or printing a PDF
 *   coffee     -> coffee machine           waiting on the user / taking a break
 *   idle       -> coffee machine           finished a turn
 *   spawn      -> couch                    session just started
 *
 * Design rules:
 *   - NEVER block Claude. Short timeout, swallow every error, always exit 0
 *     with no stdout (so PreToolUse always allows the tool to proceed).
 */

const http = require('http');

const PORT = Number(process.env.CLAUDE_ROOM_PORT) || 4179;

function readStdin() {
  return new Promise((resolve) => {
    let raw = '';
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(raw); } };
    if (process.stdin.isTTY) return finish();
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => { raw += d; });
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
    // Safety net: don't hang if stdin never closes.
    setTimeout(finish, 400);
  });
}

// Anything that smells like making/printing a PDF.
const PDF_RE = /\.pdf\b/i;
const PRINT_RE = /\b(lp|lpr|lpstat|pandoc|wkhtmltopdf|weasyprint|prince|libreoffice|soffice|chromium.*--print-to-pdf|ps2pdf|enscript|cupsfilter)\b/i;

function classify(ev) {
  const event = ev.hook_event_name || ev.hookEventName || '';
  const tool = ev.tool_name || ev.toolName || '';
  const input = ev.tool_input || ev.toolInput || {};

  if (event === 'SessionStart') return { stage: 'spawn' };
  if (event === 'UserPromptSubmit') return { stage: 'thinking' };
  if (event === 'Notification') return { stage: 'coffee' };
  if (event === 'Stop' || event === 'SubagentStop') return { stage: 'idle' };

  if (event === 'PreToolUse' || event === 'PostToolUse') {
    const command = String(input.command || '');
    const file = String(input.file_path || input.path || input.notebook_path || '');
    const blob = `${command} ${file}`;

    if (PDF_RE.test(blob) || PRINT_RE.test(command)) {
      return { stage: 'printing', tool, detail: file || command.slice(0, 80) };
    }
    if (tool === 'WebSearch' || tool === 'WebFetch') {
      return { stage: 'research', tool, detail: String(input.query || input.url || '').slice(0, 80) };
    }
    return { stage: 'working', tool, detail: file ? file : command.slice(0, 80) };
  }

  return null;
}

function post(payload) {
  return new Promise((resolve) => {
    const data = JSON.stringify(payload);
    const req = http.request(
      {
        host: '127.0.0.1',
        port: PORT,
        path: '/activity',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
        },
        timeout: 600,
      },
      (res) => { res.resume(); res.on('end', resolve); res.on('error', resolve); }
    );
    req.on('error', resolve);
    req.on('timeout', () => { req.destroy(); resolve(); });
    req.write(data);
    req.end();
  });
}

(async () => {
  try {
    const raw = await readStdin();
    let ev = {};
    try { ev = JSON.parse(raw || '{}'); } catch (_) { ev = {}; }
    const result = classify(ev);
    if (result && result.stage) {
      await post({ ...result, ts: Date.now() });
    }
  } catch (_) {
    /* never let a hook failure surface to Claude */
  } finally {
    process.exit(0);
  }
})();
