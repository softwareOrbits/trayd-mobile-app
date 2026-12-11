import { MONTHS_SHORT } from './constants';
import { dateKey, fmtDateWeekday, weekdayShort } from './datetime';

const dayMonth = (iso: string) => {
  const [, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS_SHORT[m - 1]}`;
};

export const isRange = (start?: string | null, end?: string | null) =>
  !!start && !!end && end > start;

export const fmtPlannedRange = (
  start: string | null | undefined,
  end: string | null | undefined,
): string | null => {
  if (!start) return null;
  if (!isRange(start, end)) return fmtDateWeekday(start);
  const last = end as string;
  const year = Number(last.slice(0, 4));
  const suffix = year === new Date().getFullYear() ? '' : ` ${year}`;
  return `${weekdayShort(start)} ${dayMonth(start)} – ${weekdayShort(last)} ${dayMonth(last)}${suffix}`;
};

export const fmtShortRange = (start: string, end: string | null | undefined) => {
  if (!isRange(start, end)) return dayMonth(start);
  const last = end as string;
  return start.slice(0, 7) === last.slice(0, 7)
    ? `${Number(start.slice(8, 10))}–${dayMonth(last)}`
    : `${dayMonth(start)} – ${dayMonth(last)}`;
};

export const overdueEnd = (job: {
  status: string;
  finishedAt: string | null;
  scheduledDate: string | null;
  scheduledEndDate?: string | null;
  pastPlannedEnd?: boolean;
}): string | null => {
  if (job.status === 'cancelled') return null;
  const end = job.scheduledEndDate;
  if (job.finishedAt) {
    return end && dateKey(new Date(job.finishedAt)) > end ? end : null;
  }
  return job.pastPlannedEnd ? end ?? job.scheduledDate : null;
};

export const fmtPlannedEnd = (end: string, finishedAt?: string | null) => {
  const at = finishedAt ? new Date(finishedAt) : new Date();
  const [y, m, d] = end.slice(0, 10).split('-').map(Number);
  const over = Math.round(
    (Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) -
      Date.UTC(y, m - 1, d)) /
      86_400_000,
  );
  const due = `Planned to end ${weekdayShort(end)} ${dayMonth(end)}`;
  if (over <= 0) return due;
  const days = `${over} day${over === 1 ? '' : 's'}`;
  return finishedAt ? `${due} · finished ${days} late` : `${due} · ${days} over`;
};
