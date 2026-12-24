const SOON = 350;
const NEAR = 40;

/**
 * Stops tapping twice from zooming, which gets in the way of quick moves. Pinching still zooms. Styles
 * ask for this too, but iPhones don't always listen.
 */
export function noTapZoom(): void {
  const active = { passive: false } as const;
  const stop = (event: Event) => event.preventDefault();
  document.addEventListener('dblclick', stop, active);

  let fingers = 0;
  document.addEventListener('touchstart', (event) => (fingers = Math.max(fingers, event.touches.length)), { passive: true });
  let last = { time: -Infinity, x: 0, y: 0 };
  document.addEventListener('touchend', (event) => {
    if (fingers > 1) {
      // A pinch, not a tap.
      if (event.touches.length === 0) fingers = 0;
      last.time = -Infinity;
      return;
    }
    fingers = 0;
    const { clientX: x, clientY: y } = event.changedTouches[0]!;
    const twice = event.timeStamp - last.time < SOON && Math.hypot(x - last.x, y - last.y) < NEAR;
    last = { time: event.timeStamp, x, y };
    const target = event.target as Element;
    // Typing boxes need the real tap.
    if (!twice || !event.cancelable || target.closest('textarea, input:not([type="checkbox"])')) return;
    // This stops the zoom, but the tap with it, so pass that on.
    stop(event);
    target.closest<HTMLElement>('button, a, summary, input')?.click();
  }, active);
}
