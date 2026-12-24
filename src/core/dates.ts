/** Calendar days as `YYYY-MM-DD`. Counted in UTC so clock changes can't add or lose one. */
export type Day = string;

const serial = (day: Day): number => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/** The date on this device's own calendar. */
export function localDay(now = new Date()): Day {
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export const numberOn = (day: Day, launch: Day): number => serial(day) - serial(launch) + 1;

export const dayOf = (number: number, launch: Day): Day =>
  new Date((serial(launch) + number - 1) * 86_400_000).toISOString().slice(0, 10);

export function formatDay(day: Day): string {
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(serial(day) * 86_400_000),
  );
}
