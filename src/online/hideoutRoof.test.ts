import { expect, it } from 'vitest';
import { Group, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { DELHI_HIDEOUTS, HIDEOUT_ROOF, hideoutBounds, hideoutPoint, hideoutRoofHit } from '../game/delhiHideouts';
import { Batch } from './delhiGeometry';
import { hideoutArt } from './delhiHideoutArt';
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
      halfAngle: .4, range: 40, lock: 0, tracking: false };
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
  for (const { pocket } of DELHI_HIDEOUTS) {
    const ray = new Raycaster(new Vector3(pocket.x, 9, pocket.z), new Vector3(0,-1,0));
    expect(ray.intersectObject(mesh)[0].point.y).toBeCloseTo(HIDEOUT_ROOF.top, 1);
    ray.set(new Vector3(pocket.x, 1, pocket.z), new Vector3(0,1,0));
    expect(ray.intersectObject(mesh)[0].point.y).toBeCloseTo(HIDEOUT_ROOF.bottom, 1);
  }
  mesh.geometry.dispose();
  material.dispose();
});
