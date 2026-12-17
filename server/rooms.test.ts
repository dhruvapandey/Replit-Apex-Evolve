import { describe, expect, it } from 'vitest';
import { emptyOnlineInput, type ServerMessage } from '../src/online/protocol';
import { MAX_BUFFERED_BYTES, RECONNECT_GRACE_MS, ROOM_TTL_MS, RoomHub, randomRoomCode, validateInput } from './rooms';
import { allowedOrigin } from './security';

function harness() {
  let now = 10_000;
  const hub = new RoomHub({ now: () => now });
  const room = hub.create('city-island', 'ABC123');
  const peer = (expectedCode?: string, buffered: number | (() => number) = 0) => {
    const messages: ServerMessage[] = [];
    const closes: { code: number; reason: string }[] = [];
    const connection = hub.connect({
      send: (data) => messages.push(JSON.parse(data)),
      close: (code, reason) => closes.push({ code, reason }),
      bufferedAmount: () => typeof buffered === 'number' ? buffered : buffered(),
    }, expectedCode);
    return { ...connection, messages, closes, send: (message: unknown) => connection.receive(JSON.stringify(message)) };
  };
  const advance = (milliseconds: number, incremental = false) => {
    if (incremental) {
      for (let elapsed = 0; elapsed < milliseconds; elapsed += 1000 / 30) { now += 1000 / 30; hub.tick(); }
    } else { now += milliseconds; hub.tick(); }
  };
  const players = () => {
    const p1 = peer();
    const p2 = peer();
    p1.send({ type: 'join', code: room.code, name: 'One' });
    p2.send({ type: 'join', code: room.code, name: 'Two' });
    return { p1, p2 };
  };
  const elapseWithoutTick = (milliseconds: number) => { now += milliseconds; };
  return { hub, room, peer, advance, elapseWithoutTick, players };
}

const welcome = (messages: ServerMessage[]) => {
  const message = messages.find((item) => item.type === 'welcome');
  if (message?.type !== 'welcome') throw new Error('Welcome not received');
  return message;
};

describe('Delhi Infantry rooms', () => {
  it('binds both players to the host ruleset, including after reconnect', () => {
    const { hub, peer, advance } = harness();
    const room = hub.create('delhi', 'INF123', undefined, true);
    const join = { type: 'join', code: room.code, name: 'Player', supportsInfantry: true };
    const old = peer();
    old.send({ ...join, supportsInfantry: undefined });
    expect(old.messages[0]).toMatchObject({ type: 'error', code: 'version' });
    const host = peer(), guest = peer();
    host.send(join);
    guest.send({ ...join, infantry: false });
    expect(welcome(host.messages).snapshot.infantry).toBe(true);
    expect(welcome(guest.messages).snapshot.players.map(p => p.weapon)).toEqual(['rifle', 'rifle']);
    for (const p of [host, guest]) p.send({ type: 'ready', ready: true });
    advance(3200, true);
    host.send({ type: 'input', input: { ...emptyOnlineInput(1), fire: true } });
    expect(host.messages.at(-1)).toMatchObject({ type: 'error', code: 'invalid-input' });
    guest.send({ type: 'input', input: { ...emptyOnlineInput(2), weapon: 'rifle', fire: true, rifle: 200, ads: true } });
    advance(50, true);
    expect(room.simulation.state.players[1].infantry).toMatchObject({ rifle: 29, rifleReserve: 270, ads: true });
    guest.send({ type: 'input', input: { ...emptyOnlineInput(3), weapon: 'rifle', reload: true, rifleReserve: 999 } });
    advance(2300, true);
    guest.send({ type: 'input', input: { ...emptyOnlineInput(4), weapon: 'knife', fire: true, ads: true } });
    advance(60, true);
    expect(room.simulation.state.events.at(-1)).toMatchObject({ owner: 'p2', weapon: 'knife', kind: 'shot' });
    guest.disconnect();
    const returning = peer();
    returning.send({ ...join, token: welcome(guest.messages).token });
    expect(welcome(returning.messages).snapshot.players[1]).toMatchObject({
      weapon: 'knife', infantry: { rifle: 30, rifleReserve: 269, pistol: 15, pistolReserve: 75, ads: false },
    });
    expect(() => hub.create('city-island', 'OTHER1', undefined, true)).toThrow(/Delhi/);
    expect(validateInput({ ...emptyOnlineInput(), crouch: 5 })).toBeNull();
  });
});

