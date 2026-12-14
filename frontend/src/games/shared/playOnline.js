import { api } from '../../practice.js';

export const lobbyStatus = (game) =>
  api('/board-live/lobby?game=' + encodeURIComponent(game));

export const roomStatus = (game) =>
  api('/board-live/state?game=' + encodeURIComponent(game));

export const command = (game, action, body = {}) =>
  api('/board-live/command', { game, action, ...body });

export const socketCommand = (socket, game, action, body = {}, timeoutMs = 6000) =>
  new Promise((resolve, reject) => {
    if (!socket || !socket.connected) {
      reject(new Error('Live connection is reconnecting. Try again.'));
      return;
    }

    let settled = false;
    const finish = (err, data) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(data);
    };

    try {
      socket.timeout(timeoutMs).emit('board:command', { game, action, ...body }, (timeoutError, result) => {
        if (timeoutError) {
          finish(new Error('The live server did not respond. Try again.'));
          return;
        }
        if (!result?.ok) {
          finish(new Error(result?.message || 'Live action failed.'));
          return;
        }
        finish(null, result);
      });
    } catch (e) {
      finish(new Error(e?.message || 'Failed to send live command.'));
    }
  });

export const findMatch = async (game, count, size, socket = null) => {
  const payload = { mode: 'online', count, size };
  if (socket?.connected) {
    return socketCommand(socket, game, 'create', payload);
  }
  return command(game, 'create', payload);
};

export const playAction = async (game, room, action, body = {}, socket = null) => {
  const payload = { code: room?.code, revision: room?.revision, ...body };
  if (socket?.connected) {
    return socketCommand(socket, game, action, payload);
  }
  return command(game, action, payload);
};