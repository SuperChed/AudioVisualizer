const portAudio = require('naudiodon');
const http = require('http');
const { WebSocketServer } = require('ws');
const { WebMidi } = require('webmidi'); // needs the "jzz" package when running in Node

const fs = require('fs');
const path = require('path');

// --- Configuration (config.json) ---------------------------------------------
// Edit config.json instead of this file; run `npm run list-devices` to see device IDs and names.
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DEFAULT_CONFIG = {
  audio: { deviceId: null, deviceName: '', channelCount: 4, sampleRate: 44100 },
  midi: { enabled: true, inputName: '' },
  server: { port: 8080, broadcastIntervalMs: 100 },
  visualizer: {} // forwarded to the browsers; Visualizer.html fills in its own defaults
};

function fail(message) {
  console.error(`\nConfig error: ${message}\nFix ${CONFIG_PATH} and restart. Run "npm run list-devices" to see available devices.\n`);
  process.exit(1);
}

function loadConfig() {
  let user = {};
  try {
    user = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') {
      console.warn(`No config.json found at ${CONFIG_PATH}; using defaults.`);
    } else {
      fail(`could not read config.json (${err.message})`);
    }
  }
  // Shallow-merge each section so missing keys fall back to defaults
  const config = {};
  for (const section of Object.keys(DEFAULT_CONFIG)) {
    config[section] = { ...DEFAULT_CONFIG[section], ...(user[section] || {}) };
  }
  return config;
}

function resolveAudioDevice(audio) {
  const inputs = portAudio.getDevices().filter(d => d.maxInputChannels > 0);
  const name = (audio.deviceName || '').trim().toLowerCase();
  let device;

  if (name) {
    // A name is more stable than an ID, which can change after replugging or reboots
    const matches = inputs.filter(d => d.name.toLowerCase().includes(name));
    if (matches.length === 0) fail(`no audio input device name contains "${audio.deviceName}".`);
    device = matches.find(d => d.maxInputChannels >= audio.channelCount) || matches[0];
    if (matches.length > 1) {
      console.warn(`"${audio.deviceName}" matches ${matches.length} devices; using id ${device.id}. Set audio.deviceId or a more specific deviceName to choose.`);
    }
  } else if (Number.isInteger(audio.deviceId)) {
    device = inputs.find(d => d.id === audio.deviceId);
    if (!device) fail(`audio.deviceId ${audio.deviceId} is not an input device.`);
  } else {
    fail('set audio.deviceId or audio.deviceName.');
  }

  if (!Number.isInteger(audio.channelCount) || audio.channelCount < 1) {
    fail('audio.channelCount must be a whole number of at least 1.');
  }
  if (audio.channelCount > device.maxInputChannels) {
    fail(`audio.channelCount is ${audio.channelCount} but "${device.name}" (id ${device.id}) has only ${device.maxInputChannels} input channels.`);
  }
  return device;
}

const config = loadConfig();
const audioDevice = resolveAudioDevice(config.audio);

const TARGET_DEVICE_ID = audioDevice.id;
const CHANNEL_COUNT = config.audio.channelCount;
const SAMPLE_RATE = config.audio.sampleRate;
const BROADCAST_INTERVAL_MS = config.server.broadcastIntervalMs;
const MIDI_ENABLED = config.midi.enabled !== false;
const MIDI_INPUT_NAME = (config.midi.inputName || '').trim() || null; // null = listen to every MIDI input

console.log(`Audio: "${audioDevice.name}" (id ${TARGET_DEVICE_ID}), ${CHANNEL_COUNT} channels @ ${SAMPLE_RATE} Hz`);

// 1. Start HTTP + WebSocket server (same port): pages are served over HTTP, live data over WebSocket
const PORT = config.server.port;
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) fail('server.port must be a whole number between 1 and 65535.');

// Only these files are served (exact paths), so nothing else in the folder is exposed
const STATIC_ROUTES = {
  '/': 'Visualizer.html',
  '/Visualizer.html': 'Visualizer.html',
  '/Meters.html': 'Meters.html',
  '/node_modules/animejs/lib/anime.min.js': path.join('node_modules', 'animejs', 'lib', 'anime.min.js')
};
const MIME_TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

