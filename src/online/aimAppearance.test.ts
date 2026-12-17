import { describe, expect, it } from 'vitest';
import { onlineAimAppearance } from './aimAppearance';

describe('online weapon aim appearance', () => {
  it('preserves the compact teal cannon pointer and marker', () => {
    expect(onlineAimAppearance('cannon')).toEqual({
      cursor: 'crosshair', color: 0x9affea, markerScale: 1,
    });
  });

  it('gives mortar a visibly different amber circular cursor and larger marker', () => {
    const cannon = onlineAimAppearance('cannon');
    const mortar = onlineAimAppearance('mortar');
    expect(mortar.cursor).not.toBe(cannon.cursor);
    expect(mortar.color).toBe(0xffad45);
    expect(mortar.markerScale).toBe(5);
  });

  it('reuses stable immutable appearances instead of regenerating them per frame', () => {
    for (const weapon of ['cannon', 'mortar'] as const) {
      const appearance = onlineAimAppearance(weapon);
      expect(onlineAimAppearance(weapon)).toBe(appearance);
      expect(Object.isFrozen(appearance)).toBe(true);
    }
    expect(onlineAimAppearance('cannon')).not.toBe(onlineAimAppearance('mortar'));
  });

  it('centers the 40px SVG cursor on the exact 20 / 20 hotspot with a crosshair fallback', () => {
    const cursor = onlineAimAppearance('mortar').cursor;
    const match = cursor.match(/^url\("data:image\/svg\+xml,([^"]+)"\) 20 20, crosshair$/);
    expect(match).not.toBeNull();
    const svg = decodeURIComponent(match![1]);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('width="40" height="40" viewBox="0 0 40 40"');
    expect(svg).toContain('<circle cx="20" cy="20" r="12" fill="none" stroke="#ffad45"');
    expect(svg).toContain('<circle cx="20" cy="20" r="2" fill="#ffad45"');
    expect(svg).toContain('<path d="M20 2v8 M20 30v8 M2 20h8 M30 20h8"');
  });

  it('uses only self-contained inert SVG shapes, never scripts or external resources', () => {
    const encoded = onlineAimAppearance('mortar').cursor.match(/data:image\/svg\+xml,([^"]+)/)![1];
    const svg = decodeURIComponent(encoded);
    const tags = Array.from(svg.matchAll(/<\/?([A-Za-z][\w:-]*)\b/g), match => match[1]);
    expect(tags.length).toBeGreaterThan(2);
    expect(tags.every(tag => ['svg', 'circle', 'path'].includes(tag))).toBe(true);
    expect(svg).not.toMatch(/\b(?:href|style|filter|on\w+)\s*=/i);
    expect(svg).not.toContain('<!');
  });
});
