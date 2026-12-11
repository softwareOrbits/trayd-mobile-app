import { supabase } from './supabase';
import { getMyMemberRef } from './member';
import { num } from './rows';
import { todayKey } from '@/utils/datetime';
import { base64ToUint8Array } from '@/utils/base64';
import { imageExtFromType, imageMimeFromType } from '@/utils/image';
import { uuidv4 } from '@/utils/uuid';
import { offlineRead } from './readCache';
import { bookingError, fetchCalendarJobs } from './bookings';
import { loadJobCache } from './jobCache';
import { isOnline } from '@/offline/connectivity';
import type { Job, JobDetail, JobStatus, JobType, ListPage } from '@/types';

type ListRow = {
  id: string;
  title?: string | null;
  job_number: string | null;
  job_type: string;
  status: string;
  raw_job_status: string;
  scheduled_date: string | null;
  scheduled_start_time: string | null;
  created_at: string;
  updated_at: string;
  customer_id: string | null;
  customer_name: string | null;
  customer_address: string | null;
  customer_eircode: string | null;
  primary_member_id: string | null;
  primary_member_name: string | null;
  invoice_total: number | string | null;
  last_activity_at: string | null;
  total_count: number;
};

type DetailRow = ListRow & {
  started_at: string | null;
  finished_at: string | null;
  employer_note: string | null;
  is_callout: boolean;
  total_hours: number | string | null;
  summary: string | null;
  created_by_member_id: string | null;
  created_by_name: string | null;
  customer_phone: string | null;
  customer_email: string | null;
  customer_eircode: string | null;
  primary_member_role: string | null;
};

const mapList = (r: ListRow): Job => ({
  id: r.id,
  title: r.title?.trim() || null,
  jobNumber: r.job_number,
  jobType: r.job_type as JobType,
  status: r.status as JobStatus,
  rawStatus: r.raw_job_status,
  scheduledDate: r.scheduled_date,
  scheduledStartTime: r.scheduled_start_time,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  customerId: r.customer_id,
  customerName: r.customer_name,
  customerAddress: r.customer_address,
  customerEircode: r.customer_eircode ?? null,
  primaryMemberId: r.primary_member_id,
  primaryMemberName: r.primary_member_name,
  invoiceTotal: num(r.invoice_total),
  lastActivityAt: r.last_activity_at,
});

const mapDetail = (r: DetailRow): JobDetail => ({
  id: r.id,
  title: r.title?.trim() || null,
  jobNumber: r.job_number,
  jobType: r.job_type as JobType,
  status: r.status as JobStatus,
  rawStatus: r.raw_job_status,
  scheduledDate: r.scheduled_date,
  scheduledStartTime: r.scheduled_start_time,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
  employerNote: r.employer_note,
  isCallout: r.is_callout,
  totalHours: r.total_hours == null ? null : num(r.total_hours),
  summary: r.summary,
  createdById: r.created_by_member_id ?? null,
  createdByName: r.created_by_name,
  customerId: r.customer_id,
  customerName: r.customer_name,
  customerPhone: r.customer_phone,
  customerEmail: r.customer_email,
  customerAddress: r.customer_address,
  customerEircode: r.customer_eircode,
  primaryMemberId: r.primary_member_id,
  primaryMemberName: r.primary_member_name,
  primaryMemberRole: r.primary_member_role,
  invoiceTotal: num(r.invoice_total),
});

/** Jobs where the signed-in employee is the primary assignee. */
export async function fetchMyJobs(page?: ListPage): Promise<Job[]> {
  const me = await getMyMemberRef();
  const { data, error } = await supabase.rpc('list_jobs', {
    p_tab: 'all',
    p_search: null,
    p_employee_id: me.id,
    p_customer_id: null,
    p_type: null,
    p_from: null,
    p_to: null,
    p_limit: page?.limit ?? 100,
    p_offset: page?.offset ?? 0,
  });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as ListRow[];
  const missing = rows.filter(r => !('title' in r)).map(r => r.id);
  if (missing.length) {
    const { data: titled, error: titleError } = await supabase
      .from('jobs')
      .select('id, title')
      .in('id', missing);
    if (titleError) {
      console.warn('Could not load job titles:', titleError.message);
    } else {
      const byId = new Map(
        ((titled ?? []) as { id: string; title: string | null }[]).map(t => [
          t.id,
          t.title,
        ]),
      );
      rows.forEach(r => {
        if (byId.has(r.id)) r.title = byId.get(r.id) ?? null;
      });
    }
  }
  return rows.map(mapList);
}

/** Earliest non-cancelled job scheduled for today — the day-start nudge target. */
export async function fetchFirstJobIdToday(): Promise<string | null> {
  const today = todayKey();
  const jobs = await fetchCalendarJobs(today, today);
  const first = jobs
    .filter(
      j => j.day?.planned && !j.day.released && j.status !== 'cancelled',
    )
    .sort((a, b) =>
      (a.scheduledStartTime ?? '99').localeCompare(b.scheduledStartTime ?? '99'),
    )[0];
  return first?.id ?? null;
}

/** Full detail for a single job. */
export async function fetchJobDetail(id: string): Promise<JobDetail> {
  return offlineRead(`jobDetail:${id}`, async () => {
    const { data, error } = await supabase.rpc('get_job_detail', { p_id: id });
    if (error) throw new Error(error.message);
    const row = (Array.isArray(data) ? data[0] : data) as DetailRow | undefined;
    if (!row) throw new Error('Job not found');
    const { data: plan, error: planError } = await supabase
      .from('jobs')
      .select('scheduled_end_date, past_planned_end')
      .eq('id', id)
      .maybeSingle();
    if (planError) {
      console.warn('Could not load planned dates:', planError.message);
    }
    const dates = plan as {
      scheduled_end_date: string | null;
      past_planned_end: boolean | null;
    } | null;
    return {
      ...mapDetail(row),
      scheduledEndDate: dates?.scheduled_end_date ?? null,
      pastPlannedEnd: dates?.past_planned_end === true,
    };
  });
}

