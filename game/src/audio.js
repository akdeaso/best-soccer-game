// Sound, all synthesised with the WebAudio API (no audio files): referee whistle, boot on
// ball, post clang, tackle scuff, and a crowd that murmurs, gasps and roars. Everything
// plays into buses (sfx, crowd, ui) under one master with a limiter.

export function createAudio() {
  return { context: null, master: null, buses: null, noise: null, ambience: null, muted: false, lastKickAt: 0 };
}

/** Browsers only allow sound after a gesture: build the graph on the first key or click. */
export function unlockAudio(audio) {
  if (audio.context) {
    if (audio.context.state === 'suspended') audio.context.resume();
    return;
  }
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) return;
  const context = new Context();
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.ratio.value = 12;
  limiter.connect(context.destination);
  const master = context.createGain();
  master.gain.value = audio.muted ? 0 : 0.85;
  master.connect(limiter);
  const makeBus = (level) => {
    const bus = context.createGain();
    bus.gain.value = level;
    bus.connect(master);
    return bus;
  };
  audio.context = context;
  audio.master = master;
  audio.buses = { sfx: makeBus(0.9), crowd: makeBus(0.7), ui: makeBus(0.5) };
  audio.noise = createNoiseBuffer(context);
  startCrowdAmbience(audio);
}

function createNoiseBuffer(context) {
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return buffer;
}

export function setMuted(audio, muted) {
  audio.muted = muted;
  if (audio.master) audio.master.gain.setTargetAtTime(muted ? 0 : 0.85, audio.context.currentTime, 0.02);
}

/** The constant murmur of the stands: looped noise through a band-pass that opens with mood. */
function startCrowdAmbience(audio) {
  const { context } = audio;
  const source = context.createBufferSource();
  source.buffer = audio.noise;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 650;
  filter.Q.value = 0.55;
  const gain = context.createGain();
  gain.gain.value = 0.05;
  source.connect(filter).connect(gain).connect(audio.buses.crowd);
  source.start();
  audio.ambience = { filter, gain };
}

/** Raises or settles the murmur as the crowd's excitement (0..1) changes. */
export function setCrowdExcitement(audio, level) {
  if (!audio.ambience) return;
  const now = audio.context.currentTime;
  audio.ambience.gain.gain.setTargetAtTime(0.045 + level * 0.16, now, 0.25);
  audio.ambience.filter.frequency.setTargetAtTime(600 + level * 650, now, 0.25);
}

/** A pea whistle: two close tones with a fast warble. kind: 'start', 'short', 'half', 'full'. */
export function playRefereeWhistle(audio, kind) {
  if (!audio.context) return;
  const pattern = { start: [0.45], short: [0.16], half: [0.28, 0.5], full: [0.28, 0.28, 0.75] }[kind] || [0.2];
  let at = audio.context.currentTime + 0.02;
  for (const length of pattern) {
    blowWhistleNote(audio, at, length);
    at += length + 0.12;
  }
}

function blowWhistleNote(audio, at, length) {
  const { context } = audio;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(0.22, at + 0.015);
  gain.gain.setValueAtTime(0.22, at + length - 0.04);
  gain.gain.linearRampToValueAtTime(0, at + length);
  const warble = context.createOscillator();
  warble.frequency.value = 27;
  const warbleDepth = context.createGain();
  warbleDepth.gain.value = 0.1;
  warble.connect(warbleDepth).connect(gain.gain);
  for (const pitch of [2150, 2290]) {
    const tone = context.createOscillator();
    tone.type = 'sine';
    tone.frequency.value = pitch;
    tone.connect(gain);
    tone.start(at);
    tone.stop(at + length + 0.02);
  }
  warble.start(at);
  warble.stop(at + length + 0.02);
  gain.connect(audio.buses.sfx);
}

