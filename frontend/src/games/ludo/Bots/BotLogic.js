import {chooseBotPawn} from '../ludoEngine.js';
import {choosePracticeHardPawn} from './HardPracticeAI.js';
export function isBotTurn(game){return game.mode==='bots' && game.turnColor!=='blue';}
export const BOT_TURN_MS = 15000;
export const BOT_ROLL_REMAINING_MS = 14000;
export const BOT_MOVE_REMAINING_MS = 12000;
export function botWait(phase,deadline,now){return Math.max(0,deadline-(phase==='roll'?BOT_ROLL_REMAINING_MS:BOT_MOVE_REMAINING_MS)-now);}
export function chooseBotMove(game,options){return options.length===1?options[0]:game.mode==='bots'?choosePracticeHardPawn(game.pawns,game.turnColor,game.pendingRoll,{colors:game.colors,sixCount:game.sixCount}):chooseBotPawn(game.pawns,game.turnColor,game.pendingRoll);}
export function botSeat(color,colors,name){return {color,id:color,name:color==='blue'?name||'You':`Player ${colors.filter(c=>c!=='blue').indexOf(color)+2}`,computer:color!=='blue',diceValue:1};}
