import React from 'react';
export default function MatchWaiting({game,setNotice,notice,liveBusy,cancelLive,error,title,description}) {
    return (
      <div className="ludo-lobby">
        <div className="ludo-lobby-card">
          <h2 style={{ color: '#ffe25f' }}>
            {title}
          </h2>
          {game.roomCode && (
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', alignItems: 'center', marginBottom: 8 }}>
              <span className="ludo-small">
                Invite Code: <strong>{game.roomCode}</strong>
              </span>
              <button
                type="button"
                className="ludo-option"
                onClick={() =>
                  navigator.clipboard
                    ?.writeText(game.roomCode)
                    .then(() => setNotice('Room code copied.'))
                    .catch(() => setNotice('Copy code: ' + game.roomCode))
                }
              >
                Copy
              </button>
            </div>
          )}
          <p>{game.players.map(p=>p.name).join(" · ")}</p>
          <p>
            {game.waitingCount} / {game.playerCount} players connected
          </p>
          <p className="ludo-small">
            {description}
          </p>
          {notice && <p role="status">{notice}</p>}
          <button className="ludo-back-button" disabled={liveBusy} onClick={cancelLive}>
            Cancel
          </button>

          {error && <p className="ludo-lobby-error">{error}</p>}
        </div>
      </div>
    );
}
