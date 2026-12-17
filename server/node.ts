import { createServer, type IncomingMessage } from 'node:http';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { ONLINE_PROTOCOL_VERSION } from '../src/online/protocol';
import { MAX_MESSAGE_BYTES, RoomError, RoomHub, validArena, validCode, validLoadout } from './rooms';
import { allowedOrigin, AttemptLimiter, corsHeaders } from './security';

export type OnlineServerOptions = { port?: number; host?: string; allowedOrigins?: string; tick?: boolean };

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.byteLength;
    if (bytes > MAX_MESSAGE_BYTES) throw new RoomError('message-too-large', 'Request must be at most 4 KB.');
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

export async function startServer(options: OnlineServerOptions = {}) {
  const hub = new RoomHub();
  const creationLimiter = new AttemptLimiter(12, 60_000);
  const inviteLimiter = new AttemptLimiter(30, 60_000);
  const connectionLimiter = new AttemptLimiter(30, 60_000);
  const origins = options.allowedOrigins ?? process.env.ALLOWED_ORIGINS;
  const server = createServer(async (request, response) => {
    const origin = request.headers.origin;
    const headers = { ...corsHeaders(origin, origins), 'Content-Type': 'application/json' };
    const respond = (status: number, body: unknown) => { response.writeHead(status, headers); response.end(JSON.stringify(body)); };
    if (!allowedOrigin(origin, origins)) { respond(403, { error: 'origin-not-allowed' }); return; }
    if (request.method === 'OPTIONS') { response.writeHead(204, headers); response.end(); return; }
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname === '/health' && request.method === 'GET') {
      respond(200, { ok: true, protocol: ONLINE_PROTOCOL_VERSION, rooms: hub.rooms.size }); return;
    }
    const invite = /^\/rooms\/([^/]*)\/invite$/.exec(url.pathname);
    if (request.method === 'GET' && invite) {
      if (!validCode(invite[1])) { respond(400, { error: 'invalid-room' }); return; }
      if (!inviteLimiter.allow(request.socket.remoteAddress ?? 'unknown')) { respond(429, { error: 'rate-limit' }); return; }
      respond(200, { inviteRemainingMs: hub.inviteRemainingMs(invite[1]) });
      return;
    }
    if (url.pathname === '/rooms' && request.method === 'POST') {
      if (!creationLimiter.allow(request.socket.remoteAddress ?? 'unknown')) { respond(429, { error: 'rate-limit' }); return; }
      try {
        const body = await readBody(request) as Record<string, unknown>;
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
        if (body.arenaId !== undefined && !validArena(body.arenaId)) { respond(400, { error: 'invalid-arena' }); return; }
        if (!validLoadout(body.infantry, body.arenaId)) { respond(400, { error: 'invalid-loadout' }); return; }
        const room = hub.create(body.arenaId ?? 'city-island', undefined, undefined, body.infantry === true);
        respond(201, { code: room.code, protocol: ONLINE_PROTOCOL_VERSION });
      } catch (error) {
        respond(error instanceof RoomError && error.code === 'server-full' ? 503 : 400, {
          error: error instanceof RoomError ? error.code : 'invalid-json',
        });
      }
      return;
    }
    respond(404, { error: 'not-found' });
  });
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES, perMessageDeflate: false });
  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const code = url.searchParams.get('code');
    if (url.pathname !== '/ws' || (code !== null && !validCode(code))) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); return;
    }
    if (!allowedOrigin(request.headers.origin, origins)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return;
    }
    if (!connectionLimiter.allow(request.socket.remoteAddress ?? 'unknown')) {
      socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n'); return;
    }
    sockets.handleUpgrade(request, socket, head, (websocket) => {
      const connection = hub.connect({
        send: (data) => websocket.send(data),
        close: (closeCode, reason) => websocket.close(closeCode, reason),
        bufferedAmount: () => websocket.bufferedAmount,
      }, code ?? undefined);
      websocket.on('message', (data, binary) => {
        if (binary) { websocket.close(1003, 'JSON text messages only'); return; }
        connection.receive(data.toString());
      });
      websocket.on('close', connection.disconnect);
      websocket.on('error', connection.disconnect);
    });
  });
  const timer = options.tick === false ? undefined : setInterval(() => hub.tick(), 1000 / 30);
  timer?.unref();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? Number(process.env.PORT ?? 8787), options.host ?? process.env.HOST ?? '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Online server failed to bind a TCP port.');
  return {
    hub, server, port: address.port,
    close: async () => {
      if (timer) clearInterval(timer);
      hub.dispose();
      for (const socket of sockets.clients) socket.terminate();
      await new Promise<void>((resolve) => sockets.close(() => resolve()));
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const online = await startServer();
  console.log(`APEX EVOLVE room server listening on http://127.0.0.1:${online.port}`);
  const shutdown = () => { void online.close().then(() => process.exit(0)); };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
