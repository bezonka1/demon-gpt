<div align="center">

<p><a href="README.md">🇪🇸 Español</a> · <b>🇬🇧 English</b></p>

<img src="docs/assets/demon-gpt-hero.jpg" alt="Demon GPT — Your PC. Your models. Your AI." width="100%">

<br>

# DEMON GPT

**Your PC. Your models. Your AI.**

A **local-first** AI assistant for Linux: chat with visible reasoning, voice, 3D avatar, an
agent that runs commands on your PC (with approval), a CDP-controlled browser, OSINT, skills
and memory, and a desktop island/notch that gathers music, agents, GitHub, markets, Dota 2,
Discord and audio.

<p>
<a href="LICENSE"><img alt="Noncommercial license" src="https://img.shields.io/badge/LICENSE-NONCOMMERCIAL-dc2626?style=for-the-badge&labelColor=0b0b10"></a>
<a href="https://www.rust-lang.org/"><img alt="Rust 2024" src="https://img.shields.io/badge/RUST-EDITION%202024-dc2626?style=for-the-badge&logo=rust&logoColor=white&labelColor=0b0b10"></a>
<a href="https://react.dev/"><img alt="React 19" src="https://img.shields.io/badge/REACT-19-dc2626?style=for-the-badge&logo=react&logoColor=white&labelColor=0b0b10"></a>
<a href="https://www.linux.org/"><img alt="Linux" src="https://img.shields.io/badge/LINUX-WAYLAND-dc2626?style=for-the-badge&logo=linux&logoColor=white&labelColor=0b0b10"></a>
</p>

<p>
<a href="#-security-and-privacy"><img alt="Local-first" src="https://img.shields.io/badge/LOCAL--FIRST-NO%20TELEMETRY-dc2626?style=for-the-badge&labelColor=0b0b10"></a>
<a href="#-uncensored"><img alt="Uncensored" src="https://img.shields.io/badge/UNCENSORED-100%25%20LOCAL-dc2626?style=for-the-badge&labelColor=0b0b10"></a>
<a href="CONTRIBUTING.md"><img alt="PRs welcome" src="https://img.shields.io/badge/PRS-WELCOME-dc2626?style=for-the-badge&logo=github&logoColor=white&labelColor=0b0b10"></a>
<a href="https://github.com/bezonka1/demon-gpt/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/bezonka1/demon-gpt?style=for-the-badge&color=dc2626&labelColor=0b0b10&logo=github&logoColor=white"></a>
</p>

<sub>No accounts · no cloud · no telemetry · no censorship. The app listens on <code>http://127.0.0.1:6660</code>.</sub>

</div>

---

<table>
<tr>
<td align="center" width="25%">💻<br><b>Local-first</b><br><sub>Everything runs on your machine</sub></td>
<td align="center" width="25%">🎙️<br><b>Real voice</b><br><sub>STT, TTS and wake word</sub></td>
<td align="center" width="25%">🧊<br><b>3D avatar</b><br><sub>Three.js + MediaPipe</sub></td>
<td align="center" width="25%">⚡<br><b>Agent</b><br><sub>Acts, but asks permission</sub></td>
</tr>
</table>

> 🔓 **Uncensored by design.** The app ships no filters, moderation or word lists: there is
> no cloud layer that blocks responses. What the model answers depends on the GGUF you load;
> you can use aligned models or uncensored versions.

> **Personal project in progress.** Built for Linux (Arch/CachyOS + Hyprland as the reference
> environment). Not affiliated with OpenAI or any AI company: the name is just a nod.

---

## 😈 What is it

Demon GPT is an interface and automation layer on top of local models. **It does not include
model weights or API keys**: you bring the LLM, the STT and the TTS.

