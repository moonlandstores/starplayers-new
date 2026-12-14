import React, { useMemo } from 'react';

const IMG = '/images/LudoImages';
const RIGHT_PIN = new Set(['green', 'yellow']);

/** Four original panel PNGs: never mirror. */
function PlayerPanel({
  color,
  name,
  value = 1,
  rolling = false,
  cue = '',
  active = false,
  canRoll = false,
  onRoll,
}) {
  const dice = Math.min(6, Math.max(1, Number(value) || 1));
  const clickable = canRoll && !rolling;
  const diceButtonStyle = useMemo(
    () => ({ left: RIGHT_PIN.has(color) ? '10%' : '54%' }),
    [color]
  );

  return (
    <div
      className={`ludo-player-panel player-${color} ${active ? 'is-active' : ''} ${clickable ? 'is-clickable' : ''} ${rolling ? 'is-rolling' : ''}`}
    >
      <img
        src={`${IMG}/panel-${color}.webp`}
        className="ludo-panel-background"
        decoding="async"
        draggable={false}
        alt=""
      />
      <button
        className="ludo-dice-button"
        style={diceButtonStyle}
        type="button"
        disabled={!clickable}
        aria-label={`${name || color}: ${clickable ? 'roll dice' : `dice ${dice}`}`}
        onClick={clickable ? onRoll : undefined}
      >
        <img
          src={`${IMG}/dice-${dice}.webp`}
          className={rolling ? 'dice-rolling' : ''}
          alt=""
          decoding="async"
          draggable={false}
        />
      </button>
      {cue && <span className="ludo-dice-cue" aria-hidden="true">{cue}</span>}
      {active && <img className={'ludo-turn-arrow' + (RIGHT_PIN.has(color) ? ' from-left' : '')}
        src={IMG + '/turn-arrow.webp'} alt="" aria-hidden="true" draggable={false} />}
    </div>
  );
}

export default React.memo(PlayerPanel);