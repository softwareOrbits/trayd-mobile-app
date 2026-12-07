import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { fetchJobs } from '@/store/jobsSlice';
import { fetchLeaveRequests } from '@/services/leave';
import { fetchTasks } from '@/services/tasks';
import { getMappedId } from '@/offline/idRemap';
import { STATUS_GROUP, type Job, type LeaveRequest, type Task } from '@/types';

export const useCalendarData = () => {
  const dispatch = useAppDispatch();
  const serverJobs = useAppSelector(s => s.jobs.items);
  const pendingJobs = useAppSelector(s => s.pendingJobs.items);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);

  const jobs = useMemo(() => {
    const serverIds = new Set(serverJobs.map(j => j.id));
    const pending = pendingJobs.filter(p => {
      if (serverIds.has(p.id)) return false;
      const realId = getMappedId(p.id);
      return !(realId && serverIds.has(realId));
    });
    return [...pending, ...serverJobs];
  }, [serverJobs, pendingJobs]);

  const load = useCallback(
    (isActive: () => boolean = () => true) =>
      Promise.all([
        dispatch(fetchJobs()),
        fetchTasks()
          .then(rows => isActive() && setTasks(rows))
          .catch(() => {}),
        fetchLeaveRequests()
          .then(
            rows =>
              isActive() &&
              setLeaves(rows.filter(r => r.status === 'approved')),
          )
          .catch(() => {}),
      ]),
    [dispatch],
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

  const undatedJobs = useMemo(
    () =>
      jobs.filter(job => {
        if (job.scheduledDate) return false;
        const group = STATUS_GROUP[job.status];
        return group === 'upcoming' || group === 'paused';
      }),
    [jobs],
  );

  const undatedTasks = useMemo(
    () => tasks.filter(t => !t.deadlineDate && t.status !== 'complete'),
    [tasks],
  );

  return {
    jobs: jobs as Job[],
    tasks,
    leaves,
    undatedJobs,
    undatedTasks,
    reload: () => load(),
  };
};

export default useCalendarData;
