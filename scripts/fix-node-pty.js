'use strict';

/**
 * node-pty 1.1.0 ships its prebuilt `spawn-helper` binaries (macOS/Linux)
 * without the execute bit. Without +x, posix_spawnp fails for EVERY spawn
 * with "posix_spawnp failed.", so the terminal never launches.
 *
 * This runs on `postinstall` (and can be run manually) to make every
 * spawn-helper executable, and to best-effort clear macOS quarantine.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const prebuilds = path.join(__dirname, '..', 'node_modules', 'node-pty', 'prebuilds');

let fixed = 0;
try {
  for (const entry of fs.readdirSync(prebuilds)) {
    const helper = path.join(prebuilds, entry, 'spawn-helper');
    if (!fs.existsSync(helper)) continue; // only darwin-*/linux-* have it
    try {
      fs.chmodSync(helper, 0o755);
      fixed++;
    } catch (_) { /* ignore */ }
    // best-effort: drop the Gatekeeper quarantine attribute if present
    try {
      execFileSync('xattr', ['-d', 'com.apple.quarantine', helper], { stdio: 'ignore' });
    } catch (_) { /* no quarantine attr / not macOS — fine */ }
  }
} catch (_) {
  // node-pty not installed yet, or layout changed — nothing to do.
}

if (fixed) {
  console.log(`  [claude-room] fixed ${fixed} node-pty spawn-helper binary(ies) (+x)`);
}
