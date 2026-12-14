import { io } from 'socket.io-client';

let socketInstance = null;

function resolveSocketUrl() {
  if (typeof window === 'undefined') return '';
  if (window.LUDO_SOCKET_URL) return window.LUDO_SOCKET_URL;
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    return `http://${location.hostname}:5001`;
  }
  return location.origin;
}

export function getSocket() {
  if (typeof window === 'undefined') return null;
  if (socketInstance) return socketInstance;

  socketInstance = io(resolveSocketUrl(), {
    path: window.LUDO_SOCKET_PATH || '/socket.io',
    transports: ['websocket', 'polling'],
    withCredentials: true,
    autoConnect: false,
    reconnection: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 4000,
  });

  return socketInstance;
}

export function connectSocket() {
  const s = getSocket();
  if (!s) return null;
  if (!s.connected) s.connect();
  return s;
}

export function disconnectSocket() {
  if (!socketInstance) return;
  socketInstance.disconnect();
}