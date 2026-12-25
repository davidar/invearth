/**
 * Sound. The film has a finished score (composed in tools/score), and the
 * picture keeps time with it. While exploring, slow loops for the day side and
 * the night side fade into each other, with wind and surf by where you are.
 */
const BASE = import.meta.env.BASE_URL;
const OVERLAP = 6;     // seconds for which each round of a loop overlaps the next
const LOOPS = ['day', 'night', 'wind', 'surf'];

/** @param onTurn told when something other than us stops the film's score, or starts it again */
export function createScore(onTurn = () => {}) {
  const film = new Audio();
  const kind = film.canPlayType('audio/ogg; codecs=opus') ? 'ogg' : 'm4a';
  const get = (name) => fetch(`${BASE}audio/${name}.${kind}`).then((r) => {
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r;
  });
  let ready = false;     // the film's score is here
  let playing = false;
  let muted = false;
  let context = null;
  let out = null;
  let filmLevel = null;
  let loops = null;
  let fetching = false;
  let after = 0;         // when to try that again
  let mixed = 0;
  let tap = null;

  const fade = (param, value, seconds) => {
    const t = context.currentTime;
    param.cancelScheduledValues(t);
    param.setTargetAtTime(value, t, seconds / 3);
  };

  async function loadLoops() {
    if (fetching || performance.now() < after) return;
    fetching = true;
    try {
      const made = await Promise.all(LOOPS.map(async (name) => {
        const buffer = await context.decodeAudioData(await (await get(name)).arrayBuffer());
        const level = context.createGain();
        level.gain.value = 0;
        level.connect(out);
        return [name, { buffer, level, next: 0 }];
      }));
      loops = Object.fromEntries(made);
    } catch (error) {
      console.warn('No sound for exploring:', error.message);
      after = performance.now() + 20000;
    }
    fetching = false;
  }

  // A headset, a key for the media or a phone call can stop the sound without us. Then the picture has
  // to stop too, as it keeps time with it. (We hear of our own doing here as well: that's no news)
  film.addEventListener('pause', () => { if (playing && film.paused && !film.ended) onTurn(false); });
  film.addEventListener('play', () => { if (playing && !film.paused) onTurn(true); });
  /** Being paused before it has quite begun isn't a failure */
  const start = () => film.play().catch((error) => { if (error.name !== 'AbortError') playing = false; });

  return {
    /** Fetch the film's score whole, so that it can't stall halfway */
    async load() {
      try {
        film.src = URL.createObjectURL(await (await get('score')).blob());
        ready = true;
      } catch (error) {
        console.warn('No score:', error.message);
      }
    },

    /** Browsers want a click or a key press before they'll make a sound */
    wake() {
      if (!context) {
        context = new AudioContext();
        out = context.createGain();
        out.gain.value = muted ? 0 : 1;
        out.connect(context.destination);
        filmLevel = context.createGain();
        context.createMediaElementSource(film).connect(filmLevel).connect(out);
        context.addEventListener('statechange', () => { if (playing && context.state !== 'running') onTurn(false); });
      }
      context.resume();
    },

    play(from = 0) {
      this.wake();
      this.explore(null);
      if (!ready) return;
      film.currentTime = from;
      fade(filmLevel.gain, 1, 0.05);
      playing = true;
      start();
    },
    pause(on) {
      if (!playing) return;
      if (on) { film.pause(); return; }
      context.resume();
      start();
    },
    stop() {
      if (!playing) return;
      playing = false;
      fade(filmLevel.gain, 0, 1.6);
      setTimeout(() => { if (!playing) film.pause(); }, 2000);
    },
    /** Where the film's score is, as heard; null if it isn't playing */
    get time() {
      return playing ? Math.max(0, film.currentTime - (context.outputLatency || 0)) : null;
    },

    /** What exploring sounds like. All 0..1: daylight, wind, sea. Null for silence. */
    explore(mood) {
      if (!context || context.state !== 'running') return;
      if (!loops) { if (mood) loadLoops(); return; }
      const now = context.currentTime;
      if (mood && now - mixed < 0.1) return;
      mixed = now;
      const levels = mood ? {
        day: 0.62 * Math.cos((1 - mood.day) * Math.PI / 2), night: 0.62 * Math.sin((1 - mood.day) * Math.PI / 2),
        wind: 0.55 * mood.wind, surf: 0.5 * mood.sea,
      } : {};
      for (const name in loops) {
        const loop = loops[name];
        const level = levels[name] ?? 0;
        loop.level.gain.setTargetAtTime(level, now, level > 0 ? 1.2 : 0.5);
        if (level <= 0.002 || now < loop.next - 1) continue;
        const source = context.createBufferSource();
        source.buffer = loop.buffer;
        source.connect(loop.level);
        source.start(Math.max(now, loop.next));
        loop.next = Math.max(now, loop.next) + loop.buffer.duration - OVERLAP;
      }
    },

    toggleMute() {
      muted = !muted;
      if (context) fade(out.gain, muted ? 0 : 1, 0.4);
      return muted;
    },
    /** The sound as a track, for recording alongside the picture */
    get track() {
      if (!context) return null;
      if (!tap) out.connect(tap = context.createMediaStreamDestination());
      return tap.stream.getAudioTracks()[0];
    },
  };
}
