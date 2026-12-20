import { expect, it } from 'vitest';
import { emptyOnlineInput, ONLINE_TICK_RATE, type PlayerId, type SurveillanceDrone } from './protocol';
import { droneIntersection, OnlineSimulation } from './simulation';
import { canSquadFlash } from './squadFlash';
import { DELHI_HIDEOUTS, HIDEOUT_ROOF, intactHideouts } from '../game/delhiHideouts';

const dt = 1 / ONLINE_TICK_RATE;
function deploy(infantry = true, squad = true, operation = true) {
  const game = new OnlineSimulation('SKYLINE', 'delhi', squad, infantry, operation ? 1 : undefined);
  const state = game.state;
  for (let i = 1; i <= (squad ? 9 : 2); i++) {
    game.join(`p${i}`, 'Rival');
    game.setReady(`p${i}`, true);
  }
  game.step(3);
  state.cars = [];
  const [me, ...rivals] = state.players;
  Object.assign(me, { x: -80, z: 26, yaw: 0 });
  rivals.forEach((rival, i) => Object.assign(rival, { x: 80, z: 20 * i }));
  const drone: SurveillanceDrone = {
    id: 0, mode: 'responding', x: -80, y: 9, z: 6, yaw: 0, range: 45, halfAngle: 0.4, hp: 40,
    tracking: true, contact: { x: me.x, z: me.z, time: state.time },
  };
  if (squad) {
    state.drones = [drone];
    state.hunters = ['p2', 'p3', 'p4'];
    state.squadHunter = 'p2';
  }
  const flash = (id: PlayerId) => game.setInput(id, {
    ...emptyOnlineInput(state.tick), weapon: infantry ? 'rifle' : 'cannon', flash: true,
  });
  const detonate = (owner: PlayerId = 'p2') => {
    state.projectiles.push({ id: 1000, x: -80, y: 0.01, z: 22, kind: 'flash', owner, life: 1, vx: 0, vy: -1, vz: 0 });
    game.step(dt);
  };
  return { game, state, me, rivals, drone, flash, detonate };
}

it.each([['rifle', 5], ['pistol', 8]] as const)('destroys a drone in exactly %s hits: %i', (weapon, count) => {
  const { game, me, state, drone } = deploy();
  const before = game.snapshot();
  const pitch = Math.atan2(drone.y - 1.65, me.z - drone.z);
  for (let n = 0; n < count; n++) {
    expect(state.drones?.[0].hp).toBe(40 - n * (40 / count));
    game.setInput('p1', { ...emptyOnlineInput(state.tick), weapon, pitch, fire: true });
    game.step(dt);
    game.setInput('p1', { ...emptyOnlineInput(state.tick), weapon, pitch });
    game.step(0.3);
  }
  expect(state.drones).toEqual([]);
  expect(state.lastDroneDownAt).toBeCloseTo(state.time - 0.3);
  expect(state.events.filter(e => e.kind === 'blast')).toHaveLength(1);
  expect(state.events.filter(e => e.kind === 'impact')).toHaveLength(count - 1);
  expect(before.drones?.[0].hp).toBe(40);
  expect(before.drones?.[0].contact).not.toBe(drone.contact);
});

it('resolves the nearest drone even out of order and preserves surviving searchers and pursuit', () => {
  const { game, state, drone, me } = deploy();
  const other = { ...drone, id: 3, z: drone.z - 2.5 };
  const patrols = [1, 2].map(id => ({ ...drone, id, x: id * 20, mode: 'patrol' as const, tracking: false }));
  drone.hp = 8;
  state.drones = [other, ...patrols, drone];
  state.huntReport = other.contact;
  const pitch = Math.atan2(drone.y - 1.65, me.z - drone.z + 1.25);
  game.setInput('p1', { ...emptyOnlineInput(1), weapon:'rifle', pitch, fire: true });
  game.step(dt);
  expect(state.drones.map(d => d.id)).toEqual([3, 1, 2]);
  expect(other.hp).toBe(40);
  expect(state.hunters).toEqual(['p2', 'p3', 'p4']);
  expect(state.huntReport).toEqual(other.contact);
  game.setInput('p1', { ...emptyOnlineInput(2), weapon:'rifle', pitch });
  game.step(0.3);
  game.setInput('p1', { ...emptyOnlineInput(3), weapon:'rifle', pitch, fire: true });
  game.step(dt);
  expect(other.hp).toBe(32);
  expect(patrols.map(d => d.hp)).toEqual([40, 40]);
});

