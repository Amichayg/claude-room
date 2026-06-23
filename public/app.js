import { createRoom } from './room.js';

// ---------- 3D room ----------
const canvas = document.getElementById('scene');
const room = createRoom(canvas);

// ---------- activity badge ----------
const badge = document.getElementById('activity-badge');
const badgeText = document.getElementById('activity-text');
const LABELS = {
  spawn: 'waking up…',
  thinking: 'thinking on the couch',
  research: 'researching at the computer',
  working: 'working at the computer',
  printing: 'printing a PDF',
  coffee: 'at the coffee machine',
  idle: 'taking a break',
};
function setActivity(stage, tool) {
  if (!stage) return;
  badge.dataset.stage = stage;
  const label = LABELS[stage] || stage;
  badgeText.textContent = tool ? `${label} · ${tool}` : label;
  room.setStage(stage);
}

// ---------- terminal ----------
const term = new Terminal({
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  fontSize: 13,
  cursorBlink: true,
  allowProposedApi: true,
  theme: {
    background: '#0f0d0a',
    foreground: '#ece6da',
    cursor: '#d97757',
    selectionBackground: '#3a342b',
  },
});
const fit = new FitAddon.FitAddon();
term.loadAddon(fit);
term.open(document.getElementById('terminal'));
const doFit = () => { try { fit.fit(); } catch (_) { /* not ready */ } };
doFit();

// ---------- websocket (PTY IO + activity) ----------
let ws = null;
let reconnectTimer = null;
let everOpen = false;

function sendResize() {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
  }
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);

  ws.onopen = () => {
    if (everOpen) term.write('\r\n\x1b[32m[ reconnected ]\x1b[0m\r\n');
    everOpen = true;
    doFit(); sendResize(); term.focus();
  };

  ws.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch (_) { return; }
    if (m.type === 'output') term.write(m.data);
    else if (m.type === 'activity') setActivity(m.stage, m.tool);
    else if (m.type === 'exit') {
      term.write(`\r\n\x1b[33m[ claude exited (code ${m.code ?? 0}) — refresh to relaunch ]\x1b[0m\r\n`);
    }
  };

  ws.onclose = () => {
    if (everOpen) { term.write('\r\n\x1b[90m[ server disconnected — reconnecting… ]\x1b[0m\r\n'); everOpen = false; }
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, 1200);
  };
  ws.onerror = () => { try { ws.close(); } catch (_) {} };
}

term.onData((data) => {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'input', data }));
  }
});

connect();

// ---------- resize ----------
const ro = new ResizeObserver(() => { doFit(); sendResize(); });
ro.observe(document.getElementById('terminal'));
window.addEventListener('resize', () => { doFit(); sendResize(); });

// ---------- clickable example prompts ----------
document.querySelectorAll('.prompts li').forEach((li) => {
  li.addEventListener('click', () => {
    const p = li.getAttribute('data-prompt') || '';
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'input', data: p }));
    }
    term.focus();
  });
});
