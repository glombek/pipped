type Child = Node | string | false | null | undefined;
type Props = Record<string, string | number | boolean | EventListener | undefined>;

/** Builds an element. Children are always text or nodes, never parsed as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (typeof value === 'function') el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  el.append(...children.filter((c): c is Node | string => typeof c === 'string' || c instanceof Node));
  return el;
}

/** Only for drawings written in this app. */
export function drawing(svg: string): SVGSVGElement {
  const holder = document.createElement('template');
  holder.innerHTML = svg;
  return holder.content.firstElementChild as SVGSVGElement;
}

/**
 * A small buzz under the finger. iPhones can't vibrate from a web page, but their switches tick when
 * touched, so there `el` gets an invisible one on top. It has to be a real tap: Apple closed the
 * scripted version in iOS 26.5. `tapped` runs once either way.
 */
export function buzzing(el: HTMLElement, tapped: () => void): HTMLInputElement | undefined {
  if (!('switch' in HTMLInputElement.prototype) || navigator.maxTouchPoints === 0) {
    el.addEventListener('click', () => {
      navigator.vibrate?.(12);
      tapped();
    });
    return undefined;
  }
  // The button underneath is still what the keyboard and screen readers use.
  el.addEventListener('click', tapped);
  const toggle = h('input', { type: 'checkbox', switch: true, class: 'tick', tabindex: -1, 'aria-hidden': 'true' });
  let from: { x: number; y: number } | undefined;
  let done = true;
  const once = () => {
    if (done) return;
    done = true;
    tapped();
  };
  toggle.addEventListener('pointerdown', ({ clientX: x, clientY: y }) => {
    from = { x, y };
    done = false;
  });
  // Lets the switch finish, tick included, before anything about it changes.
  toggle.addEventListener('change', () => setTimeout(once));
  // Safari takes a finger that slips a little as a drag, and then the switch never changes.
  toggle.addEventListener('pointerup', ({ clientX: x, clientY: y }) => {
    if (from && Math.hypot(x - from.x, y - from.y) < 20) setTimeout(once, 80);
  });
  return toggle;
}

export const still = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, still() ? 0 : ms));
