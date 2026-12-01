const portAudio = require('naudiodon');
const { WebMidi } = require('webmidi');

const inputDevices = portAudio.getDevices().filter(d => d.maxInputChannels > 0);
console.log('Audio input devices (id or name -> audio.deviceId / audio.deviceName in config.json; channels = upper limit for audio.channelCount):');
console.table(inputDevices.map(d => ({
  id: d.id,
  name: d.name,
  channels: d.maxInputChannels,
  sampleRate: d.defaultSampleRate
})));

WebMidi.enable()
  .then(() => {
    console.log('MIDI input devices (name, or part of it -> midi.inputName in config.json):');
    if (WebMidi.inputs.length === 0) {
      console.log('  (none found)');
    } else {
      console.table(WebMidi.inputs.map(i => ({ id: i.id, name: i.name, manufacturer: i.manufacturer })));
    }
    process.exit(0);
  })
  .catch(err => {
    console.error('MIDI unavailable:', err.message || err);
    process.exit(1);
  });
