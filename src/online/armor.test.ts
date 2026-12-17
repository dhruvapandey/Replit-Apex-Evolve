import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createArmor } from './armor';
import { DELHI_SQUAD } from './squadRoles';

function paintColors(group: THREE.Group) {
  const colors = new Set<number>();
  const paint = new THREE.Color();
  for (const piece of group.children) {
    if (!(piece instanceof THREE.Mesh) || piece instanceof THREE.InstancedMesh || !piece.castShadow) continue;
    const attribute = piece.geometry.getAttribute('color');
    for (let i = 0; i < attribute.count; i += 3) colors.add(paint.fromBufferAttribute(attribute, i).getHex());
  }
  return colors;
}

describe('city vehicle model', () => {
  it('matches each specialist’s hull and turret stripes to its radar color', () => {
    for (const { id, name, color } of DELHI_SQUAD) {
      const tank = createArmor(false, id);
      expect(tank.group.name).toBe(name);
      for (const part of [tank.group, tank.turret]) {
        const colors = paintColors(part);
        expect(colors.has(new THREE.Color(color).getHex())).toBe(true);
        expect(colors.has(0x806655)).toBe(false);
      }
    }
    expect(paintColors(createArmor(true, 'p1').group).has(0x777960)).toBe(true);
    expect(paintColors(createArmor(false).group).has(0x806655)).toBe(true);
  });

  it.each([true, false])('keeps the chassis grounded and the moving gear batched (local: %s)', (local) => {
    const tank = createArmor(local);
    const parts = tank.group.children.filter((part) => part instanceof THREE.Mesh && part.castShadow);
    const bounds = new THREE.Box3();
    for (const part of parts) bounds.expandByObject(part);
    const size = bounds.getSize(new THREE.Vector3());
    expect(bounds.min.y).toBeCloseTo(0, 1);
    expect(size.x).toBeCloseTo(3.15, 1);
    expect(size.z).toBeCloseTo(5.2, 1);

    const gear = parts.filter((part) => part instanceof THREE.InstancedMesh);
    expect(gear).toHaveLength(2);
    tank.update(0, 1 / 60);
    const initial = gear.map((part) => part.instanceMatrix.version);
    tank.update(0, 1 / 60);
    expect(gear.map((part) => part.instanceMatrix.version)).toEqual(initial);
    tank.group.position.z -= 0.2;
    tank.update(0, 1 / 60);
    expect(gear.map((part) => part.instanceMatrix.version)).toEqual(initial.map((v) => v + 1));
    tank.group.rotation.y += 0.2;
    tank.update(0, 1 / 60);
    expect(gear.map((part) => part.instanceMatrix.version)).toEqual(initial.map((v) => v + 2));
  });
});
