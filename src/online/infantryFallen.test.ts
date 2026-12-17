import { Box3, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { DELHI_HIDEOUTS } from '../game/delhiHideouts';
import { createCasualty, restingPose } from './infantryFallen';
import { createSoldier, type InfantryPose } from './infantryModels';
import { OnlineSimulation } from './simulation';

function solidBounds(model: ReturnType<typeof createSoldier>) {
  model.group.updateMatrixWorld();
  const bounds = new Box3();
  model.group.traverseVisible(part => {
    if (part instanceof Mesh && part.castShadow) bounds.union(new Box3().setFromObject(part, true));
  });
  return bounds;
}

describe('fallen infantry', () => {
  it('settles parallel to a gully wall, using the local floor height', () => {
    const rest = restingPose({ x: -89.3, z: 32.5 }, Math.PI / 2);
    expect(Math.abs(rest.turn)).toBeCloseTo(Math.PI / 2);
    expect(rest.y).toBeCloseTo(0.184);
    expect(restingPose({ x: -89, z: 25 }, 0).y).toBeCloseTo(0.11);
    expect(restingPose({ x: -80, z: 34 }, 0).y).toBe(0);
  });

  it.each(['p2', 'p3'] as const)('keeps %s down until respawn and reuses the ground mark', id => {
    const sim = new OnlineSimulation('POST01', 'delhi', true, true);
    sim.join(id, 'bot');
    const player = { ...sim.state.players[0], ...DELHI_HIDEOUTS[0].pocket, lives: 0, yaw: 0 };
    const idle: InfantryPose = {
      weapon: 'rifle', ads: 0, crouch: 0, reload: 0, recoil: 0,
      movement: 0, sprint: 0, time: 0, pitch: 0,
    };
    const model = createSoldier(false);
    const casualty = createCasualty(model);
    model.update(idle);
    const children = model.group.children.length;
    casualty.update(player, 0.05);
    const mark = model.group.children[children];
    expect(mark.visible).toBe(false);
    expect(solidBounds(model).max.y).toBeGreaterThan(1.6);
    casualty.update(player, 1.7);
    expect(mark.visible).toBe(true);
    expect(mark.scale.x).toBeCloseTo(1);
    const fallen = solidBounds(model);
    expect(fallen.max.y - model.group.position.y).toBeLessThan(0.6);
    expect(fallen.min.y - model.group.position.y).toBeGreaterThan(-0.05);
    expect(fallen.max.z - fallen.min.z).toBeGreaterThan(1.7);
    model.group.visible = false;
    casualty.update(player, 20);
    expect(solidBounds(model)).toEqual(fallen);
    casualty.reset();
    model.update(idle);
    expect(mark.visible).toBe(false);
    expect(solidBounds(model).max.y - model.group.position.y).toBeCloseTo(1.85, 2);
    casualty.update(player, 2);
    expect(model.group.children.length).toBe(children + 1);
    expect(mark.visible).toBe(true);
  });
});