| Piece | Technology |
|---|---|
| **Server** | Rust + [axum](https://github.com/tokio-rs/axum), a single binary |
| **Interface** | React 19 + Vite + Tailwind CSS v4, served by the server itself |
| **Island / notch** | Rust + GTK3 + gtk-layer-shell (Wayland), always on top of the desktop |
| **Voice** | whisper.cpp for STT, Piper or Fish Audio for TTS, wake word |
| **Model** | Hermes Agent + llama-server (recommended) or embedded llama.cpp (feature `llm`) |
| **Avatar** | Three.js + MediaPipe (face, hands and pose) so the demon can mimic you |

The idea is simple: an assistant that **sees your desktop, listens, speaks, remembers and can
act**, but asks for permission before running anything dangerous.

---

## 🔥 Features

### 💬 Chat
- Token-by-token streaming with live reasoning and tool calls.
- History shared between desktop and mobile (SSE, no `localStorage`).
- Workspaces: multiple chats, each with its own folder and agent session.
- Attach or drag files; if the browser hides the path, the app locates it or uploads it.
- Response modes: agent, direct and Claude (optional).
- Reasoning effort (`none`, `low`, `medium`, `high`).
- Repetition-loop detection and automatic cutoff.
- Voice: dictation, VAD loop conversation, wake word ("hey Demon"), spoken replies and
  orb/avatar animation driven by state.

### 🔓 Uncensored
- **The app does not filter anything**: no moderation, no word lists, no topic blocking.
- **No cloud**: nothing is sent to a provider that could trim or block the answer.
- **You choose the model**: an aligned GGUF or an uncensored (abliterated) version; behavior
  depends on the model you load, not on Demon GPT.
- **Responsibility**: answers can be wrong or harsh. Use it with judgment.

### 🖥️ Code
- Ask in natural language and the model proposes the commands.
- **Nothing runs until you approve it** in the UI.
- Real output from each command and a final summary.
- Dangerous commands blocked and `sudo` turned into `pkexec` so it can ask for a password
  without a terminal.

### 🌐 Browser
- Live view of the agent's Brave over CDP (`Page.startScreencast`).
- Tabs, URL bar, reload and JavaScript console.
- Watch or take control (mouse and keyboard) without leaving the app.

### 🧊 Avatar
- Custom 3D demon (GLB) with orbit, zoom and framing.
- Local camera tracking: head, eyes, mouth, arms and fingers.
- "Talk to it" opens a voice conversation with the avatar on screen.
- **No video leaves your PC**: MediaPipe runs in the browser.

### 🕵️ OSINT
- Catalog of public resources (search engines, dorks, leaks, IP/BGP, domains, emails,
  social media, crypto, threats and CVEs, etc.).
- Target type detection (email, domain, IP, username, phone, wallet…) and a category-based
  search plan.
- Launches queries in the browser; the app does not automate attacks.
- Intended use: authorized research, passive OSINT and your own reconnaissance.

### 🧠 Skills and memory
- Reads Hermes Agent skills (`~/.hermes/skills`) and shows them by origin: automatic, yours
  or built-in.
- Automatic skill creation after tool-using tasks (configurable).
- View, inspect and delete (to trash, not `rm`).
- **This repository does not include personal skills.** They are read from each user's
  environment.

### 📚 Knowledge
- Teach question/answer pairs that get injected into the system prompt.
- Local store in `data/knowledge.json`.
- Optional `finetune.py` for QLoRA with Unsloth on those entries.

### 📊 Stats
- Messages, voice inputs, spoken replies, tokens, average latency and last use.
- Service and GPU status.

### ⚙️ Settings
- Model, Hermes and app status; GPU usage.
- MCP connectors: add by URL or command, enable/disable, test and delete.
- Agent settings: effort, max turns, approval mode, memory and learning.
- UI preferences and mobile access via QR.

### 🎛️ Desktop island / notch
Dropdown panel on Wayland with tabs:

| Tab | What it does |
|---|---|
| **Demon** | Pixel-art animation of the character and assistant status. |
| **Music** | MPRIS/`playerctl`, cover art, progress, volume, shuffle and loop. |
| **Agents** | Claude Code, Codex, Gemini CLI, OpenCode, Hermes, Cursor, Antigravity, Copilot CLI, Amp and DeepSeek Harness; local Ollama/LM Studio models. |
| **Claude** | Claude Code usage, 5-hour and weekly windows, and **permission approval from the notch**. |
| **Dota 2** | Live GSI (heroes, picks/bans, counters, items, timers). |
| **Discord** | Mute the microphone or deafen only voice streams. |
| **Audio** | Per-app mixer and master volume (PipeWire/PulseAudio). |
| **GitHub** | Your open PRs and the ones waiting for your review (`gh`). |
| **Markets** | BTC, ETH and SOL with 24 h change. |
| **Focus** | Focus timer. |

---

## 🏗️ Architecture

```text
┌──────────────────────────────────────────────────────────────────────┐
│  Browser (React + Vite + Tailwind)            Mobile (LAN / Tailscale)│
│  Chat · Code · Browser · Avatar · OSINT · Skills · Settings          │
└───────────────┬──────────────────────────────────────────────────────┘
                │ HTTP + SSE
┌───────────────▼──────────────────────────────────────────────────────┐
│  demon-gpt (Rust + axum)  ·  127.0.0.1:6660                          │
│  hub.rs (chats/SSE) · agent.rs (prompt/plan) · llm.rs (backends)     │
│  claude.rs · repeat.rs (anti-loop) · store.rs · web.rs               │
└───┬───────────────┬────────────────┬────────────────┬────────────────┘
    │               │                │                │
    ▼               ▼                ▼                ▼
Hermes Agent    llama-server     whisper.cpp      Brave (CDP)
:8642           :8090            demon-stt        :9222
(35B, tools)    (direct model)   (local STT)      agent browser

┌──────────────────────────────────────────────────────────────────────┐
│  demon-island (Rust + GTK3 + layer-shell)                            │
│  notch always visible · panel: music, agents, Claude, Dota, ...      │
└──────────────────────────────────────────────────────────────────────┘
```

The island and the web UI share the same server. The island can open the chat, request
approvals and reflect the assistant state in real time.

### Request flow

1. The UI sends the message to `POST /api/chat/send`.
2. `hub.rs` stores the message and emits it over SSE to every screen.
3. `agent.rs` decides whether it is chat or an action; if it is an action, it proposes commands.
4. If there are commands, the UI shows them and waits for approval; only then do they run.
5. In agent mode, `llm.rs` calls Hermes Agent (which manages tools and context) and relays
   reasoning, steps and text over SSE.
6. When done, `store.rs` updates stats and the hub persists the chat.

---

## 🗂️ Repository structure

```text
demon-gpt/
├── server/rust/app/       HTTP server, SSE, agent, LLM, Claude and anti-loop
├── server/rust/island/    Notch and GTK panel (music, agents, Dota, audio, GitHub…)
├── server/rust/stt/       Speech to text with whisper.cpp
├── ui/                    React interface (npm run build → static/app/)
├── admin/                 Hermes Agent bridge: status, services, MCP, skills
├── avatar/                Finished avatar (GLB) + pipeline notes
├── animations/            Remotion/HyperFrames for intro and invocation
├── docs/                  Installation, architecture, security, skills, publishing
├── tools/                 Public repository exporter and utilities
└── finetune.py            Optional QLoRA on the knowledge base
```

| Path | What it does |
|---|---|
| `server/rust/app` | HTTP server, routes, SSE, store, agent, LLM, Claude and anti-loop. |
| `server/rust/island` | Notch and GTK panel; music, agents, Claude, Dota, audio, GitHub and market services. |
| `server/rust/stt` | Speech to text with whisper.cpp. Separate binary to free memory when done. |
| `ui/` | React interface. `npm run build` writes to `static/app/`. |
| `admin/` | Hermes Agent bridge: status, services, MCP, skills and settings. |
| `avatar/` | Finished avatar (GLB). The private Blender pipeline is not included; see `avatar/README.md`. |
| `animations/` | Remotion/HyperFrames for the intro and the invocation. |
| `finetune.py` | Optional QLoRA on the knowledge base. |
| `tools/` | Public repository exporter and utilities. |

### Data and paths

| Path | Content |
|---|---|
| `data/chats.json` | Chats and messages (local). |
| `data/workspaces.json` | Workspaces. |
| `data/knowledge.json` | Knowledge base. |
| `data/stats.json` | Stats. |
| `data/lan.json`, `data/lan_token` | Mobile access (disabled by default). |
| `data/uploads/` | Files uploaded from the browser. |
| `models/` | LLM, whisper and Piper (not versioned). |
| `static/app/` | UI build. |
| `static/avatar/`, `static/mediapipe/` | Avatar and tracking models. |

Useful environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `DEMON_HOME` | `~/Projects/demon-gpt` | Root for data, models and static files. |
| `PORT` | `6660` | Server port. |
| `HERMES_URL` | `http://127.0.0.1:8642` | Hermes Agent gateway. |
| `FISH_MODEL` | `s2.1-pro-free` | Fish Audio model. |
| `WHISPER_MODEL` | `small` | Only in the reference Python backend. |

---

## 📦 Requirements

- Linux. Reference: Arch/CachyOS + Hyprland (the island uses GTK layer-shell).
- NVIDIA GPU + CUDA recommended for the LLM (not required for the UI). For a 7-8B model at
  4 bits, **8 GB VRAM** minimum; **12-16 GB** recommended.
- **16 GB RAM** minimum; **32 GB** recommended.
- Stable Rust (edition 2024) and Node.js 20+.
- Python 3.11+ for the admin bridge.
- `ffmpeg`, `playerctl`, `wpctl`/`pactl`, `gh`, `nvidia-smi` (depending on the features you use).
- GTK3 + `gtk-layer-shell` for the island.
- Brave (or Chromium) with CDP for the Browser tab.
- Model weights: not included. See [docs/INSTALACION.md](docs/INSTALACION.md).

---

## 🧮 Models and hardware

Demon GPT **does not ship model weights**. A model is a trained neural network: a file
(usually `.gguf`) with billions of parameters that predicts the next token given some text.
The number in the name (3B, 8B, 35B) is the parameter count: more parameters usually mean
more capability, but also more memory and lower speed.

### What does "super quantized" mean?

Quantization stores the weights with fewer bits so they take less memory. A "super-quantized
model ready for 8 GB VRAM" is a 3-4 bit GGUF tuned so the model, the context and the desktop
fit in 8 GB. It is not magic: you trade some quality for the ability to run on a small GPU.

| Quantization | Bits per weight | An 8B model takes | Quality |
|---|---:|---:|---|
| FP16 | 16 | ~16 GB | reference |
| Q8_0 | 8 | ~8.5 GB | nearly identical |
| Q5_K_M | 5 | ~5.7 GB | very good |
| **Q4_K_M** | 4 | **~4.9 GB** | **good balance** |
| IQ3 / Q3_K_M | 3 | ~3.8 GB | acceptable, noticeable |
| IQ2 | 2 | ~2.7 GB | last resort |

A 7-8B model at Q4_K_M is still useful for chat, code and tools. Below 3 bits the quality loss
becomes quite noticeable.

### Minimums and recommendations

| | Minimum | Recommended |
|---|---|---|
| **VRAM** | **8 GB** (7-8B Q4, 4-8k context) | **12-16 GB** (8B Q5/Q6 or 14B Q4) |
| **RAM** | **16 GB** | **32 GB** |
| **CPU** | 4 modern cores | 8 cores |
| **Disk** | 10 GB free | 30-50 GB (several models) |

- **6 GB VRAM:** 7-8B at IQ3/Q3, or Q4 with short context and partial offload. It works, but
  slower.
- **4 GB VRAM:** only 3B or smaller models; for 7-8B you have to offload layers to RAM and
  speed drops a lot.
- **No GPU:** 16 GB RAM minimum for a 7B Q4 and 32 GB recommended; a few tokens per second.
- **Context:** also takes VRAM. Doubling the window can add 1-3 GB depending on the model; if
  you run short, lower the context before the quantization.
- **Large models:** the 35B in the diagram is around 20-22 GB at Q4. For 8 GB use a 7-8B.

> Every model has its own license. Check the license of the GGUF you download before using or
> redistributing it.

---

## 🚀 Quick start

```bash
git clone https://github.com/bezonka1/demon-gpt.git demon-gpt
cd demon-gpt

# 1. UI
cd ui && npm install && npm run build && cd ..

# 2. Server (no embedded LLM: uses Hermes/llama-server)
cd server/rust/app
cargo build --release
DEMON_HOME="$PWD/../../.." ./target/release/demon-gpt

# 3. Open http://127.0.0.1:6660
```

For the island:

```bash
cd server/rust/island
cargo build --release
DEMON_HOME="$PWD/../../.." ./target/release/demon-island
```

The full guide (models, systemd services, Piper, whisper, Brave, Tailscale) is in
[docs/INSTALACION.md](docs/INSTALACION.md).

---

## 📖 Documentation

| Document | Content |
|---|---|
| [docs/INSTALACION.md](docs/INSTALACION.md) | Dependencies, models, systemd, Brave, mobile, common issues. |
| [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md) | Modules, request flow, API and design decisions. |
| [docs/SEGURIDAD.md](docs/SEGURIDAD.md) | Trust model, command execution, secrets and checklist. |
| [docs/SKILLS.md](docs/SKILLS.md) | Skill format, loading, risks and how to publish one. |
| [docs/PUBLICAR-OPEN-SOURCE.md](docs/PUBLICAR-OPEN-SOURCE.md) | How to publish this repo without leaking data. |
| [SECURITY.md](SECURITY.md) | How to report a vulnerability. |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Rules for issues and pull requests. |
| [NOTICE.md](NOTICE.md) | Credits and third-party licenses. |

<sub>The detailed docs are currently written in Spanish.</sub>

---

## 🔒 Security and privacy

Demon GPT can run commands and control applications. That is powerful and dangerous.

- The server listens on `0.0.0.0` for mobile, but only lets other IPs in if you enable mobile
  access and present the key. Without that, it answers on loopback.
- `TrustedHost` and `Host` checks prevent DNS rebinding.
- `POST /api/code/exec` **has no authentication**: do not expose the port to the Internet.
- Proposed commands are shown before they run. **Always review them.**
- There is a blocked-command list, but it is not a sandbox.
- Mobile access uses a token + `HttpOnly` cookie. For HTTPS outside your home, use Tailscale
  (or a TLS proxy) and keep the key.
- **There is no telemetry.** The only outbound traffic comes from the features you enable:
  web search, URL fetch, GitHub (`gh`), CoinGecko, OpenDota, Fish Audio, Claude and the MCP
  servers you configure.

Read [docs/SEGURIDAD.md](docs/SEGURIDAD.md) before exposing the app to another device.

---

## 🚫 What this repository does NOT include

So it can be published without leaking personal data:

- **Personal skills** (`~/.hermes/skills`, trash and manifests). They are read from the local
  environment.
- **Chats, workspaces, knowledge, stats and uploads** (`data/`).
- **Tokens and keys** (`data/lan_token`, `~/.hermes/.env`, `~/.config/fishaudio/key`,
  `~/.config/demon-gpt/*`).
- **Model weights** (`models/*.gguf`, `*.bin`, Piper binaries).
- **Private Blender scripts** for the avatar (they depend on personal skills). The public repo
  only includes the finished GLB and a note in `avatar/README.md`.
- **Generated avatar and animations** if you choose not to publish them (`avatar/out`,
  `static/avatar`, `animations/*/node_modules`).
- **Compiled binaries** (`bin/`, `target/`).
- **Personal Git history**: a new, clean repo is published, not your machine's history.

The [tools/export-open-source.sh](tools/export-open-source.sh) script builds a clean folder
ready for `git init` and review. The checklist is in
[docs/PUBLICAR-OPEN-SOURCE.md](docs/PUBLICAR-OPEN-SOURCE.md).

---

## 🩸 Credits

- Interface built on community-adapted components:
  Animated Tabs (@builduilabs), Spotlight Card (@jahed), Switch/Switch List (@sean0205),
  Animated Dropdown (@Shatlyk1011), AI Message Bubble (@elements-), Code Block and
  Thinking Reasoning (@kvnkld), Glass Sidebar (@deepraj21), Soft Blur In (@educalvolpz),
  Chat Empty State (@arihantcodes), Border Beam (@appica-dev), Status Dot (@edwinvakayil),
  Animated Tooltip (@dev.shejanmahamud), Copy Button (@motiondotdev).
- [Hermes Agent](https://github.com/NousResearch/hermes-agent) as the agent orchestrator.
- [llama.cpp](https://github.com/ggerganov/llama.cpp), [whisper.cpp](https://github.com/ggerganov/whisper.cpp),
  [Piper](https://github.com/rhasspy/piper), [Three.js](https://threejs.org/),
  [MediaPipe](https://developers.google.com/mediapipe), [Framer Motion](https://www.framer.com/motion/),
  [Lucide](https://lucide.dev/).
- [barehands](https://github.com/jaredrhod/barehands) is an optional integration, not included.

Each dependency keeps its own license. Check `NOTICE` and the component headers before
redistributing.

---

## 📜 License

[PolyForm Noncommercial 1.0.0](LICENSE). In short:

- ✅ You may **use, study, modify and share** the code for **noncommercial** purposes.
- ✅ You may make your own versions and publish them under the same license.
- ❌ **You may not sell it** or use it in a commercial product or service.
- ❌ You may not relicense it as proprietary or remove the copyright notices.

If you want to use it commercially, you need a separate permission from the author.

The third-party components included in the project (React, axum, Three.js, etc.) keep their
own licenses, usually MIT; this license only covers Demon GPT's original code. See
[NOTICE.md](NOTICE.md).

---

## 🚧 Status

Personal project in progress. Interfaces and data formats may change without notice. If
something does not start, check [docs/INSTALACION.md](docs/INSTALACION.md) and the logs from
`systemctl --user status demon-gpt`.

<div align="center">
<br>
<sub><b>DEMON GPT</b> · made with 🩸 on Linux · no cloud, no accounts, no telemetry</sub>
</div>
