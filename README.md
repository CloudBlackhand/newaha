<div align="center">

<img src="docs/assets/banner.svg" alt="newaha + GOWS: WhatsApp HTTP API, tuned for scale" width="100%" />

<br />

**WAHA-compatible WhatsApp HTTP API, rebuilt to scale: an open Go engine and a memory-tuned API layer, so a swarm of WhatsApp sessions can live on one small server.**

<br />

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-25d366?style=flat-square)](LICENSE)
[![Based on WAHA](https://img.shields.io/badge/based%20on-WAHA%202026.2.1-128c7e?style=flat-square)](https://github.com/devlikeapro/waha)
[![Engine](https://img.shields.io/badge/engine-Go%20%2B%20whatsmeow-00add8?style=flat-square)](https://github.com/CloudBlackhand/GOWS)
[![Protocol](https://img.shields.io/badge/transport-gRPC%20over%20unix%20socket-0b1220?style=flat-square)](#architecture)

[Why](#why) ·
[What changed vs upstream](#what-changed-vs-upstream-waha) ·
[Architecture](#architecture) ·
[Quick start](#quick-start) ·
[Configuration](#configuration-for-scale) ·
[Status](#project-status) ·
[License](#license-and-attribution)

</div>

<br />

## Why

WAHA (WhatsApp HTTP API) is a great piece of software: one REST API in front of several WhatsApp automation engines. But its scaling story has a catch - the lightweight engine that makes many-session deployments practical, **GOWS, is closed-source and only ships with the paid Plus tier**. The free engines drive a real browser or a heavy Node stack per session, and memory is what kills you when you want dozens or hundreds of numbers online.

This project is the open-source answer, in two parts:

1. **[GOWS](https://github.com/CloudBlackhand/GOWS) - a from-scratch, open implementation of the GOWS engine protocol in Go**, built on [whatsmeow](https://github.com/tulir/whatsmeow). One Go process manages many sessions over a unix-socket gRPC interface. No Chromium, no Puppeteer, no per-session browser heap.
2. **newaha - WAHA (2026.2.1) with a focused set of memory and event-loop modifications** so the Node API layer matches what the engine can do, plus the wiring to fetch the engine from the open repo instead of the closed one.

Everything here is a small, deliberate diff on top of the upstream project - easy to review, easy to rebase.

## What changed vs upstream WAHA

Exact diff against WAHA `2026.2.1`: **10 files, 67 insertions, 19 deletions**. Nothing else.

| Change | Where | Why it matters at scale |
| ------ | ----- | ----------------------- |
| gRPC message caps 128 MB -> 16 MB | `src/core/engines/gows/clients.ts` | Matches the engine's own `MaxMessageSize`; bounds per-connection memory |
| Event stream batching | `src/core/engines/gows/GowsEventStreamObservable.ts` | One `setImmediate` per event becomes a queued batch - far less event-loop pressure when hundreds of sessions emit events; queue is flushed on end/cancel/error so nothing is lost |
| Bounded caches | `session.abc.ts`, `session.gows.core.ts` | `maxKeys` on profile-picture (2000), sent-message-id (5000) and presence (500) caches - memory per session stops growing unbounded |
| Node heap default 16 GB -> 1 GB | `Dockerfile`, `entrypoint.sh` | Sane default for small containers (Railway and co.); overridable at runtime with `NODE_OPTIONS` |
| Media download off by default | `.env.example`, `chats.dto.ts` | `WHATSAPP_DOWNLOAD_MEDIA=false` - no media persistence when the workload is messaging plus the occasional PDF |
| Engine fetch rewired | `waha.config.json` | The Docker build downloads the engine binary from `CloudBlackhand/GOWS` releases instead of the closed upstream repo |

## Architecture

<p align="center">
  <img src="docs/assets/architecture.svg" alt="Architecture: apps call the WAHA-compatible HTTP API, which talks gRPC over a unix socket to the GOWS Go engine, which speaks the WhatsApp multi-device protocol via whatsmeow" width="100%" />
</p>

- The **HTTP API** is WAHA as you know it: REST endpoints, Swagger, webhooks, Chatwoot integration - same routes, same payloads.
- The **engine** is a single Go process per host, reached over a unix socket. Its session manager is thread-safe and starts one lightweight whatsmeow client per number.
- **No browser anywhere in the stack.** Browser engines cost a full Chromium plus a Node heap per session; whatsmeow implements the WhatsApp multi-device protocol natively in Go.

## The GOWS engine

[CloudBlackhand/GOWS](https://github.com/CloudBlackhand/GOWS) implements the engine side of the protocol (`proto/gows.proto`):

- Session lifecycle: start, stop, logout, state, pairing by QR or **pairing code**
- Messaging: send text and media, reactions, read markers
- Presence: send, subscribe, chat presence
- **Newsletters**: list, info, create, follow/unfollow, mute
- Media: download on demand, processing pipeline with libvips and ffmpeg
- Storage: SQLite per session
- Server: gRPC over a unix socket, 16 MB message cap, multi-arch release binaries (amd64/arm64) built by CI

## Quick start

Requires Docker. Build the image - it compiles nothing locally, but it does download the engine binary from the GOWS releases:

```bash
git clone https://github.com/CloudBlackhand/newaha.git && cd newaha

# use the Go engine, not the browser one
cp .env.example .env
sed -i 's/WHATSAPP_DEFAULT_ENGINE=WEBJS/WHATSAPP_DEFAULT_ENGINE=GOWS/' .env

docker build -t newaha .
docker run -d --name newaha \
  -p 127.0.0.1:3000:3000 \
  -v "$PWD/sessions:/app/.sessions" \
  --env-file .env \
  newaha
```

Then drive the API:

```bash
# 1. create and start a session
curl -X POST localhost:3000/api/sessions -H 'content-type: application/json' \
  -d '{"name":"default"}'
curl -X POST localhost:3000/api/default/start

# 2. pair the number (scan the QR with the WhatsApp app)
curl localhost:3000/api/default/auth/qr

# 3. send a message
curl -X POST localhost:3000/api/sendText -H 'content-type: application/json' \
  -d '{"session":"default","chatId":"5511999999999@c.us","text":"hello from newaha"}'
```

Swagger UI and the dashboard are served by the app as in upstream WAHA.

## Configuration for scale

The knobs that matter when sessions multiply:

| Variable | Default here | Purpose |
| -------- | ------------ | ------- |
| `WHATSAPP_DEFAULT_ENGINE` | `WEBJS` - **set `GOWS`** | Selects the engine; GOWS is the whole point |
| `NODE_OPTIONS` | `--max-old-space-size=1024` | Node heap cap; raise only if the API layer is the bottleneck |
| `WHATSAPP_DOWNLOAD_MEDIA` | `false` | Keep media off the disk unless the workload needs it |
| `WAHA_GOWS_PATH`, `WAHA_GOWS_SOCKET` | `/app/gows`, `/tmp/gows.sock` | Engine binary location and socket |

Beyond that, everything is upstream WAHA configuration - see the upstream docs for storage backends, webhooks, authentication and Chatwoot.

## Project status

Working software, built for a real deployment need, shared as a portfolio and a starting point - not a product. Honest caveats:

- It tracks a pinned upstream version (`2026.2.1`); rebasing is deliberate work, not automatic.
- The engine implements the core surface of the protocol (see the list above); exotic upstream engine features may be missing.
- No benchmark numbers are claimed here. The memory win is structural - one Go process and no browsers - not a benchmarketing figure.
- Multi-session orchestration in WAHA Core vs Plus semantics still applies; check upstream docs for what your tier of API surface expects.

## License and attribution

- **newaha** is a modification of [WAHA](https://github.com/devlikeapro/waha) by devlikeapro, distributed under the same **Apache License 2.0** as upstream. Copyright of the original work remains with its authors; the modifications are documented in this README and visible in the diff.
- **GOWS** is an independent implementation of the engine protocol, built on [whatsmeow](https://github.com/tulir/whatsmeow) (check its license for use and distribution terms).
- "WhatsApp" is a trademark of Meta. This is an unofficial, independent project, not affiliated with or endorsed by Meta, devlikeapro, or the WAHA project.
- Automating WhatsApp may violate WhatsApp's Terms of Service and can get numbers banned. You are responsible for how you use this.
