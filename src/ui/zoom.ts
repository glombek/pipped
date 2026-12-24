const SOON = 350;
const NEAR = 40;

/**
 * Keeps the page at one size. Styles and the viewport tag ask for this too, but iPhones don't always
 * listen: Safari ignores the tag, and has to be stopped from pinching and double-tap zooming itself.
 */
export function holdSize(): void {
  const active = { passive: false } as const;
  const stop = (event: Event) => event.preventDefault();
  for (const pinch of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(pinch, stop, active);
  document.addEventListener('touchmove', (event) => event.touches.length > 1 && event.cancelable && stop(event), active);

  let last = { time: -Infinity, x: 0, y: 0 };
  document.addEventListener('touchend', (event) => {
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