export type JobSiteContact = {
  siteAddress: string | null;
  siteEircode: string | null;
  customerName: string | null;
  customerPhone: string | null;
  customerEmail: string | null;
};

type SiteContactRow = {
  site_address: string | null;
  site_eircode: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  customer_email: string | null;
};

const blankToNull = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);

export async function fetchJobSiteContact(
  jobId: string,
): Promise<JobSiteContact | null> {
  return offlineRead(`jobSiteContact:${jobId}`, async () => {
    const { data, error } = await supabase.rpc('get_job_site_contact', {
      p_job_id: jobId,
    });
    if (error) {
      const text = `${error.code ?? ''} ${error.message ?? ''}`;
      if (/42501|P0002|not_assigned|job_not_found/.test(text)) return null;
      throw new Error(error.message);
    }
    const row = (Array.isArray(data) ? data[0] : data) as SiteContactRow | undefined;
    if (!row) return null;
    return {
      siteAddress: blankToNull(row.site_address),
      siteEircode: blankToNull(row.site_eircode)?.toUpperCase() ?? null,
      customerName: blankToNull(row.customer_name),
      customerPhone: blankToNull(row.customer_phone),
      customerEmail: blankToNull(row.customer_email),
    };
  });
}

/**
 * Transition a job's status (allowed for the employee via the `jobs_tenant`
 * RLS policy). On first activation we also stamp `started_at` so the live
 * timer has a real anchor. NOTE: richer side-effects on start/finish
 * (job_days / job_time_entries / invoices) still need a dedicated backend RPC.
 */
export async function updateJobStatus(
  id: string,
  status: JobStatus,
  atIso?: string,
): Promise<void> {
  const { error } = await supabase
    .from('jobs')
    .update({ status })
    .eq('id', id);
  if (error) throw new Error(error.message);

  if (status === 'active') {
    const { error: stampError } = await supabase
      .from('jobs')
      .update({ started_at: atIso ?? new Date().toISOString() })
      .eq('id', id)
      .is('started_at', null);
    if (stampError) {
      console.warn('Could not stamp started_at:', stampError.message);
    }
  }
}

export type JobEdit = {
  title?: string | null;
  jobType?: JobType;
  scheduledDate?: string | null;
  scheduledEndDate?: string | null;
  scheduledStartTime?: string | null;
};

export async function updateJob(id: string, edit: JobEdit): Promise<void> {
  const row: Record<string, unknown> = {};
  if (edit.title !== undefined) row.title = edit.title?.trim() || null;
  if (edit.jobType !== undefined) row.job_type = edit.jobType;
  if (edit.scheduledDate !== undefined) row.scheduled_date = edit.scheduledDate;
  if (edit.scheduledEndDate !== undefined) {
    row.scheduled_end_date = edit.scheduledEndDate;
  }
  if (edit.scheduledStartTime !== undefined) {
    row.scheduled_start_time = edit.scheduledStartTime;
  }
  const { data, error } = await supabase
    .from('jobs')
    .update(row)
    .eq('id', id)
    .select('id');
  if (error) throw bookingError(error);
  if (!data?.length) {
    throw new Error('You don’t have permission to edit this job.');
  }
}

export async function cancelJob(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('jobs')
    .update({ status: 'cancelled' })
    .eq('id', id)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) {
    throw new Error('You don’t have permission to cancel this job.');
  }
}

export async function deleteJob(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('jobs')
    .delete()
    .eq('id', id)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) {
    throw new Error('You don’t have permission to delete this job.');
  }
}

export type StartJobPayload = {
  title?: string | null;
  customerId?: string;
  newCustomer?: {
    name: string;
    phone: string;
    email?: string | null;
    address: string;
    eircode: string;
  };
  jobType?: JobType;
  memberIds?: string[];
  gps?: { lat: number; lng: number; eircode?: string } | null;
  startedAt?: string | null;
};

export class DuplicateCustomerError extends Error {
  constructor(public existingId: string) {
    super('duplicate_customer');
    this.name = 'DuplicateCustomerError';
  }
}

export async function startJob(payload: StartJobPayload): Promise<string> {
  const args: Record<string, unknown> = {
    p_customer_id: payload.customerId ?? null,
    p_new_customer: payload.newCustomer
      ? {
          name: payload.newCustomer.name,
          phone: payload.newCustomer.phone,
          email: payload.newCustomer.email ?? null,
          address: payload.newCustomer.address,
          eircode: payload.newCustomer.eircode,
        }
      : null,
    p_job_type: payload.jobType ?? 'standard',
    p_member_ids: [],
    p_gps_lat: payload.gps?.lat ?? null,
    p_gps_lng: payload.gps?.lng ?? null,
    p_gps_eircode: payload.gps?.eircode ?? null,
  };
  if (payload.startedAt) args.p_started_at = payload.startedAt;
  const { data, error } = await supabase.rpc('start_job_member', args);

  if (error) {
    const m = /^duplicate_customer:([0-9a-f-]{36})/.exec(error.message);
    if (m) throw new DuplicateCustomerError(m[1]);
    throw new Error(error.message);
  }
  const jobId = data as string;
  if (payload.memberIds?.length) {
    const me = await getMyMemberRef();
    const added = await Promise.allSettled(
      payload.memberIds
        .filter(id => id !== me.id)
        .map(id => addJobAssignment(jobId, id)),
    );
    added.forEach(r => {
      if (r.status === 'rejected') {
        console.warn('Could not assign a team member:', r.reason?.message);
      }
    });
  }
  const title = payload.title?.trim();
  if (title) {
    const { error: titleError } = await supabase
      .from('jobs')
      .update({ title })
      .eq('id', jobId);
    if (titleError) console.warn('Could not save the job title:', titleError.message);
  }
  return jobId;
}

export type ScheduleJobPayload = {
  title?: string | null;
  customerId?: string;
  newCustomer?: StartJobPayload['newCustomer'];
  jobType?: JobType;
  memberIds?: string[];
  gps?: { lat: number; lng: number; eircode?: string } | null;
  scheduledDate?: string | null;
  scheduledEndDate?: string | null;
  scheduledStartTime?: string | null;
};

