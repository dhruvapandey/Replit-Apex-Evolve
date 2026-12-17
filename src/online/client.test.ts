import { afterEach, describe, expect, it, vi } from 'vitest';
import { OnlineClient, hasReservedSeat, initialInfantry, multiplayerServerUrl, onlineInviteUrl, readInviteDeadline, roomCodeFromUrl } from './client';
import { cleanPlayerName, emptyOnlineInput, normalizeRoomCode } from './protocol';
import { OnlineSimulation } from './simulation';

describe('online invitation routing', () => {
  it('defaults to infantry except for explicit tank links and unflagged room invites', () => {
    expect(initialInfantry('')).toBe(true);
    expect(initialInfantry('?campaign=launch')).toBe(true);
    expect(initialInfantry('?infantry=0')).toBe(false);
    expect(initialInfantry('?room=ABC123')).toBe(false);
    expect(initialInfantry('?room=ABC123&infantry=1')).toBe(true);
  });

  it('requires a configured public backend and keeps credentials out of public origins', () => {
    expect(multiplayerServerUrl('', 'apex-evolve.pages.dev')).toBeNull();
    expect(multiplayerServerUrl('', 'localhost')).toBe('http://127.0.0.1:8787');
    expect(multiplayerServerUrl('wss://duels.example.com/ws?token=hidden', 'example.com')).toBe('https://duels.example.com');
    expect(multiplayerServerUrl('https://user:secret@example.com', 'example.com')).toBeNull();
    expect(multiplayerServerUrl('javascript:alert(1)', 'example.com')).toBeNull();
  });

  it('shares only a room code, retaining the game base URL and distribution parameters', () => {
    const invite = onlineInviteUrl('ab12cd', 'https://apex-evolve.pages.dev/?campaign=launch#old');
    expect(invite).toBe('https://apex-evolve.pages.dev/?campaign=launch&room=AB12CD');
    expect(roomCodeFromUrl(new URL(invite).search)).toBe('AB12CD');
    expect(normalizeRoomCode(' ab-12cd ')).toBe('AB12CD');
  });

  it('bounds names and removes control characters and markup delimiters', () => {
    expect(cleanPlayerName('\n  <Commander>\t')).toBe('Commander');
    expect(cleanPlayerName(undefined)).toBe('Commander');
    expect(cleanPlayerName('x'.repeat(80))).toHaveLength(20);
  });

  it('links directly to Infantry and clears stale loadout hints for tank invites', () => {
    const link = onlineInviteUrl('abc123', 'https://example.com/', true);
    expect(link).toBe('https://example.com/?room=ABC123&infantry=1');
    expect(onlineInviteUrl('def123', link)).toBe('https://example.com/?room=DEF123');
  });
});

describe('invite countdown preview', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('uses the remaining time even on a different clock, accounting for round-trip latency', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    const get = vi.fn(async () => {
      vi.advanceTimersByTime(200);
      return Response.json({ inviteRemainingMs: 30_000 });
    });
    vi.stubGlobal('fetch', get);
    const signal = new AbortController().signal;
    expect(await readInviteDeadline('https://example.org', 'ABC123', signal)).toBe(40_100);
    expect(get).toHaveBeenCalledExactlyOnceWith('https://example.org/rooms/ABC123/invite', { signal, cache: 'no-store' });
  });

  it('does not invent a five-minute countdown when no time is available', async () => {
    vi.useFakeTimers();
    const get = vi.fn()
      .mockResolvedValueOnce(Response.json({ inviteRemainingMs: 0 }))
      .mockResolvedValueOnce(Response.json({ inviteRemainingMs: 300_001 }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }));
    vi.stubGlobal('fetch', get);
    const read = () => readInviteDeadline('https://example.org', 'ABC123', new AbortController().signal);
    expect(await read()).toBe(Date.now());
    expect(await read()).toBeUndefined();
    expect(await read()).toBeUndefined();
  });
});

class TestSocket {
  static OPEN = 1;
  static instances: TestSocket[] = [];
  readyState = 1;
  bufferedAmount = 0;
  sent: string[] = [];
  private listeners = new Map<string, Array<(event: { data?: string; code?: number }) => void>>();
  constructor(readonly url: string) { TestSocket.instances.push(this); }
  addEventListener(type: string, callback: (event: { data?: string; code?: number }) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), callback]);
  }
  emit(type: string, data?: unknown) {
    this.listeners.get(type)?.forEach(listener => listener({ data: data === undefined ? undefined : JSON.stringify(data) }));
  }
  send(message: string) { this.sent.push(message); }
  close() { this.readyState = 3; this.emit('close'); }
  replaced() { this.readyState = 3; this.listeners.get('close')?.forEach(listener => listener({ code: 4001 })); }
}

