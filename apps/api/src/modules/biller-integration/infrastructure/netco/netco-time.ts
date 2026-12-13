import type { NetCoBatchOptions } from '../../application/netco-batch.port.js';

export function businessDateAt(date: Date, timeZone: string): string {
  const parts = partsAt(date, timeZone);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function eligibleThroughDate(
  now: Date,
  options: Pick<NetCoBatchOptions, 'timeZone' | 'uploadTime'>,
): string {
  const parts = partsAt(now, options.timeZone);
  const localTime = `${parts.hour}:${parts.minute}`;
  const daysBack = localTime >= options.uploadTime ? 1 : 2;
  const [year, month, day] = [
    Number(parts.year),
    Number(parts.month),
    Number(parts.day),
  ];
  const eligible = new Date(Date.UTC(year, month - 1, day - daysBack));
  return eligible.toISOString().slice(0, 10);
}

function partsAt(date: Date, timeZone: string): Record<string, string> {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(
    parts
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value]),
  );
}
