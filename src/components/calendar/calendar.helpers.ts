import type { CalendarEntry } from '@/services/bookings';
import { dateKey } from '@/utils/datetime';
import {
  JOB_TYPE_LABEL,
  STATUS_GROUP,
  type Job,
  type JobStatus,
  type LeaveRequest,
} from '@/types';

export type CalendarMode = 'month' | 'week';

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const parseKey = (key: string) => new Date(`${key}T00:00:00`);

export const addDays = (key: string, n: number) => {
  const d = parseKey(key);
  d.setDate(d.getDate() + n);
  return dateKey(d);
};

export const mondayOf = (key: string) => {
  const d = parseKey(key);
  return addDays(key, -((d.getDay() + 6) % 7));
};

export const isWeekend = (key: string) => {
  const dow = parseKey(key).getDay();
  return dow === 0 || dow === 6;
};

export const addMonths = (key: string, n: number) => {
  const d = parseKey(key);
  const first = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return dateKey(
    new Date(
      first.getFullYear(),
      first.getMonth(),
      Math.min(d.getDate(), last),
    ),
  );
};

export const monthWeeks = (key: string): (string | null)[][] => {
  const d = parseKey(key);
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let i = 1; i <= days; i += 1) {
    cells.push(dateKey(new Date(d.getFullYear(), d.getMonth(), i)));
  }
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
};

export const weekKeys = (key: string) => {
  const start = mondayOf(key);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
};

const shortDate = (key: string, withYear = false) =>
  parseKey(key).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
  });

export const calendarHeading = (key: string, mode: CalendarMode) => {
  if (mode === 'month') {
    return parseKey(key).toLocaleDateString('en-GB', {
      month: 'long',
      year: 'numeric',
    });
  }
  const start = mondayOf(key);
  const end = addDays(start, 6);
  if (start.slice(0, 7) === end.slice(0, 7)) {
    return `${parseKey(start).getDate()}–${shortDate(end, true)}`;
  }
  return `${shortDate(start)} – ${shortDate(end, true)}`;
};

export const leaveRange = (leave: LeaveRequest) =>
  `${shortDate(leave.startDate)} – ${shortDate(leave.endDate, true)}`;

export const leaveByDay = (leaves: LeaveRequest[]) => {
  const map = new Map<string, LeaveRequest>();
  for (const leave of leaves) {
    for (
      let key = leave.startDate;
      key <= leave.endDate;
      key = addDays(key, 1)
    ) {
      map.set(key, leave);
    }
  }
  return map;
};

export const jobName = (job: Job) =>
  job.title || job.customerName || JOB_TYPE_LABEL[job.jobType];

export type StatusTone = 'scheduled' | 'done' | 'live' | 'muted';

export const jobStatus = (job: Job): { label: string; tone: StatusTone } => {
  const labels: Record<JobStatus, string> = {
    scheduled: job.scheduledDate ? 'Scheduled' : 'Unscheduled',
    active: 'Live',
    paused: 'Paused',
    awaiting_review: 'In review',
    approved: 'Completed',
    downloaded: 'Completed',
    paid: 'Completed',
    cancelled: 'Cancelled',
  };
  const group = STATUS_GROUP[job.status];
  const tone: StatusTone =
    group === 'done'
      ? 'done'
      : group === 'live' || group === 'paused'
      ? 'live'
      : group === 'upcoming'
      ? 'scheduled'
      : 'muted';
  if (job.rawStatus === 'suspended') return { label: 'Suspended', tone: 'muted' };
  return { label: labels[job.status], tone };
};

export const dayTags = (job: CalendarEntry): string[] => {
  const { day } = job;
  if (!day || day.released) return [];
  return [
    day.worked ? (day.planned ? 'Worked' : 'Worked outside plan') : null,
    day.pastPlannedEnd ? 'Past planned end' : null,
  ].filter((t): t is string => !!t);
};

export const calendarRange = (month: string) => {
  const first = `${month}-01`;
  const last = addDays(addMonths(first, 1), -1);
  return { from: mondayOf(first), to: addDays(mondayOf(last), 6) };
};

export const byStartTime = (a: Job, b: Job) =>
  (a.scheduledStartTime ?? '').localeCompare(b.scheduledStartTime ?? '');