function connectedClient(inviteRemainingMs?: number) {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', TestSocket);
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  const stored = new Map<string, string>();
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value), removeItem: (key: string) => stored.delete(key) });
  const client = new OnlineClient('http://localhost:8787', () => undefined);
  client.join('ABC123', 'Commander');
  const socket = TestSocket.instances.at(-1)!;
  socket.emit('open');
  const simulation = new OnlineSimulation('ABC123');
  simulation.join('p1', 'Commander');
  if (inviteRemainingMs === undefined) {
    simulation.join('p2', 'Rival');
    simulation.state.phase = 'playing';
  }
  socket.emit('message', { type: 'welcome', playerId: 'p1', token: 'a'.repeat(64), snapshot: simulation.snapshot(), inviteRemainingMs });
  return { client, socket, simulation, stored };
}

describe('online network input delivery', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); TestSocket.instances = []; });

  it('uses the remaining invite time, then drops the timer as soon as a guest joins', () => {
    const { client, socket, simulation } = connectedClient(12_345);
    const deadline = Date.now() + 12_345;
    vi.advanceTimersByTime(5000);
    socket.emit('message', { type: 'state', snapshot: simulation.snapshot() });
    expect(client.state.inviteExpiresAt).toBe(deadline);
    simulation.join('p2', 'Rival');
    socket.emit('message', { type: 'state', snapshot: simulation.snapshot() });
    expect(client.state.inviteExpiresAt).toBeUndefined();
    vi.advanceTimersByTime(8000);
    expect(client.state.status).toBe('connected');
    client.leave();
  });

  it('clears the expired invitation and reconnect token without retrying the room', () => {
    const { client, socket, stored } = connectedClient(1000);
    expect(stored.size).toBe(1);
    expect(hasReservedSeat('http://localhost:8787', 'ABC123')).toBe(true);
    vi.advanceTimersByTime(1000);
    socket.emit('message', { type: 'error', code: 'invite-expired', message: 'Invite expired.' });
    vi.advanceTimersByTime(30_000);
    expect(stored.size).toBe(0);
    expect(hasReservedSeat('http://localhost:8787', 'ABC123')).toBe(false);
    expect(client.state).toMatchObject({
      status: 'error', snapshot: null, playerId: null, code: '', inviteExpiresAt: undefined, error: 'Invite expired.',
    });
    expect(TestSocket.instances).toHaveLength(1);
    client.join('NEW123', 'Commander');
    const fresh = TestSocket.instances.at(-1)!;
    fresh.emit('open');
    expect(JSON.parse(fresh.sent[0])).toEqual({ type: 'join', code: 'NEW123', name: 'Commander', supportsInfantry: true });
    client.leave();
  });

  it('keeps a short jump and reload tap until the network tick, without repeating', () => {
    const { client, socket } = connectedClient();
    const base = { ...emptyOnlineInput(), weapon: 'rifle' as const };
    client.setInput({ ...base, seq: 1, jump: true, reload: true });
    client.setInput({ ...base, seq: 2 });
    vi.advanceTimersByTime(40);
    expect(JSON.parse(socket.sent.at(-1)!).input).toMatchObject({ seq: 2, jump: true, reload: true });
    client.setInput({ ...base, seq: 3 });
    vi.advanceTimersByTime(40);
    const input = JSON.parse(socket.sent.at(-1)!).input;
    expect(input.jump).toBeFalsy();
    expect(input.reload).toBeFalsy();
    client.leave();
  });

  it('immediately sends the clicked pose, then releases without another mouse event', () => {
    const { client, socket } = connectedClient();
    const click = { ...emptyOnlineInput(1), fire: true, yaw: 1.3, pitch: 0.33 };
    client.setInput(click);
    expect(JSON.parse(socket.sent.at(-1)!)).toEqual({ type: 'input', input: click });
    const release = { ...emptyOnlineInput(2), yaw: -1.2, pitch: -0.13 };
    client.setInput(release);
    const fired = socket.sent.map(raw => JSON.parse(raw)).filter(message => message.type === 'input');
    expect(fired).toHaveLength(1);
    vi.advanceTimersByTime(35);
    expect(JSON.parse(socket.sent.at(-1)!)).toEqual({ type: 'input', input: release });
    client.leave();
  });

  it('coalesces held fire and movement after the first click instead of sending every frame', () => {
    const { client, socket } = connectedClient();
    for (let seq = 1; seq <= 100; seq++) {
      client.setInput({ ...emptyOnlineInput(seq), fire: true, moveX: 1, yaw: seq / 100 });
    }
    vi.advanceTimersByTime(70);
    const inputs = socket.sent.map(raw => JSON.parse(raw)).filter(message => message.type === 'input');
    expect(inputs).toHaveLength(2);
    expect(inputs[0].input).toMatchObject({ seq: 1, fire: true, yaw: 0.01 });
    expect(inputs[1].input).toMatchObject({ seq: 100, fire: true, yaw: 1 });
    client.leave();
  });

  it('ignores a stale press without blocking subsequent input after an acknowledgement', () => {
    const { client, socket } = connectedClient();
    client.setInput(emptyOnlineInput(5));
    vi.advanceTimersByTime(35);
    client.setInput({ ...emptyOnlineInput(4), fire: true });
    client.setInput({ ...emptyOnlineInput(6), yaw: 1 });
    vi.advanceTimersByTime(35);
    expect(JSON.parse(socket.sent.at(-1)!).input).toMatchObject({ seq: 6, yaw: 1, fire: false });
    client.leave();
  });

  it('keeps grenade edges until sent and throttles stationary aim to the input rate', () => {
    const { client, socket } = connectedClient();
    client.setInput({ ...emptyOnlineInput(1), smoke: true, flash: true });
    for (let seq = 2; seq <= 10; seq++) client.setInput({ ...emptyOnlineInput(seq), yaw: seq / 10 });
    expect(socket.sent.map(raw => JSON.parse(raw)).filter(message => message.type === 'input')).toHaveLength(0);
    vi.advanceTimersByTime(35);
    const inputs = socket.sent.map(raw => JSON.parse(raw)).filter(message => message.type === 'input');
    expect(inputs).toHaveLength(1);
    expect(inputs[0].input).toMatchObject({ seq: 10, smoke: true, flash: true });
    client.setInput(emptyOnlineInput(11));
    vi.advanceTimersByTime(35);
    expect(JSON.parse(socket.sent.at(-1)!).input).toMatchObject({ seq: 11, smoke: false, flash: false });
    client.leave();
  });

  it('stops sending when disconnected and uses the private token to reconnect', () => {
    const { client, socket } = connectedClient();
    socket.close();
    expect(client.state.status).toBe('reconnecting');
    client.setInput({ ...emptyOnlineInput(20), fire: true, moveX: 1 });
    vi.advanceTimersByTime(701);
    const reconnected = TestSocket.instances.at(-1)!;
    reconnected.emit('open');
    expect(JSON.parse(reconnected.sent[0])).toMatchObject({ type: 'join', code: 'ABC123', token: 'a'.repeat(64) });
    expect(reconnected.sent.some(raw => JSON.parse(raw).type === 'input')).toBe(false);
    client.leave();
  });

  it('retains quick actions until the socket can queue them under backpressure', () => {
    const { client, socket } = connectedClient();
    socket.bufferedAmount = 65536;
    const click = { ...emptyOnlineInput(1), fire: true, smoke: true,
      weapon: 'mortar' as const, yaw: 2.1, pitch: 0.45, aimDistance: 77 };
    client.setInput(click);
    const release = { ...emptyOnlineInput(2), yaw: -1 };
    client.setInput(release);
    vi.advanceTimersByTime(35);
    expect(socket.sent.some(raw => JSON.parse(raw).type === 'input')).toBe(false);
    socket.bufferedAmount = 0;
    vi.advanceTimersByTime(35);
    expect(JSON.parse(socket.sent.at(-1)!).input).toEqual(click);
    vi.advanceTimersByTime(35);
    expect(JSON.parse(socket.sent.at(-1)!).input).toEqual(release);
    client.leave();
  });

  it('does not start a reconnect takeover loop when the seat is opened in another tab', () => {
    const { client, socket } = connectedClient();
    socket.replaced();
    expect(client.state.status).toBe('error');
    expect(client.state.error).toContain('another tab');
    const count = TestSocket.instances.length;
    vi.advanceTimersByTime(30000);
    expect(TestSocket.instances).toHaveLength(count);
    client.leave();
  });
});
