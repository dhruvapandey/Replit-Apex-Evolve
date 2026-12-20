export type TouchAction = 'camera' | 'weapon' | 'center' | 'smoke' | 'flash' | 'pause'
  | 'reload' | 'jump' | 'ads' | 'crouch' | 'rifle' | 'pistol' | 'knife' | 'bazooka' | 'carry' | 'suppress';
export type TouchHandlers = {
  drive: (x: number, z: number, sprint: boolean) => void;
  look: (dx: number, dy: number, x: number, y: number, firing: boolean) => void;
  fire: (held: boolean) => void;
  action: (action: TouchAction) => void;
};

// The first few pixels absorb drift. Leave travel above full walk speed for sprint.
export function stickVector(x: number, y: number, radius: number) {
  const length = Math.hypot(x, y);
  const travel = length / Math.max(1, radius);
  const speed = Math.max(0, Math.min(1, (travel - 0.12) / 0.62));
  const distance = Math.min(1, travel);
  const ux = length ? x / length : 0;
  const uy = length ? y / length : 0;
  return { x: ux * speed, z: uy * speed, sprint: travel >= 0.9,
    knobX: ux * distance, knobY: uy * distance };
}

// Keep one owner per gesture, even when fingers cross onto another control.
type Gesture = 'drive' | 'look' | 'fire';
type Contact = { id: number; x: number; y: number };
export class TouchContacts {
  private fingers: Partial<Record<Gesture, Contact>> = {};

  start(key: Gesture, id: number, x: number, y: number) {
    if (this.fingers[key]) return false;
    this.fingers[key] = { id, x, y };
    return true;
  }

  move(key: Gesture, id: number, x: number, y: number) {
    const finger = this.fingers[key];
    if (finger?.id !== id) return;
    const delta = { dx: x - finger.x, dy: y - finger.y };
    finger.x = x;
    finger.y = y;
    return delta;
  }

  end(key: Gesture, id: number) {
    if (this.fingers[key]?.id !== id) return false;
    delete this.fingers[key];
    return true;
  }
}