/** Boot on ball: a pitch-dropping thud plus a click; harder kicks are lower and louder. */
export function playKickThump(audio, power) {
  if (!audio.context) return;
  const { context } = audio;
  const now = context.currentTime;
  if (now - audio.lastKickAt < 0.04) return;
  audio.lastKickAt = now;
  const strength = Math.min(1, Math.max(0.2, power));
  const vary = 0.94 + Math.random() * 0.12;
  const thud = context.createOscillator();
  thud.type = 'sine';
  thud.frequency.setValueAtTime((210 - strength * 60) * vary, now);
  thud.frequency.exponentialRampToValueAtTime(48, now + 0.11);
  const thudGain = context.createGain();
  thudGain.gain.setValueAtTime(0.25 + strength * 0.45, now);
  thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
  thud.connect(thudGain).connect(audio.buses.sfx);
  thud.start(now);
  thud.stop(now + 0.16);
  playNoiseBurst(audio, audio.buses.sfx, { at: now, length: 0.04, level: 0.12 + strength * 0.2, frequency: 1800 * vary, type: 'highpass' });
}

/** A goal: the stands swell into a long roar with an air horn on top. */
export function playCrowdRoar(audio) {
  if (!audio.context) return;
  const { context } = audio;
  const now = context.currentTime;
  const source = context.createBufferSource();
  source.buffer = audio.noise;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 0.7;
  filter.frequency.setValueAtTime(500, now);
  filter.frequency.linearRampToValueAtTime(1500, now + 0.5);
  filter.frequency.linearRampToValueAtTime(900, now + 3.2);
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.02, now);
  gain.gain.linearRampToValueAtTime(0.7, now + 0.3);
  gain.gain.setValueAtTime(0.7, now + 1.2);
  gain.gain.exponentialRampToValueAtTime(0.01, now + 3.6);
  source.connect(filter).connect(gain).connect(audio.buses.crowd);
  source.start(now);
  source.stop(now + 3.7);
  for (const [pitch, delay] of [[233, 0.25], [311, 0.25], [233, 1.0], [311, 1.0]]) {
    const horn = context.createOscillator();
    horn.type = 'sawtooth';
    horn.frequency.value = pitch;
    const hornGain = context.createGain();
    hornGain.gain.setValueAtTime(0, now + delay);
    hornGain.gain.linearRampToValueAtTime(0.06, now + delay + 0.04);
    hornGain.gain.linearRampToValueAtTime(0, now + delay + 0.55);
    const soften = context.createBiquadFilter();
    soften.type = 'lowpass';
    soften.frequency.value = 1400;
    horn.connect(soften).connect(hornGain).connect(audio.buses.crowd);
    horn.start(now + delay);
    horn.stop(now + delay + 0.6);
  }
}

/** A save or a near miss: a short collective "ooh". */
export function playCrowdGasp(audio) {
  if (!audio.context) return;
  const now = audio.context.currentTime;
  playNoiseBurst(audio, audio.buses.crowd, { at: now, length: 0.9, level: 0.4, frequency: 520, type: 'bandpass', attack: 0.12 });
}

/** Ball on post or bar: a bright metallic ring. */
export function playPostClang(audio) {
  if (!audio.context) return;
  const { context } = audio;
  const now = context.currentTime;
  for (const pitch of [870, 1310, 2140]) {
    const ring = context.createOscillator();
    ring.type = 'triangle';
    ring.frequency.value = pitch;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    ring.connect(gain).connect(audio.buses.sfx);
    ring.start(now);
    ring.stop(now + 0.5);
  }
}

/** Studs through turf: a tackle or a slide. */
export function playTackleScuff(audio) {
  if (!audio.context) return;
  const vary = 0.85 + Math.random() * 0.3;
  playNoiseBurst(audio, audio.buses.sfx, { at: audio.context.currentTime, length: 0.12, level: 0.3, frequency: 900 * vary, type: 'bandpass' });
}

export function playUiBlip(audio) {
  if (!audio.context) return;
  const { context } = audio;
  const now = context.currentTime;
  const tone = context.createOscillator();
  tone.type = 'triangle';
  tone.frequency.setValueAtTime(520, now);
  tone.frequency.linearRampToValueAtTime(780, now + 0.08);
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.2, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
  tone.connect(gain).connect(audio.buses.ui);
  tone.start(now);
  tone.stop(now + 0.15);
}

function playNoiseBurst(audio, bus, { at, length, level, frequency, type, attack = 0.005 }) {
  const { context } = audio;
  const source = context.createBufferSource();
  source.buffer = audio.noise;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = frequency;
  filter.Q.value = 0.8;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(level, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.001, at + length);
  source.connect(filter).connect(gain).connect(bus);
  source.start(at, Math.random());
  source.stop(at + length + 0.02);
}
