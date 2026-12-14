import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { getPawnCoord } from './ludoCoords';

const IMG = '/images/LudoImages';
const PIN_WIDTH = 14; // Enlarged tap target for reliable phone selection.
const PIN_HIT_HEIGHT = 14;
const PIN_DROP = 3.6; // Original bottom-of-pin alignment.
const BASES = {
  red: { left: 0, top: 0 },
  green: { left: 60, top: 0 },
  blue: { left: 0, top: 60 },
  yellow: { left: 60, top: 60 },
};
const LABELS = {
  red: { left: 20, top: 3.2 },
  green: { left: 80, top: 3.2 },
  blue: { left: 20, top: 96.7 },
  yellow: { left: 80, top: 96.7 },
};

const Pawn = React.memo(function Pawn({ pawn, x, y, slotWidth, slotHeight, isMovable, isMoving, onClick }) {
  const lastTouchAt = useRef(0);
  const art = useRef(null);
  const pin = useRef(null);
  const anchorY = y + (slotHeight ? slotHeight / 2 : PIN_DROP);
  const previous = useRef({pos:pawn.pos,x,y:anchorY});
  const desktopHop = typeof window !== 'undefined' && typeof Element !== 'undefined' &&
    typeof Element.prototype.animate === 'function' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = {pos:pawn.pos,x,y:anchorY};
    if (!desktopHop || !isMoving || before.pos === pawn.pos || !art.current || !pin.current) return;
    const board = pin.current.parentElement;
    const duration = parseFloat(getComputedStyle(art.current).getPropertyValue('--ludo-hop')) || 260;
    // Start at the old cell, then move on the compositor instead of repeatedly laying out left/top.
    const dx = (before.x - x) * board.clientWidth / 100;
    const dy = (before.y - anchorY) * board.clientHeight / 100;
    const travel = pin.current.animate([
      {transform:`translate(-50%, -100%) translate3d(${dx}px, ${dy}px, 0)`},
      {transform:'translate(-50%, -100%) translate3d(0, 0, 0)'}
    ], {duration,easing:'linear',fill:'none'});
    const hop = art.current.animate([
      { transform: 'translateY(0) scale(1)', offset: 0 },
      { transform: 'translateY(-58%) scale(1.07)', offset: .45 },
      { transform: 'translateY(0) scale(1.06,.93)', offset: .84 },
      { transform: 'translateY(0) scale(1)', offset: 1 },
    ], { duration, easing: 'linear', fill: 'none' });
    return () => {travel.cancel();hop.cancel();};
  }, [desktopHop, isMoving, pawn.pos,x,anchorY]);
  const handleSelect = (e) => {
    e.stopPropagation();
    if (isMovable) {
      onClick?.(pawn);
    }
  };
  const handlePointerDown = (e) => {
    if (e.pointerType !== 'mouse') {
      // iOS Safari can defer/drop click after a dice animation. Handle the
      // actual touch immediately and suppress its follow-up synthetic click.
      e.preventDefault();
      lastTouchAt.current = Date.now();
      handleSelect(e);
    }
  };
  const handleClick = (e) => {
    if (Date.now() - lastTouchAt.current < 700) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    handleSelect(e);
  };

  return (
    <button
      ref={pin}
      type="button"
      className={`ludo-pin ${desktopHop ? 'ludo-desktop-motion' : ''} ${slotWidth ? 'stacked' : ''} ${isMovable ? 'is-movable' : ''} ${isMoving ? 'is-moving' : ''}`}
      disabled={!isMovable}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      aria-label={`${pawn.color} pin ${pawn.index + 1}${isMovable ? ', move' : ''}`}
      style={{
        '--pin-color': `var(--ludo-${pawn.color})`,
        left: `${x}%`,
        top: `${anchorY}%`,
        width: `${slotWidth || PIN_WIDTH}%`,
        height: `${slotHeight || PIN_HIT_HEIGHT}%`,
        zIndex: isMoving ? 1200 : isMovable ? 999 : 12 + Math.round(y),
      }}
    >
      {isMovable && !isMoving && <span aria-hidden="true" className="ludo-movable-ring">{desktopHop && <svg viewBox="0 0 100 100" focusable="false" aria-hidden="true"><circle cx="50" cy="50" r="44" stroke="#111" strokeWidth="10" fill="none"/><circle cx="50" cy="50" r="44" stroke="#fff" strokeWidth="10" strokeDasharray="34.56 34.56" fill="none"/></svg>}</span>}
      <img
        ref={art}
        key={desktopHop ? 'desktop' : isMoving ? pawn.pos : 'rest'}
        src={`${IMG}/token-${pawn.color}.webp`}
        className={'ludo-pin-art' + (desktopHop ? ' ludo-desktop-hop' : '')}
        alt=""
        aria-hidden="true"
        draggable={false}
      />
    </button>
  );
});

function LudoBoard({
  pawns = [],
  names = {},
  movableIds = [],
  turn = 'blue',
  winner = null,
  movingPawnId = null,
  onPawnClick,
}) {
  const placed = useMemo(() => {
    const counts = new Map();
    const pieces = pawns.map(p => {
      const coord = getPawnCoord(p.color, p.pos, p.index);
      const key = coord.left + '/' + coord.top;
      const index = counts.get(key) || 0;
      counts.set(key, index + 1);
      return { p, coord, key, index };
    });
    return pieces.map(({ p, coord, key, index }) => {
      const count = counts.get(key);
      if (count === 1) return { p, ...coord };
      const columns = Math.ceil(Math.sqrt(count));
      const rows = Math.ceil(count / columns);
      const row = Math.floor(index / columns);
      const rowSize = Math.min(columns, count - row * columns);
      const slotWidth = 6.4 / columns;
      const slotHeight = 6.4 / rows;
      return {
        p, slotWidth, slotHeight,
        left: coord.left + (index % columns - (rowSize - 1) / 2) * slotWidth,
        top: coord.top + (row - (rows - 1) / 2) * slotHeight,
      };
    });
  }, [pawns]);

  const activeMovable = useMemo(() => new Set(movableIds), [movableIds]);

  return (
    <div className="ludo-image-board" role="group" aria-label="Ludo game board">
      {/* The board is exactly the uploaded JPG: no regenerated grid/colors. */}
      <img
        src={`${IMG}/board.webp`}
        className="ludo-board-background"
        alt=""
        decoding="async"
        draggable={false}
      />
      {turn && !winner && BASES[turn] && (
        <div
          aria-hidden="true"
          key={turn}
          className="ludo-turn-base"
          style={{ left: `${BASES[turn].left}%`, top: `${BASES[turn].top}%` }}
        />
      )}
      {Object.entries(names).map(([color, label]) =>
        LABELS[color] ? (
          <span
            key={color}
            className="ludo-base-name"
            style={{ left: `${LABELS[color].left}%`, top: `${LABELS[color].top}%` }}
          >
            {label}
          </span>
        ) : null
      )}
      {placed.map(({ p, left, top, slotWidth, slotHeight }) => (
        <Pawn
          key={p.id}
          pawn={p}
          slotWidth={slotWidth}
          slotHeight={slotHeight}
          x={left}
          y={top}
          isMovable={activeMovable.has(p.id) && p.color === turn && !winner && movingPawnId == null}
          isMoving={p.id === movingPawnId}
          onClick={onPawnClick}
        />
      ))}
      {winner && (
        <div className="ludo-winner-overlay">
          <img
            src={`${IMG}/winner-${winner}.webp`}
            alt={`${winner} player wins`}
            decoding="async"
            draggable={false}
          />
        </div>
      )}
    </div>
  );
}

export default React.memo(LudoBoard);
