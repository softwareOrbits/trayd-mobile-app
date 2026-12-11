import { useEffect, useState } from 'react';

import { checkBookingConflicts, type BookingConflict } from '@/services/bookings';

const NONE: BookingConflict[] = [];

export const useBookingConflicts = (input: {
  start: string | null;
  end: string | null;
  memberIds: string[];
  jobId?: string;
  enabled: boolean;
}): BookingConflict[] => {
  const { start, end, jobId } = input;
  const members = [...input.memberIds].sort().join(',');
  const key =
    input.enabled && start && members
      ? [jobId ?? '', start, end ?? start, members].join('|')
      : '';
  const [found, setFound] = useState<{ key: string; rows: BookingConflict[] }>({
    key: '',
    rows: NONE,
  });

  useEffect(() => {
    if (!key || !start) return;
    let active = true;
    const t = setTimeout(() => {
      checkBookingConflicts({
        start,
        end: end ?? start,
        memberIds: members.split(','),
        jobId,
      })
        .then(rows => active && setFound({ key, rows }))
        .catch(e => console.warn('booking conflicts:', e?.message));
    }, 250);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [key, start, end, members, jobId]);

  return key && found.key === key ? found.rows : NONE;
};

export default useBookingConflicts;
