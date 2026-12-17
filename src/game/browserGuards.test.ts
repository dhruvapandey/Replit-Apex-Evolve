import { describe, expect, it } from 'vitest';
import { installCombatBrowserGuards } from './browserGuards';

const nativeActions = ['mousedown', 'dblclick', 'selectstart', 'dragstart',
  'contextmenu', 'webkitmouseforcewillbegin', 'webkitmouseforcedown'];

describe('combat browser gesture guards', () => {
  it.each(nativeActions)('cancels native %s behavior during combat', type => {
    const surface = new EventTarget();
    const cleanup = installCombatBrowserGuards(surface, () => true);
    const event = new Event(type, { cancelable: true });
    surface.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    cleanup();
  });

  it('preserves the original mouse event for firing and capture handlers', () => {
    const surface = new EventTarget();
    const cleanup = installCombatBrowserGuards(surface, () => true);
    let shots = 0;
    surface.addEventListener('mousedown', () => { shots++; });
    surface.dispatchEvent(new Event('mousedown', { cancelable: true }));
    expect(shots).toBe(1);
    cleanup();
  });

  it('checks the current combat state instead of trapping menus after a round', () => {
    const surface = new EventTarget();
    let active = true;
    const cleanup = installCombatBrowserGuards(surface, () => active);
    active = false;
    for (const type of nativeActions) {
      const event = new Event(type, { cancelable: true });
      surface.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    cleanup();
  });

  it('leaves other surfaces and ordinary click handlers alone', () => {
    const surface = new EventTarget();
    const menu = new EventTarget();
    const cleanup = installCombatBrowserGuards(surface, () => true);
    const menuEvent = new Event('mousedown', { cancelable: true });
    const click = new Event('click', { cancelable: true });
    menu.dispatchEvent(menuEvent);
    surface.dispatchEvent(click);
    expect(menuEvent.defaultPrevented).toBe(false);
    expect(click.defaultPrevented).toBe(false);
    cleanup();
  });

  it('removes every listener when the arena is disposed', () => {
    const surface = new EventTarget();
    const cleanup = installCombatBrowserGuards(surface, () => true);
    cleanup();
    for (const type of nativeActions) {
      const event = new Event(type, { cancelable: true });
      surface.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
  });
});
