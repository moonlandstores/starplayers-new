import {chooseBotPawn,ludoActionDelay} from '../ludoEngine.js';
export function localWait(phase,options){return ludoActionDelay(phase,false,options.length===1);}
export function chooseLocalMove(game,options){return options.length===1?options[0]:chooseBotPawn(game.pawns,game.turnColor,game.pendingRoll);}
export function localSeat(color,colors,name){return {color,id:color,name:color===colors[0]?name:`Player ${colors.indexOf(color)+1}`,computer:false,diceValue:1};}
