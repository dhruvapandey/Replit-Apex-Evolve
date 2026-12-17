import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { emptyOnlineInput, type ServerMessage } from '../src/online/protocol';
import { startServer } from './node';

const servers: Awaited<ReturnType<typeof startServer>>[] = [];
const clients: WebSocket[] = [];
afterEach(async () => {
  for (const client of clients.splice(0)) client.terminate();
  for (const server of servers.splice(0)) await server.close();
});

async function connect(port: number, code?: string) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws${code ? `?code=${code}` : ''}`);
  clients.push(socket);
  const messages: ServerMessage[] = [];
  socket.on('message', (data) => messages.push(JSON.parse(data.toString())));
  await new Promise<void>((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  const send = (message: unknown) => socket.send(JSON.stringify(message));
  const waitFor = async <T extends ServerMessage['type']>(type: T, predicate: (message: Extract<ServerMessage, { type: T }>) => boolean = () => true) => {
    const end = Date.now() + 2500;
    while (Date.now() < end) {
      const message = messages.find((candidate) => candidate.type === type && predicate(candidate as Extract<ServerMessage, { type: T }>));
      if (message) return message as Extract<ServerMessage, { type: T }>;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`Timed out waiting for ${type}: ${JSON.stringify(messages.slice(-2))}`);
  };
  return { socket, messages, send, waitFor };
}

describe('guest invite countdown', () => {
  it('reads the original deadline without reserving a seat or refreshing the invite', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const origin = 'https://apex-evolve.pages.dev';
      const server = await startServer({ port: 0, tick: false, allowedOrigins: origin });
      servers.push(server);
      const createdAt = Date.now() - 120_000;
      const room = server.hub.create('delhi', 'ABC123', createdAt);
      const url = `http://127.0.0.1:${server.port}/rooms/ABC123/invite`;
      const read = async (inviteRemainingMs: number) => {
        const response = await fetch(url, { headers: { Origin: origin } });
        expect(response.status).toBe(200);
        expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(await response.json()).toEqual({ inviteRemainingMs });
        expect(room.seats.size).toBe(0);
        expect(room.lastActivity).toBe(createdAt);
      };
      await read(180_000);
      vi.setSystemTime(createdAt + 299_999);
      await read(1);
      vi.setSystemTime(createdAt + 300_000);
      await read(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not create rooms, accepts only valid codes and enforces allowed origins', async () => {
    const server = await startServer({ port: 0, tick: false });
    servers.push(server);
    const url = `http://127.0.0.1:${server.port}/rooms`;
    const missing = await fetch(`${url}/ABC123/invite`);
    expect(missing.status).toBe(200);
    expect(await missing.json()).toEqual({ inviteRemainingMs: 0 });
    expect((await fetch(`${url}/abc123/invite`)).status).toBe(400);
    expect((await fetch(`${url}/ABC123/invite`, { headers: { Origin: 'https://attacker.test' } })).status).toBe(403);
    expect(server.hub.rooms.size).toBe(0);
  });
});

