/** Keep combat clicks from becoming native selection, drag, or Look Up gestures.
 * Never stop propagation: the same mousedown must still aim, capture, and fire.
 * WebKit exposes a cancellable Force Touch event; other browsers may leave
 * macOS-level trackpad gestures outside the page's control.
 */
export function installCombatBrowserGuards(surface: EventTarget, isActive: () => boolean) {
  const events = [
    'mousedown',
    'dblclick',
    'selectstart',
    'dragstart',
    'contextmenu',
    'webkitmouseforcewillbegin',
    'webkitmouseforcedown',
  ];
  const preventNativeAction = (event: Event) => {
    if (isActive() && event.cancelable) event.preventDefault();
  };
  const options = { capture: true, passive: false };
  for (const name of events) {
    surface.addEventListener(name, preventNativeAction, options);
  }
  return () => {
    for (const name of events) surface.removeEventListener(name, preventNativeAction, options);
  };
}
