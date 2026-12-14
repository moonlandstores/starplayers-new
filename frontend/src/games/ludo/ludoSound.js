/** Self-contained, original board-game audio effects.
 * No copyrighted samples or external downloads. Lazy audio context for mobile Safari.
 */
export const HOP_MS = 260;
let audioCtx = null;
let soundEnabled = true;

function context() {
  if (!soundEnabled || typeof window === 'undefined') return null;
  const Constructor = window.AudioContext || window.webkitAudioContext;
  if (!Constructor) return null;
  try {
    if (!audioCtx) audioCtx = new Constructor();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  } catch { return null; }
}

function tone(ctx, start, initial, final, length, volume = .055, wave = 'sine') {
  try {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = wave;
    o.frequency.setValueAtTime(Math.max(1, initial), start);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, final), start + length);
    g.gain.setValueAtTime(.0001, start);
    g.gain.exponentialRampToValueAtTime(Math.max(.0002, volume), start + .007);
    g.gain.exponentialRampToValueAtTime(.0001, start + length);
    o.connect(g); g.connect(ctx.destination);
    o.start(start); o.stop(start + length + .01);
  } catch { /* Some WebViews disable WebAudio. Game stays playable. */ }
}

function clack(ctx, start, pitch = 1, volume = .05) {
  // A quick noise click plus tiny low 'table tap' makes a physical dice rattle.
  const duration = .035;
  try {
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      const falloff = Math.pow(1 - i / samples.length, 2.6);
      samples[i] = (Math.random() * 2 - 1) * falloff;
    }
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    source.buffer = buffer;
    filter.type = 'bandpass'; filter.frequency.value = 900 * pitch; filter.Q.value = .5;
    g.gain.setValueAtTime(volume, start);
    g.gain.exponentialRampToValueAtTime(.0001, start + duration);
    source.connect(filter); filter.connect(g); g.connect(ctx.destination);
    source.start(start); source.stop(start + duration + .002);
  } catch { /* audio optional */ }
  tone(ctx, start, 170 * pitch, 105 * pitch, .042, .021, 'triangle');
}

function play(callback) {
  const ctx = context();
  if (!ctx) return;
  try { callback(ctx, ctx.currentTime + .012); } catch { /* audio optional */ }
}

export const ludoSound = {
  unlock: () => { context(); },
  setEnabled: value => { soundEnabled = !!value; if (soundEnabled) context(); },
  isEnabled: () => soundEnabled,
  /** Short rolling click sequence, landing with a little thud. */
  dice: () => play((c, t) => {
    for (const [dt, pitch, volume] of [[0, 1.6, .12], [.031, 1.25, .075], [.096, 1.45, .11], [.121, .93, .08]]) {
      clack(c, t + dt, pitch, volume);
    }
  }),
  start: () => play((c, t) => {
    for (const [beat, pitch] of [[0,392],[.14,494],[.28,587],[.56,784]]) {
      tone(c, t + beat, pitch, pitch, .22, .065, 'triangle');
      tone(c, t + beat, 2 * pitch, 2 * pitch, .10, .018, 'sine');
    }
  }),
  step: () => play((c, t) => {
    const landing = t + HOP_MS * .84 / 1000;
    clack(c, landing, 1.85, .14);
    tone(c, landing, 450, 210, .061, .075, 'triangle');
  }),
  six: () => play((c,t) => {
    tone(c,t, 660, 660, .09, .05, 'sine');
    tone(c,t+.085, 880, 880, .18, .055, 'sine');
  }),
  safe: () => play((c,t) => {
    tone(c,t,720,720,.08,.035,'sine');
    tone(c,t+.08,930,930,.12,.04,'sine');
  }),
  kill: () => play((c,t) => {
    tone(c,t,510,145,.26,.07,'triangle');
    clack(c,t+.045, .7, .06);
  }),
  /** Original celebratory ascending phrase and final chord. */
  win: () => play((c,t) => {
    [523.25,659.25,783.99,1046.5].forEach((freq,i) =>
      tone(c,t+i*.145,freq,freq*1.015,.26,.065,'triangle'));
    [523.25,659.25,783.99].forEach(freq =>
      tone(c,t+.71,freq,freq,1.0,.048,'sine'));
  }),
};
