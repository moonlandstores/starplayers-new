'use strict';
const RATE = Math.LN2 / 8.37;
const LEGACY_RATE = 0.23;

function multiplierAt(seconds, rate = RATE) {
  const value = Math.min(100, Math.exp(Math.max(0, seconds) * rate));
  // Previously persisted rounds and tickets retain their original rounding.
  if (rate !== RATE) return Math.round((value + Number.EPSILON) * 100) / 100;
  return Math.floor(value * 100 + 1e-9) / 100;
}

function crossingMs(target, rate = RATE) {
  const threshold = rate === RATE ? target : target - 0.005;
  const ms = Math.max(0, Math.ceil(1000 * Math.log(threshold) / rate));
  return ms > 0 && multiplierAt((ms - 1) / 1000, rate) >= target ? ms - 1 : ms;
}

module.exports = {RATE, LEGACY_RATE, multiplierAt, crossingMs};