describe('five-minute online invites', () => {
  const deadline = 5 * 60_000;

  it('expires even if the creator never connects to the newly created room', () => {
    const { hub, room, advance } = harness();
    advance(deadline);
    expect(hub.rooms.has(room.code)).toBe(false);
  });

  it('restores an empty room using its original creation time rather than restarting the clock', () => {
    const hub = new RoomHub({ now: () => deadline + 100 });
    const restored = hub.create('delhi', 'REST01', 100);
    const fresh = hub.create('delhi', 'FRESH1');
    hub.tick();
    expect(restored.closed).toBe(true);
    expect(fresh.closed).toBe(false);
  });

  it('admits a guest one millisecond before expiry and keeps both seats while they ready up', () => {
    const { hub, room, peer, advance } = harness();
    const host = peer(room.code);
    host.send({ type: 'join', code: room.code, name: 'Host' });
    advance(deadline - 1);
    const guest = peer(room.code);
    guest.send({ type: 'join', code: room.code, name: 'Guest' });
    expect(welcome(guest.messages).playerId).toBe('p2');
    advance(1);
    expect(hub.rooms.get(room.code)).toBe(room);
    expect(room.simulation.state.phase).toBe('waiting');
    host.send({ type: 'ready', ready: true });
    guest.send({ type: 'ready', ready: true });
    advance(3100, true);
    expect(room.simulation.state.phase).toBe('playing');
  });

  it('rejects a join at exactly five minutes even on an already open socket before the next tick', () => {
    const { room, peer, advance, elapseWithoutTick } = harness();
    peer(room.code).send({ type: 'join', code: room.code, name: 'Host' });
    advance(deadline - 1);
    const guest = peer(room.code);
    elapseWithoutTick(1);
    guest.send({ type: 'join', code: room.code, name: 'Late' });
    expect(guest.messages.find(m => m.type === 'error')?.message).toMatch(/expired/i);
    expect(guest.closes).toHaveLength(1);
    expect(room.seats.has('p2')).toBe(false);
  });

  it('expires from creation despite late host arrival, reconnects and ready changes; a stale code cannot reopen it', () => {
    const { hub, room, peer, advance } = harness();
    advance(deadline - 1000);
    const host = peer(room.code);
    host.send({ type: 'join', code: room.code, name: 'Host' });
    host.disconnect();
    advance(999);
    const returning = peer(room.code);
    returning.send({ type: 'join', code: room.code, token: welcome(host.messages).token });
    expect(welcome(returning.messages)).toMatchObject({ playerId: 'p1', inviteRemainingMs: 1 });
    returning.send({ type: 'ready', ready: true });
    returning.send({ type: 'ready', ready: false });
    advance(1);
    expect(hub.rooms.has(room.code)).toBe(false);
    expect(returning.messages.find(m => m.type === 'error')?.message).toMatch(/expired/i);
    expect(returning.messages.at(-1)).toMatchObject({ type: 'error', code: 'invite-expired' });
    expect(returning.closes).toHaveLength(1);
    const late = peer();
    late.send({ type: 'join', code: room.code, name: 'Late' });
    expect(late.messages).toContainEqual(expect.objectContaining({ type: 'error' }));
    expect(hub.rooms.size).toBe(0);
  });

  it('finishes the countdown when the invite deadline passes mid-countdown', () => {
    const { players, room, advance } = harness();
    const { p1, p2 } = players();
    advance(deadline - 1000);
    p1.send({ type: 'ready', ready: true });
    p2.send({ type: 'ready', ready: true });
    expect(room.simulation.state.phase).toBe('countdown');
    advance(3100, true);
    expect(room.simulation.state.phase).toBe('playing');
  });

  it('keeps a live match and its reserved reconnect seats past the invite deadline', () => {
    const { room, players, peer, advance } = harness();
    const { p1, p2 } = players();
    p1.send({ type: 'ready', ready: true });
    p2.send({ type: 'ready', ready: true });
    advance(3100, true);
    expect(room.simulation.state.phase).toBe('playing');
    advance(deadline);
    expect(p1.closes).toHaveLength(0);
    expect(p2.closes).toHaveLength(0);
    p2.disconnect();
    const returning = peer(room.code);
    returning.send({ type: 'join', code: room.code, token: welcome(p2.messages).token });
    expect(welcome(returning.messages).playerId).toBe('p2');
  });
});

