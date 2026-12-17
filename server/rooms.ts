import type { ArenaId } from '../src/game/arenas';
import {
  ONLINE_INVITE_TTL_SECONDS, ONLINE_PROTOCOL_VERSION, ONLINE_ROOM_TTL_SECONDS, cleanPlayerName,
  type OnlineInput, type PlayerId, type ServerMessage,
} from '../src/online/protocol';
import { normalizeOnlineInput, OnlineSimulation } from '../src/online/simulation';
import { isInfantryWeapon } from '../src/online/infantry';

export const MAX_MESSAGE_BYTES = 4096;
export const RECONNECT_GRACE_MS = 30_000;
export const INVITE_TTL_MS = ONLINE_INVITE_TTL_SECONDS * 1000;
export const ROOM_TTL_MS = ONLINE_ROOM_TTL_SECONDS * 1000;
export const MAX_BUFFERED_BYTES = 256 * 1024;
const ROOM_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

export interface RoomTransport {
  send(data: string): void;
  close(code: number, reason: string): void;
  bufferedAmount(): number;
}

type Seat = { id: PlayerId; token: string; connection?: Connection; disconnectedAt?: number };
type Bucket = { start: number; messages: number; inputs: number; controls: number };
type Connection = {
  transport: RoomTransport;
  openedAt: number;
  room?: RoomSession;
  seat?: Seat;
  expectedCode?: string;
  closed: boolean;
  bucket: Bucket;
};

export class RoomError extends Error {
  constructor(public readonly code: string, message: string) { super(message); }
}

export function randomRoomCode(): string {
  let code = '';
  while (code.length < 6) {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    // Rejection sampling keeps the 36-character alphabet unbiased.
    for (const byte of bytes) {
      if (byte < 252 && code.length < 6) code += ROOM_ALPHABET[byte % 36];
    }
  }
  return code;
}

function reconnectToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) => n.toString(16).padStart(2, '0')).join('');
}

export function validCode(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z0-9]{6}$/.test(value);
}

export function validArena(value: unknown): value is ArenaId {
  return value === 'neon-bastion' || value === 'city-island' || value === 'delhi';
}

export function validLoadout(value: unknown, arena: unknown) {
  return value === undefined || value === false || (value === true && arena === 'delhi');
}

export function validateInput(value: unknown): OnlineInput | null {
  if (!value || typeof value !== 'object') return null;
  const pitch = (value as Partial<OnlineInput>).pitch;
  if (typeof pitch !== 'number' || Math.abs(pitch) > Math.PI / 2) return null;
  // Match the local whitelist exactly. Never accept client health, ammo, positions or hit results.
  return normalizeOnlineInput(value);
}

export class RoomSession {
  readonly simulation: OnlineSimulation;
  readonly seats = new Map<PlayerId, Seat>();
  lastActivity: number;
  lastBroadcast = 0;
  broadcasting = false;
  broadcastAgain = false;
  closed = false;

  constructor(readonly code: string, readonly arenaId: ArenaId, readonly createdAt: number, infantry = false) {
    this.simulation = new OnlineSimulation(code, arenaId, false, infantry);
    this.lastActivity = createdAt;
  }

  // Reserved seats count: a disconnect must not turn a paired game back into an open invite.
  get expiresAt() {
    return this.seats.size < 2 ? this.createdAt + INVITE_TTL_MS : this.lastActivity + ROOM_TTL_MS;
  }
}

export type RoomHubOptions = {
  now?: () => number;
  maxRooms?: number;
  onJoined?: (room: RoomSession) => void;
  onRemoved?: (room: RoomSession) => void;
};

/** Transport-independent authority; neither adapter trusts client-owned game state. */
export class RoomHub {
  readonly rooms = new Map<string, RoomSession>();
  private readonly connections = new Set<Connection>();
  private readonly now: () => number;
  private previousTick?: number;
  private accumulator = 0;

  constructor(private readonly options: RoomHubOptions = {}) { this.now = options.now ?? Date.now; }

