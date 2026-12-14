import {useEffect} from 'react';
import {legalPawns} from '../ludoEngine.js';
import {isBotTurn,botWait,chooseBotMove,BOT_TURN_MS} from '../Bots/BotLogic.js';
import {localWait,chooseLocalMove} from '../LocalFriends/LocalLogic.js';
export default function useLocalTurn({game, gameRef, botClock, localTurnRef, setLocalDeadline, rollDice, movePawn}){
  useEffect(() => {
    const local = game.mode === 'bots' || game.mode === 'pass';
    // Keep the same bot deadline visible throughout dice flight and pawn animation.
    if (local && game.stage === 'playing' && isBotTurn(game) &&
        ['rolling','moving','no-move'].includes(game.phase) && botClock.current) {
      localTurnRef.current = { turnColor: game.turnColor, phase: game.phase, deadline: botClock.current };
      return;
    }
    if (!local || game.stage !== 'playing' || !['roll','select'].includes(game.phase)) {
      if (game.phase !== 'rolling') botClock.current = null;
      if (game.phase !== 'rolling') localTurnRef.current = { turnColor: null, phase: null, deadline: null };
      if (game.phase !== 'rolling') setLocalDeadline(null);
      return;
    }
    const bot = isBotTurn(game);
    const options = game.phase === 'select' ? legalPawns(game.pawns, game.turnColor, game.pendingRoll) : [];
    let wait = localWait(game.phase, options);
    const now = Date.now();
    const prev = localTurnRef.current;
    const newTurn = game.phase === 'roll' && (prev.phase !== 'roll' || prev.turnColor !== game.turnColor || !prev.deadline);
    if (bot) {
      if (newTurn || !botClock.current) botClock.current = now + BOT_TURN_MS;
      localTurnRef.current = { turnColor: game.turnColor, phase: game.phase, deadline: botClock.current };
      wait = botWait(game.phase, botClock.current, now);
      setLocalDeadline(botClock.current);
    } else {
      botClock.current = null;
      const deadline = now + 15000;
      localTurnRef.current = { turnColor: game.turnColor, phase: game.phase, deadline };
      setLocalDeadline(deadline);
    }
    const timer = setTimeout(() => {
      if (gameRef.current !== game && (gameRef.current.phase !== game.phase || gameRef.current.turnColor !== game.turnColor || gameRef.current.stage !== 'playing')) return;
      if (game.phase === 'roll') rollDice(game.turnColor);
      else {
        const pick = bot ? chooseBotMove(game,options) : chooseLocalMove(game,options);
        if (pick) movePawn(pick);
      }
    }, wait);
    return () => clearTimeout(timer);
  }, [game.stage, game.mode, game.turnColor, game.phase, game.pendingRoll, game.pawns, game.entryFee, game.completedMoves, rollDice, movePawn]);

}
