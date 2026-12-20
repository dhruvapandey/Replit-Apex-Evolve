import { expect, it } from 'vitest';
import { Group, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { DELHI_HIDEOUTS, HIDEOUT_ROOF, hideoutBounds, hideoutPoint, hideoutRoofHit, hideoutSkylights } from '../game/delhiHideouts';
import { Batch } from './delhiGeometry';
import { hideoutArt } from './delhiHideoutArt';
import { emptyOnlineInput } from './protocol';
import { OnlineSimulation } from './simulation';
import { droneSees, underHideoutRoof } from './surveillance';

it('covers each hiding corner and doorway from above, leaving the approach clear', () => {
  for (const site of DELHI_HIDEOUTS) {
    const b = hideoutBounds(site);
    expect((b.maxX - b.minX) * (b.maxZ - b.minZ)).toBe(site.width * site.depth);
    const entrances = [hideoutPoint(site, 1.4, 2.95)];
    if (site.exit) entrances.push(hideoutPoint(site, 3.95, -1.5));
    for (const point of [site.pocket, site.peek, ...entrances]) {
      const sky = { ...point, y: 9 }, floor = { ...point, y: 0 };
      expect(hideoutRoofHit(sky, floor, [])!.t).toBeCloseTo((9 - HIDEOUT_ROOF.top) / 9);
      expect(hideoutRoofHit(floor, sky, [])!.t).toBeCloseTo(HIDEOUT_ROOF.bottom / 9);
      expect(hideoutRoofHit(floor, sky, [{ id: site.walls[0].id, destroyed: true }])).toBeNull();
    }
    const door = { ...site.entry, y: 1.65 };
    expect(hideoutRoofHit(door, { ...door, y: 10 }, [])).toBeNull();
    expect(hideoutRoofHit(door, { ...site.peek, y: 1.65 }, [])).toBeNull();
    expect(hideoutRoofHit(door, { ...site.peek, y: 5.6 }, [])?.id).toBe(site.walls[0].id);
  }
});

it('leaves two square shafts clear but collides with their rims and central rib in every orientation', () => {
  for (const site of DELHI_HIDEOUTS) {
    expect(hideoutSkylights(site)).toHaveLength(2);
    for (const p of hideoutSkylights(site)) {
      expect(p.maxX - p.minX).toBeCloseTo(p.maxZ - p.minZ);
      const x = (p.minX + p.maxX) / 2, z = (p.minZ + p.maxZ) / 2;
      const eye = { x, y: 1.65, z }, sky = { x, y: 9, z };
      expect(hideoutRoofHit(eye, sky, [])).toBeNull();
      expect(hideoutRoofHit(sky, eye, [])).toBeNull();
      const edge = p.maxX - .08;
      expect(hideoutRoofHit({ ...eye, x: edge }, { ...sky, x: edge }, [])).toBeNull();
      expect(hideoutRoofHit({ ...eye, x: edge }, { ...sky, x: edge }, [], .12)).not.toBeNull();
      const clip = hideoutRoofHit({ x: edge, y: 3.2, z }, { x: edge + .16, y: 3.42, z }, []);
      expect(clip?.t).toBeCloseTo(.5);
    }
    expect(hideoutRoofHit({ ...site, y: 1.65 }, { ...site, y: 9 }, [])).not.toBeNull();
  }
});

it('lets an upward rifle shot through a skylight hit the drone without damaging the shelter', () => {
  const game = new OnlineSimulation('LIGHT', 'delhi', true, true, 1);
  for (let i = 1; i <= 9; i++) {
    game.join(`p${i}`, 'Rival');
    game.setReady(`p${i}`, true);
  }
  game.step(3);
  const spot = hideoutPoint(DELHI_HIDEOUTS[0], 0, 1.25);
  const { state } = game;
  Object.assign(state.players[0], spot);
  state.drones = [{ ...spot, id: 0, mode: 'patrol', y: 9, yaw: 0, hp: 40, range: 40, halfAngle: .4, tracking: false }];
  game.setInput('p1', { ...emptyOnlineInput(1), weapon: 'rifle', pitch: Math.PI / 2, fire: true });
  game.step(1/30);
  expect(state.drones[0].hp).toBe(32);
  expect(state.buildings.some(b => b.destroyed)).toBe(false);
});

it('blocks the nearest intact roof edge and leaves padding for the shoulder camera', () => {
  const [site] = DELHI_HIDEOUTS;
  const end = { ...site.peek, y: 3.25 };
  const start = { ...hideoutPoint(site, 1.4, 6), y: 3.25 };
  expect(hideoutRoofHit(start, end, [])).toEqual({ t: .5, id: site.walls[0].id });
  const eye = { ...site.peek, y: 1.65 }, camera = { ...site.peek, y: 3.14 };
  expect(hideoutRoofHit(eye, camera, [])).toBeNull();
  expect(hideoutRoofHit(eye, camera, [], .12)!.t).toBeLessThan(1);
});

it('prevents a drone looking into every doorway until the roof is destroyed', () => {
  const { state } = new OnlineSimulation('ROOFS', 'delhi', true, true, 1);
  for (const site of DELHI_HIDEOUTS) {
    const { entry, peek } = site;
    const drone = { ...entry, id: 1, mode: 'patrol' as const, y: 9,
      yaw: Math.atan2(entry.x - peek.x, entry.z - peek.z), hp: 40,
      halfAngle: .4, range: 40, tracking: false };
    state.buildings = [];
    expect(underHideoutRoof(state, entry)).toBe(false);
    expect(underHideoutRoof(state, peek)).toBe(true);
    expect(droneSees(state, drone, peek)).toBe(false);
    state.buildings = site.walls.map(({ id }) => ({ id, health: 0, maxHealth: 1, destroyed: true, breaches: [] }));
    expect(underHideoutRoof(state, peek)).toBe(false);
    expect(droneSees(state, drone, peek)).toBe(true);
  }
});

it('renders both the roof and the ceiling at the physical contact heights', () => {
  const trim = new Batch();
  hideoutArt(new Batch(), new Batch(), trim);
  const material = new MeshBasicMaterial();
  const mesh = trim.mesh(new Group(), material);
  for (const site of DELHI_HIDEOUTS) {
    const { pocket } = site;
    const ray = new Raycaster(new Vector3(pocket.x, 9, pocket.z), new Vector3(0,-1,0));
    expect(ray.intersectObject(mesh)[0].point.y).toBeCloseTo(HIDEOUT_ROOF.top, 1);
    ray.set(new Vector3(pocket.x, 1, pocket.z), new Vector3(0,1,0));
    expect(ray.intersectObject(mesh)[0].point.y).toBeCloseTo(HIDEOUT_ROOF.bottom, 1);
    for (const p of hideoutSkylights(site)) {
      // Neither the ceiling lights nor the roof's metal seams span a shaft.
      const x = (p.maxX + p.minX)/2, z = (p.maxZ + p.minZ)/2;
      ray.set(new Vector3(x, 1, z), new Vector3(0,1,0));
      expect(ray.intersectObject(mesh)).toHaveLength(0);
      ray.set(new Vector3(x, 9, z), new Vector3(0,-1,0));
      expect(ray.intersectObject(mesh)[0].point.y).toBeLessThan(1);
    }
  }
  mesh.geometry.dispose();
  material.dispose();
});
