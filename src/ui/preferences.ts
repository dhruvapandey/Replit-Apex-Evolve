export type Preferences = { muted: boolean; scale: number; sensitivity: number };
export function readSettings(): Preferences {
  try {
    const prefs = JSON.parse(localStorage.getItem('apex:controls') || '{}');
    return {
      muted: prefs.muted === true,
      scale: [0.75, 1, 1.5].includes(prefs.scale) ? prefs.scale : 1,
      sensitivity: Math.min(2, Math.max(0.25, Number(prefs.sensitivity) || 1)),
    };
  } catch {
    return { muted: false, scale: 1, sensitivity: 1 };
  }
}
