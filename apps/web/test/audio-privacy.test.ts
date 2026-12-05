import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BrowserMicVadController, SpeechPlayer } from '../src/audio/voicePipeline.ts';

test('Pending OTP mute disables microphone track and prevents cloud audio capture callbacks (browser API FIXTURE)', async () => {
  const names = ['navigator', 'AudioContext', 'requestAnimationFrame', 'cancelAnimationFrame'] as const;
  const old = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const track = { enabled: true, stop() {} };
  let processor: { onaudioprocess?: (ev: unknown) => void; connect(): void; disconnect(): void };
  class Context {
    sampleRate = 16000; destination = {};
    createMediaStreamSource() { return { connect() {} }; }
    createAnalyser() { return { fftSize: 1024, getFloatTimeDomainData(data: Float32Array) { data.fill(0.8); } }; }
    createScriptProcessor() { processor = { connect() {}, disconnect() {} }; return processor; }
    async close() {}
  }
  const fixture = { navigator: { mediaDevices: { async getUserMedia() { return { getAudioTracks: () => [track], getTracks: () => [track] }; } } }, AudioContext: Context, requestAnimationFrame: () => 1, cancelAnimationFrame: () => undefined };
  for (const name of names) Object.defineProperty(globalThis, name, { value: fixture[name], configurable: true });
  let outgoing = 0;
  const controller = new BrowserMicVadController(new SpeechPlayer(), { onRms() {}, onBargeIn() {}, onAudioTurn() { outgoing++; }, onBrowserTranscript() { outgoing++; }, onError(message) { assert.fail(message); } });
  try {
    controller.setMode('cloud', 'en'); controller.setKeypadMuted(true); await controller.start();
    assert.equal(track.enabled, false);
    processor!.onaudioprocess?.({ inputBuffer: { getChannelData: () => new Float32Array(16000).fill(0.8) } });
    assert.equal(outgoing, 0);
    controller.setKeypadMuted(false); assert.equal(track.enabled, true);
    controller.setKeypadMuted(true); assert.equal(track.enabled, false);
  } finally { controller.stop(); for (const [name, descriptor] of old) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name); } }
});
