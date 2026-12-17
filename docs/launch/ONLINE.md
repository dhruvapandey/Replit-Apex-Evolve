# Online two-player rooms

The online mode uses an authoritative room server. The browser sends controls,
not damage, positions, scores, cooldowns, or the opponent's identity. Existing
local modes do not need this server.

## Run locally

Use Node 20 or newer. Install the repository dependencies, then run the room
server and Vite in separate terminals:

```sh
npm run online:dev
npm run dev
```

The Node adapter listens on `http://127.0.0.1:8787` by default. `PORT`, `HOST`,
and `ALLOWED_ORIGINS` can override its settings. For LAN testing, explicitly use
`HOST=0.0.0.0`, configure the exact frontend origin, and use the host computer's
LAN IP in the frontend server URL. Do not expose an unauthenticated development
server to the public internet.

The frontend server URL setting is `VITE_MULTIPLAYER_URL`. Build-time Vite
variables are public: never put account credentials, reconnect tokens, or API
secrets in this setting. Use an HTTPS server URL in a deployed HTTPS frontend.

```sh
curl http://127.0.0.1:8787/health
npx tsc --project tsconfig.server.json --noEmit
npx vitest run server
```

For the actual Cloudflare adapter locally:

```sh
npx wrangler dev --local --config wrangler.online.jsonc
```

Use this instead of the Node adapter, not simultaneously on the same port.

## Deploy on Cloudflare

`wrangler.online.jsonc` defines a separate `apex-evolve-online` Worker and one
SQLite-backed Durable Object per room. It does not replace the existing Pages
frontend. It uses the existing Cloudflare account selected by Wrangler; verify
that account before deploying:

```sh
npx wrangler whoami
npx wrangler deploy --dry-run --config wrangler.online.jsonc
npm run online:deploy
```

If Wrangler is not authenticated, the account owner must complete `npx wrangler
login`. Do not commit authentication tokens. Record the resulting HTTPS
`workers.dev` URL and set it as `VITE_MULTIPLAYER_URL` for the frontend build.
Rebuild and deploy Pages only after checking the Worker health endpoint.

The deployed room server is
`https://apex-evolve-online.dhruva-pandey.workers.dev`. The committed
`.env.production` contains only this public origin so subsequent production
builds keep online play connected. An explicit build-environment variable can
override it; no credentials are bundled into the game.

The explicit `ALLOWED_ORIGINS` list includes the production Pages URL and common
local Vite origins. Add the exact origin for a preview deployment, custom
domain, itch.io embedded build, or CrazyGames build before using online play
there. Origins contain only scheme, hostname, and optional port—not a path.
Wildcard origins and the opaque `null` origin are not accepted. A missing
Origin is allowed for native clients and diagnostic tools; this is not an
authentication mechanism.

SQLite Durable Objects are available on Cloudflare's Free plan. Free quotas
are finite: currently 100,000 requests/day and 13,000 GB-s/day for Durable
Objects; exceeding a daily quota fails further operations until reset. See
[Cloudflare's current pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
and [limits](https://developers.cloudflare.com/durable-objects/platform/limits/)
before sharing widely. This implementation intentionally uses standard
WebSockets, not hibernation, because its live simulation is transient. Open
sockets therefore consume duration even in the lobby. It is suitable for a
small launch, not a claim of unlimited free hosting.

## Wire protocol and lifecycle

1. Create a room with `POST /rooms` and JSON `{ "arenaId": "city-island" }`
   (or `neon-bastion`). The response is `{ "code": "ABC123", "protocol": 1 }`.
   The guest lobby reads `GET /rooms/ABC123/invite` once per complete code to
   display the countdown locally. It returns only `{ "inviteRemainingMs": 123456 }`
   (zero for unknown, expired or paired rooms). It never reserves a seat,
   renews a room or decides whether a player may reconnect.
2. Open `wss://<server>/ws?code=ABC123` and send a JSON text message:
   `{ "type": "join", "v": 1, "code": "ABC123", "name": "Commander" }`.
3. Receive `welcome` with your assigned `playerId`, a private reconnect `token`,
   and the current authoritative snapshot. Only this private reply contains
   the token. Share the room code or invite link, never the token. The server
   allows **5 minutes from room creation** for a second player to join. The
   host's `welcome` includes `inviteRemainingMs` while a seat is open. Opening
   or copying a link, reconnecting and changing readiness do not extend it.
   At the deadline, unpaired rooms close with `invite-expired`. After both
   seats are claimed, this deadline no longer applies, even before ready-up.
4. Both players send `{ "type": "ready", "ready": true }` to start a three-second
   deployment countdown. Inputs use the shared `src/online/protocol.ts` schema.
   The server binds them to the sender's assigned player.
5. After disconnect, the place is reserved for 30 seconds and the match pauses.
   Reopen the same room and include the private token in `join`. Both players
   must ready again to resume. Held movement and firing are cleared immediately.
   Missing the deadline forfeits a live match; an abandoned lobby closes.
6. The room owner explicitly leaving closes the room. Paired rooms expire after 20
   minutes without controls or room actions; pings do not extend this expiry.
   Finished players may both request `rematch` while connected.

Joining a code never creates a room. A mistyped, expired, full, or restarted room
fails explicitly. The Node adapter additionally supports a first `join` without
a code as a local convenience; production clients should use `POST /rooms`.
Protocol version 1 is carried in snapshots and checked when sent by the client.

Simulation is fixed-step at 30 Hz; snapshots are approximately 15 Hz. The server
accepts only JSON text up to 4 KB, validates numerical controls, and limits
messages to 90/second, inputs to 60/second (clients should send 30), and room
actions/pings to 12/second. Node disconnects slow consumers above a 256 KB send
buffer. Cloudflare does not expose an equivalent reliable buffered-byte metric,
so its transport reports the metric only when available. Neither adapter logs
reconnect tokens or persists them to disk.

## Operations and known boundaries

- `GET /health` reports protocol readiness, not a complete multiplayer test.
  Before a launch, create a room in two separate browsers, ready both, move and
  fire from both sides, reconnect one client, and verify the 30-second forfeit.
- Room creation is guarded by a bounded per-process/per-isolate rate limiter
  (12 creations and 30 connection attempts per IP/minute). This is not a global
  distributed anti-abuse system. Configure Cloudflare edge/WAF rate rules if
  traffic or abuse warrants them. Codes are cryptographically generated for
  casual private-room sharing, not user authentication or competitive anti-cheat.
- Matches and reconnect tokens live in memory. Node restarts close all rooms.
  Worker restarts/deployments invalidate already-joined rooms instead of
  silently resetting combat. A minimal SQLite lifecycle marker lets an empty
  newly-created room survive eviction before its first player connects; it
  does not store match history, player profiles, credentials, or analytics.
- The Worker uses an alarm to clear lifecycle metadata after room expiry.
  There is no matchmaking directory, public room browser, spectators, login,
  cross-room chat, ranking, or persistence.
- A Worker bundle dry-run and local Durable Object/WebSocket smoke test are
  part of verification. The public Worker passed a two-client integration
  test covering CORS, room creation, seat limits, ready/countdown, movement,
  firing, disconnect pause, token-based reconnect, resume, and room closure.
  The public Pages build was also checked with two browser clients joining
  the same match. A separate two-physical-device/network latency playtest is
  still recommended before a wider launch.

The Free-plan configuration uses `new_sqlite_classes`, as required for new
SQLite-backed Durable Objects. Its compatibility date is pinned to a date
supported by the bundled local runtime. See the official
[storage configuration guide](https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/)
and [WebSocket lifecycle documentation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/).