export async function scheduleJob(payload: ScheduleJobPayload): Promise<string> {
  const me = await getMyMemberRef();

  let customerId = payload.customerId ?? null;
  if (!customerId) {
    if (!payload.newCustomer) throw new Error('customer_required');
    const { data, error } = await supabase
      .from('customers')
      .insert({
        business_id: me.businessId,
        name: payload.newCustomer.name,
        phone: payload.newCustomer.phone,
        email: payload.newCustomer.email || null,
        address: payload.newCustomer.address,
        eircode: payload.newCustomer.eircode,
        created_by: me.id,
      })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    customerId = data.id as string;
  }

  const jobType = payload.jobType ?? 'standard';
  const nowIso = new Date().toISOString();
  const { data: job, error: jobErr } = await supabase
    .from('jobs')
    .insert({
      business_id: me.businessId,
      title: payload.title?.trim() || null,
      customer_id: customerId,
      job_type: jobType,
      is_callout: jobType === 'callout',
      status: 'scheduled',
      started_at: null,
      scheduled_date: payload.scheduledDate ?? null,
      scheduled_end_date: payload.scheduledEndDate ?? null,
      scheduled_start_time: payload.scheduledStartTime ?? null,
      gps_lat: payload.gps?.lat ?? null,
      gps_lng: payload.gps?.lng ?? null,
      gps_eircode: payload.gps?.eircode ?? null,
      gps_pin_timestamp: payload.gps?.lat != null ? nowIso : null,
      created_by: me.id,
    })
    .select('id')
    .single();
  if (jobErr) throw bookingError(jobErr);
  const jobId = job.id as string;

  const memberIds = payload.memberIds?.length ? payload.memberIds : [me.id];
  const { error: asgErr } = await supabase.from('job_assignments').insert(
    memberIds.map(business_member_id => ({
      job_id: jobId,
      business_id: me.businessId,
      business_member_id,
      source: 'walk_up_roster',
    })),
  );
  if (asgErr) throw new Error(asgErr.message);

  return jobId;
}

const JOB_PHOTO_BUCKET = 'job-photos';

export type MaterialSource = 'van_stock' | 'receipt';

export type JobMaterial = {
  id: string;
  description: string;
  quantity: number;
  unit: string | null;
  source: MaterialSource;
  unitCost: number;
  jobDayId: string | null;
  addedBy: string | null;
  createdAt: string;
};

type MaterialRow = {
  id: string;
  description: string;
  quantity: number | string | null;
  unit: string | null;
  source: string;
  unit_cost: number | string | null;
  job_day_id: string | null;
  added_by: string | null;
  created_at: string;
};

export async function fetchJobMaterials(jobId: string): Promise<JobMaterial[]> {
  return offlineRead(`jobMaterials:${jobId}`, async () => {
    const { data, error } = await supabase
      .from('job_materials')
      .select(
        'id, description, quantity, unit, source, unit_cost, job_day_id, added_by, created_at',
      )
      .eq('job_id', jobId)
      .order('created_at', { ascending: true });
    if (error) throw new Error(error.message);
    return ((data ?? []) as MaterialRow[]).map(r => ({
      id: r.id,
      description: r.description,
      quantity: num(r.quantity) || 1,
      unit: r.unit,
      source: (r.source === 'receipt'
        ? 'receipt'
        : 'van_stock') as MaterialSource,
      unitCost: num(r.unit_cost),
      addedBy: r.added_by,
      jobDayId: r.job_day_id,
      createdAt: r.created_at,
    }));
  });
}

export async function addJobMaterial(input: {
  id?: string;
  jobId: string;
  description: string;
  quantity: number;
  unitCost: number;
  source: MaterialSource;
  unit?: string | null;
}): Promise<void> {
  const me = await getMyMemberRef();
  const dayId = await fetchCurrentJobDayId(input.jobId).catch(() => null);
  const { error } = await supabase.from('job_materials').insert({
    ...(input.id ? { id: input.id } : {}),
    job_id: input.jobId,
    business_id: me.businessId,
    job_day_id: dayId,
    description: input.description,
    quantity: input.quantity,
    unit: input.unit ?? null,
    source: input.source,
    unit_cost: input.unitCost,
    added_by: me.id,
  });
  if (error) throw new Error(error.message);
}

export async function updateJobMaterial(
  id: string,
  patch: { description?: string; quantity?: number; unitCost?: number; unit?: string | null },
): Promise<void> {
  const row: Record<string, unknown> = {};
  if (patch.description !== undefined) row.description = patch.description;
  if (patch.quantity !== undefined) row.quantity = patch.quantity;
  if (patch.unitCost !== undefined) row.unit_cost = patch.unitCost;
  if (patch.unit !== undefined) row.unit = patch.unit;
  if (!Object.keys(row).length) return;
  const { data, error } = await supabase
    .from('job_materials')
    .update(row)
    .eq('id', id)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('You can only edit items you logged.');
}

export async function deleteJobMaterial(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('job_materials')
    .delete()
    .eq('id', id)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('You can only remove items you logged.');
}

export async function addJobAssignment(
  jobId: string,
  memberId: string,
): Promise<void> {
  const me = await getMyMemberRef();
  const { error } = await supabase.from('job_assignments').insert({
    job_id: jobId,
    business_id: me.businessId,
    business_member_id: memberId,
  });
  if (error) throw new Error(error.message);
}