  // Looking at an invite never claims a seat or refreshes the room.
  inviteRemainingMs(code: string): number {
    const room = this.rooms.get(code);
    if (!room || room.closed || room.seats.size >= 2) return 0;
    return Math.max(0, room.expiresAt - this.now());
  }

  create(arenaId: ArenaId = 'city-island', code = randomRoomCode(), createdAt = this.now(), infantry = false): RoomSession {
    if (!validCode(code)) throw new RoomError('invalid-room', 'Room codes contain exactly six uppercase letters or digits.');
    if (!validArena(arenaId)) throw new RoomError('invalid-arena', 'Choose a supported arena.');
    if (this.rooms.has(code)) throw new RoomError('room-exists', 'Room code already exists.');
    if (this.rooms.size >= (this.options.maxRooms ?? 500)) throw new RoomError('server-full', 'The server is full. Try again shortly.');
    if (!validLoadout(infantry, arenaId)) throw new RoomError('invalid-loadout', 'Infantry requires Delhi.');
    const room = new RoomSession(code, arenaId, createdAt, infantry);
    this.rooms.set(code, room);
    return room;
  }

  connect(transport: RoomTransport, expectedCode?: string) {
    const related = expectedCode ? [...this.connections].filter((peer) => peer.expectedCode === expectedCode || peer.room?.code === expectedCode).length : 0;
    if (this.connections.size >= 4096 || related >= 8) {
      try { transport.close(1013, 'Too many pending room connections. Try again shortly.'); } catch { /* closed */ }
      return { receive: (_data: string) => {}, disconnect: () => {} };
    }
    const now = this.now();
    const connection: Connection = {
      transport, openedAt: now, expectedCode, closed: false,
      bucket: { start: now, messages: 0, inputs: 0, controls: 0 },
    };
    this.connections.add(connection);
    return {
      receive: (data: string) => this.receive(connection, data),
      disconnect: () => this.disconnect(connection),
    };
  }

  private send(connection: Connection, message: ServerMessage) {
    if (connection.closed) return;
    if (connection.transport.bufferedAmount() > MAX_BUFFERED_BYTES) {
      this.closeConnection(connection, 1013, 'Connection is too slow. Reconnect to resume.');
      return;
    }
    try { connection.transport.send(JSON.stringify(message)); }
    catch { this.disconnect(connection); }
  }

  private error(connection: Connection, code: string, message: string, close = false) {
    this.send(connection, { type: 'error', code, message });
    if (close) this.closeConnection(connection, 1008, code);
  }

  private closeConnection(connection: Connection, code: number, reason: string) {
    this.disconnect(connection);
    try { connection.transport.close(code, reason); } catch { /* already closed */ }
  }

