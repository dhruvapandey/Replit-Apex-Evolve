import { Mesh, Scene, Vector3, type InstancedBufferGeometry } from 'three';
import { expect, it } from 'vitest';
import { createDelhiEffects } from './delhiEffects';
import { emptyOnlineInput, type OnlineEvent } from './protocol';
import { OnlineSimulation } from './simulation';

function render() {
  const scene = new Scene();
  const effects = createDelhiEffects(scene, true);
  const [haze, light] = scene.children as Mesh<InstancedBufferGeometry>[];
  const camera = new Vector3();
  const frame = () => effects.update(1 / 30, camera, []);
  return { effects, haze, light, frame };
}

it('shows blood at a knife contact, not on a miss, then clears it for the next round', () => {
  const game = new OnlineSimulation('BLADE1', 'delhi', false, true);
  for (const id of ['p1', 'p2'] as const) {
    game.join(id, id);
    game.setReady(id, true);
  }
  game.step(3);
  const { effects, haze, frame } = render();
  const [player, rival] = game.state.players;
  const attack = { ...emptyOnlineInput(1), weapon: 'knife' as const, fire: true };
  game.setInput('p1', attack);
  game.step(0.6);
  game.state.events.forEach(effects.event);
  frame();
  expect(haze.visible).toBe(false);
  Object.assign(rival, { x: player.x, z: player.z - 1.6 });
  game.setInput('p1', { ...attack, seq: 2 });
  game.step(1 / 30);
  const hit = game.state.events.at(-1)!;
  expect(hit).toMatchObject({ kind: 'hurt', weapon: 'knife' });
  effects.event(hit);
  frame();
  expect(haze.geometry.instanceCount).toBeGreaterThan(1);
  const tint = haze.geometry.getAttribute('shade');
  expect(tint.getX(0)).toBeGreaterThan(tint.getY(0) * 4);
  const point = haze.geometry.getAttribute('originSize');
  expect(point.getZ(0)).toBeCloseTo(hit.z);
  effects.event({ ...hit, kind: 'round', player: undefined });
  frame();
  expect(haze.visible).toBe(false);
  effects.dispose();
});

it('leaves rifle and pistol impacts unchanged and fades the initial flash glint', () => {
  const { effects, haze, light, frame } = render();
  const hit: OnlineEvent = { id: 1, kind: 'hurt', x: 1, y: 1, z: 0 };
  for (const weapon of ['rifle', 'pistol'] as const) effects.event({ ...hit, weapon });
  frame();
  expect(haze.visible).toBe(false);
  expect(light.geometry.instanceCount).toBe(2);
  for (let i = 0; i < 4; i++) frame();
  effects.dazzle(new Vector3(), 5, false);
  frame();
  expect(light.visible).toBe(true);
  effects.dazzle(new Vector3(), 4, false);
  frame();
  expect(light.visible).toBe(false);
  effects.dispose();
});
