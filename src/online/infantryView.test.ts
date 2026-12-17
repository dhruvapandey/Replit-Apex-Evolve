import { describe, expect, it } from 'vitest';
import { Ray, Vector3 } from 'three';
import { cannonDirectionForAngles } from '../game/cannon';
import { ADS_ZOOM, infantryLook, mouseLook, shoulderAim } from './mouseAim';
import { emptyOnlineInput } from './protocol';
import { OnlineSimulation, predictOnlineMovement, soldierIntersection } from './simulation';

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
