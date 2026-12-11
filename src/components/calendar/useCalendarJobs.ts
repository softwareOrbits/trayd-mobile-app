import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import { useAppSelector } from '@/store/hooks';
import { fetchCalendarJobs, type CalendarEntry } from '@/services/bookings';
import { STATUS_GROUP, type Job } from '@/types';

const merge = (row: CalendarEntry, known: Job | undefined): CalendarEntry =>
  known
    ? {
        ...known,
        customerAddress: row.customerAddress ?? known.customerAddress,
        scheduledDate: row.scheduledDate,
        scheduledStartTime: row.scheduledStartTime,
        day: row.day,
      }
    : row;

export const useCalendarJobs = (jobs: Job[], from: string, to: string) => {
  const pendingJobs = useAppSelector(s => s.pendingJobs.items);
  const [loaded, setLoaded] = useState<{
    range: string;
    rows: CalendarEntry[];
  } | null>(null);
  const range = `${from}:${to}`;

  const load = useCallback(
    (isActive: () => boolean = () => true) =>
      fetchCalendarJobs(from, to)
        .then(rows => {
          if (isActive()) setLoaded({ range: `${from}:${to}`, rows });
        })
        .catch(e => console.warn('calendar jobs:', e?.message)),
    [from, to],
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      load(() => active);
      return () => {
        active = false;
      };
    }, [load]),
  );

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEntry[]>();
    const add = (key: string, entry: CalendarEntry) => {
      if (STATUS_GROUP[entry.status] == null) return;
      map.set(key, [...(map.get(key) ?? []), entry]);
    };
    const rows = loaded?.range === range ? loaded.rows : null;
    const known = new Map(jobs.map(j => [j.id, j]));
    rows?.forEach(r => r.day && add(r.day.date, merge(r, known.get(r.id))));
    const listed = new Set(rows?.map(r => r.id));
    const pendingIds = new Set(pendingJobs.map(p => p.id));
    jobs.forEach(j => {
      if (!j.scheduledDate || listed.has(j.id)) return;
      if (!rows || pendingIds.has(j.id)) add(j.scheduledDate, j);
    });
    return map;
  }, [jobs, pendingJobs, loaded, range]);

  return { byDay, reload: () => load() };
};

export default useCalendarJobs;
