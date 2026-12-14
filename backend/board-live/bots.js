'use strict';
const crypto=require('node:crypto');
function fill(room,colors){const players=[...room.players];while(players.length<room.count){const i=players.length;players.push({id:'cpu-'+crypto.randomUUID(),name:`Player ${i+1}`,computer:true,color:colors.find(c=>!players.some(p=>p.color===c)),diceValue:1});}return {...room,players};}
module.exports={fill};
