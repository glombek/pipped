import { h } from './dom.ts';
import type { Shell } from './shell.ts';
import { steadyTaps } from './zoom.ts';

/** Starts a game on its page, and offers new versions of the app when they arrive. */
export function boot(Game: new (root: HTMLElement, base: string) => Shell): void {
  steadyTaps();
  const root = document.querySelector<HTMLElement>('#app')!;
  const base = root.dataset.base!;
  const app = new Game(root, base);
  void app.start();
  if (import.meta.env.PROD && 'serviceWorker' in navigator) void keepUpdated(app, base);
}

async function keepUpdated(app: Shell, base: string): Promise<void> {
  const registration = await navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch(() => undefined);
  if (!registration) return;

  let bar: HTMLElement | undefined;
  /** Offers a waiting version, but never during a round. */
  const offer = () => {
    const waiting = registration.waiting;
    if (app.busy || !waiting) {
      bar?.remove();
      bar = undefined;
      return;
    }
    if (bar) return;
    const update = () => {
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
      registration.waiting?.postMessage('update');
      // Another tab may have switched already, or the browser may not say when it has.
      setTimeout(() => location.reload(), registration.waiting ? 2000 : 0);
    };
    bar = h('div', { class: 'update', role: 'status' }, 'A new version is ready', h('button', { type: 'button', onclick: update }, 'Update'));
    document.body.append(bar);
  };
  app.onScreen = offer;
  registration.addEventListener('updatefound', () => {
    const installing = registration.installing;
    installing?.addEventListener('statechange', () => {
      // With no earlier version in charge, this is a first visit and there is nothing to update.
      if (installing.state === 'installed' && navigator.serviceWorker.controller) offer();
    });
  });
  if (navigator.serviceWorker.controller) offer();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void registration.update().catch(() => undefined);
  });
}
