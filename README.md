# MAAMV – Multi-Channel Audio Visualizer

A Node server reads live input levels from a multi-channel audio interface and any attached MIDI devices. It serves the visualizer pages and streams the data to every connected browser over WebSocket. Open as many browser windows (or machines) as you like; they all receive the same data.

## Setup

```
npm install
npm start
```

The server prints the addresses to open:

- `http://localhost:8080/` – the visualizer (`Visualizer.html`)
- `http://localhost:8080/Meters.html` – simple level meters

The page and the WebSocket share one port (`server.port` in `config.json`). From another machine on your network, use `http://<server-machine-address>:<port>/`. Opening the `.html` files straight from disk also works, but then the page can only reach `localhost` on the default port 8080, so use the http address if you change the port. anime.js loads from `node_modules`, so no internet connection is needed after install.

## Configuration (`config.json`)

Everything is set in `config.json`; you don't need to edit the `.js` or `.html` files. The file has four sections:

| Section | Applies | Purpose |
| --- | --- | --- |
| `audio` | on restart | Audio input device and format |
| `midi` | on restart | Which MIDI input to listen to |
| `server` | on restart | Port and update rate |
| `visualizer` | **live** | Style, channel and MIDI mappings, colours and shape parameters |

Changes to the `visualizer` section take effect as soon as you save `config.json`: every open browser updates without a reload or restart. Changes to the other sections need a restart (`npm start`). If you save a file with a mistake in it, the server keeps the previous visualizer settings and prints a warning.

If a setting is missing, the default is used. If a device or server setting is wrong (unknown device, too many channels, port in use, invalid JSON on startup), the server prints what is wrong and exits instead of starting with a bad setup.

### Devices and server

```json
"audio":  { "deviceId": 31, "deviceName": "", "channelCount": 14, "sampleRate": 44100 },
"midi":   { "enabled": true, "inputName": "" },
"server": { "port": 8080, "broadcastIntervalMs": 100 }
```

| Setting | Meaning |
| --- | --- |
| `audio.deviceId` | Audio input device ID from `npm run list-devices` |
| `audio.deviceName` | Optional. If set, it is used instead of `deviceId`: the first input device whose name contains this text (case-insensitive). Names are steadier than IDs, which can change after replugging or rebooting |
| `audio.channelCount` | Number of input channels to read, up to the device's maximum |
| `audio.sampleRate` | Sample rate in Hz; change it if your device rejects 44100 |
| `midi.enabled` | `false` turns MIDI off |
| `midi.inputName` | Empty = listen to every MIDI input. Otherwise only inputs whose name contains this text |
| `server.port` | Port for the pages and the WebSocket |
| `server.broadcastIntervalMs` | How often audio levels are sent to browsers (100 = 10 times per second) |

### Switching to a different audio or MIDI device

1. Run `npm run list-devices` (this runs `node InterfaceCheck.js`). It prints two tables:

   Audio input devices (every device with at least one input channel):

   | Column | Meaning |
   | --- | --- |
   | `id` | Value for `audio.deviceId` |
   | `name` | Device name, for `audio.deviceName` or to help you pick the right one |
   | `channels` | Maximum input channels (upper limit for `audio.channelCount`) |
   | `sampleRate` | Device default sample rate |

   MIDI input devices: `id`, `name` and `manufacturer`. Use the `name`, or part of it, for `midi.inputName`.

2. Edit `config.json` with the new ID or name and channel count.
3. Restart the server with `npm start`. On startup it prints the audio device it picked.

Notes:
- The same audio device often appears more than once (for example under different host APIs such as MME, WASAPI or ASIO). Try another entry if one gives errors or too few channels. If a `deviceName` matches several devices the server uses the first one that has enough channels and prints a warning.
- Plug in or remove MIDI devices while the server is running and it picks them up.

## Visualizer settings

```json
"visualizer": {
  "style": "orbit",
  "levels":   { "floorDb": -60, "burstThreshold": 0.08, "smoothingMs": 110 },
  "view":     { "fit": "stretch", "scale": 1 },
  "channels": [ { "channel": 1, "label": "Drums", "drives": "burst", "color": "#ff5a5f" }, ... ],
  "midiMap":  { "noteBurst": true, "notePitchDrives": "hue", "cc": [ ... ], "pitchBendDrives": "speed" },
  "styles":   { "orbit": { ... }, "crystal": { ... }, "waves": { ... } }
}
```

Anything you leave out falls back to the built-in default. Objects are merged key by key, so you can override a single parameter; lists (`channels`, `midiMap.cc`) replace the default list as a whole.

### Drivers

Audio channels and MIDI messages are mapped to five **drivers**. Each style decides how a driver looks.

| Driver | Kind | Orbit | Crystal | Waves |
| --- | --- | --- | --- | --- |
| `burst` | one-shot pulse | circular shockwave | polygon shockwave | ripple travelling out from the centre |
| `size` | level | core size and glow | size of the polygons | wave height |
| `speed` | level, can go negative | ring rotation | polygon rotation | wave flow speed |
| `hue` | level | colour shift | colour shift | colour shift |
| `spread` | level | ring radius and wobble | twist between layers | spacing between lines |

### Style

`style` picks the look: `orbit` (glowing core, particle ring, circles), `crystal` (nested rotating polygons) or `waves` (flowing lines). The dropdown in the page header switches style for that browser only, which is handy for trying them out or showing different styles on different screens. The `style` setting is the default for browsers that haven't picked one.

