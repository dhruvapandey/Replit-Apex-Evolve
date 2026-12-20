import { describe, expect, it } from 'vitest';
import { Ray, Scene, Vector3 } from 'three';
import { cannonDirectionForAngles } from '../game/cannon';
import { ADS_ZOOM, infantryLook, mouseLook, shoulderAim } from './mouseAim';
import { emptyOnlineInput } from './protocol';
import { createInfantryView } from './infantryView';
import { OnlineSimulation, predictOnlineMovement, soldierIntersection } from './simulation';

it('recruits one model per new specialist and moves a carried casualty to the drop spot', () => {
  const game = new OnlineSimulation('POST01', 'delhi', true, true);
  game.join('p1', 'You');
  const body = { ...game.state.players[0], id: 'p10' as const, lives: 0, x: -80, z: 34 };
  const host = { querySelector: () => null } as unknown as HTMLElement;
  const view = createInfantryView(new Scene(), host, 'p1', ['p1'], true);
  try {
    const model = view.group(body.id);
    expect(view.group(body.id)).toBe(model);
    view.sync(game.state);
    view.fallen(body, 2);
    expect(model.visible).toBe(true);
    game.state.carrying = body.id;
    view.sync(game.state);
    view.fallen(body, 0.016);
    expect(model.visible).toBe(false);
    delete game.state.carrying;
    body.z = 51;
    view.sync(game.state);
    view.fallen(body, 0.016);
    expect(model.visible).toBe(true);
    expect(model.position.z).toBeCloseTo(body.z, 0);
  } finally {
    view.dispose();
  }
});

describe('infantry sights', () => {
  it('preserves hip-fire sensitivity and scales both axes with optic magnification', () => {
    const hip = infantryLook(0, 0, 284, 136, 1.2, 1);
    const scoped = infantryLook(0, 0, 284, 136, 1.2, ADS_ZOOM);
    expect(hip).toEqual(mouseLook(0, 0, 284, 136, 1.2, false, false));
    expect(scoped.pitch * ADS_ZOOM).toBeCloseTo(hip.pitch);
    expect(scoped.yaw * ADS_ZOOM).toBeCloseTo(hip.yaw);
  });

  it('predicts one jump impulse and replays pending movement at the acknowledged vertical velocity', () => {
    const game = new OnlineSimulation('123456', 'delhi', false, true);
    game.join('p1', 'First');
    game.join('p2', 'Second');
    game.setReady('p1', true);
    game.setReady('p2', true);
    game.step(3);
    let predicted = game.snapshot().players[0];
    const frames = Array.from({ length: 12 }, (_, i) => ({
      ...emptyOnlineInput(i + 1), weapon: 'rifle' as const, jump: i === 0, moveZ: -1,
    }));
    frames.forEach((input, i) => {
      predicted = predictOnlineMovement(predicted, input, [], 'delhi', 1 / 60);
      game.setInput('p1', input);
      if (i % 2) game.step(1 / 30);
    });
    const authoritative = game.snapshot().players[0];
    expect(predicted.y).toBeGreaterThan(0);
    expect(predicted.y).toBeCloseTo(authoritative.y);
    expect(predicted.infantry!.vy).toBeCloseTo(authoritative.infantry!.vy);
    expect(predicted.z).toBeCloseTo(authoritative.z);
  });

  it('converges a shoulder shot at eye height on the centered target', () => {
    const game = new OnlineSimulation('123456', 'delhi', false, true);
    game.join('p1', 'First');
    game.join('p2', 'Second');
    const { players } = game.state;
    const eye = new Vector3(-80, 1.65, 126);
    const camera = eye.clone().add(new Vector3(0.68, 0.48, 3.1));
    for (const distance of [3, 12, 40]) {
      const target = players[1];
      target.x = eye.x + 0.68;
      target.z = eye.z - distance;
      const head = new Vector3(target.x, 1.65, target.z);
      const ray = new Ray(camera, head.sub(camera).normalize());
      const aim = shoulderAim(ray, eye, [], players, 'p1');
      const direction = cannonDirectionForAngles(aim.yaw, aim.pitch);
      const endpoint = eye.clone().addScaledVector(direction, 100);
      expect(soldierIntersection(eye, endpoint, target)?.headshot).toBe(true);
    }
  });
});
