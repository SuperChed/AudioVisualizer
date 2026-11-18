const portAudio = require('naudiodon');

const inputDevices = portAudio.getDevices().filter(d => d.maxInputChannels > 0);
console.table(inputDevices.map(d => ({
  id: d.id,
  name: d.name,
  channels: d.maxInputChannels,
  sampleRate: d.defaultSampleRate
})));