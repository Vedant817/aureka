import { test } from 'node:test';
import assert from 'node:assert/strict';
import { degradeToTelephony } from '../../../packages/voice/src/telephony.ts';
import { BrowserMicVadController, SpeechPlayer } from '../src/audio/voicePipeline.ts';

function browserFakes(values: Record<string, unknown>) {
  const original = Object.keys(values).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const [name, value] of Object.entries(values)) {
    Object.defineProperty(globalThis, name, { value, configurable: true });
  }
  return () => {
    for (const [name, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  };
}

function fakeStream() {
  const track = {
    enabled: true,
    stopped: false,
    stop() { this.stopped = true; },
  };
  return { track, getAudioTracks: () => [track], getTracks: () => [track] };
}

function captureFixture(getUserMedia: () => Promise<ReturnType<typeof fakeStream>>, window: object = {}) {
  let tick: () => void = () => assert.fail('Capture did not schedule a frame');
  let processor: { onaudioprocess?: (event: unknown) => void };
  let rms = 0;
  let time = 0;
  class Context {
    sampleRate = 16000;
    destination = {};
    createMediaStreamSource() { return { connect() {} }; }
    createAnalyser() { return { fftSize: 1024, getFloatTimeDomainData(data: Float32Array) { data.fill(rms); } }; }
    createScriptProcessor() {
      const node = { onaudioprocess: undefined, connect() {}, disconnect() {} };
      processor = node;
      return node;
    }
    async close() {}
  }

  const restore = browserFakes({
    navigator: { mediaDevices: { getUserMedia } },
    window,
    AudioContext: Context,
    performance: { now: () => time },
    requestAnimationFrame: (frame: () => void) => { tick = frame; return 1; },
    cancelAnimationFrame: () => undefined,
  });

  return {
    restore,
    frame(at: number, level: number) { time = at; rms = level; tick(); },
    record(samples: Float32Array) {
      processor.onaudioprocess?.({ inputBuffer: { getChannelData: () => samples } });
    },
  };
}

const callbacks = {
  onRms() {},
  onBargeIn() {},
  onAudioTurn() {},
  onBrowserTranscript() {},
  onError(message: string) { assert.fail(message); },
};

function recognitionFixture() {
  type Result = { resultIndex: number; results: Array<Array<{ transcript: string }> & { isFinal: boolean }> };
  const recognizers: Recognition[] = [];
  class Recognition {
    lang = '';
    onresult: ((result: Result) => void) | null = null;
    onerror: ((event: { error: string }) => void) | null = null;
    onend: (() => void) | null = null;
    constructor() { recognizers.push(this); }
    start() {}
    abort() {}
  }
  return { recognizers, window: { SpeechRecognition: Recognition } };
}

function retryTimers() {
  const pending = new Map<number, { callback: () => void; delay: number }>();
  let nextId = 0;
  const restore = browserFakes({
    setTimeout: (callback: () => void, delay: number) => {
      const id = ++nextId;
      pending.set(id, { callback, delay });
      return id;
    },
    clearTimeout: (id: number) => { pending.delete(id); },
  });
  return {
    pending,
    restore,
    runNext() {
      assert.equal(pending.size, 1);
      const [id, task] = pending.entries().next().value!;
      pending.delete(id);
      task.callback();
    },
  };
}

test('Pending OTP mute disables microphone track and prevents cloud audio capture callbacks (browser API FIXTURE)', async () => {
  const stream = fakeStream();
  const fixture = captureFixture(async () => stream);
  let outgoing = 0;
  const controller = new BrowserMicVadController(new SpeechPlayer(), {
    ...callbacks,
    onAudioTurn() { outgoing++; },
    onBrowserTranscript() { outgoing++; },
  });
  try {
    controller.setMode('cloud', 'en');
    controller.setKeypadMuted(true);
    await controller.start();
    assert.equal(stream.track.enabled, false);
    const audio = new Float32Array(16000).fill(0.1);
    fixture.frame(100, 0.1);
    fixture.record(audio);
    fixture.frame(800, 0);
    assert.equal(outgoing, 0);
    controller.setKeypadMuted(false);
    assert.equal(stream.track.enabled, true);
    fixture.frame(850, 0.1);
    fixture.record(audio);
    controller.setKeypadMuted(true);
    assert.equal(stream.track.enabled, false);
    fixture.frame(1600, 0);
    assert.equal(outgoing, 0);
    controller.setKeypadMuted(false);
    fixture.frame(1700, 0.1);
    fixture.record(audio);
    fixture.frame(2400, 0);
    assert.equal(outgoing, 1);
  } finally {
    controller.stop();
    fixture.restore();
  }
});

test('Microphone permission denial can be retried, and stopping a call permits fresh capture', async () => {
  const streams = [fakeStream(), fakeStream()];
  let requests = 0;
  const fixture = captureFixture(async () => {
    const attempt = requests++;
    if (!attempt) throw new Error('Permission dismissed');
    return streams[attempt - 1];
  });
  const controller = new BrowserMicVadController(new SpeechPlayer(), callbacks);
  try {
    controller.setMode('cloud', 'en');
    await assert.rejects(controller.start(), /Permission dismissed/);
    await controller.start();
    assert.equal(controller.isRunning(), true);
    controller.stop();
    assert.equal(streams[0].track.stopped, true);
    await controller.start();
    assert.equal(requests, 3);
    assert.equal(controller.isRunning(), true);
    assert.equal(streams[1].track.stopped, false);
  } finally {
    controller.stop();
    fixture.restore();
  }
});

test('A stopped permission request cannot reactivate capture or clear a newer start', async () => {
  const oldStream = fakeStream();
  const newStream = fakeStream();
  let grantOld: (stream: ReturnType<typeof fakeStream>) => void = () => assert.fail('No pending permission request');
  let requests = 0;
  const fixture = captureFixture(() => {
    if (++requests === 1) return new Promise((resolve) => { grantOld = resolve; });
    return Promise.resolve(newStream);
  });
  const controller = new BrowserMicVadController(new SpeechPlayer(), callbacks);
  try {
    controller.setMode('cloud', 'en');
    const oldStart = controller.start();
    const coalescedStart = controller.start();
    assert.equal(requests, 1);
    controller.stop();
    await controller.start();
    grantOld(oldStream);
    await Promise.all([oldStart, coalescedStart]);
    assert.equal(requests, 2);
    assert.equal(oldStream.track.stopped, true);
    assert.equal(newStream.track.stopped, false);
    assert.equal(controller.isRunning(), true);
  } finally {
    controller.stop();
    fixture.restore();
  }
});

test('The replaced browser recognizer cannot send late results and fatal failures stop capture', async () => {
  const { recognizers, window } = recognitionFixture();
  const stream = fakeStream();
  const fixture = captureFixture(async () => stream, window);
  const outgoing: string[] = [];
  const errors: string[] = [];
  const controller = new BrowserMicVadController(new SpeechPlayer(), {
    ...callbacks,
    onBrowserTranscript: (text) => outgoing.push(text),
    onError: (message) => errors.push(message),
  });
  const result = (transcript: string, isFinal: boolean) => Object.assign([{ transcript }], { isFinal });

  try {
    await controller.start();
    const oldResult = recognizers[0].onresult!;
    controller.setMode('browser_local', 'hi');
    assert.equal(recognizers[1].lang, 'hi-IN');
    oldResult({ resultIndex: 0, results: [result('stale', true)] });
    recognizers[1].onresult?.({ resultIndex: 1, results: [result('earlier', true), result('new', true), result('interim', false)] });
    assert.deepEqual(outgoing, ['new']);
    const duringKeypad = recognizers[1].onresult!;
    controller.setKeypadMuted(true);
    duringKeypad({ resultIndex: 0, results: [result('muted', true)] });
    assert.deepEqual(outgoing, ['new']);
    controller.setKeypadMuted(false);
    const latest = recognizers[2];
    latest.onerror?.({ error: 'no-speech' });
    assert.equal(controller.isRunning(), true);
    latest.onerror?.({ error: 'not-allowed' });
    assert.equal(controller.isRunning(), false);
    assert.equal(stream.track.stopped, true);
    assert.match(errors[0], /Type your message/);
    assert.equal(latest.onend, null);
  } finally {
    controller.stop();
    fixture.restore();
  }
});

test('Transient recognizer errors use bounded delayed retries while permission denial stops immediately', async () => {
  const { recognizers, window } = recognitionFixture();
  const fixture = captureFixture(async () => fakeStream(), window);
  const timers = retryTimers();
  const errors: string[] = [];
  const controller = new BrowserMicVadController(new SpeechPlayer(), { ...callbacks, onError: (message) => errors.push(message) });
  try {
    await controller.start();
    for (const [index, error] of ['network', 'aborted'].entries()) {
      recognizers[index].onerror?.({ error });
      assert.equal(recognizers.length, index + 1);
      assert.equal(controller.isRunning(), true);
      assert.equal(timers.pending.values().next().value?.delay, 250);
      timers.runNext();
    }
    recognizers[2].onerror?.({ error: 'network' });
    assert.equal(controller.isRunning(), false);
    assert.equal(timers.pending.size, 0);
    assert.match(errors[0], /could not recover/);
    await controller.start();
    recognizers[3].onerror?.({ error: 'not-allowed' });
    assert.equal(controller.isRunning(), false);
    assert.equal(timers.pending.size, 0);
    assert.equal(errors.length, 2);
  } finally {
    controller.stop();
    timers.restore();
    fixture.restore();
  }
});

test('Pending recognition retry cannot reactivate capture after keypad mute, provider switch, or stop', async () => {
  const { recognizers, window } = recognitionFixture();
  const fixture = captureFixture(async () => fakeStream(), window);
  const timers = retryTimers();
  const controller = new BrowserMicVadController(new SpeechPlayer(), callbacks);
  try {
    await controller.start();
    recognizers[0].onerror?.({ error: 'network' });
    const beforeKeypad = timers.pending.values().next().value!.callback;
    controller.setKeypadMuted(true);
    assert.equal(timers.pending.size, 0);
    beforeKeypad();
    assert.equal(recognizers.length, 1);

    controller.setKeypadMuted(false);
    recognizers[1].onerror?.({ error: 'network' });
    const beforeModeChange = timers.pending.values().next().value!.callback;
    controller.setMode('cloud', 'en');
    assert.equal(timers.pending.size, 0);
    beforeModeChange();
    assert.equal(recognizers.length, 2);

    controller.setMode('browser_local', 'en');
    recognizers[2].onend?.(); // A rapid end without a result also has a retry cap.
    const beforeStop = timers.pending.values().next().value!.callback;
    controller.stop();
    assert.equal(timers.pending.size, 0);
    await controller.start();
    beforeStop();
    assert.equal(recognizers.length, 4);
    assert.equal(controller.isRunning(), true);
  } finally {
    controller.stop();
    timers.restore();
    fixture.restore();
  }
});

test('Missing browser speech recognition releases the microphone and offers typed input', async () => {
  const stream = fakeStream();
  const fixture = captureFixture(async () => stream);
  const errors: string[] = [];
  const controller = new BrowserMicVadController(new SpeechPlayer(), { ...callbacks, onError: (message) => errors.push(message) });
  try {
    await controller.start();
    assert.equal(controller.isRunning(), false);
    assert.equal(stream.track.stopped, true);
    assert.match(errors[0], /Type your message/);
  } finally {
    controller.stop();
    fixture.restore();
  }
});

test('Barge-in accumulates observed speech across a short pause and ignores separated noise', async () => {
  class PlayingSpeech extends SpeechPlayer {
    stops = 0;
    override isSpeaking() { return this.stops === 0; }
    override stop() { this.stops++; return 2; }
  }
  const fixture = captureFixture(async () => fakeStream());
  const player = new PlayingSpeech();
  const interruptions: number[] = [];
  const controller = new BrowserMicVadController(player, { ...callbacks, onBargeIn: (ms) => interruptions.push(ms) });
  try {
    controller.setMode('cloud', 'en');
    await controller.start();
    for (let at = 0; at <= 100; at += 20) fixture.frame(at, 0.1);
    for (let at = 120; at < 280; at += 20) fixture.frame(at, 0);
    fixture.frame(280, 0.1);
    fixture.frame(560, 0.1); // Resuming the frame loop cannot count unobserved time.
    for (let at = 580; at <= 700; at += 20) fixture.frame(at, 0);
    assert.deepEqual(interruptions, []);
    for (let at = 720; at <= 840; at += 20) fixture.frame(at, 0.1);
    for (let at = 860; at < 920; at += 20) fixture.frame(at, 0);
    for (let at = 920; at < 1040; at += 20) fixture.frame(at, 0.1);
    assert.deepEqual(interruptions, []);
    fixture.frame(1040, 0.1);
    fixture.frame(1060, 0.1);
    assert.deepEqual(interruptions, [322]);
    assert.equal(player.stops, 1);
  } finally {
    controller.stop();
    fixture.restore();
  }
});

test('Cloud mic capture applies the selected G.711 simulation to the actual ASR audio', async () => {
  const fixture = captureFixture(async () => fakeStream());
  const turns: Array<{ wav: Buffer; vadMs: number }> = [];
  const controller = new BrowserMicVadController(new SpeechPlayer(), {
    ...callbacks,
    onAudioTurn: (audio, vadMs) => turns.push({ wav: Buffer.from(audio, 'base64'), vadMs }),
  });
  const samples = Float32Array.from({ length: 8000 }, (_, i) => 0.4 * Math.sin(i / 7));
  try {
    controller.setMode('cloud', 'en');
    await controller.start();
    fixture.frame(100, 0.1);
    fixture.record(samples);
    fixture.frame(810, 0);
    controller.setMode('cloud', 'en', 'telephony_8khz_g711');
    fixture.frame(900, 0.1);
    fixture.record(samples);
    fixture.frame(1610, 0);

    assert.equal(turns.length, 2);
    const [clean, degraded] = turns;
    assert.equal(clean.vadMs, 710);
    assert.equal(degraded.vadMs, 710);
    assert.equal(clean.wav.readUInt32LE(24), 16000);
    assert.equal(degraded.wav.readUInt32LE(24), 16000);
    assert.equal(degraded.wav.length, clean.wav.length);
    assert.notDeepEqual(degraded.wav.subarray(44), clean.wav.subarray(44));
    const sample = degradeToTelephony(samples).samples[400];
    assert.equal(degraded.wav.readInt16LE(44 + 400 * 2), Math.trunc(sample * (sample < 0 ? 0x8000 : 0x7fff)));
  } finally {
    controller.stop();
    fixture.restore();
  }
});

test('A stopped or replaced recording cannot interrupt current playback state', async () => {
  const instances: FakeAudio[] = [];
  class FakeAudio {
    currentTime = 2;
    duration = 4;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    failStart: () => void = () => assert.fail('No pending audio startup');
    constructor() { instances.push(this); }
    play() {
      if (instances.length === 2) return Promise.resolve();
      return new Promise<void>((_, reject) => { this.failStart = () => reject(new Error('Playback blocked')); });
    }
    pause() {}
  }
  const restore = browserFakes({ Audio: FakeAudio });
  const errors: string[] = [];
  const player = new SpeechPlayer((message) => errors.push(message));
  const tts = { audioBase64: 'YQ==', mimeType: 'audio/wav' };
  try {
    const previous = player.play('Earlier reply', 'en', tts);
    const staleEnd = instances[0].onended!;
    assert.equal(player.isSpeaking(), false);
    await player.play('Current reply', 'en', tts);
    staleEnd();
    instances[0].failStart();
    await previous;
    assert.equal(player.isSpeaking(), true);
    assert.deepEqual(player.heardProgress(), { ratio: 0.5, source: 'audio_element' });
    assert.deepEqual(errors, []);
    const blocked = player.play('Later reply', 'en', tts);
    instances[2].failStart();
    await blocked;
    assert.equal(player.isSpeaking(), false);
    assert.match(errors[0], /Read the reply in the transcript/);
  } finally {
    player.stop();
    restore();
  }
});

test('S01 web gate: listen-disarmed disables track, blocks cloud capture, and never starts browser recognition', async () => {
  // Cloud path: disarmed before start -> no capture callbacks; re-arm -> flows.
  const stream = fakeStream();
  const fixture = captureFixture(async () => stream);
  let outgoing = 0;
  const cloud = new BrowserMicVadController(new SpeechPlayer(), {
    ...callbacks,
    onAudioTurn() { outgoing++; },
    onBrowserTranscript() { outgoing++; },
  });
  try {
    cloud.setMode('cloud', 'en');
    cloud.setListenArmed(false);
    assert.equal(cloud.isListenArmed(), false);
    await cloud.start();
    assert.equal(stream.track.enabled, false);
    const audio = new Float32Array(16000).fill(0.1);
    fixture.frame(100, 0.1);
    fixture.record(audio);
    fixture.frame(900, 0);
    assert.equal(outgoing, 0);
    cloud.setListenArmed(true);
    assert.equal(stream.track.enabled, true);
    fixture.frame(1000, 0.1);
    fixture.record(audio);
    fixture.frame(1800, 0);
    assert.equal(outgoing, 1);
    // Disarm mid-utterance: buffered audio must not be posted.
    cloud.setListenArmed(false);
    fixture.frame(1900, 0.1);
    fixture.record(audio);
    cloud.setListenArmed(true);
    fixture.frame(2700, 0);
    assert.equal(outgoing, 1);
  } finally {
    cloud.stop();
    fixture.restore();
  }

  // browser_local path: recognition starts only while armed.
  const { recognizers, window } = recognitionFixture();
  const localStream = fakeStream();
  const localFixture = captureFixture(async () => localStream, window);
  const local = new BrowserMicVadController(new SpeechPlayer(), callbacks);
  try {
    local.setMode('browser_local', 'en');
    local.setListenArmed(false);
    await local.start();
    assert.equal(recognizers.length, 0);
    local.setListenArmed(true);
    assert.equal(recognizers.length, 1);
    local.setListenArmed(false);
    assert.equal((recognizers[0] as unknown as { onresult: unknown }).onresult, null);
  } finally {
    local.stop();
    localFixture.restore();
  }
});
