import {useCallback, useEffect, useRef, useState} from 'react';
import takeoff from './assets/sounds/takeoff.wav';
import engine from './assets/sounds/engine-loop.wav';
import crash from './assets/sounds/fly-away.wav';
import cashout from './assets/sounds/cashout.wav';
import bet from './assets/sounds/bet.wav';
import cancel from './assets/sounds/cancel.wav';
import countdown from './assets/sounds/countdown.wav';
import ready from './assets/sounds/ready.wav';
import tap from './assets/sounds/tap.wav';
import ambient from './assets/sounds/ambient-loop.wav';

const sources = {takeoff, engine, crash, cashout, bet, cancel, countdown, ready, tap, ambient};
const VOLUMES = {takeoff: .35, engine: .13, crash: .37, cashout: .42, bet: .34, cancel: .25, countdown: .18, ready: .29, tap: .23, ambient: .09};

export default function useAviatorSound() {
  const [enabled, setEnabled] = useState(true);
  const [musicEnabled, setMusicEnabled] = useState(false);
  const audioRef = useRef({});
  const flyAudio = useRef(null);
  useEffect(() => {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    let active = true;
    let ctx, buffer, source;
    function unlock() {
      if (!active) return;
      try {
        if (!ctx) {
          ctx = new Context();
          fetch(crash).then(r => r.arrayBuffer()).then(data => active && ctx.decodeAudioData(data))
            .then(decoded => { if (active) buffer = decoded; }).catch(() => {});
        }
        if (ctx.state !== 'running') ctx.resume().catch(() => {});
      } catch {}
    }
    function end() {
      try { source?.stop(); } catch {}
      source = null;
    }
    flyAudio.current = {
      stop: end,
      play() {
        if (!buffer || ctx?.state !== 'running') return false;
        end();
        source = ctx.createBufferSource();
        source.buffer = buffer;
        const gain = ctx.createGain();
        gain.gain.value = VOLUMES.crash;
        source.connect(gain);
        gain.connect(ctx.destination);
        source.onended = () => gain.disconnect();
        source.start();
        return true;
      },
    };
    window.addEventListener('click', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      active = false; end(); flyAudio.current = null;
      window.removeEventListener('click', unlock);
      window.removeEventListener('keydown', unlock);
      ctx?.close().catch(() => {});
    };
  }, []);
  const soundEnabledRef = useRef(enabled);
  const musicRef = useRef(musicEnabled);
  useEffect(() => {soundEnabledRef.current = enabled;}, [enabled]);
  useEffect(() => {musicRef.current = musicEnabled;}, [musicEnabled]);
  useEffect(() => {
    if (typeof Audio === 'undefined') return undefined;
    const result = {};
    for (const [name, url] of Object.entries(sources)) {
      const audio = new Audio(url);
      audio.preload = 'auto';
      audio.volume = VOLUMES[name] ?? .3;
      audio.loop = name === 'engine' || name === 'ambient';
      result[name] = audio;
    }
    audioRef.current = result;
    return () => {for (const audio of Object.values(result)) {audio.pause();audio.src = '';}};
  }, []);
  const stop = useCallback((name) => {
    const a = audioRef.current[name];
    if (a) {a.pause();try {a.currentTime = 0;} catch { /* not loaded */ }}
  }, []);
  const play = useCallback((name) => {
    if (!soundEnabledRef.current) return;
    if (name === 'ambient' && !musicRef.current) return;
    if (name === 'crash' && flyAudio.current?.play()) return;
    const a = audioRef.current[name];
    if (!a) return;
    try {if (!a.loop) a.currentTime = 0;const promise = a.play();promise?.catch?.(() => {});} catch {/* autoplay blocked */}
  }, []);
  useEffect(() => {
    if (!enabled) flyAudio.current?.stop();
    if (!enabled) Object.values(audioRef.current).forEach((a) => a.pause());
  }, [enabled]);
  useEffect(() => {
    if (musicEnabled && enabled) play('ambient');else stop('ambient');
  }, [musicEnabled, enabled, play, stop]);
  return {enabled, setEnabled, musicEnabled, setMusicEnabled, play, stop};
}
