/**
 * A generated score: slow overlapping chords, a few high notes, and wind.
 * It follows the picture: darker at night, wider with altitude, and it
 * swells while the world is bending.
 */
const CHORDS = [
  [38, 45, 52, 54, 61], // Dmaj9
  [35, 42, 50, 57, 61], // Bm9
  [31, 43, 50, 54, 57], // Gmaj9
  [33, 45, 52, 59, 62], // A6sus
  [40, 47, 50, 54, 62], // Em9
  [31, 42, 47, 54, 61], // Gmaj7#11
];
const BELLS = [66, 69, 73, 74, 76, 78, 81, 85];
const LEVEL = 1.4;
const hz = (note) => 440 * 2 ** ((note - 69) / 12);

export function buildScore(context) {
  const now = () => context.currentTime;
  const out = context.createGain();
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -12;
  limiter.ratio.value = 6;
  out.gain.value = 0;
  out.connect(limiter).connect(context.destination);

  // A long, dark hall made of decaying noise
  const reverb = context.createConvolver();
  const length = context.sampleRate * 6;
  const impulse = context.createBuffer(2, length, context.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = impulse.getChannelData(c);
    let low = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const damp = 0.55 - 0.5 * t;
      low += (Math.random() * 2 - 1 - low) * damp;
      data[i] = low * (1 - t) ** 3.2 * Math.min(1, i / 900);
    }
  }
  reverb.buffer = impulse;
  const wet = context.createGain();
  wet.gain.value = 0.9;
  reverb.connect(wet).connect(out);

  const tone = context.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 700;
  tone.Q.value = 0.4;
  tone.connect(out);
  tone.connect(reverb);

  const noise = context.createBuffer(1, context.sampleRate * 4, context.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const wind = context.createBufferSource();
  wind.buffer = noise;
  wind.loop = true;
  const windTone = context.createBiquadFilter();
  windTone.type = 'bandpass';
  windTone.frequency.value = 350;
  windTone.Q.value = 0.8;
  const windGain = context.createGain();
  windGain.gain.value = 0;
  wind.connect(windTone).connect(windGain).connect(out);
  wind.start();

  // A sub that rises as the world bends
  const sub = context.createOscillator();
  const subGain = context.createGain();
  sub.type = 'sine';
  sub.frequency.value = hz(26);
  subGain.gain.value = 0;
  sub.connect(subGain).connect(out);
  sub.start();

  function pad(note, at, dur, gain) {
    const env = context.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(gain, at + dur * 0.4);
    env.gain.linearRampToValueAtTime(0, at + dur);
    const pan = context.createStereoPanner();
    pan.pan.value = (Math.random() - 0.5) * 1.2;
    env.connect(pan).connect(tone);
    for (const [type, detune, level] of [['sawtooth', -7, 0.35], ['sawtooth', 6, 0.35], ['triangle', 0, 0.8]]) {
      const osc = context.createOscillator();
      const g = context.createGain();
      osc.type = type;
      osc.frequency.value = hz(note);
      osc.detune.value = detune + (Math.random() - 0.5) * 4;
      g.gain.value = level;
      osc.connect(g).connect(env);
      osc.start(at);
      osc.stop(at + dur + 0.1);
    }
  }

  function bell(note, at, gain) {
    const env = context.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(gain, at + 0.02);
    env.gain.exponentialRampToValueAtTime(1e-4, at + 4);
    env.connect(reverb);
    for (const [ratio, level] of [[1, 1], [2.01, 0.25], [3.98, 0.08]]) {
      const osc = context.createOscillator();
      const g = context.createGain();
      osc.frequency.value = hz(note) * ratio;
      g.gain.value = level;
      osc.connect(g).connect(env);
      osc.start(at);
      osc.stop(at + 4.1);
    }
  }

  let chord = 0;
  let nextChord = 0;
  let nextBell = 0;
  return {
    output: limiter,
    /** Queue notes up to a time. Works for live and offline contexts alike. */
    schedule(until) {
      if (!nextChord) { nextChord = now() + 0.05; nextBell = now() + 6; }
      while (nextChord < until) {
        CHORDS[chord % CHORDS.length].forEach((note, i) =>
          pad(note, nextChord + i * 0.25, 13, i ? 0.05 : 0.08));
        chord++;
        nextChord += 8;
      }
      while (nextBell < until) {
        bell(BELLS[Math.floor(Math.random() * BELLS.length)], nextBell, 0.035);
        nextBell += 1.7 + Math.random() * 5;
      }
    },
    /** All 0..1: daylight, height, speed, and how hard the world is bending */
    mood({ day, height, speed, bending }, at = now()) {
      tone.frequency.setTargetAtTime(380 + 900 * day + 700 * height + 1500 * bending, at, 1.2);
      windGain.gain.setTargetAtTime(0.05 * (1 - height) * (0.4 + speed), at, 0.6);
      windTone.frequency.setTargetAtTime(260 + 500 * speed, at, 0.8);
      subGain.gain.setTargetAtTime(0.05 + 0.32 * bending, at, 0.8);
      sub.frequency.setTargetAtTime(hz(26) * (1 + bending * 0.5), at, 2.5);
    },
    volume(value, seconds = 1.5, at = now()) { out.gain.setTargetAtTime(value, at, seconds / 3); },
  };
}

export function createScore() {
  let context = null;
  let score = null;
  let muted = false;
  return {
    /** Must be called from a click or key press */
    start() {
      if (!context) {
        context = new AudioContext();
        score = buildScore(context);
      }
      context.resume();
      score.volume(muted ? 0 : LEVEL);
    },
    update(mood) {
      if (!score || context.state !== 'running') return;
      score.schedule(context.currentTime + 1);
      score.mood(mood);
    },
    toggleMute() {
      muted = !muted;
      score?.volume(muted ? 0 : LEVEL, 0.5);
      return muted;
    },
    /** The sound as a track, for recording alongside the picture */
    get track() {
      if (!score) return null;
      const tap = context.createMediaStreamDestination();
      score.output.connect(tap);
      return tap.stream.getAudioTracks()[0];
    },
  };
}