  private receive(connection: Connection, raw: string) {
    if (connection.closed) return;
    const now = this.now();
    if (new TextEncoder().encode(raw).byteLength > MAX_MESSAGE_BYTES) {
      this.error(connection, 'message-too-large', 'Messages must be at most 4 KB.', true); return;
    }
    if (now - connection.bucket.start >= 1000) connection.bucket = { start: now, messages: 0, inputs: 0, controls: 0 };
    if (++connection.bucket.messages > 90) { this.error(connection, 'rate-limit', 'Too many messages.', true); return; }
    let message: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
      message = parsed as Record<string, unknown>;
    } catch { this.error(connection, 'invalid-json', 'Send a valid JSON object.', true); return; }
    if (message.v !== undefined && message.v !== ONLINE_PROTOCOL_VERSION) {
      this.error(connection, 'protocol-version', 'This client version is unsupported. Reload the game.', true); return;
    }
    if (message.type === 'join') { this.join(connection, message, now); return; }
    const room = connection.room;
    const seat = connection.seat;
    if (!room || !seat) { this.error(connection, 'join-required', 'Join a room first.', true); return; }
    if (message.type === 'input') {
      if (++connection.bucket.inputs > 60) { this.error(connection, 'rate-limit', 'Send controls at no more than 30 Hz.', true); return; }
      const input = validateInput(message.input);
      if (!input || isInfantryWeapon(input.weapon) !== !!room.simulation.state.infantry) {
        this.error(connection, 'invalid-input', 'Invalid controls.'); return;
      }
      room.simulation.setInput(seat.id, input);
      room.lastActivity = now;
      return;
    }
    if (++connection.bucket.controls > 12) { this.error(connection, 'rate-limit', 'Too many room actions.', true); return; }
    if (message.type === 'ping') {
      if (typeof message.sentAt !== 'number' || !Number.isFinite(message.sentAt)) { this.error(connection, 'invalid-ping', 'Invalid ping.'); return; }
      this.send(connection, { type: 'pong', sentAt: message.sentAt }); return;
    }
    if (message.type === 'ready' && typeof message.ready === 'boolean') room.simulation.setReady(seat.id, message.ready);
    else if (message.type === 'rematch') room.simulation.requestRematch(seat.id);
    else if (message.type === 'leave') {
      if (seat.id === 'p1') this.remove(room, 'The room owner left.');
      else if (['playing', 'paused', 'countdown'].includes(room.simulation.state.phase)) {
        room.simulation.forfeit(seat.id, 'Opponent left the match.');
        this.closeConnection(connection, 1000, 'Left room');
        this.broadcast(room);
      } else this.remove(room, 'A player left. Create a new room to play again.');
      return;
    } else { this.error(connection, 'invalid-action', 'Unknown or invalid room action.'); return; }
    room.lastActivity = now;
    this.broadcast(room);
  }

  private join(connection: Connection, message: Record<string, unknown>, now: number) {
    if (++connection.bucket.controls > 12) { this.error(connection, 'rate-limit', 'Too many join attempts.', true); return; }
    if (connection.room) { this.error(connection, 'already-joined', 'This connection has already joined a room.'); return; }
    if (message.token !== undefined && message.code === undefined) { this.error(connection, 'invalid-room', 'Reconnect requires the original room code.', true); return; }
    if (message.code !== undefined && !validCode(message.code)) { this.error(connection, 'invalid-room', 'Use the exact six-character room code.', true); return; }
    if (connection.expectedCode && message.code !== connection.expectedCode) { this.error(connection, 'invalid-room', 'Room code does not match this connection.', true); return; }
    let room: RoomSession | undefined;
    try {
      room = message.code === undefined
        ? this.create(message.arenaId === undefined ? 'city-island' : message.arenaId as ArenaId)
        : this.rooms.get(message.code as string);
    } catch (error) {
      this.error(connection, error instanceof RoomError ? error.code : 'create-failed', error instanceof Error ? error.message : 'Could not create room.', true); return;
    }
    // Check the join itself, even if the socket opened before the deadline and the timer hasn't fired.
    if (!room || room.closed || this.expireIfDue(room, now)) {
      this.error(connection, 'room-not-found', 'Room not found or invite expired. Ask for a new link.', true); return;
    }
    if (room.simulation.state.infantry && message.supportsInfantry !== true) {
      this.error(connection, 'version', 'Refresh Apex Evolve to join an Infantry match.', true); return;
    }
    let seat: Seat | undefined;
    if (message.token !== undefined) {
      if (typeof message.token !== 'string' || !/^[a-f0-9]{64}$/.test(message.token)) { this.error(connection, 'invalid-token', 'Reconnect token is invalid.', true); return; }
      seat = [...room.seats.values()].find((candidate) => candidate.token === message.token);
      if (!seat || (seat.disconnectedAt !== undefined && now - seat.disconnectedAt > RECONNECT_GRACE_MS)) {
        this.error(connection, 'reconnect-expired', 'Your reserved place expired. Create a new room.', true); return;
      }
      if (seat.connection) this.closeConnection(seat.connection, 4001, 'Reconnected from another connection.');
      room.simulation.setConnected(seat.id, true);
    } else {
      if (room.seats.size >= 2) { this.error(connection, 'room-full', 'This room has two players, including reserved reconnect seats.', true); return; }
      const id: PlayerId = room.seats.has('p1') ? 'p2' : 'p1';
      seat = { id, token: reconnectToken() };
      room.simulation.join(id, cleanPlayerName(message.name));
      room.seats.set(id, seat);
    }
    seat.connection = connection;
    seat.disconnectedAt = undefined;
    connection.room = room;
    connection.seat = seat;
    room.lastActivity = now;
    this.options.onJoined?.(room);
    this.send(connection, {
      type: 'welcome', playerId: seat.id, token: seat.token, snapshot: room.simulation.snapshot(),
      inviteRemainingMs: room.seats.size < 2 ? room.expiresAt - now : undefined,
    });
    this.broadcast(room);
  }

  private disconnect(connection: Connection) {
    if (connection.closed) return;
    connection.closed = true;
    this.connections.delete(connection);
    if (!connection.room || !connection.seat || connection.seat.connection !== connection) return;
    connection.seat.connection = undefined;
    connection.seat.disconnectedAt = this.now();
    connection.room.simulation.setConnected(connection.seat.id, false);
    this.broadcast(connection.room);
  }

  broadcast(room: RoomSession) {
    if (room.closed) return;
    if (room.broadcasting) { room.broadcastAgain = true; return; }
    room.broadcasting = true;
    try {
      do {
        room.broadcastAgain = false;
        const snapshot = room.simulation.snapshot();
        for (const seat of room.seats.values()) if (seat.connection) this.send(seat.connection, { type: 'state', snapshot });
        room.lastBroadcast = this.now();
        // send() can disconnect a slow peer and pause the simulation. Never leave
        // another peer with the stale pre-disconnect snapshot as its latest state.
      } while (room.broadcastAgain && !room.closed);
    } finally { room.broadcasting = false; }
  }

  private expireIfDue(room: RoomSession, now: number) {
    if (now < room.expiresAt) return false;
    if (room.seats.size < 2) {
      this.remove(room, 'Invite expired after 5 minutes. Create a new room to invite your rival.', 'invite-expired');
    } else {
      this.remove(room, 'Room expired after 20 minutes without play or room actions.');
    }
    return true;
  }

  remove(room: RoomSession, reason: string, code = 'room-closed') {
    if (room.closed) return;
    room.closed = true;
    this.rooms.delete(room.code);
    for (const seat of room.seats.values()) if (seat.connection) {
      this.error(seat.connection, code, reason);
      this.closeConnection(seat.connection, 1000, 'Room closed');
    }
    this.options.onRemoved?.(room);
  }

  tick() {
    const now = this.now();
    const elapsed = this.previousTick === undefined ? 1 / 30 : Math.min(0.15, Math.max(0, (now - this.previousTick) / 1000));
    this.previousTick = now;
    this.accumulator += elapsed;
    let steps = 0;
    while (this.accumulator >= 1 / 30 && steps < 5) { this.accumulator -= 1 / 30; steps++; }
    for (const connection of this.connections) if (!connection.room && now - connection.openedAt > 10_000) this.closeConnection(connection, 1008, 'Join timeout');
    for (const room of this.rooms.values()) {
      if (this.expireIfDue(room, now)) continue;
      for (const seat of room.seats.values()) if (seat.disconnectedAt !== undefined && now - seat.disconnectedAt > RECONNECT_GRACE_MS) {
        if (['playing', 'paused', 'countdown'].includes(room.simulation.state.phase)) {
          room.simulation.forfeit(seat.id, 'Opponent did not reconnect within 30 seconds.');
          this.broadcast(room);
        } else if (room.simulation.state.phase === 'waiting') {
          this.remove(room, 'A player did not reconnect within 30 seconds. Create a new room.');
          break;
        }
      }
      if (room.closed) continue;
      if (room.simulation.state.phase === 'playing' || room.simulation.state.phase === 'countdown') {
        const previousPhase = room.simulation.state.phase;
        for (let i = 0; i < steps; i++) room.simulation.step(1 / 30);
        if (now - room.lastBroadcast >= 65 || room.simulation.state.phase !== previousPhase) this.broadcast(room);
      }
    }
  }

  dispose() {
    for (const room of this.rooms.values()) this.remove(room, 'Server is shutting down.');
    for (const connection of this.connections) this.closeConnection(connection, 1001, 'Server is shutting down.');
  }
}
