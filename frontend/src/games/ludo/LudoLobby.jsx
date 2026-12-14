import React from 'react';
import { ludoSound } from './ludoSound';
function safeSound(key){try{ludoSound[key]?.();}catch{}}
export default function LudoLobby({feeConfig, notice, count, setCount, mode, setMode, setRoomCode, setEntryFee, setError, setNotice, entryFee, name, roomCode, game, payout, resumeRoom, applyServerRoom, liveBusy, runBoardCmd, error, starting, socketConnected, onExit, exitGame, setResumeRoom, setTable, startLiveMode, startLocal}) {
    return (
      <div className="ludo-lobby">
        <section className="ludo-lobby-card ludo-compact-lobby">
          <h1 className="ludo-lobby-title">🎲 LUDO</h1>

          {feeConfig.error && <p role="status">{feeConfig.error}</p>}
          {notice && <p role="status">{notice}</p>}

          <div className="ludo-group-label">Number of Players</div>
          <div className="ludo-segmented">
            {[2, 3, 4].map((n) => (
              <button
                key={n}
                className="ludo-option"
                aria-pressed={count === n}
                onClick={() => setCount(n)}
              >
                {n} Players
              </button>
            ))}
          </div>

          <div className="ludo-group-label">Game Mode</div>
          <div className="ludo-mode-options">
            {[
              ['online', 'Play Online', 'Find opponents'],
              ['bots', 'Bots', ''],
              ['pass', 'Local Friends', 'Same device'],
              ['friends', 'Online Friends', 'Play with a code'],
            ].map(([value, label, subtitle]) => (
              <button
                className="ludo-option"
                key={value}
                disabled={starting || liveBusy}
                aria-pressed={mode === value}
                onClick={() => {
                  setMode(value);
                  if (value === 'pass' || value === 'bots') setResumeRoom(null);
                  setRoomCode('');
                  setError('');
                  setNotice('');
                }}
              >
                {label}
                {subtitle ? <small>{subtitle}</small> : null}
              </button>
            ))}
          </div>

          {(
            <label className="ludo-group-label" style={{ display: 'block' }}>
              Display Name
              <input
                value={name}
                readOnly
                autoComplete="off"
                style={{
                  display: 'block',
                  width: '100%',
                  padding: 10,
                  marginTop: 7,
                  borderRadius: 8,
                  border: '1px solid #7285ad',
                  background: '#18233b',
                  color: 'white',
                }}
              />
            </label>
          )}

          {mode === 'friends' && (
            <label className="ludo-group-label" style={{ display: 'block' }}>
              Invite Code
              <input
                value={roomCode}
                maxLength={5}
                inputMode="numeric"
                placeholder="5-digit code (optional)"
                onChange={(e) => setRoomCode(e.target.value.replace(/\D/g,'').slice(0,5))}
                style={{
                  display: 'block',
                  width: '100%',
                  padding: 10,
                  marginTop: 7,
                  borderRadius: 8,
                  border: '1px solid #7285ad',
                  background: '#18233b',
                  color: 'white',
                  textTransform: 'uppercase',
                }}
              />
              <small className="ludo-invite-hint">Leave blank to create. To join, select the host’s player count and entry fee.</small>
            </label>
          )}

          {(
            <>
              <div className="ludo-group-label">Entry Fee (₹)</div>
              <div className="ludo-fees">
                {[0, 10, 50, 100, 200, 500, 1000].map((n) => (
                  <button
                    key={n}
                    className="ludo-option"
                    aria-pressed={entryFee === n}
                    onClick={() => setEntryFee(n)}
                  >
                    {n === 0 ? 'FREE' : `₹${n}`}
                  </button>
                ))}
              </div>
              <div className="ludo-payout">
                <div>
                  Balance: <strong>₹{game.wallet}</strong>
                </div>
                <div>Total pot: ₹{payout.pot}</div>
                {mode==='pass'&&<div>One device · ₹{entryFee*count} total from this wallet. Winner payout returns to this wallet.</div>}
                <div>
                  Fee ({entryFee === 0 ? 0 : (feeConfig.rate ?? '…')}%): ₹
                  {entryFee === 0 || feeConfig.rate != null ? payout.fee : '…'}
                </div>
                <div>
                  Winner: <strong>₹{entryFee === 0 || feeConfig.rate != null ? payout.prize : '…'}</strong>
                </div>
              </div>
            </>
          )}



          {(mode==='online'||mode==='friends') && resumeRoom && <div className="ludo-payout"><strong>Existing online match</strong><p>Resume your previous match or leave it before starting another.</p><button className="ludo-option" onClick={()=>applyServerRoom(resumeRoom,mode)}>Resume match</button> <button className="ludo-option" disabled={liveBusy} onClick={async()=>{const result=await runBoardCmd('leave',{code:resumeRoom.code,revision:resumeRoom.revision});if(result){setResumeRoom(null);setRoomCode('');}}}>Leave match</button></div>}
          {error && <p className="ludo-lobby-error">{error}</p>}

          <button
            className="ludo-play-button"
            type="button"
            disabled={
              starting ||
              ((mode==='online'||mode==='friends') && Boolean(resumeRoom)) ||
              (mode==='friends' && roomCode && !/^\d{5}$/.test(roomCode)) ||
              liveBusy ||
              (entryFee > 0 && feeConfig.rate == null) ||
              (mode === 'friends' && !entryFee && !socketConnected)
            }
            onClick={
              mode === 'online' || mode === 'friends'
                ? () => {safeSound('unlock');if(mode==='online'||entryFee)setTable({mode,count,entry:entryFee,code:mode==='friends'?roomCode:''});else startLiveMode(mode);}
                : startLocal
            }
          >
            {mode === 'friends'
              ? roomCode.trim()
                ? `Join Room (${roomCode.trim()})`
                : 'Create Room'
              : mode === 'online'
                ? 'Find Match'
                : `Play ${count}-Player Ludo`}
          </button>

          {typeof onExit === 'function' && (
            <button
              className="ludo-back-button"
              type="button"
              onClick={exitGame}
              style={{ width: '100%' }}
            >
              ← Back
            </button>
          )}
        </section>
      </div>
    );
}
