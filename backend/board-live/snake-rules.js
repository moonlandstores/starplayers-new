'use strict';
const crypto=require('node:crypto');
async function rules(){const e=await import('../../frontend/src/games/Saanp-Seedhi/snakeEngine.js');
 function update(r,g,extra={}){return {...r,...extra,game:g,stage:g.phase==='finished'?'finished':'playing',status:g.event};}
 function finishRoll(r,game,tripleSix){
  if(tripleSix)return update(r,e.nextTurn(game,Date.now(),{forfeit:true}),{pendingSnakeSteps:[],landingPending:false});
  if(game.noMove){const landed=e.resolveLanding(game);return update(r,e.nextTurn(landed),{pendingSnakeSteps:[],landingPending:false});}
  return update(r,game,{pendingSnakeSteps:e.moveSteps(game,game.lastDice),landingPending:false});
 }
 function roll(r){const started=e.beginDice(r.game,crypto.randomInt(1,7));return finishRoll(r,started.game,started.tripleSix);}
 function animate(r){
  const steps=r.pendingSnakeSteps||[];
  if(steps.length){
   const game=e.stepTo(r.game,steps[0]);
   if(steps.length>1)return update(r,game,{pendingSnakeSteps:steps.slice(1),landingPending:false});
   return update(r,e.resolveLanding(game),{pendingSnakeSteps:[],landingPending:true});
  }
  if(r.landingPending){
   const game=e.nextTurn(r.game);
   return update(r,game,{pendingSnakeSteps:[],landingPending:false});
  }
  return r;
 }
 return {colors:n=>e.SNAKE_COLORS.slice(0,n),start:r=>update(r,e.createSnakeGame({count:r.count,size:r.size,names:r.players.map(p=>p.name),turnSeconds:12,maxSeconds:180}),{pendingSnakeSteps:[],landingPending:false}),turn:r=>r.players.find(p=>p.color===e.currentPlayer(r.game).id),action:(r,p,b)=>{if(r.game.phase!=='ready')throw Error('Wait for the current move to finish.');if(b.action==='roll')return roll(r);if(b.action==='card')return update(r,e.applyCard(r.game,p.color,b.card,b.target));throw Error('Invalid action');},animate,timeout:r=>update(r,e.nextTurn(r.game,Date.now(),{forfeit:true}),{pendingSnakeSteps:[],landingPending:false}),bot:r=>roll(r),expire:r=>r.game.matchDeadline<=Date.now()&&r.game.phase==='ready'?update(r,e.expireMatch(r.game)):r};}
module.exports=rules;