export async function removeJobAssignment(
  jobId: string,
  memberId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from('job_assignments')
    .delete()
    .eq('job_id', jobId)
    .eq('business_member_id', memberId)
    .select('business_member_id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('Could not remove that person.');
}

export async function fetchCurrentJobDayId(
  jobId: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from('job_days')
    .select('id')
    .eq('job_id', jobId)
    .order('day_number', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { id: string } | null)?.id ?? null;
}

export type JobPhotoPhase = 'before' | 'during' | 'after';

export const PHOTO_FOOTNOTE_MAX = 300;

export const cleanFootnote = (text: string | null | undefined): string | null =>
  text?.trim() ? text.trim() : null;

export type JobPhoto = {
  id: string;
  phase: string;
  takenAt: string | null;
  url: string | null;
  storagePath: string;
  footnote?: string | null;
};

type PhotoRow = {
  id: string;
  storage_path: string;
  phase: string;
  taken_at: string | null;
  footnote: string | null;
};

export async function fetchJobPhotos(jobId: string): Promise<JobPhoto[]> {
  const { data, error } = await supabase
    .from('job_photos')
    .select('id, storage_path, phase, taken_at, footnote')
    .eq('job_id', jobId)
    .order('taken_at', { ascending: true });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as PhotoRow[];
  if (!rows.length) return [];

  const { data: signed } = await supabase.storage
    .from(JOB_PHOTO_BUCKET)
    .createSignedUrls(rows.map(r => r.storage_path), 3600);
  const urlFor = new Map(
    (signed ?? [])
      .filter(s => s.signedUrl && s.path)
      .map(s => [s.path as string, s.signedUrl]),
  );

  return rows.map(r => ({
    id: r.id,
    phase: r.phase,
    takenAt: r.taken_at,
    url: urlFor.get(r.storage_path) ?? null,
    storagePath: r.storage_path,
    footnote: cleanFootnote(r.footnote),
  }));
}

export async function updateJobPhotoFootnote(
  photoId: string,
  text: string,
): Promise<string | null> {
  const footnote = cleanFootnote(text);
  const { data, error } = await supabase
    .from('job_photos')
    .update({ footnote })
    .eq('id', photoId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) {
    throw new Error('You don’t have permission to change this photo.');
  }
  return footnote;
}

export async function deleteJobPhoto(input: {
  id: string;
  storagePath: string;
}): Promise<void> {
  const { data, error } = await supabase
    .from('job_photos')
    .delete()
    .eq('id', input.id)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) {
    throw new Error('You don’t have permission to delete this photo.');
  }
  await supabase.storage.from(JOB_PHOTO_BUCKET).remove([input.storagePath]);
}


/**
 * Storage RLS keys on the first path segment being the caller's business id,
 * so the path convention is `{business_id}/{job_id}/{phase}/{uuid}.{ext}`.
 */
export type JobPhotoInput = {
  phase: JobPhotoPhase;
  uri?: string;
  base64?: string;
  type?: string | null;
  clientKey?: string;
  footnote?: string | null;
};

async function readPhotoBody(p: JobPhotoInput): Promise<Blob | Uint8Array> {
  if (p.base64) return base64ToUint8Array(p.base64);
  if (p.uri) {
    const res = await fetch(p.uri);
    return await res.blob();
  }
  throw new Error('No image data');
}

const isAlreadyExists = (e: unknown): boolean => {
  const msg = e instanceof Error ? e.message.toLowerCase() : '';
  return msg.includes('already exists') || msg.includes('duplicate');
};

export async function addJobPhotos(input: {
  jobId: string;
  photos: JobPhotoInput[];
}): Promise<{ uploaded: number; failed: number }> {
  if (!input.photos.length) return { uploaded: 0, failed: 0 };
  const me = await getMyMemberRef();
  const dayId = await fetchCurrentJobDayId(input.jobId).catch(() => null);

  const uploads = await Promise.allSettled(
    input.photos.map(async p => {
      const name = p.clientKey ?? uuidv4();
      const path = `${me.businessId}/${input.jobId}/${p.phase}/${name}.${imageExtFromType(p.type)}`;
      const body = await readPhotoBody(p);
      const { error } = await supabase.storage
        .from(JOB_PHOTO_BUCKET)
        .upload(path, body, {
          contentType: imageMimeFromType(p.type),
          cacheControl: '31536000',
        });
      if (error && !isAlreadyExists(error)) throw new Error(error.message);
      return { path, phase: p.phase, footnote: cleanFootnote(p.footnote) };
    }),
  );

  const ok = uploads.flatMap(r => (r.status === 'fulfilled' ? [r.value] : []));
  const failed = uploads.length - ok.length;

  if (ok.length) {
    const { data: existing } = await supabase
      .from('job_photos')
      .select('storage_path')
      .in('storage_path', ok.map(o => o.path));
    const have = new Set(
      ((existing ?? []) as { storage_path: string }[]).map(r => r.storage_path),
    );
    const fresh = ok.filter(o => !have.has(o.path));

    if (fresh.length) {
      const takenAt = new Date().toISOString();
      const { error } = await supabase.from('job_photos').insert(
        fresh.map(o => ({
          job_id: input.jobId,
          business_id: me.businessId,
          business_member_id: me.id,
          job_day_id: dayId,
          storage_path: o.path,
          phase: o.phase,
          taken_at: takenAt,
          sync_state: 'synced',
          ...(o.footnote ? { footnote: o.footnote } : {}),
        })),
      );
      if (error) throw new Error(error.message);
    }
  }

  return { uploaded: ok.length, failed };
}

export async function addJobPhoto(input: {
  jobId: string;
  phase: JobPhotoPhase;
  base64: string;
  type?: string | null;
}): Promise<void> {
  const { failed } = await addJobPhotos({
    jobId: input.jobId,
    photos: [{ phase: input.phase, base64: input.base64, type: input.type }],
  });
  if (failed) throw new Error('Could not upload the photo.');
}

export type NoteVisibility = 'employer_only' | 'customer_visible';

export type JobNote = {
  id: string;
  body: string;
  visibility: string;
  createdAt: string;
};

type NoteRow = {
  id: string;
  body: string;
  visibility: string;
  created_at: string;
};

export async function fetchJobNotes(jobId: string): Promise<JobNote[]> {
  return offlineRead(`jobNotes:${jobId}`, async () => {
    const { data, error } = await supabase
      .from('job_notes')
      .select('id, body, visibility, created_at')
      .eq('job_id', jobId)
      .order('created_at', { ascending: true });
    if (error) throw new Error(error.message);
    return ((data ?? []) as NoteRow[]).map(r => ({
      id: r.id,
      body: r.body,
      visibility: r.visibility,
      createdAt: r.created_at,
    }));
  });
}

