import { expect, it } from 'vitest';
import { Ray, Vector3 } from 'three';
import { cannonDirectionForAngles } from '../game/cannon';
import { DELHI_WATER, delhiWalls } from '../game/delhi';
import { DELHI_HIDEOUTS, hasHideouts, hideoutPoint } from '../game/delhiHideouts';
import { tankPositionBlocked, type XzPoint } from '../game/physics';
import { INFANTRY } from './infantry';
import { shoulderAim } from './mouseAim';
import { emptyOnlineInput, ONLINE_TICK_RATE, SQUAD_IDS } from './protocol';
import { INFANTRY_SPAWNS, OnlineSimulation, predictOnlineMovement } from './simulation';

const tick = 1 / ONLINE_TICK_RATE;
const first = DELHI_HIDEOUTS[0];
const rifle = { ...emptyOnlineInput(1), weapon: 'rifle' as const };
function deploy() {
  const game = new OnlineSimulation('COVER1', 'delhi', true, true);
  for (const id of SQUAD_IDS) {
    game.join(id, id);
    game.setReady(id, true);
  }
  game.step(3);
  return game;
}

it('enables cover for Delhi infantry AI duels and squads without changing human rooms or tank maps', () => {
  expect(hasHideouts(deploy().state)).toBe(true);
  expect(hasHideouts({ arenaId: 'delhi', infantry: true, duelRole: 'navigator' })).toBe(true);
  expect(hasHideouts({ arenaId: 'delhi', duelRole: 'navigator' })).toBe(false);
  expect(hasHideouts({ arenaId: 'delhi', squad: true })).toBe(false);
  expect(hasHideouts({ arenaId: 'delhi', infantry: true })).toBe(false);
  expect(hasHideouts({ arenaId: 'city-island', infantry: true, squad: true })).toBe(false);
  const area = delhiWalls([], true);
  expect(delhiWalls([]).every(w => w.id >= 0)).toBe(true);
  expect(new Set(area.map(w => w.id)).size).toBe(area.length);
  for (const [x,z] of Object.values(INFANTRY_SPAWNS)) {
    expect(tankPositionBlocked({ x, z }, area, INFANTRY.radius)).toBe(false);
  }
});

it('has walkable entrances, a sheltered corner and a clear strafe to the firing lane at every site', () => {
  const { buildings, players } = deploy().state;
  function walk(a: XzPoint, b: XzPoint) {
    const dx = b.x - a.x, dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    const next = predictOnlineMovement({ ...players[0], ...a },
      { ...rifle, moveX: dx / length, moveZ: dz / length }, buildings, 'delhi', length / INFANTRY.walk, true);
    expect(next.x).toBeCloseTo(b.x);
    expect(next.z).toBeCloseTo(b.z);
  }
  for (const site of DELHI_HIDEOUTS) {
    for (const w of site.walls) {
      expect([...delhiWalls([]), ...DELHI_WATER].some(b => w.minX < b.maxX && w.maxX > b.minX
        && w.minZ < b.maxZ && w.maxZ > b.minZ)).toBe(false);
    }
    walk(site.entry, site.peek);
    walk(site.peek, site.pocket);
    if (site.exit) walk(site.exit, hideoutPoint(site, 1.4, -1.5));
  }
});

it('enters the first gully by strafing left and stops at its far wall in both prediction and play', () => {
  const game = deploy();
  const [self] = game.state.players;
  const input = { ...rifle, moveX: -1, sprint: true };
  const next = predictOnlineMovement(self, input, game.state.buildings, 'delhi', 2, true);
  for (let seq = 1; seq <= 2 * ONLINE_TICK_RATE; seq++) {
    game.setInput('p1', { ...input, seq });
    game.step(tick);
  }
  expect(self.x).toBeLessThan(first.pocket.x);
  expect(self.x).toBeGreaterThan(first.x - first.width / 2);
  expect(self.x).toBeCloseTo(next.x);
  expect(self.z).toBeCloseTo(next.z);
});

it.each(['p1', 'p2'] as const)('blocks %s fire through masonry but allows a shot through the doorway', shooter => {
  function shoot(fromCover: XzPoint) {
    const game = deploy();
    const [self, enemy] = game.state.players;
    Object.assign(self, fromCover);
    Object.assign(enemy, hideoutPoint(first, 1.4, 14));
    const [from, to] = shooter === 'p1' ? [self, enemy] : [enemy, self];
    const health = to.lives;
    const yaw = Math.atan2(from.x - to.x, from.z - to.z);
    game.setInput(shooter, { ...rifle, yaw, pitch: -0.035, fire: true });
    game.step(tick);
    expect(from.infantry!.rifle).toBe(29);
    return health - to.lives;
  }
  expect(shoot(first.pocket)).toBe(0);
  expect(shoot(first.peek)).toBeGreaterThan(0);
});

it.each(['flash', 'smoke'] as const)('shields the player from a %s bursting against the exterior', kind => {
  const game = deploy();
  const [self, enemy] = game.state.players;
  Object.assign(self, first.pocket);
  Object.assign(enemy, hideoutPoint(first, -1.4, 3.7));
  game.setInput('p2', { ...rifle, yaw: Math.PI, [kind]: true });
  game.step(tick);
  expect(game.state.events.find(e => e.kind === kind)?.z).toBeCloseTo(first.z - first.depth / 2, 1);
  expect(self.blind).toBe(0);
  expect(self.smoked).toBe(0);
});

it('converges the shoulder sight on the nearby wall instead of a distant building behind it', () => {
  const eye = new Vector3(first.pocket.x, 1.65, first.pocket.z);
  const camera = eye.clone().add(new Vector3(0.68, 0.4, 1.9));
  const aim = shoulderAim(new Ray(camera, new Vector3(0, 0, -1)), eye, [], [], 'p1', true);
  const direction = cannonDirectionForAngles(aim.yaw, aim.pitch);
  const distance = (first.depth / 2 - 0.3) / -direction.z;
  expect(eye.x + direction.x * distance).toBeCloseTo(camera.x);
  expect(eye.y + direction.y * distance).toBeCloseTo(camera.y);
});
