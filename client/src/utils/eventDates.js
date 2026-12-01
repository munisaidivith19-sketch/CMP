import { format } from 'date-fns';

/**
 * Every local calendar day a multi-day event runs, as yyyy-MM-dd (at most 30).
 * Uses the browser's time zone, so a late-evening start never shifts a day as
 * a UTC conversion would. Without both dates there is nothing to list.
 */
export function eventDateKeys(startDate, endDate) {
  if (!startDate || !endDate) return [];
  const start = new Date(startDate);
  start.setHours(0, 0, 0, 0);
  const end = new Date(endDate);
  end.setHours(0, 0, 0, 0);
  const dates = [];
  for (let i = 0; i < 30; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    if (d > end) break;
    dates.push(format(d, 'yyyy-MM-dd'));
  }
  return dates.length > 0 ? dates : [format(new Date(startDate), 'yyyy-MM-dd')];
}