describe('authoritative room lifecycle', () => {
  it('generates six cryptographically random uppercase/digit room codes', () => {
    const codes = Array.from({ length: 1000 }, randomRoomCode);
    expect(codes.every((code) => /^[A-Z0-9]{6}$/.test(code))).toBe(true);
    expect(new Set(codes).size).toBe(1000);
  });

  it('admits exactly two, reserves disconnected places and never leaks tokens in snapshots', () => {
    const { peer, room, players } = harness();
    const { p1, p2 } = players();
    const one = welcome(p1.messages);
    const two = welcome(p2.messages);
    expect(one.playerId).toBe('p1');
    expect(two.playerId).toBe('p2');
    expect(one.token).toMatch(/^[a-f0-9]{64}$/);
    expect(two.token).not.toBe(one.token);
    expect(JSON.stringify(room.simulation.snapshot())).not.toContain(one.token);
    expect(JSON.stringify(room.simulation.snapshot())).not.toContain('token');
    p2.disconnect();
    const third = peer();
    third.send({ type: 'join', code: room.code, name: 'Intruder' });
    expect(third.messages).toContainEqual(expect.objectContaining({ type: 'error', code: 'room-full' }));
    expect(room.simulation.state.players).toHaveLength(2);
    expect(third.closes).toHaveLength(1);
  });

  it('never creates a phantom room for a mistyped or malformed join code', () => {
    const { hub, peer } = harness();
    const unknown = peer();
    unknown.send({ type: 'join', code: 'ZZZZZZ', name: 'No' });
    expect(unknown.messages).toContainEqual(expect.objectContaining({ code: 'room-not-found' }));
    const malformed = peer();
    malformed.send({ type: 'join', code: 'abc123!', name: 'No' });
    expect(malformed.messages).toContainEqual(expect.objectContaining({ code: 'invalid-room' }));
    expect([...hub.rooms.keys()]).toEqual(['ABC123']);
  });

  it('requires both ready, pauses immediately on disconnect, and resumes only after two ready actions', () => {
    const { players, peer, room, advance } = harness();
    const { p1, p2 } = players();
    p1.send({ type: 'ready', ready: true });
    expect(room.simulation.state.phase).toBe('waiting');
    p2.send({ type: 'ready', ready: true });
    expect(room.simulation.state.phase).toBe('countdown');
    advance(3100, true);
    expect(room.simulation.state.phase).toBe('playing');
    const token = welcome(p2.messages).token;
    p2.disconnect();
    expect(room.simulation.state.phase).toBe('paused');
    expect(room.simulation.state.players.every((p) => !p.ready)).toBe(true);
    const returning = peer('ABC123');
    returning.send({ type: 'join', code: 'ABC123', name: 'Spoofed name', token });
    expect(welcome(returning.messages).playerId).toBe('p2');
    expect(room.simulation.state.players[1].name).toBe('Two');
    expect(room.simulation.state.phase).toBe('paused');
    p1.send({ type: 'ready', ready: true });
    returning.send({ type: 'ready', ready: true });
    expect(room.simulation.state.phase).toBe('countdown');
    advance(3100, true);
    expect(room.simulation.state.phase).toBe('playing');
  });

  it('forfeits an abandoned live match after 30s and rejects the expired reconnect token', () => {
    const { players, peer, room, advance } = harness();
    const { p1, p2 } = players();
    p1.send({ type: 'ready', ready: true }); p2.send({ type: 'ready', ready: true });
    advance(3100, true);
    const token = welcome(p2.messages).token;
    p2.disconnect();
    advance(RECONNECT_GRACE_MS + 1);
    expect(room.simulation.state.phase).toBe('finished');
    expect(room.simulation.state.winner).toBe('p1');
    const expired = peer();
    expired.send({ type: 'join', code: room.code, name: 'No', token });
    expect(expired.messages).toContainEqual(expect.objectContaining({ code: 'reconnect-expired' }));
  });

  it('always broadcasts the final combat state even between regular snapshot deadlines', () => {
    const { hub, players, room, advance } = harness();
    const { p1, p2 } = players();
    p1.send({ type: 'ready', ready: true }); p2.send({ type: 'ready', ready: true });
    advance(3100, true);
    hub.broadcast(room);
    room.simulation.state.players[1].lives = 0;
    advance(34);
    expect(room.simulation.state.phase).toBe('finished');
    expect(p1.messages.at(-1)).toMatchObject({ type: 'state', snapshot: { phase: 'finished', winner: 'p1' } });
  });

  it('clears active held controls on disconnect and does not give ownership of another player', () => {
    const { players, room, advance } = harness();
    const { p1, p2 } = players();
    p1.send({ type: 'ready', ready: true }); p2.send({ type: 'ready', ready: true });
    advance(3100, true);
    const before = { ...room.simulation.state.players[0] };
    p1.send({ type: 'input', playerId: 'p2', input: { ...emptyOnlineInput(1), moveX: 1, fire: true } });
    advance(100, true);
    expect(room.simulation.state.players[0].ack).toBe(1);
    expect(room.simulation.state.players[1].ack).toBe(-1);
    expect(room.simulation.state.players[0].x).not.toBe(before.x);
    p1.disconnect();
    const position = { ...room.simulation.state.players[0] };
    advance(2000, true);
    expect(room.simulation.state.players[0].x).toBe(position.x);
    expect(room.simulation.state.players[0].z).toBe(position.z);
  });

  it('closes a room on explicit owner leave and expires an idle paired room after 20m', () => {
    const one = harness();
    const { p1, p2 } = one.players();
    p1.send({ type: 'leave' });
    expect(one.hub.rooms.size).toBe(0);
    expect(p2.messages).toContainEqual(expect.objectContaining({ code: 'room-closed' }));
    const two = harness();
    two.players();
    expect(ROOM_TTL_MS).toBe(20 * 60_000);
    two.advance(ROOM_TTL_MS - 1);
    expect(two.hub.rooms.size).toBe(1);
    two.advance(2);
    expect(two.hub.rooms.size).toBe(0);
  });

  it('rejects malformed JSON, oversized messages, incompatible protocol and rapid input floods', () => {
    const malformed = harness().peer();
    malformed.receive('{');
    expect(malformed.messages).toContainEqual(expect.objectContaining({ code: 'invalid-json' }));
    const large = harness().peer();
    large.receive('x'.repeat(4097));
    expect(large.messages).toContainEqual(expect.objectContaining({ code: 'message-too-large' }));
    const mismatch = harness().peer();
    mismatch.send({ type: 'join', v: 2, name: 'No' });
    expect(mismatch.messages).toContainEqual(expect.objectContaining({ code: 'protocol-version' }));
    const { players } = harness();
    const { p1 } = players();
    for (let seq = 0; seq < 61; seq++) p1.send({ type: 'input', input: emptyOnlineInput(seq) });
    expect(p1.messages).toContainEqual(expect.objectContaining({ code: 'rate-limit' }));
    expect(p1.closes).toHaveLength(1);
  });

  it('drops a backpressured transport without filling memory', () => {
    const { peer } = harness();
    const slow = peer(undefined, MAX_BUFFERED_BYTES + 1);
    slow.send({ type: 'join', code: 'ABC123', name: 'Slow' });
    expect(slow.messages).toHaveLength(0);
    expect(slow.closes).toContainEqual(expect.objectContaining({ code: 1013 }));
  });

  it('leaves the opponent with the paused snapshot when a send disconnects a slow peer', () => {
    const { hub, peer, room, advance } = harness();
    let buffered = 0;
    const p1 = peer(undefined, () => buffered);
    const p2 = peer();
    p1.send({ type: 'join', code: room.code, name: 'Slow' });
    p2.send({ type: 'join', code: room.code, name: 'Fast' });
    p1.send({ type: 'ready', ready: true }); p2.send({ type: 'ready', ready: true });
    advance(3100, true);
    buffered = MAX_BUFFERED_BYTES + 1;
    hub.broadcast(room);
    expect(room.simulation.state.phase).toBe('paused');
    expect(p2.messages.at(-1)).toMatchObject({
      type: 'state', snapshot: { phase: 'paused', players: [expect.objectContaining({ id: 'p1', connected: false }), expect.anything()] },
    });
  });

  it('bounds pending room connections and clears them after the join deadline', () => {
    const { peer, advance } = harness();
    const pending = Array.from({ length: 8 }, () => peer('ABC123'));
    const excess = peer('ABC123');
    expect(excess.closes).toContainEqual(expect.objectContaining({ code: 1013 }));
    advance(10_001);
    expect(pending.every((connection) => connection.closes.some((close) => close.reason === 'Join timeout'))).toBe(true);
    expect(peer('ABC123').closes).toHaveLength(0);
  });

  it('validates control schema and strips state injection fields', () => {
    expect(validateInput({ ...emptyOnlineInput(), x: 1e6, damage: 999, playerId: 'p2' })).toEqual(emptyOnlineInput());
    expect(validateInput({ ...emptyOnlineInput(), sprint: true })?.sprint).toBe(true);
    expect(validateInput({ ...emptyOnlineInput(), sprint: 2 })).toBeNull();
    for (const invalid of [
      { moveX: 2 }, { moveZ: Number.NaN }, { seq: -1 }, { seq: 2 ** 32 }, { yaw: Number.POSITIVE_INFINITY },
      { fire: 'yes' }, { weapon: 'admin' }, { aimDistance: 999 }, { pitch: 999 },
    ]) expect(validateInput({ ...emptyOnlineInput(), ...invalid })).toBeNull();
    expect(allowedOrigin('https://apex-evolve.pages.dev')).toBe(true);
    expect(allowedOrigin('https://apex-evolve.pages.dev.attacker.test')).toBe(false);
    expect(allowedOrigin('null')).toBe(false);
  });
});
