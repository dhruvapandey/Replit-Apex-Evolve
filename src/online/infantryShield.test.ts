import { Box3, Mesh, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { createSoldier, type InfantryPose } from './infantryModels';

const idle: InfantryPose = {
  weapon: 'rifle', ads: 0, crouch: 0, reload: 0, recoil: 0,
  movement: 0, sprint: 0, time: 0, pitch: 0,
};

it('raises a single glove to the eyes for flash, lowers it for smoke and recovers the original grip', () => {
  const model = createSoldier(false);
  const shield = model.group.getObjectByName('face-shield')!;
  const lids = model.group.getObjectByName('closed-eyes')!;
  function sample(pose: InfantryPose) {
    model.update(pose);
    model.group.updateMatrixWorld();
    const cropped: Mesh[] = [];
    model.group.traverseVisible(part => {
      if (part instanceof Mesh && Number.isFinite(part.geometry.drawRange.count)) cropped.push(part);
    });
    expect(cropped.length).toBe(1);
    expect(lids.visible && shield.visible).toBe(true);
    const palm = shield.localToWorld(new Vector3(176, 183, -136));
    return { weapon: cropped[0], height: lids.worldToLocal(palm).y };
  }
  for (const weapon of ['rifle', 'pistol', 'knife', 'bazooka'] as const) {
    const pose = { ...idle, weapon };
    const flash = sample({ ...pose, blind: 2, smoked: 0.2 });
    expect(Math.abs(flash.height)).toBeLessThan(25);
    const smoke = sample({ ...pose, smoked: 0.2 });
    expect(smoke.height).toBeLessThan(-50);
    model.update(pose);
    expect(lids.visible || shield.visible).toBe(false);
    expect(flash.weapon.geometry.drawRange.count).toBe(Infinity);
  }
});

it('keeps the head hittable and feet grounded while staggering, then releases the pose on collapse', () => {
  const model = createSoldier(false);
  const lids = model.group.getObjectByName('closed-eyes')!;
  const eye = new Vector3();
  for (const crouch of [0, 1]) {
    for (const effect of [{ blind: 5 }, { blind: 2 }, { smoked: 0.2 }]) {
      for (let i = 0; i < 24; i++) {
        model.update({ ...idle, ...effect, crouch, sprint: 1 - crouch, movement: 1, time: i / 24 });
        model.group.updateMatrixWorld();
        lids.getWorldPosition(eye);
        expect(Math.hypot(eye.x, eye.z)).toBeLessThan(0.185);
        const ground = new Box3().setFromObject(model.group, true).min.y;
        expect(ground).toBeCloseTo(0, 3);
      }
    }
  }
  model.collapse(1, 1, true);
  expect(model.group.getObjectByName('face-shield')!.visible).toBe(false);
  expect(lids.visible).toBe(false);
});