export async function addJobNote(
  jobId: string,
  body: string,
  visibility: NoteVisibility = 'employer_only',
): Promise<void> {
  const me = await getMyMemberRef();
  const { error } = await supabase.from('job_notes').insert({
    job_id: jobId,
    business_id: me.businessId,
    business_member_id: me.id,
    body,
    visibility,
  });
  if (error) throw new Error(error.message);
}

const RECEIPT_BUCKET = 'receipts';
/**
 * How long to wait for OCR before offering manual entry. The Edge Function
 * downloads the file and runs a Claude vision call, so a cold start can take
 * well over the 15s we used to allow — and the old code gave up on the HTTP
 * call while the function carried on and wrote the line items seconds later,
 * which is why scans looked like "it only took a photo".
 */
const EXTRACT_DEADLINE_MS = 60000;
const EXTRACT_POLL_MS = 1500;

export type ReceiptConfidence = 'high' | 'medium' | 'low';

export type ExtractedReceiptLine = {
  description: string;
  quantity?: number;
  unit_price?: number;
  line_total?: number;
  vat_rate?: number;
  confidence: ReceiptConfidence;
};

export type ExtractedReceipt = {
  vendor?: string;
  location?: string;
  receipt_date?: string; // 'YYYY-MM-DD'
  receipt_time?: string; // 'HH:MM'
  line_items: ExtractedReceiptLine[];
  subtotal?: number;
  vat_amount?: number;
  total?: number;
  overall_confidence: ReceiptConfidence;
  issues?: string;
};

export type ExtractStatus = 'extracted' | 'failed' | 'timeout';

export type ReceiptExtraction = {
  receiptId: string;
  storagePath: string;
  status: ExtractStatus;
  extracted: ExtractedReceipt | null;
};

const sleep = (ms: number) =>
  new Promise<void>(resolve => setTimeout(resolve, ms));

type ReceiptStatusRow = {
  ocr_status: string | null;
  ocr_raw: { extracted?: ExtractedReceipt } | null;
};

/**
 * The Edge Function writes `receipts.ocr_status` and the line items itself, so
 * the row — not the HTTP response — is the source of truth. Polling it means a
 * slow or dropped invoke still ends up showing the extracted items.
 */
async function waitForExtraction(
  receiptId: string,
  deadlineMs: number,
): Promise<{ status: ExtractStatus; extracted: ExtractedReceipt | null }> {
  const until = Date.now() + deadlineMs;
  while (Date.now() < until) {
    await sleep(EXTRACT_POLL_MS);
    // Nothing will land while the phone is off the network — don't sit on a
    // spinner for a minute.
    if (!isOnline()) return { status: 'timeout', extracted: null };
    const { data } = await supabase
      .from('receipts')
      .select('ocr_status, ocr_raw')
      .eq('id', receiptId)
      .maybeSingle();
    const row = data as ReceiptStatusRow | null;
    if (row?.ocr_status === 'extracted') {
      return { status: 'extracted', extracted: row.ocr_raw?.extracted ?? null };
    }
    if (row?.ocr_status === 'failed') return { status: 'failed', extracted: null };
  }
  return { status: 'timeout', extracted: null };
}

/** Re-runs OCR on a receipt whose first attempt failed or timed out. */
export async function retryReceiptExtraction(
  receiptId: string,
): Promise<{ status: ExtractStatus; extracted: ExtractedReceipt | null }> {
  await supabase
    .from('receipts')
    .update({ ocr_status: 'pending' })
    .eq('id', receiptId);
  supabase.functions
    .invoke('extract-receipt', { body: { receipt_id: receiptId } })
    .catch(() => undefined);
  return waitForExtraction(receiptId, EXTRACT_DEADLINE_MS);
}

export async function uploadAndExtractReceipt(input: {
  jobId: string;
  base64: string;
  type?: string | null;
}): Promise<ReceiptExtraction> {
  const me = await getMyMemberRef();
  const path = `${me.businessId}/${input.jobId}/${uuidv4()}.${imageExtFromType(input.type)}`;

  const { error: uploadError } = await supabase.storage
    .from(RECEIPT_BUCKET)
    .upload(path, base64ToUint8Array(input.base64), {
      contentType: imageMimeFromType(input.type),
      cacheControl: '31536000',
    });
  if (uploadError) throw new Error(uploadError.message);

  const { data: receipt, error: insErr } = await supabase
    .from('receipts')
    .insert({
      job_id: input.jobId,
      business_id: me.businessId,
      business_member_id: me.id,
      storage_path: path,
      ocr_status: 'pending',
    })
    .select('id')
    .single();
  if (insErr) throw new Error(insErr.message);

  // Fire the function, then watch the row. A slow or lost HTTP response no
  // longer costs us the extraction: the function keeps running and writes the
  // line items, and the poll below picks them up.
  const call = supabase.functions.invoke('extract-receipt', {
    body: { receipt_id: receipt.id },
  });
  // Whichever answers first wins: the HTTP response (fast path) or the row.
  const fromCall = call.then(
    ({ data, error }): Promise<{
      status: ExtractStatus;
      extracted: ExtractedReceipt | null;
    }> => {
      if (!error && data && data.ok !== false) {
        return Promise.resolve({
          status: 'extracted' as const,
          extracted: (data.extracted ?? null) as ExtractedReceipt | null,
        });
      }
      // A transport error may just mean the response was lost in transit while
      // the function ran on — keep watching the row instead of giving up.
      return waitForExtraction(receipt.id, EXTRACT_DEADLINE_MS);
    },
    () => waitForExtraction(receipt.id, EXTRACT_DEADLINE_MS),
  );

  const settled = await Promise.race([
    fromCall,
    waitForExtraction(receipt.id, EXTRACT_DEADLINE_MS),
  ]);

  return {
    receiptId: receipt.id,
    storagePath: path,
    status: settled.status,
    extracted: settled.extracted,
  };
}