### Screen fit and fullscreen

Screens come in all shapes (laptop, 16:9 TV, ultra-wide, a phone held upright), so there are a few ways to make the visuals fill the display.

**Fit** (`view.fit`, or the "Fit" dropdown in the header):

| Fit | Behaviour |
| --- | --- |
| `stretch` | The visuals stretch to fill the whole screen. Shapes become ovals on a wide screen. The default |
| `contain` | Proportions are kept and everything stays on screen. Round shapes stay round, with empty space at the sides of a wide screen |
| `cover` | Proportions are kept and the long side of the screen sets the size, so a wide screen is filled and the top and bottom can be cropped |

`view.scale` is an overall size multiplier (1 = default, 1.2 = 20% bigger). `waves` always spans the full width; the fit mainly changes `orbit` and `crystal`.

**Fullscreen and clean mode:**

| Control | Effect |
| --- | --- |
| **Fullscreen** button, `F` key, or double-click the visuals | Browser fullscreen with only the visuals. `Esc` exits |
| `H` key | Hides or shows the header, legend and meters without going fullscreen |
| Mouse | The pointer disappears after 3 idle seconds in clean mode |

**Per-screen settings in the address:** the page reads `style`, `fit` and `clean` from the URL, so every screen can have its own setup without touching `config.json`:

```
http://<server>:8080/?style=waves&fit=stretch&clean      big TV, wave lines, controls hidden
http://<server>:8080/?style=orbit&fit=contain            round orbit on a tablet or phone
```

The dropdowns and URL only affect that one browser. `config.json` sets the defaults for everyone.

### Channel mapping (`channels`)

Each entry maps one audio channel to a driver:

| Field | Meaning |
| --- | --- |
| `channel` | Audio channel number (1 = first channel), up to `audio.channelCount` |
| `label` | Name shown in the legend and meters |
| `drives` | `burst`, `size`, `speed`, `hue` or `spread` |
| `color` | Legend dot colour (optional) |

If several channels drive the same driver, the loudest one wins. A `burst` channel fires when its peak rises above `levels.burstThreshold`. Channels above `audio.channelCount` stay silent, and the server warns about them at startup.

### MIDI mapping (`midiMap`)

| Setting | Meaning |
| --- | --- |
| `noteBurst` | `true` = every note on fires a burst (brightness scales with velocity) |
| `notePitchDrives` | Driver set from the note's pitch class (C to B = 0 to 1), or `null` to turn off |
| `cc` | List of `{ "controller": 1, "label": "Mod wheel", "drives": "spread" }`: controller number (0-127) to a level driver |
| `pitchBendDrives` | Driver set by the pitch wheel (-1 to 1), or `null` to turn off |

MIDI adds to what the audio channels are doing on the same driver.

### Levels

| Setting | Meaning |
| --- | --- |
| `floorDb` | Level that counts as silence (default -60 dB); 0 dB is full scale |
| `burstThreshold` | Peak level (0 to 1) a `burst` channel must rise above to fire |
| `smoothingMs` | How long levels take to glide to a new value |

### Style parameters (`styles`)

Each style has its own parameters; all are optional.

Shared by all three styles: `background` (hex colour), `trail` (0–1; higher clears the previous frame faster, so shorter trails), `hueBase` and `hueRange` (the colour at silence and how far the `hue` driver sweeps it, in degrees), `saturation`, `lightness` (percent), `glow` (blur in pixels), `baseSpeed` and `speedGain` (idle speed and how much the `speed` driver adds), `burstMs` (burst duration).

| Style | Own parameters |
| --- | --- |
| `orbit` | `particleCount`, `ringRadius`, `ringSpreadGain`, `coreRadius`, `coreGain`, `particleSize`, `particleSizeGain`, `wobble`, `burstRadius`, `burstLineWidth` |
| `crystal` | `hueStep` (hue change per layer), `sides`, `layers`, `baseRadius`, `sizeGain`, `spreadTwist`, `lineWidth`, `fillAlpha`, `burstRadius`, `burstLineWidth` |
| `waves` | `hueStep`, `lines`, `baseAmplitude`, `amplitudeGain`, `frequency`, `baseSpacing`, `spreadGain`, `lineWidth`, `burstAmplitude`, `burstWidth` |

Sizes (`ringRadius`, `baseRadius`, `burstRadius`, `baseAmplitude` and so on) are fractions of the screen size, so the visuals scale with any display. 1.0 is the full screen height or width (depending on `view.fit`).

`config.json` ships with every parameter at its default value, so you can tweak numbers in place.

## WebSocket messages

Every message is JSON with a `type`:

```
{ "type": "config", "visualizer": { ... } }   // on connect, and whenever config.json is saved
{ "type": "levels", "timestamp": 0, "channels": [{ "channel": 1, "rmsDb": -30.2, "peakDb": -12.5 }, ...] }   // 10x per second
{ "type": "midi", "event": "noteon" | "noteoff", "note": 60, "velocity": 0.8, "channel": 1, "device": "..." }
{ "type": "midi", "event": "cc", "controller": 1, "value": 0.5, "channel": 1, "device": "..." }
{ "type": "midi", "event": "pitchbend", "value": -1 to 1, "channel": 1, "device": "..." }
{ "type": "midi-status", "inputs": ["Device name", ...] }   // on connect, and whenever devices change
```

`velocity` and CC `value` are 0–1. Frontends should ignore message types they don't know.