it('blocks upward shots at an intact roof until a rocket demolishes the shelter', () => {
  const { game, state, drone, me } = deploy();
  const site = DELHI_HIDEOUTS[0];
  Object.assign(me, site.pocket);
  Object.assign(drone, site.pocket);
  const attack = { ...emptyOnlineInput(1), weapon: 'rifle' as const, pitch: Math.PI / 2, fire: true };
  game.setInput('p1', attack);
  game.step(dt);
  expect(state.events.find(e => e.kind === 'impact')?.y).toBeCloseTo(HIDEOUT_ROOF.bottom);
  expect(drone.hp).toBe(40);
  game.setInput('p1', { ...attack, seq: 2, fire: false });
  game.step(0.3);
  game.setInput('p1', { ...attack, seq: 3, weapon: 'bazooka' });
  game.step(1.4);
  expect(intactHideouts(state.buildings)).not.toContain(site);
  expect(drone.hp).toBe(40);
  game.setInput('p1', { ...attack, seq: 4 });
  game.step(dt);
  expect(drone.hp).toBe(32);
});

it.each(['cannon', 'bazooka', 'mortar'] as const)('intercepts %s in flight without damaging anyone below', weapon => {
  const { game, state, drone, me, rivals } = deploy(weapon === 'bazooka');
  const mortar = weapon === 'mortar';
  if (mortar) drone.z = me.z - 0.9; // Vertical lob from the muzzle.
  else Object.assign(rivals[0], { x: drone.x, z: drone.z });
  const pitch = mortar ? Math.PI / 2 : Math.atan2(drone.y - (me.infantry ? 1.65 : 1.12), me.z - drone.z);
  game.setInput('p1', { ...emptyOnlineInput(1), weapon, pitch, fire: true });
  game.step(dt);
  expect(state.drones?.[0].hp).toBe(40);
  game.setInput('p1', { ...emptyOnlineInput(2), weapon, pitch });
  game.step(1);
  expect(state.drones).toEqual([]);
  expect(state.projectiles).toEqual([]);
  expect(state.events.filter(e => e.kind === 'blast')).toHaveLength(1);
  expect(state.events.some(e => e.kind === 'hurt')).toBe(false);
});

it('stops at masonry before the drone, even with the reticle precisely on it', () => {
  const { game, state, drone, me } = deploy();
  Object.assign(me, { x: -87.5, z: 82 });
  Object.assign(drone, { x: me.x, z: 70 });
  const pitch = Math.atan2(drone.y - 1.65, me.z - drone.z);
  game.setInput('p1', { ...emptyOnlineInput(1), weapon: 'rifle', pitch, fire: true });
  game.step(dt);
  expect(state.events.find(e => e.kind === 'impact')!.z).toBeGreaterThan(81);
  expect(state.drones?.[0].hp).toBe(40);
  expect(droneIntersection({ x: me.x, y: 1.65, z: me.z }, drone, drone)).not.toBeNull();
});

it('limits the entire squad to one throw during an incident even on simultaneous requests', () => {
  const { game, state, rivals, flash } = deploy();
  state.alarm = 10;
  flash('p2');
  flash('p3');
  game.step(dt);
  expect(rivals[0].flash + rivals[1].flash).toBe(3);
  expect(state.projectiles.filter(p => p.kind === 'flash')).toHaveLength(1);
  expect(state.alarmFlashUsed).toBe(true);
  state.alarm = 0;
  game.step(12);
  flash('p4');
  game.step(dt);
  expect(rivals[2].flash).toBe(2);
  state.hunters = [];
  flash('p5');
  game.step(dt);
  expect(rivals[3].flash).toBe(1);
  expect(state.squadFlashCooldown).toBe(10);
  game.step(10 - dt);
  expect(canSquadFlash(state)).toBe(false);
  game.step(dt);
  expect(canSquadFlash(state)).toBe(true);
});

