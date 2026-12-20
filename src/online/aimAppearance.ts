import type { OnlineWeapon } from './protocol';

type OnlineAimAppearance = { cursor: string; color: number; markerScale: number };

// Encode once, not per pointer event/frame. The SVG contains only local shapes;
// its center matches the CSS cursor's exact 20px / 20px aiming hotspot.
const MORTAR_CURSOR_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">'
  + '<circle cx="20" cy="20" r="12" fill="none" stroke="#071b19" stroke-width="5"/>'
  + '<circle cx="20" cy="20" r="12" fill="none" stroke="#ffad45" stroke-width="2"/>'
  + '<path d="M20 2v8 M20 30v8 M2 20h8 M30 20h8" fill="none" stroke="#071b19" stroke-width="4"/>'
  + '<path d="M20 2v8 M20 30v8 M2 20h8 M30 20h8" fill="none" stroke="#ffad45" stroke-width="2"/>'
  + '<circle cx="20" cy="20" r="2" fill="#ffad45"/>'
  + '</svg>';
const MORTAR_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(MORTAR_CURSOR_SVG)}") 20 20, crosshair`;

const APPEARANCES: Record<OnlineWeapon, OnlineAimAppearance> = Object.freeze({
  rifle: Object.freeze({ cursor: 'none', color: 0xfff6d6, markerScale: 1 }),
  bazooka: Object.freeze({ cursor: 'none', color: 0xffad45, markerScale: 1.4 }),
  pistol: Object.freeze({ cursor: 'none', color: 0xfff6d6, markerScale: 1 }),
  knife: Object.freeze({ cursor: 'none', color: 0xfff6d6, markerScale: 1 }),
  cannon: Object.freeze({ cursor: 'crosshair', color: 0x9affea, markerScale: 1 }),
  mortar: Object.freeze({ cursor: MORTAR_CURSOR, color: 0xffad45, markerScale: 5 }),
});

export function onlineAimAppearance(weapon: OnlineWeapon): OnlineAimAppearance {
  return APPEARANCES[weapon];
}
