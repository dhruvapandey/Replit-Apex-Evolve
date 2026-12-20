import { expect, it } from 'vitest';
import { DELHI_HIDEOUTS, hideoutPoint } from '../game/delhiHideouts';
import { createDelhiBot } from './delhiBot';
import { createDelhiSquad } from './delhiSquad';
import { duelStyle } from './eliteDuel';
import { emptyOnlineInput, ONLINE_TICK_RATE } from './protocol';
import { OnlineSimulation } from './simulation';
import { operationRoster } from './squadRoles';
import { createStealthDirector, sightCone } from './stealth';

const dt = 1 / ONLINE_TICK_RATE;
function duel(index = 0) {
  const game = new OnlineSimulation('DEFEND', 'delhi', false, true, 1);
  const s = game.state;
  const member = operationRoster(1)[index];
  s.duelRole = member.role;
  s.squadPower = 1.15;
  game.join('p1', 'You');
  game.join('p2', member.name);
  game.setReady('p1', true);
  game.setReady('p2', true);
  const director = createStealthDirector();
  director.deploy(s);
  game.step(3);
  s.cars = [];
  const [me, rival] = s.players;
  const think = createDelhiBot('p2', createDelhiSquad(s.code, true, true).genomes[index], director);
  const tick = () => {
    const input = think(s);
    game.setInput('p2', input);
    game.step(dt);
    director.update(s, dt);
    return input;
  };
  return { game, s, me, rival, director, tick };
}

it('has six distinct duel styles and widens the ordinary duelist’s actual field of view', () => {
  const { s, rival } = duel(1);
  expect(new Set(operationRoster(1).map(m => duelStyle(m.name))).size).toBe(6);
  expect(sightCone(rival, s).range).toBe(90);
  expect(sightCone(rival, s).halfAngle * 360 / Math.PI).toBeCloseTo(110);
  expect(sightCone(rival, { ...s, squad: true }).range).toBe(72);
  rival.smoked = .2;
  expect(sightCone(rival, s).range).toBe(0);
});

it('freezes the GPS search area across the whole room and restores live tracking on exit or demolition', () => {
  const { s, rival, director } = duel();
  const site = DELHI_HIDEOUTS.find(h => h.pocket.x === rival.x && h.pocket.z === rival.z)!;
  const first = s.duelSearch!;
  const offset = Math.hypot(first.x - rival.x, first.z - rival.z);
  expect(offset).toBeGreaterThan(5);
  expect(offset).toBeLessThan(first.radius);
  for (const point of [site.peek, hideoutPoint(site, 0, 1.25)]) {
    Object.assign(rival, point);
    director.update(s, dt);
    expect(s.duelSearch).toBe(first);
  }
  Object.assign(rival, site.entry);
  director.update(s, dt);
  expect(s.duelSearch).toBeUndefined();
  Object.assign(rival, site.pocket);
  director.update(s, dt);
  expect(s.duelSearch).toMatchObject(site.entry);
  s.buildings.push({ id: site.walls[0].id, health: 0, maxHealth: 1, destroyed: true, breaches: [] });
  director.update(s, dt);
  expect(s.duelSearch).toBeUndefined();
});

it('alerts the rival on an escort kill without revealing a concealed shooter or sounding the alarm', () => {
  const { game, s, me, rival, director } = duel(1);
  const escort = s.drones!.find(d => d.escort)!;
  s.drones = [escort];
  Object.assign(rival, DELHI_HIDEOUTS[7].pocket);
  Object.assign(me, { x: -80, z: 26, yaw: 0 });
  Object.assign(escort, { x: -80, z: 6, yaw: 0 });
  const normal = sightCone(rival, s).halfAngle;
  const pitch = Math.atan2(escort.y - 1.65, 20);
  game.setInput('p1', { ...emptyOnlineInput(1), weapon: 'bazooka', pitch, fire: true });
  game.step(.5);
  director.update(s, .5);
  expect(s.escortDownAt).toBeDefined();
  expect(s.drones).toHaveLength(0);
  expect(s.huntReport).toBeUndefined();
  expect(s.alarm).toBe(0);
  expect(director.heard('p2', s.time)).toBeUndefined();
  expect(sightCone(rival, s).halfAngle).toBeGreaterThan(normal);
  s.time += 6;
  expect(sightCone(rival, s).halfAngle).toBe(normal);
});

it('peeks from shelter, then runs to another hideout when its escort goes down', () => {
  const { s, rival, tick } = duel();
  const original = s.duelSearch;
  const site = DELHI_HIDEOUTS.find(h => h.pocket.x === rival.x && h.pocket.z === rival.z)!;
  s.drones = [];
  let peeked = false;
  for (let i = 0; i < 9 * ONLINE_TICK_RATE; i++) {
    tick();
    peeked ||= Math.hypot(rival.x - site.peek.x, rival.z - site.peek.z) < .25;
  }
  expect(peeked).toBe(true);
  expect(s.duelSearch).toBe(original);
  s.escortDownAt = s.time;
  let outside = false;
  for (let i = 0; i < 22 * ONLINE_TICK_RATE; i++) {
    tick();
    outside ||= !s.duelSearch;
    if (outside && s.duelSearch && DELHI_HIDEOUTS.some(h => h !== site
      && Math.hypot(rival.x - h.pocket.x, rival.z - h.pocket.z) < .5)) return;
  }
  throw new Error('Rival did not reach a different sheltered pocket');
});

it('fires on a player approaching the doorway without waiting for an air report', () => {
  const { s, me, rival, tick } = duel();
  s.drones = [];
  const site = DELHI_HIDEOUTS.find(h => h.pocket.x === rival.x && h.pocket.z === rival.z)!;
  Object.assign(me, site.entry);
  for (let i = 0; i < 8 * ONLINE_TICK_RATE; i++) {
    if (tick().fire) {
      expect(s.guardSight).toBe(true);
      return;
    }
  }
  throw new Error('Defender never engaged at its doorway');
});