it('counts an incoming flash at alarm start and resets the budget for the rematch', () => {
  const { game, state, me, flash } = deploy();
  state.hunters = [];
  flash('p2');
  game.step(dt);
  expect(state.alarmFlashUsed).toBeUndefined();
  state.alarm = 10;
  state.searchUntil = state.time + 30;
  game.step(2);
  expect(state.alarmFlashUsed).toBe(true);
  me.lives = 0;
  game.step(dt);
  for (const p of state.players) game.requestRematch(p.id);
  expect(state.drones).toBeUndefined();
  expect(state.searchUntil).toBeUndefined();
  expect(state.alarmFlashUsed).toBeUndefined();
  expect(state.squadFlashCooldown).toBeUndefined();
  expect(canSquadFlash(state)).toBe(true);
});

it.each([0, Math.PI])('turning away changes flash duration, then gives eight protected seconds: %f', yaw => {
  const { game, state, me, detonate, flash } = deploy();
  me.yaw = yaw;
  detonate();
  const duration = yaw === 0 ? 1.5 : 0.3;
  expect(me.blind).toBe(duration);
  game.step(duration);
  expect(me.blind).toBe(0);
  expect(me.flashImmunity).toBe(8);
  expect(canSquadFlash(state)).toBe(false);
  flash('p3');
  detonate();
  expect(state.players[2].flash).toBe(2);
  expect(me.blind).toBe(0);
  expect(me.flashImmunity).toBeCloseTo(8 - dt);
  game.step(8 - dt);
  expect(me.flashImmunity).toBe(0);
});

it('allows blind fire with temporary spread, preserving camera aim and human flash strength', () => {
  const { game, state, me, rivals, detonate } = deploy();
  detonate();
  game.setInput('p1', { ...emptyOnlineInput(1), weapon: 'rifle', fire: true });
  game.step(dt);
  const shot = state.events.find(e => e.kind === 'shot')!;
  expect(shot.end!.x).not.toBeCloseTo(me.x, 5);
  expect(me.yaw).toBe(0);
  expect(me.pitch).toBe(0);
  Object.assign(rivals[0], { x: -80, z: 18 });
  detonate('p1');
  expect(rivals[0].blind).toBe(5);
});

it('applies the same recovery and blind fire to Delhi Evolve tanks', () => {
  const { game, me, state, detonate } = deploy(false);
  detonate();
  expect(me.blind).toBe(1.5);
  game.setInput('p1', { ...emptyOnlineInput(1), weapon: 'cannon', fire: true });
  game.step(dt);
  expect(state.projectiles[0]).toMatchObject({ kind: 'cannon' });
  expect(state.projectiles[0].vx).not.toBe(0);
  expect(me.yaw).toBe(0);
  game.step(1.5 - dt);
  expect(me.blind).toBe(0);
  expect(me.flashImmunity).toBe(8);
});

it.each([true, false])('protects AI Duel players from repeat flashes (infantry %s)', infantry => {
  const { me, state, detonate } = deploy(infantry, false);
  state.alarm = 10;
  detonate();
  expect(me.blind).toBe(1.5);
  expect(me.flashImmunity).toBe(8);
  expect(state.alarmFlashUsed).toBe(true);
  expect(canSquadFlash(state)).toBe(false);
});

it('leaves online duel flash rules unchanged', () => {
  const { game, me, state, detonate } = deploy(true, false, false);
  detonate();
  expect(me.blind).toBe(5);
  expect(me.flashImmunity).toBeUndefined();
  game.setInput('p1', { ...emptyOnlineInput(1), weapon: 'rifle', fire: true });
  game.step(dt);
  expect(state.events.some(e => e.kind === 'shot')).toBe(false);
});
