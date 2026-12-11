import { supabase } from './supabase';
import { getMyMemberRef } from './member';
import { offlineRead } from './readCache';
import { fmtShortRange } from '@/utils/plannedDates';
import { STATUS_GROUP, type Job, type JobStatus, type JobType } from '@/types';

type CalendarRow = {
  job_id: string;
  calendar_date: string;
  job_number: string | null;
  title: string | null;
  job_type: string;
  status: string;
  scheduled_date: string | null;
  scheduled_start_time: string | null;
  is_first_day: boolean;
  is_planned: boolean;
  is_worked: boolean;
  is_released: boolean;
  past_planned_end: boolean;
  customer_name: string | null;
  site_address: string | null;
};

export type CalendarDay = {
  date: string;
  planned: boolean;
  worked: boolean;
  released: boolean;
  pastPlannedEnd: boolean;
};

export type CalendarEntry = Job & { day?: CalendarDay };

const statusOf = (raw: string): JobStatus =>
  raw in STATUS_GROUP ? (raw as JobStatus) : 'approved';

const mapRow = (r: CalendarRow): CalendarEntry => ({
  id: r.job_id,
  title: r.title?.trim() || null,
  jobNumber: r.job_number,
  jobType: r.job_type as JobType,
  status: statusOf(r.status),
  rawStatus: r.status,
  scheduledDate: r.scheduled_date,
  scheduledStartTime: r.is_first_day ? r.scheduled_start_time : null,
  createdAt: '',
  updatedAt: '',
  customerId: null,
  customerName: r.customer_name,
  customerAddress: r.site_address,
  customerEircode: null,
  primaryMemberId: null,
  primaryMemberName: null,
  invoiceTotal: 0,
  lastActivityAt: null,
  day: {
    date: r.calendar_date.slice(0, 10),
    planned: r.is_planned,
    worked: r.is_worked,
    released: r.is_released,
    pastPlannedEnd: r.past_planned_end,
  },
});

export async function fetchCalendarJobs(
  from: string,
  to: string,
): Promise<CalendarEntry[]> {
  const me = await getMyMemberRef();
  return offlineRead(`calendarJobs:${me.id}:${from}:${to}`, async () => {
    const { data, error } = await supabase.rpc('list_calendar_jobs', {
      p_from: from,
      p_to: to,
      p_member_id: null,
      p_mine: true,
    });
    if (error) throw new Error(error.message);
    return ((data ?? []) as CalendarRow[]).map(mapRow);
  });
}

type ConflictRow = {
  business_member_id: string;
  member_name: string | null;
  kind: string;
  is_blocking: boolean;
  start_date: string;
  end_date: string | null;
  ref_id: string | null;
  ref_label: string | null;
};

export type BookingConflict = {
  key: string;
  memberId: string;
  blocking: boolean;
  message: string;
};

const conflictMessage = (r: ConflictRow) => {
  const name = r.member_name?.trim() || 'Someone on this job';
  const when = fmtShortRange(r.start_date, r.end_date);
  const label = r.ref_label?.trim();
  if (r.kind === 'leave') return `${name} is on ${label || 'leave'} ${when}.`;
  if (r.kind === 'leave_pending') {
    return `${name} has a pending leave request on ${when}.`;
  }
  return `${name} is also booked on ${label || 'another job'} (${when}).`;
};

export async function checkBookingConflicts(input: {
  start: string;
  end: string;
  memberIds: string[];
  jobId?: string;
}): Promise<BookingConflict[]> {
  const { data, error } = await supabase.rpc('check_job_booking_conflicts', {
    ...(input.jobId ? { p_job_id: input.jobId } : {}),
    p_start: input.start,
    p_end: input.end,
    p_member_ids: input.memberIds,
  });
  if (error) throw new Error(error.message);
  return ((data ?? []) as ConflictRow[])
    .map(r => ({
      key: `${r.business_member_id}:${r.kind}:${r.ref_id ?? ''}:${r.start_date}`,
      memberId: r.business_member_id,
      blocking: r.is_blocking,
      message: conflictMessage(r),
    }))
    .sort((a, b) => Number(b.blocking) - Number(a.blocking));
}

export const bookingError = (error: { code?: string; message: string }) =>
  error.code === '23514' || error.message.includes('invalid_date_range')
    ? new Error('End date can’t be before the start date.')
    : new Error(error.message);
