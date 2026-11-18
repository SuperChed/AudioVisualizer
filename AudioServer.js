const portAudio = require('naudiodon');
const { WebSocketServer } = require('ws');

const TARGET_DEVICE_ID = 31; // Microphone (StudioLive AR12)
const CHANNEL_COUNT = 14;    // Replace with your interface's input count
const BROADCAST_INTERVAL_MS = 100; // 10 times per second

// 1. Start WebSocket Server
const wss = new WebSocketServer({ port: 8080 });
console.log('WebSocket server listening on ws://localhost:8080');

// Shared accumulators between the audio loop and the 100ms timer
let accumulatedSquares = new Float64Array(CHANNEL_COUNT);
let accumulatedPeaks = new Float64Array(CHANNEL_COUNT);
let accumulatedFrames = 0;

// 2. Configure Audio Input Stream
const ai = new portAudio.AudioIO({
  inOptions: {
    channelCount: CHANNEL_COUNT,
    sampleFormat: portAudio.SampleFormat16Bit,
    sampleRate: 44100,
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
  const payload = JSON.stringify({ timestamp: Date.now(), channels });
  for (const client of wss.clients) {
    if (client.readyState === 1) { // WebSocket.OPEN
      client.send(payload);
    }
  }
}, BROADCAST_INTERVAL_MS);

ai.on('error', (err) => console.error('Audio stream error:', err));
ai.start();