describe('real WebSocket server integration', () => {
  it('opens a Delhi invitation for two clients with identical initial map data', async () => {
    const server = await startServer({ port: 0, tick: false });
    servers.push(server);
    const response = await fetch(`http://127.0.0.1:${server.port}/rooms`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ arenaId: 'delhi' }),
    });
    expect(response.status).toBe(201);
    const { code } = await response.json() as { code: string };
    const host = await connect(server.port, code);
    const guest = await connect(server.port, code);
    host.send({ type: 'join', code, name: 'Host' });
    expect((await host.waitFor('welcome')).snapshot.arenaId).toBe('delhi');
    const invite = `http://127.0.0.1:${server.port}/rooms/${code}/invite`;
    const open = await (await fetch(invite)).json() as { inviteRemainingMs: number };
    expect(open.inviteRemainingMs).toBeGreaterThan(0);
    expect(open.inviteRemainingMs).toBeLessThanOrEqual(300_000);
    guest.send({ type: 'join', code, name: 'Guest' });
    const { snapshot } = await guest.waitFor('welcome');
    expect(snapshot.arenaId).toBe('delhi');
    expect(snapshot.buildings).toEqual([]);
    expect(snapshot.players.map(({ x, z }) => [x, z])).toEqual([[-80, 136], [80, -136]]);
    const update = await host.waitFor('state', (m) => m.snapshot.players.length === 2);
    expect(update.snapshot.players).toEqual(snapshot.players);
    const paired = await fetch(invite);
    expect(paired.status).toBe(200);
    expect(await paired.json()).toEqual({ inviteRemainingMs: 0 });
  });

  it('creates over HTTP, joins two actual clients, rejects a third and resumes the reserved identity', async () => {
    const server = await startServer({ port: 0, tick: false });
    servers.push(server);
    const root = `http://127.0.0.1:${server.port}`;
    expect(await (await fetch(`${root}/health`)).json()).toMatchObject({ ok: true, protocol: 1 });
    const creation = await fetch(`${root}/rooms`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ arenaId: 'city-island' }),
    });
    expect(creation.status).toBe(201);
    const { code } = await creation.json() as { code: string };
    const p1 = await connect(server.port, code);
    p1.send({ type: 'join', v: 1, code, name: '<Owner>' });
    const welcome1 = await p1.waitFor('welcome');
    expect(welcome1.snapshot.players[0].name).toBe('Owner');
    const p2 = await connect(server.port, code);
    p2.send({ type: 'join', v: 1, code, name: 'Guest' });
    const welcome2 = await p2.waitFor('welcome');
    const third = await connect(server.port, code);
    third.send({ type: 'join', code, name: 'Third' });
    expect((await third.waitFor('error')).code).toBe('room-full');
    p1.send({ type: 'ready', ready: true });
    p2.send({ type: 'ready', ready: true });
    await p1.waitFor('state', (message) => message.snapshot.phase === 'countdown');
    const room = server.hub.rooms.get(code)!;
    room.simulation.step(3.1);
    expect(room.simulation.state.phase).toBe('playing');
    p2.send({ type: 'input', input: { ...emptyOnlineInput(1), moveX: 1, fire: true } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    room.simulation.step(0.1);
    expect(room.simulation.state.players[1].ack).toBe(1);
    p2.socket.close();
    await p1.waitFor('state', (message) => message.snapshot.phase === 'paused');
    expect(room.simulation.state.players[1].connected).toBe(false);
    const stopped = { ...room.simulation.state.players[1] };
    room.simulation.step(0.5);
    expect(room.simulation.state.players[1].x).toBe(stopped.x);
    const returning = await connect(server.port, code);
    returning.send({ type: 'join', code, name: 'Replacement', token: welcome2.token });
    const restored = await returning.waitFor('welcome');
    expect(restored.playerId).toBe('p2');
    expect(restored.token).toBe(welcome2.token);
    expect(restored.snapshot.phase).toBe('paused');
    expect(restored.snapshot.players[1].name).toBe('Guest');
    expect(JSON.stringify(restored.snapshot)).not.toContain(welcome1.token);
    expect(JSON.stringify(restored.snapshot)).not.toContain(welcome2.token);
    p1.send({ type: 'ready', ready: true });
    returning.send({ type: 'ready', ready: true });
    await returning.waitFor('state', (message) => message.snapshot.phase === 'countdown');
    p1.send({ type: 'leave' });
    expect((await returning.waitFor('error')).code).toBe('room-closed');
    expect(server.hub.rooms.size).toBe(0);
  });

  it('rejects bad codes, malformed JSON, invalid HTTP bodies and disallowed origins', async () => {
    const server = await startServer({ port: 0 });
    servers.push(server);
    const unknown = await connect(server.port, 'ZZZZZZ');
    unknown.send({ type: 'join', code: 'ZZZZZZ', name: 'No phantom' });
    expect((await unknown.waitFor('error')).code).toBe('room-not-found');
    expect(server.hub.rooms.size).toBe(0);
    const malformed = await connect(server.port);
    malformed.socket.send('{broken');
    expect((await malformed.waitFor('error')).code).toBe('invalid-json');
    const root = `http://127.0.0.1:${server.port}`;
    expect((await fetch(`${root}/rooms`, { method: 'POST', body: '{' })).status).toBe(400);
    expect((await fetch(`${root}/rooms`, { method: 'POST', body: JSON.stringify({ arenaId: 'unknown' }) })).status).toBe(400);
    expect((await fetch(`${root}/rooms`, { method: 'POST', headers: { Origin: 'https://attacker.test' }, body: '{}' })).status).toBe(403);
    const allowed = await fetch(`${root}/rooms`, { method: 'OPTIONS', headers: { Origin: 'https://apex-evolve.pages.dev' } });
    expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe('https://apex-evolve.pages.dev');
  });
});