export type ReceiptLine = {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  vat: number | null;
  confirmed: boolean;
};

type ReceiptLineRow = {
  id: string;
  description: string;
  quantity: number | string | null;
  unit_price: number | string | null;
  vat: number | string | null;
  confirmed: boolean;
};

export async function fetchReceiptLineItems(
  receiptId: string,
): Promise<ReceiptLine[]> {
  const { data, error } = await supabase
    .from('receipt_line_items')
    .select('id, description, quantity, unit_price, vat, confirmed')
    .eq('receipt_id', receiptId)
    .order('id', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as ReceiptLineRow[]).map(r => ({
    id: r.id,
    description: r.description,
    quantity: num(r.quantity) || 1,
    unitPrice: num(r.unit_price),
    vat: r.vat == null ? null : num(r.vat),
    confirmed: r.confirmed,
  }));
}

export async function addReceiptLine(input: {
  receiptId: string;
  description: string;
  quantity: number;
  unitPrice: number;
  vat?: number | null;
}): Promise<void> {
  const me = await getMyMemberRef();
  const { error } = await supabase.from('receipt_line_items').insert({
    business_id: me.businessId,
    receipt_id: input.receiptId,
    description: input.description,
    quantity: input.quantity,
    unit_price: input.unitPrice,
    vat: input.vat ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function updateReceiptLine(
  lineId: string,
  patch: { description?: string; quantity?: number; unitPrice?: number; vat?: number | null },
): Promise<void> {
  const row: Record<string, unknown> = {};
  if (patch.description !== undefined) row.description = patch.description;
  if (patch.quantity !== undefined) row.quantity = patch.quantity;
  if (patch.unitPrice !== undefined) row.unit_price = patch.unitPrice;
  if (patch.vat !== undefined) row.vat = patch.vat;
  const { error } = await supabase
    .from('receipt_line_items')
    .update(row)
    .eq('id', lineId);
  if (error) throw new Error(error.message);
}

export async function deleteReceiptLine(lineId: string): Promise<void> {
  const { error } = await supabase
    .from('receipt_line_items')
    .delete()
    .eq('id', lineId);
  if (error) throw new Error(error.message);
}

export async function updateReceiptHeader(
  receiptId: string,
  patch: {
    vendor?: string;
    receiptDate?: string | null;
    vatAmount?: number | null;
    invoiceNumber?: string | null;
    category?: string | null;
  },
): Promise<void> {
  const row: Record<string, unknown> = {};
  if (patch.vendor !== undefined) row.vendor = patch.vendor;
  if (patch.receiptDate !== undefined) row.receipt_date = patch.receiptDate;
  if (patch.vatAmount !== undefined) row.vat_amount = patch.vatAmount;
  if (patch.invoiceNumber !== undefined) row.invoice_number = patch.invoiceNumber;
  if (patch.category !== undefined) row.category = patch.category;
  if (!Object.keys(row).length) return;
  const { error } = await supabase
    .from('receipts')
    .update(row)
    .eq('id', receiptId);
  if (error) throw new Error(error.message);
}

/**
 * "Screwfix" / "Screw Fix" / "SCREWFIX LTD." are the same supplier — compare on
 * letters and digits only so the picker and the duplicate check agree.
 */
export const normaliseSupplier = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]/g, '');

const SUPPLIER_SCAN_LIMIT = 400;

/**
 * There is no supplier table, so the list is the names already used by this
 * business (RLS-scoped), most used first — new names are still free text.
 */
export async function fetchKnownSuppliers(): Promise<string[]> {
  return offlineRead('suppliers', async () => {
    const { data, error } = await supabase
      .from('receipts')
      .select('vendor, created_at')
      .not('vendor', 'is', null)
      .order('created_at', { ascending: false })
      .limit(SUPPLIER_SCAN_LIMIT);
    if (error) throw new Error(error.message);

    const seen = new Map<string, { name: string; count: number }>();
    for (const row of (data ?? []) as { vendor: string | null }[]) {
      const name = row.vendor?.trim();
      if (!name) continue;
      const key = normaliseSupplier(name);
      if (!key) continue;
      const hit = seen.get(key);
      if (hit) hit.count += 1;
      else seen.set(key, { name, count: 1 });
    }
    return [...seen.values()]
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .map(s => s.name);
  });
}

export type DuplicateReceipt = {
  id: string;
  vendor: string | null;
  receiptDate: string | null;
  invoiceNumber: string | null;
  total: number;
};

const AMOUNT_TOLERANCE = 0.02;

/**
 * Catches the same receipt logged twice before it reaches the job: an exact
 * invoice-number match, or the same supplier on the same day for the same
 * money. Totals come from the line items — receipts store no total column.
 */
export async function findDuplicateReceipt(input: {
  vendor: string;
  receiptDate: string | null;
  invoiceNumber: string | null;
  total: number;
  excludeReceiptId?: string | null;
}): Promise<DuplicateReceipt | null> {
  const vendorKey = normaliseSupplier(input.vendor);
  const invoiceKey = input.invoiceNumber?.trim().toLowerCase() ?? '';
  if (!invoiceKey && (!vendorKey || !input.receiptDate)) return null;

  let query = supabase
    .from('receipts')
    .select(
      'id, vendor, receipt_date, invoice_number, receipt_line_items (quantity, unit_price)',
    )
    .limit(50);

  if (invoiceKey) {
    query = query.not('invoice_number', 'is', null);
  } else {
    query = query.eq('receipt_date', input.receiptDate as string);
  }

  const { data, error } = await query;
  if (error) return null;

  type Row = {
    id: string;
    vendor: string | null;
    receipt_date: string | null;
    invoice_number: string | null;
    receipt_line_items: { quantity: number | string | null; unit_price: number | string | null }[] | null;
  };

  for (const row of (data ?? []) as Row[]) {
    if (row.id === input.excludeReceiptId) continue;

    const total = (row.receipt_line_items ?? []).reduce(
      (sum, l) => sum + num(l.quantity) * num(l.unit_price),
      0,
    );
    const sameInvoice =
      !!invoiceKey &&
      row.invoice_number?.trim().toLowerCase() === invoiceKey &&
      normaliseSupplier(row.vendor ?? '') === vendorKey;
    const sameSpend =
      !invoiceKey &&
      normaliseSupplier(row.vendor ?? '') === vendorKey &&
      input.total > 0 &&
      Math.abs(total - input.total) <= AMOUNT_TOLERANCE;

    if (sameInvoice || sameSpend) {
      return {
        id: row.id,
        vendor: row.vendor,
        receiptDate: row.receipt_date,
        invoiceNumber: row.invoice_number,
        total,
      };
    }
  }
  return null;
}

export async function confirmReceiptToJob(receiptId: string): Promise<number> {
  const { data, error } = await supabase.rpc('save_receipt_to_job', {
    p_receipt_id: receiptId,
  });
  if (error) throw new Error(error.message);
  return (data as number | null) ?? 0;
}

export async function discardReceipt(
  receiptId: string,
  storagePath?: string | null,
): Promise<void> {
  const { error } = await supabase
    .from('receipts')
    .delete()
    .eq('id', receiptId);
  if (error) throw new Error(error.message);
  if (storagePath) {
    await supabase.storage.from(RECEIPT_BUCKET).remove([storagePath]);
  }
}

export type JobCrewMember = {
  id: string;
  name: string;
};

type AssignmentRow = {
  business_member_id: string;
  business_members:
    | { full_name: string | null }
    | { full_name: string | null }[]
    | null;
};

export async function fetchJobRoster(jobId: string): Promise<JobCrewMember[]> {
  return offlineRead(`jobRoster:${jobId}`, async () => {
    const { data, error } = await supabase
      .from('job_assignments')
      .select('business_member_id, business_members(full_name)')
      .eq('job_id', jobId);
    if (error) throw new Error(error.message);
    return ((data ?? []) as AssignmentRow[]).map(r => {
      const m = Array.isArray(r.business_members)
        ? r.business_members[0]
        : r.business_members;
      return { id: r.business_member_id, name: m?.full_name ?? 'Member' };
    });
  });
}

export function humaniseLifecycle(msg: string): string {
  if (msg.startsWith('job_not_active'))
    return 'Job is not running â€” pull to refresh.';
  if (msg.startsWith('job_not_paused'))
    return 'Job is not paused â€” pull to refresh.';
  if (msg.startsWith('job_not_in_progress'))
    return 'This job was already finished.';
  if (msg.startsWith('job_not_found')) return 'Job not found.';
  if (msg.startsWith('not_a_member')) return 'Your access has been revoked.';
  if (msg.startsWith('invalid_time_future')) return 'That time is in the future.';
  if (msg.startsWith('invalid_time_before_start'))
    return 'That time is before the job started.';
  return msg;
}

export function isAccessRevoked(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : '';
  return (
    msg.startsWith('not_a_member') ||
    msg.startsWith('Your access has been revoked') ||
    msg.startsWith('Not authenticated')
  );
}

const lifecycleError = (msg: string) => new Error(humaniseLifecycle(msg));

/**
 * Two flavours of pause, and the difference decides which tab the job lands in:
 *
 * - `crew: false` (default) — `pause_member`. Closes only my segment; the crew
 *   keeps working and `jobs.status` stays `active`. This is a personal break.
 * - `crew: true` — `pause_job`. Closes every open segment AND sets
 *   `jobs.status = 'paused'`, which is the only thing that puts the job under
 *   the Resume tab. This is "End day / Continue tomorrow" (mds lifecycle §1).
 */
export async function pauseJob(
  jobId: string,
  atIso?: string,
  opts?: { crew?: boolean },
): Promise<void> {
  const { error } = await supabase.rpc(opts?.crew ? 'pause_job' : 'pause_member', {
    p_job_id: jobId,
    p_at: atIso ?? null,
  });
  if (error?.message.startsWith('not_running')) return;
  if (error) throw lifecycleError(error.message);
}

/**
 * Mirror of the above: a crew-paused job (`status = 'paused'`) must come back
 * through `resume_job` to clear that status, otherwise it stays stuck in Resume.
 */
export async function resumeJob(
  jobId: string,
  atIso?: string,
  opts?: { crew?: boolean },
): Promise<void> {
  const own = { p_job_id: jobId, p_at: atIso ?? null };
  let error: { message: string } | null;
  if (opts?.crew) {
    const me = await getMyMemberRef();
    ({ error } = await supabase.rpc('resume_job', {
      ...own,
      p_member_ids: [me.id],
    }));
    if (error?.message.startsWith('job_not_paused')) {
      ({ error } = await supabase.rpc('resume_member', own));
    }
  } else {
    ({ error } = await supabase.rpc('resume_member', own));
  }
  if (error?.message.startsWith('already_running')) return;
  if (error) throw lifecycleError(error.message);
}

export async function finishJob(input: {
  jobId: string;
  summary: string | null;
  totalHours?: number | null;
  atIso?: string | null;
}): Promise<number> {
  const { data, error } = await supabase.rpc('finish_job', {
    p_job_id: input.jobId,
    p_summary: input.summary?.trim() || null,
    p_total_hours: input.totalHours ?? null,
    p_at: input.atIso ?? null,
  });
  if (error?.message.startsWith('job_not_in_progress')) return 0;
  if (error) throw lifecycleError(error.message);
  return typeof data === 'number' ? data : num(data as never);
}

export type JobSegment = {
  id: string;
  jobDayId: string | null;
  memberId: string;
  startTime: string;
  finishTime: string | null;
  hours: number | null;
};

type SegmentRow = {
  id: string;
  job_day_id: string | null;
  business_member_id: string;
  start_time: string;
  finish_time: string | null;
  hours: number | string | null;
};

export async function fetchJobSegments(jobId: string): Promise<JobSegment[]> {
  if (!isOnline()) {
    const cached = await loadJobCache(jobId);
    if (cached?.segments) return cached.segments;
  }
  return offlineRead(`jobSegments:${jobId}`, async () => {
    const { data, error } = await supabase
      .from('job_time_entries')
      .select(
        'id, job_day_id, business_member_id, start_time, finish_time, hours',
      )
      .eq('job_id', jobId)
      .order('start_time', { ascending: true });
    if (error) throw new Error(error.message);
    return ((data ?? []) as SegmentRow[]).map(r => ({
      id: r.id,
      jobDayId: r.job_day_id,
      memberId: r.business_member_id,
      startTime: r.start_time,
      finishTime: r.finish_time,
      hours: r.hours == null ? null : num(r.hours),
    }));
  });
}

export function segmentsElapsedHours(
  segments: JobSegment[],
  nowMs: number,
): { hours: number; openStart: string | null; earliestStart: string | null } {
  let hours = 0;
  let openStart: string | null = null;
  let earliestStart: string | null = null;
  for (const s of segments) {
    if (!earliestStart || s.startTime < earliestStart) {
      earliestStart = s.startTime;
    }
    if (s.finishTime == null) {
      if (!openStart || s.startTime < openStart) openStart = s.startTime;
    } else {
      hours += s.hours ?? 0;
    }
  }
  if (openStart) {
    hours += Math.max(0, (nowMs - new Date(openStart).getTime()) / 3_600_000);
  }
  return { hours, openStart, earliestStart };
}

export type JobDay = {
  id: string;
  dayNumber: number;
  workDate: string;
  startedAt: string | null;
  finishedAt: string | null;
};

export async function fetchJobDays(jobId: string): Promise<JobDay[]> {
  return offlineRead(`jobDays:${jobId}`, async () => {
    const { data, error } = await supabase
      .from('job_days')
      .select('id, day_number, work_date, started_at, finished_at')
      .eq('job_id', jobId)
      .order('day_number', { ascending: true });
    if (error) throw new Error(error.message);
    return (
      (data ?? []) as {
        id: string;
        day_number: number;
        work_date: string;
        started_at: string | null;
        finished_at: string | null;
      }[]
    ).map(r => ({
      id: r.id,
      dayNumber: r.day_number,
      workDate: r.work_date,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
    }));
  });
}

export type DayBreakdown = JobDay & {
  hours: number;
  crew: number;
  materialsTotal: number;
};

export function buildDayBreakdown(
  days: JobDay[],
  segments: JobSegment[],
  materials: { jobDayId?: string | null; quantity: number; unitCost: number }[],
  nowMs: number,
): DayBreakdown[] {
  return days.map(d => {
    const dSegs = segments.filter(s => s.jobDayId === d.id);
    const dMats = materials.filter(m => m.jobDayId === d.id);
    return {
      ...d,
      hours: dSegs.reduce(
        (sum, s) =>
          sum +
          (s.finishTime == null
            ? Math.max(0, (nowMs - Date.parse(s.startTime)) / 3_600_000)
            : s.hours ?? 0),
        0,
      ),
      crew: new Set(dSegs.map(s => s.memberId)).size,
      materialsTotal: dMats.reduce((sum, m) => sum + m.quantity * m.unitCost, 0),
    };
  });
}

export function pausedSinceFrom(segments: JobSegment[]): string | null {
  return (
    segments
      .filter(s => s.finishTime)
      .map(s => s.finishTime as string)
      .sort()
      .at(-1) ?? null
  );
}

export async function editSegmentFinishTime(
  entryId: string,
  finishIso: string,
  reason?: string | null,
): Promise<void> {
  const { error } = await supabase
    .from('job_time_entries')
    .update({ finish_time: finishIso, edit_reason: reason || null })
    .eq('id', entryId);
  if (error) throw new Error(error.message);
}
export async function editSegmentStartTime(
  entryId: string,
  startIso: string,
  reason?: string | null,
): Promise<void> {
  const { error } = await supabase
    .from('job_time_entries')
    .update({ start_time: startIso, edit_reason: reason || null })
    .eq('id', entryId);
  if (error) throw new Error(error.message);
}

/**
 * Owner correction of a crew member's logged time. The `audit_time_entry_edit`
 * trigger snapshots the original times, stamps who edited, and recomputes
 * `hours` — so the app only sends the new times and a reason.
 */
export async function editSegmentTimes(
  entryId: string,
  patch: {
    startIso?: string;
    finishIso?: string | null;
    reason?: string | null;
  },
): Promise<void> {
  const row: Record<string, unknown> = { edit_reason: patch.reason || null };
  if (patch.startIso !== undefined) row.start_time = patch.startIso;
  if (patch.finishIso !== undefined) row.finish_time = patch.finishIso;
  const { error } = await supabase
    .from('job_time_entries')
    .update(row)
    .eq('id', entryId);
  if (error) throw new Error(error.message);
}

export async function fetchAssignmentRates(
  jobId: string,
): Promise<Map<string, number>> {
  const { data, error } = await supabase
    .from('job_assignments')
    .select('business_member_id, hourly_rate_snapshot')
    .eq('job_id', jobId);
  if (error) throw new Error(error.message);
  const map = new Map<string, number>();
  for (const r of (data ?? []) as {
    business_member_id: string;
    hourly_rate_snapshot: number | string | null;
  }[]) {
    map.set(r.business_member_id, num(r.hourly_rate_snapshot));
  }
  return map;
}

export async function fetchDefaultVatRate(): Promise<number> {
  const { data, error } = await supabase
    .from('business_settings')
    .select('default_vat_rate')
    .maybeSingle();
  if (error) throw new Error(error.message);
  return num(
    (data as { default_vat_rate: number | string | null })?.default_vat_rate,
  );
}

export async function confirmJobMaterials(jobId: string): Promise<void> {
  const { error } = await supabase
    .from('job_materials')
    .update({ confirmed: true })
    .eq('job_id', jobId);
  if (error) throw new Error(error.message);
}
