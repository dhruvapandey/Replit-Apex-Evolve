import { Box3, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { createSoldier, createViewWeapon, type InfantryPose } from './infantryModels';

const idle: InfantryPose = {
  weapon: 'rifle', ads: 0, crouch: 0, reload: 0, recoil: 0,
  movement: 0, sprint: 0, time: 0, pitch: 0,
};

function measure(model: ReturnType<typeof createSoldier>, pose: InfantryPose) {
  model.update(pose);
  model.group.updateMatrixWorld();
  const bounds = new Box3();
  const part = new Box3();
  let draws = 0, triangles = 0;
  model.group.traverseVisible(mesh => {
    if (!(mesh instanceof Mesh)) return;
    draws++;
    const geometry = mesh.geometry;
    triangles += (geometry.index?.count ?? geometry.attributes.position.count) / 3;
    bounds.union(part.setFromObject(mesh, true));
  });
  return { bounds, draws, triangles };
}

describe('third-person infantry', () => {
  it.each([true, false])('keeps all three weapons at hit-volume height (local: %s)', friendly => {
    const model = createSoldier(friendly);
    for (const weapon of ['rifle', 'pistol', 'knife'] as const) {
      for (const crouch of [0, 1]) {
        const { bounds, draws, triangles } = measure(model, { ...idle, weapon, crouch });
        expect(bounds.min.y).toBeCloseTo(0, 3);
        expect(bounds.max.y).toBeCloseTo(crouch ? 1.28 : 1.85, 2);
        expect(draws).toBeLessThanOrEqual(10);
        expect(triangles).toBeLessThan(13_000);
      }
    }
  });

  it.each([true, false])('swings and recovers without a muzzle flash (local: %s)', friendly => {
    const model = createSoldier(friendly);
    const knife = { ...idle, weapon: 'knife' as const };
    const start = measure(model, knife);
    const strike = measure(model, { ...knife, slash: 0.28, recoil: 1 });
    expect(strike.draws).toEqual(start.draws);
    expect(strike.bounds.min.z).toBeLessThan(start.bounds.min.z - 0.1);
    expect(measure(model, { ...knife, slash: 1 })).toEqual(start);
  });

  it.each([true, false])('maintains ground contact through full strides and crouching (local: %s)', friendly => {
    const model = createSoldier(friendly);
    for (const [crouch, sprint] of [[0, 0], [0, 1], [0.5, 0], [1, 0]]) {
      for (let frame = 0; frame < 24; frame++) {
        const pose = { ...idle, crouch, sprint, movement: 1, time: frame / 30 };
        expect(measure(model, pose).bounds.min.y).toBeCloseTo(0, 3);
      }
    }
  });
});

it('presents the knife to the right of the sights and sweeps across on attack', () => {
  const { group, update } = createViewWeapon();
  const sample = (slash: number) => {
    update({ ...idle, weapon: 'knife', slash });
    group.updateMatrixWorld();
    expect(group.children.filter(child => child.visible)).toHaveLength(1);
    const hand = group.children.find(child => child.visible)!.children[0];
    return new Box3().setFromObject(hand, true);
  };
  const ready = sample(0);
  expect(ready.min.x).toBeGreaterThan(0.03);
  expect(ready.max.y).toBeLessThan(0);
  expect(sample(0.28).min.x).toBeLessThan(0);
  expect(sample(1)).toEqual(ready);
  update(idle);
  expect(group.children.filter(child => child.visible)).toHaveLength(1);
});
