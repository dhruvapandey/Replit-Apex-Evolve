import { describe, expect, it } from 'vitest';
import { stickVector, TouchContacts } from './touchInput';

describe('phone joystick', () => {
  it('filters thumb drift and preserves analog speed and direction', () => {
    expect(stickVector(2, 2, 40)).toMatchObject({ x: 0, z: 0, sprint: false });
    const partial = stickVector(0, -20, 40);
    expect(partial.z).toBeGreaterThan(-1);
    expect(partial.z).toBeLessThan(0);
    expect(partial.sprint).toBe(false);
  });

  it('allows a full walk before sprint and clamps diagonal overshoot', () => {
    expect(stickVector(32, 0, 40)).toMatchObject({ x: 1, z: 0, sprint: false });
    const diagonal = stickVector(-120, 160, 40);
    expect(diagonal.sprint).toBe(true);
    expect(diagonal.x).toBeCloseTo(-0.6);
    expect(diagonal.z).toBeCloseTo(0.8);
    expect(Math.hypot(diagonal.knobX, diagonal.knobY)).toBeCloseTo(1);
  });
});

describe('simultaneous contacts', () => {
  it('keeps the stick active after fire releases, and ignores duplicate capture loss', () => {
    const fingers = new TouchContacts();
    fingers.start('drive', 1, 0, 0);
    fingers.start('fire', 2, 100, 100);
    expect(fingers.move('fire', 2, 120, 93)).toEqual({ dx: 20, dy: -7 });
    expect(fingers.end('fire', 2)).toBe(true);
    expect(fingers.end('fire', 2)).toBe(false);
    expect(fingers.move('drive', 1, -5, 8)).toEqual({ dx: -5, dy: 8 });
  });

  it('does not let a second thumb steal aim or a cancelled gesture affect a new one', () => {
    const fingers = new TouchContacts();
    fingers.start('look', 12, 300, 40);
    expect(fingers.start('look', 13, 99, 90)).toBe(false);
    expect(fingers.end('look', 13)).toBe(false);
    expect(fingers.move('look', 12, 301, 40)?.dx).toBe(1);
    fingers.end('look', 12);
    expect(fingers.start('look', 14, 100, 100)).toBe(true);
    expect(fingers.move('look', 12, 350, 300)).toBeUndefined();
    expect(fingers.move('look', 14, 100, 100)).toEqual({ dx: 0, dy: 0 });
  });
});
