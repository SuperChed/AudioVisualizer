# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Git workflow

**Never commit directly to the `main`/`master` branch.** Before committing or pushing anything to GitHub, create a new branch for the change, or ask the user to create/confirm one first. Only commit to main if the user explicitly says to.

## Commands

- `npm install` — install dependencies (`ws`, `naudiodon`). `naudiodon` is a native addon that compiles from source via node-gyp; it needs Python and the MSVC C++ build tools (Visual Studio Build Tools) available on the machine.
- `npm start` — runs `AudioServer.js`, the WebSocket audio server.
- `npm run list-devices` — runs `InterfaceCheck.js`, printing a table of available PortAudio input devices (id, name, channel count, sample rate) via `naudiodon.getDevices()`. Run this whenever the target audio interface changes or disconnects/reconnects — Windows reassigns device `id`s dynamically, so a previously-correct id can silently point at a different device.
- There is no test suite or lint config in this repo; the `test` script is the unmodified npm-init placeholder.

## Architecture

This is a 3-piece, no-build-step system: a Node WebSocket server reading live multichannel audio, and static HTML/JS frontends that connect to it directly (open via `file://` or any static server — no bundler).

- **AudioServer.js** — the only backend piece. Opens a `naudiodon` `AudioIO` input stream against a specific device (`TARGET_DEVICE_ID`, `CHANNEL_COUNT` constants near the top of the file — these are hardcoded for whatever interface is currently plugged in and must be updated together whenever the interface changes), accumulates per-channel RMS/peak over a 100ms window, and broadcasts `{ timestamp, channels: [{ channel, rmsDb, peakDb }] }` as JSON to all connected WebSocket clients on `ws://localhost:8080`, 10 times/sec.
  - The `data` handler deinterleaves raw 16-bit PCM into per-channel samples. **naudiodon delivers fixed-size buffers regardless of channel count**, so the buffer length is not guaranteed to be an exact multiple of the frame size (`channels * 2 bytes`). The handler carries leftover partial-frame bytes over to the next callback (`leftoverBytes`) rather than reading past the buffer — removing that carryover reintroduces silent out-of-bounds reads that permanently corrupt (`NaN`) whichever channels don't divide evenly into the buffer size.
- **InterfaceCheck.js** — standalone diagnostic script, not imported by anything else. Lists input-capable devices so you can find the right `TARGET_DEVICE_ID`/`CHANNEL_COUNT` for AudioServer.js.
- **Meters.html** — minimal frontend: connects to the WebSocket and renders one vertical dB bar per channel received. Useful as a bare-bones signal-presence check.
- **Visualizer.html** — the main frontend. Only looks at channels 1–4 (labeled Drums/Bass/Guitar/SaxKeys — hardcoded in `CHANNEL_LABELS`/`VISUAL_CHANNELS`), each driving a distinct parameter of a single canvas visualization instead of one meter per channel:
  - Drums → edge-triggered shockwave bursts (anime.js one-shot animations)
  - Bass → core orb radius/glow
  - Guitar → orbiting particle ring rotation speed
  - SaxKeys → hue of the whole palette
  - Channel levels arrive at 10Hz over the WebSocket and are smoothed with anime.js tweens into a shared `levels` object, which a `requestAnimationFrame` loop reads every frame for fluid motion independent of the websocket tick rate.
  - The same per-channel meter bars from Meters.html are reused in a `<footer>` (for testing/debugging), toggleable via a "Hide/Show Meters" button, filtered to channels 1–4 only.
