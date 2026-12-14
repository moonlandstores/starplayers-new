'use strict';
const {start,change}=require('../ludo-friends');
const engine=import('../../frontend/src/games/ludo/ludoEngine.js');
async function rules(){const e=await engine;
 const apply=(r,p,b)=>{const next=change(r,p.id,{...b,revision:r.revision},e);return {...next,completedMoves:(r.completedMoves||0)+(b.action==='move'?1:0)};};
 const single=r=>r.phase==='select'&&e.legalPawns(r.pawns,r.turn,r.dice).length===1;
 return {
 colors:n=>e.COLORS_BY_COUNT[n],
 start:r=>({...start(r,e),completedMoves:0,status:'Free online Ludo — roll the dice.'}),
 turn:r=>r.players.find(p=>p.color===r.turn),
 action:apply,
 single,
 delay:r=>e.ludoActionDelay(r.phase,Boolean(r.players.find(p=>p.color===r.turn)?.computer),single(r)),
 timeout:r=>apply(r,r.players.find(p=>p.color===r.turn),{action:r.phase==='roll'?'roll':'move',pawnId:r.phase==='select'?e.chooseBotPawn(r.pawns,r.turn,r.dice)?.id:undefined}),
 bot:(r,p)=>apply(r,p,{action:r.phase==='roll'?'roll':'move',pawnId:r.phase==='select'?(p.departed?e.chooseCaptureFirstPawn(r.pawns,p.color,r.dice):p.computer&&!r.stakePaise?e.chooseProgressiveBotPawn(r.pawns,p.color,r.dice,r.completedMoves||0):e.chooseBotPawn(r.pawns,p.color,r.dice))?.id:undefined}),
 };}
module.exports=rules;
