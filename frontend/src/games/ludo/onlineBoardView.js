// Display-only rotation. Server colors, pawn IDs, positions and rules stay canonical.
const ORDER = ['red', 'green', 'yellow', 'blue'];
export function onlineBoardView(props) {
  const seat = ORDER.indexOf(props.perspectiveColor);
  if (seat < 0 || !props.players?.some(p => p.color === props.perspectiveColor) || seat === 3) return props;
  const shift = (3 - seat + 4) % 4;
  const rotate = (color, delta) => {
    const i = ORDER.indexOf(color);
    return i < 0 ? color : ORDER[(i + delta + 4) % 4];
  };
  const display = color => rotate(color, shift);
  const original = color => rotate(color, -shift);
  const mapPiece = p => ({...p, color:display(p.color)});
  const canonicalPawns = props.pawns || [];
  return {
    ...props,
    players: props.players.map(mapPiece),
    pawns: canonicalPawns.map(mapPiece),
    turn: display(props.turn),
    rollingColor: display(props.rollingColor),
    canRollColor: display(props.canRollColor),
    winner: display(props.winner),
    onRoll: props.onRoll ? color => props.onRoll(original(color)) : undefined,
    onPawnClick: props.onPawnClick ? pawn => {
      const canonical = canonicalPawns.find(p => p.id === pawn.id);
      if (canonical) props.onPawnClick(canonical);
    } : undefined,
  };
}
