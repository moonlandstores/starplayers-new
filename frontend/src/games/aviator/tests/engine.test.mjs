import test from 'node:test';
import assert from 'node:assert/strict';
import {aviatorReducer as move, makeInitialState, curve, curveMs, msForMultiplier, DOUBLING_MS} from '../aviatorEngine.js';
const t=1000000;
function tick(s, delta, crashPoint=3){return move(s,{type:'TICK',now:delta,crashPoint});}
function flight(s, point=4) {return tick(s,t+6000,point);}

test('Starts waiting with two independent slots and demo credits',()=>{
 const s=makeInitialState(4950,t);assert.equal(s.phase,'waiting');assert.equal(s.bets.length,2);assert.equal(s.credits,4950);
});
test('Shared server rounds synchronize phase, round history and queued practice bets',()=>{
 let s=makeInitialState(100,t);s=move(s,{type:'PLACE',id:0,now:t});
 s=move(s,{type:'SYNC_SERVER',round:{roundId:1,phase:'flying',multiplier:1.2,phaseStarted:t+5900,phaseEnds:0,serverTime:t+5900}});
 assert.equal(s.bets[0].status,'active');assert.equal(s.phase,'flying');
 s=move(s,{type:'SYNC_SERVER',round:{roundId:1,phase:'crashed',multiplier:1.5,phaseStarted:t+7000,phaseEnds:t+9900,history:[{id:1,mult:1.5}],serverTime:t+7000}});
 assert.equal(s.bets[0].status,'lost');assert.equal(s.history[0].mult,1.5);assert.equal(s.credits,80);
 s=move(s,{type:'SYNC_SERVER',round:{roundId:2,phase:'waiting',multiplier:1,phaseStarted:t+9900,phaseEnds:t+15800,history:[{id:1,mult:1.5}],serverTime:t+9900}});
 assert.equal(s.roundId,2);assert.equal(s.bets[0].status,'idle');
});
test('Shared Aviator rounds settle a practice auto cashout at its selected target',()=>{
 let s=makeInitialState(100,t);s=move(s,{type:'SET_AUTO_MODE',id:1,enabled:true});s=move(s,{type:'SET_AUTO_TARGET',id:1,value:1.2});s=move(s,{type:'PLACE',id:1,now:t});
 s=move(s,{type:'SYNC_SERVER',round:{roundId:1,phase:'flying',multiplier:1.25,phaseStarted:t+5900,phaseEnds:0,serverTime:t+7000}});
 assert.equal(s.bets[1].status,'cashed');assert.equal(s.bets[1].exitMult,1.2);assert.equal(s.credits,102);
});
test('Countdown changes state and begins flight at deadline',()=>{
 let s=makeInitialState(100,t);s=tick(s,t+2000);assert.equal(s.phase,'waiting');assert.equal(s.clock,t+2000);s=tick(s,t+5900,4);assert.equal(s.phase,'flying');assert.equal(s.crashPoint,4);
});
test('Places a bet once; no duplicate debit',()=>{
 let s=makeInitialState(100,t);s=move(s,{type:'PLACE',id:0,now:t});assert.equal(s.credits,80);s=move(s,{type:'PLACE',id:0,now:t});assert.equal(s.credits,80);
});
test('Independent dual panel bets, cancel refunds only queued amount',()=>{
 let s=makeInitialState(100,t);s=move(s,{type:'PLACE',id:0,now:t});s=move(s,{type:'PLACE',id:1,now:t});assert.equal(s.credits,70);s=move(s,{type:'CANCEL',id:0});assert.equal(s.credits,90);assert.equal(s.bets[1].status,'queued');
});
test('Manual cashout pays once and cannot cashout twice',()=>{
 let s=makeInitialState(100,t);s=move(s,{type:'PLACE',id:0,now:t});s=flight(s,5);s=move(s,{type:'CASH_OUT',id:0,now:t+7000});assert.equal(s.bets[0].status,'cashed');assert.equal(s.credits,80+Math.round(20*curveMs(1000)*100)/100);s=move(s,{type:'CASH_OUT',id:0,now:t+7005});assert.equal(s.credits,80+Math.round(20*curveMs(1000)*100)/100);
});
test('Does not allow late cashout at or after crash threshold',()=>{
 let s=makeInitialState(100,t);s=move(s,{type:'PLACE',id:0,now:t});s=flight(s,1.2);s=move(s,{type:'CASH_OUT',id:0,now:t+6000+Math.ceil(msForMultiplier(1.2))+10});assert.equal(s.bets[0].status,'active');assert.equal(s.credits,80);
});
test('Crashing marks active bet lost, records result, preserves credits',()=>{
 let s=makeInitialState(100,t);s=move(s,{type:'PLACE',id:0,now:t});s=flight(s,1.5);s=tick(s,t+11000);assert.equal(s.phase,'crashed');assert.equal(s.bets[0].status,'lost');assert.equal(s.credits,80);assert.equal(s.records[0].result,'lost');
});
test('Auto cashout succeeds only if threshold lower than crash point',()=>{
 let s=makeInitialState(100,t);s=move(s,{type:'SET_AUTO_MODE',id:1,enabled:true});s=move(s,{type:'SET_AUTO_TARGET',id:1,value:1.2});s=move(s,{type:'PLACE',id:1,now:t});s=flight(s,1.4);s=tick(s,t+6000+Math.ceil(msForMultiplier(1.2))+10);assert.equal(s.bets[1].status,'cashed');assert.equal(s.credits,102);
});
test('Auto cashout loses if threshold is above crash point',()=>{
 let s=makeInitialState(100,t);s=move(s,{type:'SET_AUTO_MODE',id:1,enabled:true});s=move(s,{type:'SET_AUTO_TARGET',id:1,value:2});s=move(s,{type:'PLACE',id:1,now:t});s=flight(s,1.3);s=tick(s,t+6000+Math.ceil(msForMultiplier(1.3))+10);assert.equal(s.bets[1].status,'lost');assert.equal(s.credits,90);
});
test('Auto repeat only repeats a bet already played and if credits available',()=>{
 let s=makeInitialState(40,t);s=move(s,{type:'SET_AUTO_REPEAT',id:0,enabled:true});s=flight(s,1.01);s=tick(s,t+7000);s=tick(s,t+9901);assert.equal(s.bets[0].status,'idle');assert.equal(s.credits,40);
 s=move(s,{type:'PLACE',id:0,now:t+9902});s=tick(s,t+16000,1.02);s=tick(s,t+18000);s=tick(s,t+20950);assert.equal(s.bets[0].status,'queued');assert.equal(s.credits,0);
});
test('If placing during flight, bet is queued for following round',()=>{
 let s=makeInitialState(100,t);s=flight(s,2);s=move(s,{type:'PLACE',id:0,now:t+6500});assert.equal(s.bets[0].forRound,2);assert.equal(s.bets[0].status,'queued');
});
test('Multiplier curve progresses in order',()=>{assert.equal(curve(0),1);assert.ok(curve(2)>curve(1));assert.ok(curve(4)<2);assert.equal(DOUBLING_MS,8370);assert.equal(curveMs(DOUBLING_MS),2);});
