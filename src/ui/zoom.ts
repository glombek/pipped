const SOON = 350;
const NEAR = 25;
const BUTTON = 'button, a, summary';

/**
 * Presses buttons itself when a finger lifts, as browsers can drop a press when the finger slips a
 * little, or while waiting to see if a second tap follows. It also stops tapping twice from zooming:
 * styles ask for that too, but iPhones don't always listen. Pinching still zooms.
 */
export function steadyTaps(): void {
  const active = { passive: false } as const;
  const stop = (event: Event) => event.preventDefault();
  document.addEventListener('dblclick', stop, active);

  let fingers = 0;
  let start = { x: 0, y: 0, scroll: 0, coasting: false };
  let last = { time: -Infinity, x: 0, y: 0 };
  let scrolled = -Infinity;
  /** When a button was pressed here without being able to hold back the browser's own press. */
  let pressed = -Infinity;

  document.addEventListener('scroll', (event) => (scrolled = event.timeStamp), { passive: true, capture: true });
  document.addEventListener('touchstart', (event) => {
    fingers = Math.max(event.touches.length, event.touches.length > 1 ? fingers : 0);
    const { clientX: x, clientY: y } = event.changedTouches[0]!;
    start = { x, y, scroll: scrollY, coasting: event.timeStamp - scrolled < 100 };
  }, { passive: true });

  document.addEventListener('touchend', (event) => {
    const { clientX: x, clientY: y } = event.changedTouches[0]!;
    const long = document.documentElement.scrollHeight > innerHeight + 1;
    // Pinches, drags and scrolling aren't taps, and nor is stopping a page that's still scrolling.
    if (fingers > 1 || Math.hypot(x - start.x, y - start.y) > NEAR || (long && (start.coasting || scrollY !== start.scroll))) {
      last.time = -Infinity;
      return;
    }
    const twice = event.timeStamp - last.time < SOON && Math.hypot(x - last.x, y - last.y) < NEAR;
    last = { time: event.timeStamp, x, y };

    const from = event.target as Element;
    // Typing boxes need the real tap.
    if (from.closest('textarea, input:not([type="checkbox"])')) return;
    // So does an iPhone switch, to be felt, unless it would zoom.
    const target = from.closest<HTMLElement>(twice ? `${BUTTON}, input` : BUTTON);
    if (event.cancelable && (target || twice)) stop(event);
    else pressed = target ? event.timeStamp : -Infinity;
    // Only if the finger is still on it, and it's still there.
    if (target?.contains(document.elementFromPoint(x, y))) target.click();
  }, active);

  document.addEventListener('click', (event) => {
    if (!event.isTrusted || event.timeStamp - pressed > SOON) return;
    stop(event);
    event.stopImmediatePropagation();
  }, { capture: true });
}
