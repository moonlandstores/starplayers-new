// Original user's board coordinates, preserved for exact board-image alignment.
const N = 15;
const CELL = 100 / N;
export const COLOR_CONFIG = {
  red: { yard: [0, 0], start: 0 },
  green: { yard: [9, 0], start: 13 },
  yellow: { yard: [9, 9], start: 26 },
  blue: { yard: [0, 9], start: 39 },
};
export const BOARD_OFFSET = { top: 0.56, left: 0.56, scale: 0.988 };
export const SAFE_TRACK_INDEXES = [0, 8, 13, 21, 26, 34, 39, 47];
const toPct = (c, r) => ({
  left: BOARD_OFFSET.left + (c + 0.5) * CELL * BOARD_OFFSET.scale,
  top: BOARD_OFFSET.top + (r + 0.5) * CELL * BOARD_OFFSET.scale,
});
const path = [];
const add = (c, r) => path.push([c, r]);
for (let c = 1; c <= 5; c++) add(c, 6);
for (let r = 5; r >= 0; r--) add(6, r);
add(7, 0); add(8, 0);
for (let r = 1; r <= 5; r++) add(8, r);
for (let c = 9; c <= 14; c++) add(c, 6);
add(14, 7); add(14, 8);
for (let c = 13; c >= 9; c--) add(c, 8);
for (let r = 9; r <= 14; r++) add(8, r);
add(7, 14); add(6, 14);
for (let r = 13; r >= 9; r--) add(6, r);
for (let c = 5; c >= 0; c--) add(c, 8);
add(0, 7); add(0, 6);
if (path.length !== 52) throw new Error('Ludo path must be 52 cells');
export const trackCoords = path.map(([c, r]) => toPct(c, r));
const homeCells = {
  red: [[1,7],[2,7],[3,7],[4,7],[5,7],[6,7]],
  green: [[7,1],[7,2],[7,3],[7,4],[7,5],[7,6]],
  yellow: [[13,7],[12,7],[11,7],[10,7],[9,7],[8,7]],
  blue: [[7,13],[7,12],[7,11],[7,10],[7,9],[7,8]],
};
export const homeCoords = Object.fromEntries(
  Object.entries(homeCells).map(([color, cells]) => [color, cells.map(([c,r]) => toPct(c,r))])
);
const yardSlots = {
  red: [[2.05,2.15],[3.95,2.15],[2.05,4.05],[3.95,4.05]],
  green: [[2.07,2.12],[3.98,2.12],[2.07,4.07],[3.98,4.09]],
  blue: [[2.04,2.05],[3.95,2.05],[2.04,4.02],[3.95,4.01]],
  yellow: [[2.04,2.07],[3.97,2.05],[2.04,4.01],[3.97,4.0]],
};
export const baseCoords = Object.fromEntries(
  Object.entries(COLOR_CONFIG).map(([color, {yard:[yc,yr]}]) => [
    color, yardSlots[color].map(([x,y]) => ({
      left: BOARD_OFFSET.left + (yc+x)*CELL*BOARD_OFFSET.scale,
      top: BOARD_OFFSET.top + (yr+y)*CELL*BOARD_OFFSET.scale,
    })),
  ])
);
export function getPawnCoord(color, pos, pawnIndex=0) {
  if (pos === -1) return baseCoords[color]?.[pawnIndex] ?? {left:50,top:50};
  if (pos <= 50) return trackCoords[(COLOR_CONFIG[color].start + pos) % 52];
  return homeCoords[color][Math.min(pos-51,5)];
}
