'use strict';
const {fill}=require('./bots');
const WAIT=15000;
function findWaiting(rooms,{game,count,size,id}){return [...rooms.values()].find(r=>r.mode==='online'&&r.gameType===game&&r.count===count&&r.size===size&&r.stage==='waiting'&&r.deadline>Date.now()&&!r.players.some(p=>p.id===id)&&r.players.length<count);}
function ready(room,rules,now=Date.now()){if(room.players.length===room.count)return rules.start(room);if((room.mode==='online'||(room.gameType==='ludo'&&room.botFallback===true))&&room.deadline<=now)return rules.start(fill(room,rules.colors(room.count)));return room;}
module.exports={WAIT,findWaiting,ready};
