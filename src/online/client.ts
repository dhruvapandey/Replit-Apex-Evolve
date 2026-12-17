import type { ArenaId } from '../game/arenas';
import {
  ONLINE_INPUT_RATE,
  ONLINE_INVITE_TTL_SECONDS,
  ONLINE_PROTOCOL_VERSION,
  cleanPlayerName,
  normalizeRoomCode,
  type ClientMessage,
  type OnlineInput,
  type OnlineSnapshot,
  type PlayerId,
  type ServerMessage,
} from './protocol';

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';
export type OnlineConnection = {
  status: ConnectionStatus;
  snapshot: OnlineSnapshot | null;
  playerId: PlayerId | null;
  code: string;
  inviteExpiresAt?: number;
  error: string;
  ping: number | null;
};

export function multiplayerServerUrl(configured = import.meta.env.VITE_MULTIPLAYER_URL ?? '', hostname = window.location.hostname) {
  const fallback = hostname === 'localhost' || hostname === '127.0.0.1'
    ? 'http://127.0.0.1:8787'
    : '';
  const value = configured.trim() || fallback;
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'wss:') url.protocol = 'https:';
    if (url.protocol === 'ws:') url.protocol = 'http:';
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password) return null;
    url.search = '';
    url.hash = '';
    return url.origin;
  } catch { return null; }
}

export function onlineInviteUrl(code: string, href = window.location.href, infantry = false) {
  const url = new URL(href);
  url.searchParams.set('room', normalizeRoomCode(code));
  if (infantry) url.searchParams.set('infantry', '1');
  else url.searchParams.delete('infantry');
  url.hash = '';
  return url.href;
}

export function roomCodeFromUrl(search = window.location.search) {
  return normalizeRoomCode(new URLSearchParams(search).get('room') ?? '');
}

// Existing tank invites have a room code and no unit flag.
export function initialInfantry(search = window.location.search) {
  const unit = new URLSearchParams(search).get('infantry');
  return unit === '1' || (unit !== '0' && roomCodeFromUrl(search).length !== 6);
}

function storageKey(endpoint: string, code: string) {
  return `apex-evolve:online:${endpoint}:${code}`;
}

export function hasReservedSeat(endpoint: string, code: string) {
  try { return Boolean(sessionStorage.getItem(storageKey(endpoint, code))); } catch { return false; }
}

export async function readInviteDeadline(endpoint: string, code: string, signal: AbortSignal) {
  const start = Date.now();
  const response = await fetch(`${endpoint}/rooms/${encodeURIComponent(code)}/invite`, { signal, cache: 'no-store' });
  if (!response.ok) return undefined;
  const { inviteRemainingMs: remaining } = await response.json() as { inviteRemainingMs?: number };
  if (typeof remaining !== 'number' || !Number.isFinite(remaining) || remaining < 0 ||
    remaining > ONLINE_INVITE_TTL_SECONDS * 1000) return undefined;
  // Estimate the instant the server sampled the duration, independent of clock skew.
  return (start + Date.now()) / 2 + remaining;
}

export function initialOnlineConnection(): OnlineConnection {
  return { status: 'idle', snapshot: null, playerId: null, code: '', inviteExpiresAt: undefined, error: '', ping: null };
}

export class OnlineClient {
  state = initialOnlineConnection();
  private socket: WebSocket | null = null;
  private inputTimer: ReturnType<typeof setInterval> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private handshakeTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingInput: OnlineInput | null = null;
  private lastSentSequence = -1;
  private pendingSmoke = false;
  private pendingFlash = false;
  private pendingJump = false;
  private pendingReload = false;
  private pendingPress: OnlineInput | null = null;
  private lastImmediatePress = -Infinity;
  private name = 'Commander';
  private token = '';
  private intentionalClose = false;
  private retryStarted = 0;
  private retryCount = 0;
  private generation = 0;
  private controller: AbortController | null = null;

  constructor(private endpoint: string, private onChange: (state: OnlineConnection) => void) {}

  private update(update: Partial<OnlineConnection>) {
    this.state = { ...this.state, ...update };
    this.onChange(this.state);
  }

  private storageKey(code = this.state.code) { return storageKey(this.endpoint, code); }

