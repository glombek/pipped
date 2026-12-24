import { App } from './app.ts';
import { h } from './dom.ts';

const root = document.querySelector<HTMLElement>('#app')!;
const base = root.dataset.base!;
const app = new App(root, base);
void app.start();

if (import.meta.env.PROD && 'serviceWorker' in navigator) void keepUpdated();

async function keepUpdated(): Promise<void> {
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
