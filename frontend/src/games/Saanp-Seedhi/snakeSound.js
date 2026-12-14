/** Original synthesized UI sounds + local ./sounds/ WAV pack with fallback. */
let audio;
function ctx() {
  if (typeof window === 'undefined') return null;
  const API = window.AudioContext || window.webkitAudioContext;
  if (!API) return null;
  audio ||= new API();
  if (audio.state === 'suspended') audio.resume().catch(() => {});
  return audio;
}

function tone(f = 380, d = 0.12, type = 'sine', gain = 0.065, when = 0) {
  const c = ctx();
  if (!c) return;
  const at = c.currentTime + when;
  const osc = c.createOscillator();
  const volume = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, at);
  volume.gain.setValueAtTime(0.0001, at);
  volume.gain.exponentialRampToValueAtTime(gain, at + 0.012);
  volume.gain.exponentialRampToValueAtTime(0.0001, at + d);
  osc.connect(volume);
  volume.connect(c.destination);
  osc.start(at);
  osc.stop(at + d + 0.02);
}

export const snakeSound = {
  unlock: () => ctx(),
  roll: () => {
    for (let i = 0; i < 9; i++) tone(170 + i * 72, 0.047, 'triangle', 0.03, i * 0.044);
  },
  step: () => tone(430, 0.08, 'triangle', 0.043),
  ladder: () => [520, 680, 850, 1020].forEach((f, i) => tone(f, 0.16, 'sine', 0.07, i * 0.09)),
  snake: () => [550, 430, 310, 220].forEach((f, i) => tone(f, 0.16, 'sawtooth', 0.025, i * 0.09)),
  shield: () => [490, 690, 870].forEach((f, i) => tone(f, 0.13, 'sine', 0.05, i * 0.065)),
  card: () => [460, 620].forEach((f, i) => tone(f, 0.12, 'triangle', 0.06, i * 0.08)),
  emoji: () => tone(700, 0.1, 'sine', 0.025),
  tap: () => tone(540, 0.064, 'triangle', 0.032),
  near: () => [620, 800, 990].forEach((f, i) => tone(f, 0.14, 'triangle', 0.035, i * 0.07)),
  reward: () => [440, 660, 880, 1100].forEach((f, i) => tone(f, 0.18, 'sine', 0.045, i * 0.09)),
  win: () => [392, 523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.3, 'triangle', 0.055, i * 0.11)),
};

const localSoundUrl = (file) => new URL(`./sounds/${file}`, import.meta.url).href;

let enabled = true;
const clips = new Map();

function getClip(name) {
  if (typeof Audio === 'undefined') return null;
  if (!clips.has(name)) {
    const clip = new Audio(localSoundUrl(`${name}.wav`));
    clip.preload = 'auto';
    clip.volume = 0.7;
    clips.set(name, clip);
  }
  return clips.get(name);
}

for (const key of ['roll', 'step', 'ladder', 'snake', 'shield', 'card', 'emoji', 'win', 'near', 'reward', 'tap']) {
  const fallback = snakeSound[key];
  snakeSound[key] = () => {
    if (!enabled) return;
    const asset = getClip(key);
    if (!asset || asset.error) {
      fallback();
      return;
    }
    try {
      const playback = asset.cloneNode();
      playback.volume = 0.68;
      const done = playback.play();
      if (done?.catch) done.catch(() => fallback());
    } catch {
      fallback();
    }
  };
}

const originalUnlock = snakeSound.unlock;
snakeSound.unlock = () => {
  originalUnlock();
  for (const key of ['roll', 'step', 'ladder', 'snake', 'shield', 'card', 'emoji', 'win', 'near', 'reward', 'tap']) {
    getClip(key)?.load();
  }
};

snakeSound.setEnabled = (value) => {
  enabled = Boolean(value);
};
snakeSound.isEnabled = () => enabled;

let backgroundScore;
snakeSound.playAmbient = () => {
  if (!enabled || typeof Audio === 'undefined') return;
  if (!backgroundScore) {
    backgroundScore = new Audio(localSoundUrl('fantasy-ambient.wav'));
    backgroundScore.loop = true;
    backgroundScore.preload = 'auto';
    backgroundScore.volume = 0.16;
  }
  const p = backgroundScore.play();
  if (p?.catch) p.catch(() => {});
};

snakeSound.stopAmbient = () => {
  if (!backgroundScore) return;
  backgroundScore.pause();
  backgroundScore.currentTime = 0;
};