const SOON = 350;
const NEAR = 25;

/**
 * Stops tapping twice from zooming, which gets in the way of quick moves. Pinching still zooms. Styles
 * ask for this too, but iPhones don't always listen.
 */
export function noTapZoom(): void {
  const active = { passive: false } as const;
  const stop = (event: Event) => event.preventDefault();
  document.addEventListener('dblclick', stop, active);

  let fingers = 0;
  let start = { x: 0, y: 0 };
  document.addEventListener('touchstart', (event) => {
    fingers = Math.max(event.touches.length, event.touches.length > 1 ? fingers : 0);
    const { clientX: x, clientY: y } = event.changedTouches[0]!;
    start = { x, y };
  }, { passive: true });
  let last = { time: -Infinity, x: 0, y: 0 };
  document.addEventListener('touchend', (event) => {
    const { clientX: x, clientY: y } = event.changedTouches[0]!;
    // Pinches and drags aren't taps, so they're left alone.
    if (fingers > 1 || Math.hypot(x - start.x, y - start.y) > NEAR) {
      last.time = -Infinity;
      return;
    }
    const twice = event.timeStamp - last.time < SOON && Math.hypot(x - last.x, y - last.y) < NEAR;
    last = { time: event.timeStamp, x, y };
    // Not where it began: the screen may have changed under the finger, and that button is gone.
    const target = document.elementFromPoint(x, y);
    // Typing boxes need the real tap.
    if (!twice || !event.cancelable || !target || target.closest('textarea, input:not([type="checkbox"])')) return;
    // This stops the zoom, but the tap with it, so pass that on.
    stop(event);
    target.closest<HTMLElement>('button, a, summary, input')?.click();
  }, active);
}
