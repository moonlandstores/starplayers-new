'use strict';
const LINES=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
function outcome(board){for(const line of LINES){const [a,b,c]=line;if(board[a]&&board[a]===board[b]&&board[a]===board[c])return {winner:board[a],line};}return board.every(Boolean)?{winner:'draw',line:[]}:null;}
const opposite=p=>p==='X'?'O':'X';
function bestMove(board,mark){const other=opposite(mark),memo=new Map();function score(next,depth){const r=outcome(board);if(r)return r.winner==='draw'?0:r.winner===mark?10-depth:depth-10;const key=board.map(x=>x||'-').join('')+next;if(memo.has(key))return memo.get(key);let v=next===mark?-Infinity:Infinity;for(const i of [4,0,2,6,8,1,3,5,7])if(!board[i]){board[i]=next;const s=score(opposite(next),depth+1);board[i]=null;v=next===mark?Math.max(v,s):Math.min(v,s);}memo.set(key,v);return v;}let best=-Infinity,pick=null;for(const i of [4,0,2,6,8,1,3,5,7])if(!board[i]){board[i]=mark;const s=score(other,1);board[i]=null;if(s>best){best=s;pick=i;}}return pick;}
module.exports={outcome,bestMove,opposite};