const httpServer = http.createServer((req, res) => {
  const file = STATIC_ROUTES[req.url.split('?')[0]];
  if (!file) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
    return;
  }
  fs.readFile(path.join(__dirname, file), (err, data) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end(`Could not read ${file}`);
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

httpServer.on('error', err => {
  if (err.code === 'EADDRINUSE') fail(`port ${PORT} is already in use. Change server.port or stop the other program.`);
  fail(`server error: ${err.message}`);
});
httpServer.listen(PORT, () => {
  console.log(`Open http://localhost:${PORT}/ (Visualizer) or http://localhost:${PORT}/Meters.html`);
  console.log(`WebSocket on ws://localhost:${PORT}`);
});

const wss = new WebSocketServer({ server: httpServer });

// Visualizer settings (config.json "visualizer" section) are sent to every browser on connect, and re-sent
// whenever config.json is saved, so styles, mappings and parameters can be tuned without a restart.
const DRIVERS = ['burst', 'size', 'speed', 'hue', 'spread'];
let visualizerConfig = config.visualizer;

function checkVisualizerConfig(vis) {
  const channels = Array.isArray(vis.channels) ? vis.channels : [];
  channels.forEach(entry => {
    if (!DRIVERS.includes(entry.drives)) console.warn(`visualizer.channels: channel ${entry.channel} drives "${entry.drives}", expected one of ${DRIVERS.join(', ')}.`);
    if (entry.channel > CHANNEL_COUNT) console.warn(`visualizer.channels: channel ${entry.channel} is above audio.channelCount (${CHANNEL_COUNT}); it will stay silent.`);
  });
}

function sendVisualizerConfig(target) {
  const payload = JSON.stringify({ type: 'config', visualizer: visualizerConfig });
  if (target) target.send(payload);
  else broadcast({ type: 'config', visualizer: visualizerConfig });
}

checkVisualizerConfig(visualizerConfig);

let reloadTimer = null;
try {
  fs.watch(CONFIG_PATH, () => {
    clearTimeout(reloadTimer); // editors fire several events per save
    reloadTimer = setTimeout(() => {
      try {
        const fresh = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
        visualizerConfig = fresh.visualizer || {};
        checkVisualizerConfig(visualizerConfig);
        sendVisualizerConfig();
        console.log('config.json changed: visualizer settings reloaded (device/port settings need a restart).');
      } catch (err) {
        console.warn(`config.json changed but could not be read; keeping previous visualizer settings (${err.message})`);
      }
    }, 200);
  });
} catch (err) {
  console.warn(`Not watching config.json for changes (${err.message}).`);
}

function broadcast(message) {
  const payload = JSON.stringify(message);
  for (const client of wss.clients) {
    if (client.readyState === 1) { // WebSocket.OPEN
      client.send(payload);
    }
  }
}

// MIDI input: the server owns the MIDI device and forwards events to every connected frontend.
// Message shapes (all sent over the same WebSocket as the audio levels):
//   { type: 'midi-status', inputs: ['Device name', ...] }
//   { type: 'midi', event: 'noteon' | 'noteoff', note: 0-127, velocity: 0-1, channel: 1-16, device }
//   { type: 'midi', event: 'cc', controller: 0-127, value: 0-1, channel, device }
//   { type: 'midi', event: 'pitchbend', value: -1..1, channel, device }
let midiInputNames = [];

function sendMidiStatus(target) {
  const payload = JSON.stringify({ type: 'midi-status', inputs: midiInputNames });
  if (target) {
    target.send(payload);
  } else {
    broadcast({ type: 'midi-status', inputs: midiInputNames });
  }
}

function attachMidiListeners() {
  WebMidi.inputs.forEach(input => input.removeListener());
  const targets = WebMidi.inputs.filter(input =>
    !MIDI_INPUT_NAME || input.name.toLowerCase().includes(MIDI_INPUT_NAME.toLowerCase())
  );

  targets.forEach(input => {
    const base = e => ({ type: 'midi', channel: e.message.channel, device: input.name });
    input.addListener('noteon', e => broadcast({
      ...base(e), event: 'noteon', note: e.note.number, velocity: e.note.attack
    }));
    input.addListener('noteoff', e => broadcast({
      ...base(e), event: 'noteoff', note: e.note.number, velocity: e.note.release
    }));
    input.addListener('controlchange', e => broadcast({
      ...base(e), event: 'cc', controller: e.controller.number, value: e.value
    }));
    input.addListener('pitchbend', e => broadcast({
      ...base(e), event: 'pitchbend', value: e.value
    }));
  });

  midiInputNames = targets.map(input => input.name);
  console.log(midiInputNames.length
    ? `MIDI inputs: ${midiInputNames.join(', ')}`
    : 'MIDI: no matching input devices found');
  sendMidiStatus();
}

(MIDI_ENABLED ? WebMidi.enable() : Promise.reject(new Error('disabled in config.json')))
  .then(() => {
    attachMidiListeners();
    // Pick up devices plugged in or removed while the server is running
    WebMidi.addListener('connected', attachMidiListeners);
    WebMidi.addListener('disconnected', attachMidiListeners);
  })
  .catch(err => {
    if (!MIDI_ENABLED) console.log('MIDI disabled in config.json');
    else console.error('MIDI unavailable (audio levels still work):', err.message || err);
  });

// Tell each new frontend the visualizer settings and which MIDI inputs are live
wss.on('connection', ws => {
  sendVisualizerConfig(ws);
  sendMidiStatus(ws);
});

// Shared accumulators between the audio loop and the 100ms timer
let accumulatedSquares = new Float64Array(CHANNEL_COUNT);
let accumulatedPeaks = new Float64Array(CHANNEL_COUNT);
let accumulatedFrames = 0;

// 2. Configure Audio Input Stream
const ai = new portAudio.AudioIO({
  inOptions: {
    channelCount: CHANNEL_COUNT,
    sampleFormat: portAudio.SampleFormat16Bit,
    sampleRate: SAMPLE_RATE,
    deviceId: TARGET_DEVICE_ID,
    closeOnError: false
  }
});

// 3. Continuous High-Speed Audio Processing
const BYTES_PER_FRAME = 2 * CHANNEL_COUNT; // 16-bit samples, interleaved across all channels
let leftoverBytes = Buffer.alloc(0);

ai.on('data', (buffer) => {
  // naudiodon's buffer size isn't guaranteed to be a multiple of the frame size,
  // so a trailing partial frame must be carried over instead of read out-of-bounds/dropped
  const combined = leftoverBytes.length > 0 ? Buffer.concat([leftoverBytes, buffer]) : buffer;
  const framesCount = Math.floor(combined.length / BYTES_PER_FRAME);
  const usableBytes = framesCount * BYTES_PER_FRAME;
  leftoverBytes = Buffer.from(combined.subarray(usableBytes));

  if (framesCount === 0) return;

  const samples = new Int16Array(
    combined.buffer,
    combined.byteOffset,
    framesCount * CHANNEL_COUNT
  );

  accumulatedFrames += framesCount;

  for (let i = 0; i < samples.length; i += CHANNEL_COUNT) {
    for (let ch = 0; ch < CHANNEL_COUNT; ch++) {
      const normalized = samples[i + ch] / 32768;
      const abs = Math.abs(normalized);

      accumulatedSquares[ch] += normalized * normalized;
      if (abs > accumulatedPeaks[ch]) {
        accumulatedPeaks[ch] = abs;
      }
    }
  }
});

// 4. Throttled Broadcast Loop (10 times per second)
setInterval(() => {
  // Skip if no audio frames arrived or no clients are listening
  if (accumulatedFrames === 0 || wss.clients.size === 0) {
    accumulatedSquares.fill(0);
    accumulatedPeaks.fill(0);
    accumulatedFrames = 0;
    return;
  }

  const channels = [];

  for (let ch = 0; ch < CHANNEL_COUNT; ch++) {
    const rms = Math.sqrt(accumulatedSquares[ch] / accumulatedFrames);
    const rmsDb = Math.max(-100, 20 * Math.log10(rms || 1e-8));
    const peakDb = Math.max(-100, 20 * Math.log10(accumulatedPeaks[ch] || 1e-8));

    channels.push({
      channel: ch + 1,
      rmsDb: Number(rmsDb.toFixed(1)),
      peakDb: Number(peakDb.toFixed(1))
    });
  }

  // Reset accumulators for the next 100ms window
  accumulatedSquares.fill(0);
  accumulatedPeaks.fill(0);
  accumulatedFrames = 0;

  // Broadcast JSON payload to all connected frontends
  broadcast({ type: 'levels', timestamp: Date.now(), channels });
}, BROADCAST_INTERVAL_MS);

ai.on('error', (err) => console.error('Audio stream error:', err));
ai.start();