  async create(name: string, arenaId: ArenaId, infantry = false) {
    this.leave(false);
    this.name = cleanPlayerName(name);
    const generation = ++this.generation;
    this.update({ ...initialOnlineConnection(), status: 'connecting' });
    this.controller = new AbortController();
    const timeout = window.setTimeout(() => this.controller?.abort(), 12000);
    try {
      const response = await fetch(`${this.endpoint}/rooms`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ arenaId, ...(infantry ? { infantry: true } : {}) }), signal: this.controller.signal,
      });
      const result = await response.json() as { code?: string; message?: string; error?: string };
      if (!response.ok || typeof result.code !== 'string' || !/^[A-Z0-9]{6}$/.test(result.code)) {
        throw new Error(result.message || result.error || 'Could not create a room. Please try again.');
      }
      if (generation !== this.generation) return;
      this.beginJoin(result.code, this.name);
    } catch (error) {
      if (generation !== this.generation) return;
      this.update({ status: 'error', error: error instanceof Error && error.name !== 'AbortError'
        ? error.message : 'The online server did not respond. Please try again.' });
    } finally { window.clearTimeout(timeout); }
  }

  join(code: string, name: string) {
    this.leave(false);
    const normalized = normalizeRoomCode(code);
    if (normalized.length !== 6) {
      this.update({ status: 'error', error: 'Enter the six-character room code from your friend.' });
      return;
    }
    this.beginJoin(normalized, cleanPlayerName(name));
  }

  private beginJoin(code: string, name: string) {
    this.name = name;
    this.intentionalClose = false;
    this.retryStarted = 0;
    this.retryCount = 0;
    this.lastSentSequence = -1;
    try { this.token = sessionStorage.getItem(this.storageKey(code)) ?? ''; } catch { this.token = ''; }
    this.update({ ...initialOnlineConnection(), status: 'connecting', code });
    this.connect();
  }

  private connect() {
    const url = new URL(`${this.endpoint}/ws`);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('code', this.state.code);
    const socket = new WebSocket(url.href);
    this.socket = socket;
    this.handshakeTimer = setTimeout(() => {
      if (this.socket === socket && this.state.status !== 'connected') socket.close();
    }, 10000);
    socket.addEventListener('open', () => {
      if (this.socket !== socket) return;
      this.send({ type: 'join', code: this.state.code, name: this.name, token: this.token || undefined, supportsInfantry: true });
    });
    socket.addEventListener('message', (event: MessageEvent<string>) => {
      if (this.socket !== socket || typeof event.data !== 'string' || event.data.length > 200000) return;
      let message: ServerMessage;
      try { message = JSON.parse(event.data) as ServerMessage; } catch { return; }
      if (message.type === 'welcome') {
        if (message.snapshot?.v !== ONLINE_PROTOCOL_VERSION || !['p1', 'p2'].includes(message.playerId)) {
          this.fail('This game version is out of date. Reload the page before joining.');
          return;
        }
        this.clearTimers();
        this.token = message.token;
        try { sessionStorage.setItem(this.storageKey(), message.token); } catch { /* reconnect stays in memory */ }
        this.pendingInput = null;
        this.pendingSmoke = this.pendingFlash = false;
        this.pendingPress = null;
        this.lastImmediatePress = -Infinity;
        this.lastSentSequence = message.snapshot.players.find(p => p.id === message.playerId)?.ack ?? -1;
        this.update({
          status: 'connected', snapshot: message.snapshot, playerId: message.playerId, error: '',
          // Use the server's remaining time, not a comparison between two devices' clocks.
          inviteExpiresAt: message.inviteRemainingMs === undefined ? undefined : Date.now() + message.inviteRemainingMs,
        });
        this.retryCount = this.retryStarted = 0;
        this.inputTimer = setInterval(() => this.flushInput(), 1000 / ONLINE_INPUT_RATE);
        this.pingTimer = setInterval(() => this.send({ type: 'ping', sentAt: performance.now() }), 2000);
        this.send({ type: 'ping', sentAt: performance.now() });
        return;
      }
      if (message.type === 'state' && message.snapshot?.v === ONLINE_PROTOCOL_VERSION) {
        this.update({
          snapshot: message.snapshot,
          inviteExpiresAt: message.snapshot.players.length < 2 ? this.state.inviteExpiresAt : undefined,
        });
      } else if (message.type === 'pong' && Number.isFinite(message.sentAt)) {
        this.update({ ping: Math.max(0, Math.round(performance.now() - message.sentAt)) });
      } else if (message.type === 'error') {
        this.fail(message.message || 'Unable to join this room.', message.code === 'invite-expired');
      }
    });
    socket.addEventListener('close', (event: CloseEvent) => {
      if (this.socket !== socket || this.intentionalClose) return;
      this.clearTimers();
      this.pendingInput = null;
      this.pendingSmoke = this.pendingFlash = false;
      this.pendingPress = null;
      if (event.code === 4001) {
        this.intentionalClose = true;
        this.update({ status: 'error', error: 'This room was opened in another tab. Return to that tab, or leave and create a new room.' });
        return;
      }
      if (!this.token) {
        this.update({ status: 'error', error: 'Could not join. Check the code and connection. If the invite expired, ask for a new link.' });
        return;
      }
      this.retryStarted ||= Date.now();
      if (Date.now() - this.retryStarted > 25000) {
        this.update({ status: 'error', error: 'Connection lost. Your opponent may have left. Please create a new room.' });
        return;
      }
      this.update({ status: 'reconnecting', error: 'Connection interrupted. Reconnecting…' });
      this.retryCount++;
      this.retryTimer = setTimeout(() => this.connect(), Math.min(4000, 700 * this.retryCount));
    });
    socket.addEventListener('error', () => { /* close handles network failures and retries */ });
  }

  private fail(message: string, expired = false) {
    this.intentionalClose = true;
    this.clearTimers();
    this.socket?.close();
    this.socket = null;
    if (expired) {
      try { sessionStorage.removeItem(this.storageKey()); } catch { /* storage unavailable */ }
      this.token = '';
    }
    this.update({ ...(expired ? initialOnlineConnection() : {}), status: 'error', error: message });
  }

  setInput(input: OnlineInput) {
    if (this.state.status !== 'connected' || this.state.snapshot?.phase !== 'playing') return;
    if (input.seq <= this.lastSentSequence) return;
    const previous = this.pendingInput;
    this.pendingInput = input;
    this.pendingSmoke ||= input.smoke;
    this.pendingFlash ||= input.flash;
    this.pendingJump ||= !!input.jump;
    this.pendingReload ||= !!input.reload;
    if (input.fire && !previous?.fire) {
      // The click owns its aim, even if a flick or release arrives before the
      // next network tick. Keep at most one unsent press under backpressure.
      this.pendingPress ??= { ...input };
      const now = performance.now();
      // Bound extra packets from rapid tapping. Held input stays at 30 Hz.
      if (now - this.lastImmediatePress >= 100) {
        this.lastImmediatePress = now;
        this.flushInput();
      }
    }
    // Clear held movement immediately when the window loses focus. A plain
    // click release follows on the regular tick, even without another event.
    if (previous && (previous.moveX || previous.moveZ)
      && !input.moveX && !input.moveZ && !input.fire) this.flushInput();
  }

  private flushInput() {
    const input = this.pendingPress ?? this.pendingInput;
    if (!input || input.seq <= this.lastSentSequence) return;
    const sent = this.send({ type: 'input', input: { ...input, smoke: this.pendingSmoke, flash: this.pendingFlash,
      ...(this.pendingJump ? { jump: true } : {}), ...(this.pendingReload ? { reload: true } : {}) } });
    if (!sent) return;
    this.lastSentSequence = input.seq;
    this.pendingJump = this.pendingReload = false;
    this.pendingSmoke = this.pendingFlash = false;
    this.pendingPress = null;
  }

  ready(ready: boolean) { this.send({ type: 'ready', ready }); }
  rematch() { this.send({ type: 'rematch' }); }

  private send(message: ClientMessage) {
    if (this.socket?.readyState === WebSocket.OPEN && this.socket.bufferedAmount < 65536) {
      try {
        this.socket.send(JSON.stringify(message));
        return true;
      } catch { return false; }
    }
    return false;
  }

  private clearTimers() {
    this.pendingJump = this.pendingReload = false;
    if (this.inputTimer) clearInterval(this.inputTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.handshakeTimer) clearTimeout(this.handshakeTimer);
    this.inputTimer = this.pingTimer = null;
    this.retryTimer = this.handshakeTimer = null;
  }

  leave(notify = true) {
    this.intentionalClose = true;
    this.generation++;
    this.controller?.abort();
    this.controller = null;
    this.clearTimers();
    if (notify) {
      this.send({ type: 'leave' });
      try { sessionStorage.removeItem(this.storageKey()); } catch { /* storage unavailable */ }
    }
    this.socket?.close(1000, 'Left room');
    this.socket = null;
    this.pendingInput = null;
    this.pendingSmoke = this.pendingFlash = false;
    this.pendingPress = null;
    this.token = '';
    if (notify) this.update(initialOnlineConnection());
  }
}
