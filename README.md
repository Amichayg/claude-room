# 🛋 Claude Room

A web app that points at this folder, runs **Claude Code** in a real browser
terminal, and renders a little **3D Claude** in a Three.js room. The 3D Claude
**moves on his own** — Claude Code's hooks report what the real Claude is doing,
and the avatar walks to the matching piece of furniture.

```
researching → computer      thinking → couch
printing a PDF → printer     between turns → coffee machine
```

## Run it

```bash
npm install      # already done once; installs express, ws, node-pty
npm start        # → http://localhost:4179
```

Open **http://localhost:4179**. A terminal boots straight into `claude` in this
folder. Type a prompt (or click an example in the side panel) and watch the
avatar walk around as Claude works.

> The terminal is a real PTY, so everything works: slash commands, permission
> prompts, `/login`, etc. Each browser tab spawns its own `claude` session.

## How the autonomous movement works

This is the interesting part. The 3D Claude is driven entirely by **Claude Code
hooks** — no manual control. The chain:

```
claude uses a tool / gets a prompt / stops
   └─ .claude/settings.json fires hooks/activity-hook.js
        └─ the hook classifies the moment into a "stage"
             └─ POST http://localhost:4179/activity   {stage}
                  └─ server broadcasts it over WebSocket
                       └─ room.js walks 3D Claude to that station
```

### Stage → furniture map

| Hook event              | Condition                                  | Stage      | Station        |
| ----------------------- | ------------------------------------------ | ---------- | -------------- |
| `SessionStart`          | session opens                              | `spawn`    | couch          |
| `UserPromptSubmit`      | you submit a prompt                        | `thinking` | couch          |
| `PreToolUse`            | `WebSearch` / `WebFetch`                   | `research` | computer       |
| `PreToolUse`            | command/file looks like a **PDF / print**  | `printing` | printer        |
| `PreToolUse`            | any other tool (Read/Edit/Bash/…)          | `working`  | computer       |
| `Stop`                  | Claude finishes a turn                     | `idle`     | coffee machine |

The "printing" detector (`hooks/activity-hook.js`) matches `.pdf` in the command
or file path, or tools like `pandoc`, `wkhtmltopdf`, `weasyprint`, `lp`/`lpr`,
`libreoffice --print-to-pdf`, etc.

### Files

| Path                          | Role                                                       |
| ----------------------------- | ---------------------------------------------------------- |
| `server/server.js`            | static UI + PTY (`claude`) over WebSocket + `/activity`    |
| `hooks/activity-hook.js`      | classifies each hook event → stage, POSTs it (non-blocking)|
| `.claude/settings.json`       | wires the hooks to the script                              |
| `public/room.js`              | Three.js room, furniture, and the walking avatar           |
| `public/app.js`               | terminal (xterm) + WebSocket glue + activity badge         |

## Customize

**Add a station / change the mapping**

1. In `hooks/activity-hook.js`, emit a new `stage` (e.g. detect `git` commands
   → `stage: 'committing'`).
2. In `public/room.js`, add the station to `STATIONS`, add a `STAGE_TO_STATION`
   entry, and build the furniture.

**Make the printer trigger only on real prints** — tighten `PRINT_RE` / `PDF_RE`
in `hooks/activity-hook.js`.

**Run a plain shell instead of Claude** — `CLAUDE_ROOM_CMD=bash npm start`.

**Change the port** — `CLAUDE_ROOM_PORT=8080 npm start` (the port is passed into
the Claude session as an env var, so the hook always finds the server).

## Notes / troubleshooting

- The avatar isn't moving? Make sure you launched Claude **through the web
  terminal** (so it inherits `CLAUDE_ROOM_PORT` and this folder's
  `.claude/settings.json`). Hooks run with `cwd` = this folder.
- The hook never blocks Claude: it has a short timeout and always exits 0.
- Three.js / xterm load from CDN (unpkg / jsdelivr), so the browser needs
  internet. The terminal + Claude themselves are fully local.
