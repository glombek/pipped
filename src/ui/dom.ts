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

export const still = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, still() ? 0 : ms));
