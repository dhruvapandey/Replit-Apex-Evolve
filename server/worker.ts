import { DurableObject } from 'cloudflare:workers';
import type { ArenaId } from '../src/game/arenas';
import { ONLINE_PROTOCOL_VERSION } from '../src/online/protocol';
import { INVITE_TTL_MS, MAX_MESSAGE_BYTES, RoomHub, randomRoomCode, validArena, validCode, validLoadout } from './rooms';
import { allowedOrigin, AttemptLimiter, corsHeaders } from './security';

interface Env {
  ROOMS: DurableObjectNamespace<OnlineRoom>;
  ALLOWED_ORIGINS?: string;
}
type RoomRecord = { code: string; arenaId: ArenaId; infantry?: boolean; createdAt: number; joined: boolean };
const creationLimiter = new AttemptLimiter(12, 60_000);
const inviteLimiter = new AttemptLimiter(30, 60_000);
const connectionLimiter = new AttemptLimiter(30, 60_000);

async function smallJson(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return {};
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      bytes += result.value.byteLength;
      if (bytes > MAX_MESSAGE_BYTES) { await reader.cancel(); throw new Error('Request too large'); }
      text += decoder.decode(result.value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text || '{}');
  } finally { reader.releaseLock(); }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const headers = { ...corsHeaders(origin, env.ALLOWED_ORIGINS), 'Content-Type': 'application/json' };
    const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
    if (!allowedOrigin(origin, env.ALLOWED_ORIGINS)) return respond(403, { error: 'origin-not-allowed' });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (url.pathname === '/health' && request.method === 'GET') return respond(200, { ok: true, protocol: ONLINE_PROTOCOL_VERSION });
    // CF-Connecting-IP is set by Cloudflare, not forwarded from a user-controlled header.
    const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
    const invite = /^\/rooms\/([^/]*)\/invite$/.exec(url.pathname);
    if (request.method === 'GET' && invite) {
      const code = invite[1];
      if (!validCode(code)) return respond(400, { error: 'invalid-room' });
      if (!inviteLimiter.allow(ip)) return respond(429, { error: 'rate-limit' });
      const room = env.ROOMS.getByName(code);
      return respond(200, { inviteRemainingMs: await room.inviteRemainingMs() });
    }
    if (url.pathname === '/rooms' && request.method === 'POST') {
      if (!creationLimiter.allow(ip)) return respond(429, { error: 'rate-limit' });
      let body: Record<string, unknown>;
      try {
        const parsed = await smallJson(request);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
        body = parsed as Record<string, unknown>;
      } catch { return respond(400, { error: 'invalid-json' }); }
      if (body.arenaId !== undefined && !validArena(body.arenaId)) return respond(400, { error: 'invalid-arena' });
      const arenaId = body.arenaId ?? 'city-island';
      if (!validLoadout(body.infantry, arenaId)) return respond(400, { error: 'invalid-loadout' });
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = randomRoomCode();
        const stub = env.ROOMS.getByName(code);
        if (!await stub.initialize(code, arenaId, body.infantry === true)) continue;
        return respond(201, { code, protocol: ONLINE_PROTOCOL_VERSION });
      }
      return respond(503, { error: 'create-failed' });
    }
    if (url.pathname === '/ws' && request.method === 'GET') {
      const code = url.searchParams.get('code');
      if (!validCode(code)) return respond(400, { error: 'invalid-room' });
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return respond(426, { error: 'websocket-required' });
      if (!connectionLimiter.allow(ip)) return respond(429, { error: 'rate-limit' });
      // Merely addressing a nonexistent DO does not initialize a game room.
      return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
    }
    return respond(404, { error: 'not-found' });
  },
};

/** One authoritative, transient simulation per room; SQLite stores only its lifecycle marker. */
export class OnlineRoom extends DurableObject<Env> {
  private readonly hub: RoomHub;
  private record?: RoomRecord;
  private restarted = false;
  private timer?: ReturnType<typeof setInterval>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.hub = new RoomHub({
      maxRooms: 1,
      onJoined: () => {
        if (this.record && !this.record.joined) {
          this.record.joined = true;
          this.ctx.waitUntil(this.ctx.storage.put('room', this.record));
        }
      },
      onRemoved: () => {
        this.record = undefined;
        if (this.timer !== undefined) clearInterval(this.timer);
        this.timer = undefined;
        this.ctx.waitUntil(Promise.all([this.ctx.storage.deleteAll(), this.ctx.storage.deleteAlarm()]));
      },
    });
    this.ctx.blockConcurrencyWhile(async () => {
      this.record = await this.ctx.storage.get<RoomRecord>('room');
      if (!this.record) return;
      if (Date.now() >= this.record.createdAt + INVITE_TTL_MS) {
        this.record = undefined;
        await this.ctx.storage.deleteAll();
        await this.ctx.storage.deleteAlarm();
      } else if (this.record.joined) {
        // Deployment/runtime restart loses transient combat state. Never silently reset an active match.
        this.restarted = true;
      } else {
        this.hub.create(this.record.arenaId, this.record.code, this.record.createdAt, this.record.infantry);
      }
    });
  }

  inviteRemainingMs() {
    return this.record ? this.hub.inviteRemainingMs(this.record.code) : 0;
  }

  async initialize(code: string, arenaId: ArenaId, infantry: boolean) {
    if (this.record || !validCode(code) || !validArena(arenaId) || !validLoadout(infantry, arenaId)) return false;
    const record = { code, arenaId, infantry, createdAt: Date.now(), joined: false };
    await Promise.all([
      this.ctx.storage.put('room', record),
      this.ctx.storage.setAlarm(record.createdAt + INVITE_TTL_MS),
    ]);
    this.restarted = false;
    this.record = record;
    this.hub.create(arenaId, code, record.createdAt, infantry);
    return true;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== '/ws') return Response.json({ error: 'not-found' }, { status: 404 });
    if (this.restarted) return Response.json({ error: 'server-restarted', message: 'The match server restarted. Create a new room.' }, { status: 410 });
    if (!this.record || !this.hub.rooms.has(this.record.code)) return Response.json({ error: 'room-not-found' }, { status: 404 });
    this.hub.tick();
    if (!this.record) return Response.json({ error: 'room-expired' }, { status: 410 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    const connection = this.hub.connect({
      send: (data) => server.send(data),
      close: (code, reason) => server.close(code, reason),
      bufferedAmount: () => (server as unknown as { bufferedAmount?: number }).bufferedAmount ?? 0,
    }, this.record.code);
    server.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') { server.close(1003, 'JSON text messages only'); return; }
      connection.receive(event.data);
    });
    server.addEventListener('close', connection.disconnect);
    server.addEventListener('error', connection.disconnect);
    // Combat runs at 30 Hz, snapshots at ~15 Hz. Standard accept intentionally keeps
    // this transient simulation resident; it cannot be safely hibernated mid-match.
    this.timer ??= setInterval(() => this.hub.tick(), 1000 / 30);
    return new Response(null, { status: 101, webSocket: client });
  }

  async alarm() {
    if (this.restarted || !this.record) {
      this.record = undefined;
      await this.ctx.storage.deleteAll();
      return;
    }
    this.hub.tick();
    const room = this.hub.rooms.get(this.record?.code ?? '');
    if (room) await this.ctx.storage.setAlarm(room.expiresAt);
  }
}
