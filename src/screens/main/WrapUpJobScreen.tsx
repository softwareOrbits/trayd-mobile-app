import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  Text,
  View,
} from 'react-native';
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Ionicons from '@react-native-vector-icons/ionicons';
import Toast from 'react-native-toast-message';

import { Button, Input, JobFooter, JobHeader } from '@/components/ui';
import { PhotoStrip } from '@/components/jobDetail';
import { MaterialSheet } from '@/components/jobDetail/DetailModals';
import { type SelectedMaterial } from '@/components/MaterialSelect';
import { WizardScaffold } from '@/components/wizard';
import {
  addJobPhotos,
  confirmJobMaterials,
  editSegmentTimes,
  fetchAssignmentRates,
  fetchDefaultVatRate,
  fetchJobDays,
  fetchJobDetail,
  fetchJobMaterials,
  fetchJobNotes,
  fetchJobPhotos,
  fetchJobRoster,
  fetchJobSegments,
  finishJob,
  humaniseLifecycle,
  isAccessRevoked,
  pauseJob,
  type JobCrewMember,
  type JobDay,
  type JobMaterial,
  type JobNote,
  type JobSegment,
} from '@/services/jobs';
import { getMyMemberRef } from '@/services/member';
import { enqueueAction, queueFinish } from '@/services/outbox';
import { enqueue, offlineActionBlocked } from '@/offline';
import {
  addMaterial as addMaterialOffline,
  editMaterial as editMaterialOffline,
  removeMaterial as removeMaterialOffline,
} from '@/offline/materialActions';
import { loadJobCache, saveJobCache } from '@/services/jobCache';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { fetchJobs, patchJobStatus } from '@/store/jobsSlice';
import { setPendingJobStatus } from '@/store/pendingJobsSlice';
import { signOut } from '@/store/authSlice';
import { useTheme } from '@/theme';
import { useThemedStyles } from '@/utils/useThemedStyles';
import { makeWrapUpStyles } from '@/styles/wrapUp.styles';
import { acquirePhotos } from '@/utils/capturePhoto';
import { dateKey, fmtDMY } from '@/utils/datetime';
import { isNetworkError } from '@/utils/errors';
import { goBackSafe } from '@/utils/navigation';
import { toastError, toastSuccess } from '@/utils/toast';
import {
  WRAP_UP_TOTAL,
  SUMMARY_CHIPS,
  two,
  fmtClock,
  fmtMoney,
  fmtDateLong,
  diffLabelFor,
  fmtHoursMin,
  unionHours,
} from '@/components/wrapUp/helpers';
import type { JobDetail, MainStackParamList } from '@/types';

const TOTAL = WRAP_UP_TOTAL;

type SegmentEdit = { start?: Date; finish?: Date; reason: string | null };

const WrapUpJobScreen = () => {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeWrapUpStyles);
  const navigation =
    useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const { params } = useRoute<RouteProp<MainStackParamList, 'WrapUpJob'>>();
  const dispatch = useAppDispatch();
  const isOwner = useAppSelector(s => s.auth.isOwner);

  const resetToCalendar = useCallback(
    () =>
      navigation.reset({
        index: 0,
        routes: [
          { name: 'Tabs', params: { screen: 'Calendar' } },
        ],
      }),
    [navigation],
  );

  const [step, setStep] = useState(1);
  const [result, setResult] = useState<'success' | 'offline' | null>(null);
  // Multi-day jobs open on the "today or tomorrow?" decision; others skip it.
  const [phase, setPhase] = useState<'decision' | 'wizard'>('wizard');
  const [pausing, setPausing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [myMemberId, setMyMemberId] = useState<string | null>(null);

  useEffect(() => {
    getMyMemberRef()
      .then(r => setMyMemberId(r.id))
      .catch(() => {});
  }, []);

  const [team, setTeam] = useState<JobCrewMember[]>([]);

  useEffect(() => {
    fetchJobRoster(params.jobId)
      .then(setTeam)
      .catch(() => {});
  }, [params.jobId]);

  // Loaded data
  const [detail, setDetail] = useState<JobDetail | null>(null);
  const [segments, setSegments] = useState<JobSegment[]>([]);
  const [days, setDays] = useState<JobDay[]>([]);
  const [materials, setMaterials] = useState<JobMaterial[]>([]);
  const [rates, setRates] = useState<Map<string, number>>(new Map());
  const [vatRate, setVatRate] = useState(0);
  const [afterPhotos, setAfterPhotos] = useState<
    { id: string; uri: string; time: string | null }[]
  >([]);
  const [refPhotos, setRefPhotos] = useState<
    { id: string; uri: string; label: string }[]
  >([]);
  const [photoCounts, setPhotoCounts] = useState({ beforeMid: 0, after: 0 });
  const [notes, setNotes] = useState<JobNote[]>([]);

  const [matSheet, setMatSheet] = useState<'new' | string | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemUnit, setItemUnit] = useState<string | null>(null);
  const [itemQty, setItemQty] = useState('1');
  const [itemCost, setItemCost] = useState('');
  const [savingItem, setSavingItem] = useState(false);

  useEffect(() => {
    if (!result) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      resetToCalendar();
      return true;
    });
    return () => sub.remove();
  }, [result, resetToCalendar]);

  // Step 1 — start & finish times
  const [edits, setEdits] = useState<Record<string, SegmentEdit>>({});
  const [finishDate, setFinishDate] = useState<Date | null>(null);
  const [editing, setEditing] = useState(false);
  const [editSegmentId, setEditSegmentId] = useState<string | null>(null);
  const [editTarget, setEditTarget] = useState<'start' | 'finish'>('finish');
  const [editHH, setEditHH] = useState('00');
  const [editMM, setEditMM] = useState('00');
  const [editReason, setEditReason] = useState('');
  const [timeEdited, setTimeEdited] = useState(false);
  const [drafts, setDrafts] = useState<{ start?: string; finish?: string }>({});
  const [activePreset, setActivePreset] = useState<
    'down5' | 'down15' | 'now' | null
  >(null);

  // Steps 2–5
  const [capturing, setCapturing] = useState(false);
  const [summary, setSummary] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [finalHours, setFinalHours] = useState(0);
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);

  // MY open segment. An unscoped `find` returns whichever crew member's segment
  // sorts first, so editing the finish time here rewrote a colleague's clock —
  // an audited write, stamped with my name.
  const openSegment = useMemo(
    () =>
      myMemberId
        ? segments.find(
            s => s.finishTime == null && s.memberId === myMemberId,
          ) ?? null
        : null,
    [segments, myMemberId],
  );
  const anyOpen = segments.some(s => s.finishTime == null);

  const loadAfterPhotos = useCallback(async (jobId: string) => {
    try {
      const all = await fetchJobPhotos(jobId);
      const fmtT = (iso: string | null) =>
        iso
          ? new Date(iso).toLocaleTimeString('en-GB', {
              hour: '2-digit',
              minute: '2-digit',
            })
          : null;
      setAfterPhotos(
        all
          .filter(p => p.phase === 'after' && p.url)
          .map(p => ({ id: p.id, uri: p.url as string, time: fmtT(p.takenAt) })),
      );
      setRefPhotos(
        all
          .filter(p => p.phase !== 'after' && p.url)
          .map(p => ({
            id: p.id,
            uri: p.url as string,
            label: p.phase === 'during' ? 'MID' : 'BEFORE',
          })),
      );
      setPhotoCounts({
        beforeMid: all.filter(p => p.phase !== 'after').length,
        after: all.filter(p => p.phase === 'after').length,
      });
    } catch (e) {
      console.warn('after photos:', e instanceof Error ? e.message : e);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const hydrate = (
      d: JobDetail,
      segs: JobSegment[],
      mats: JobMaterial[],
      rateMap: Map<string, number>,
      vat: number,
      jobNotes: JobNote[],
      jobDays: JobDay[],
    ) => {
      setDays(jobDays);
      setDetail(d);
      setNotes(jobNotes);
      if (
        (d.jobType === 'standard' || d.jobType === 'multi_day') &&
        d.status === 'active'
      ) {
        setPhase('decision');
      }
      setSegments(segs);
      setMaterials(mats);
      setRates(rateMap);
      setVatRate(vat);
      setFinishDate(new Date());
    };

    (async () => {
      try {
        const [d, segs, mats, rateMap, vat, jobNotes, jobDays] = await Promise.all([
          fetchJobDetail(params.jobId),
          fetchJobSegments(params.jobId),
          fetchJobMaterials(params.jobId),
          fetchAssignmentRates(params.jobId).catch(() => new Map()),
          fetchDefaultVatRate().catch(() => 0),
          fetchJobNotes(params.jobId).catch(() => [] as JobNote[]),
          fetchJobDays(params.jobId).catch(() => [] as JobDay[]),
        ]);
        if (!active) return;
        hydrate(d, segs, mats, rateMap, vat, jobNotes, jobDays);
        saveJobCache(params.jobId, {
          detail: d,
          segments: segs,
          materials: mats,
          rates: [...rateMap],
          vat,
          notes: jobNotes,
        });
      } catch (e) {
        if (!isNetworkError(e)) {
          toastError(e, 'Could not load the job.');
          goBackSafe(navigation);
          return;
        }
        const cached = await loadJobCache(params.jobId);
        if (!active) return;
        if (!cached?.detail || !cached.segments) {
          goBackSafe(navigation);
          return;
        }
        hydrate(
          cached.detail,
          cached.segments,
          cached.materials ?? [],
          new Map(cached.rates ?? []),
          cached.vat ?? 0,
          cached.notes ?? [],
          cached.days ?? [],
        );
      } finally {
        if (active) setLoading(false);
      }
    })();
    loadAfterPhotos(params.jobId);
    return () => {
      active = false;
    };
  }, [params.jobId, navigation, loadAfterPhotos]);

  // Tick the live total on step 1 while the clock is still open & unedited.
  useEffect(() => {
    if (step !== 1 || editing || timeEdited || !anyOpen) return;
    const id = setInterval(() => {
      setNow(Date.now());
      setFinishDate(new Date());
    }, 1000);
    return () => clearInterval(id);
  }, [step, editing, timeEdited, anyOpen]);

  const cutoffMs = finishDate ? finishDate.getTime() : now;

  const ranges = useMemo(() => {
    const map = new Map<string, [number, number]>();
    for (const s of segments) {
      const edit = edits[s.id];
      map.set(s.id, [
        edit?.start?.getTime() ?? Date.parse(s.startTime),
        edit?.finish?.getTime() ??
          (s.finishTime ? Date.parse(s.finishTime) : cutoffMs),
      ]);
    }
    return map;
  }, [segments, edits, cutoffMs]);

  const rangeOf = (s: JobSegment): [number, number] =>
    ranges.get(s.id) ?? [Date.parse(s.startTime), cutoffMs];

  const hours = useMemo(() => unionHours([...ranges.values()]), [ranges]);

  const mySegments = useMemo(
    () => segments.filter(s => s.memberId === myMemberId),
    [segments, myMemberId],
  );

  const shownHours = isOwner ? hours : unionHours(mySegments.map(rangeOf));

  const dayGroups = useMemo(() => {
    const groups = new Map<string, JobSegment[]>();
    for (const s of mySegments) {
      const key = s.jobDayId ?? dateKey(new Date(s.startTime));
      groups.set(key, [...(groups.get(key) ?? []), s]);
    }
    return [...groups].map(([key, segs], i) => {
      const day = days.find(d => d.id === key);
      return {
        key,
        segs,
        number: day?.dayNumber ?? i + 1,
        date: new Date(
          day ? `${day.workDate.slice(0, 10)}T00:00:00` : segs[0].startTime,
        ),
      };
    });
  }, [mySegments, days]);

  const labour = useMemo(() => {
    let l = 0;
    for (const s of segments) {
      const rate = rates.get(s.memberId) ?? 0;
      const edit = edits[s.id];
      const [start, finish] = ranges.get(s.id) ?? [0, 0];
      const h =
        s.hours != null && !edit?.start && !edit?.finish
          ? s.hours
          : Math.max(0, (finish - start) / 3_600_000);
      l += h * rate;
    }
    return l;
  }, [segments, rates, ranges, edits]);

  const materialsTotal = useMemo(
    () => materials.reduce((s, m) => s + m.quantity * m.unitCost, 0),
    [materials],
  );

  const subtotal = labour + materialsTotal;
  const vatAmount = subtotal * (vatRate / 100);
  const draftTotal = subtotal + vatAmount;

  // ----- Step 1: time edit (start or finish) -----
  const editSegment = segments.find(s => s.id === editSegmentId) ?? null;

  const timeFor = (segment: JobSegment, target: 'start' | 'finish') =>
    new Date(rangeOf(segment)[target === 'start' ? 0 : 1]);

  const baseFor = (target: 'start' | 'finish') =>
    editSegment ? timeFor(editSegment, target) : null;

  const openEditor = (segment: JobSegment, target: 'start' | 'finish') => {
    const d = timeFor(segment, target);
    setEditSegmentId(segment.id);
    setEditTarget(target);
    setEditHH(two(d.getHours()));
    setEditMM(two(d.getMinutes()));
    setEditReason(edits[segment.id]?.reason ?? '');
    setDrafts({});
    setActivePreset(null);
    setEditing(true);
  };

  const switchTarget = (target: 'start' | 'finish') => {
    if (target === editTarget) return;
    const d = baseFor(target) ?? new Date();
    const [hh, mm] = (drafts[target] ?? fmtClock(d)).split(':');
    setDrafts({ ...drafts, [editTarget]: `${editHH}:${editMM}` });
    setEditTarget(target);
    setEditHH(hh);
    setEditMM(mm);
    setActivePreset(null);
  };

  const editedDate = (target: 'start' | 'finish' = editTarget) => {
    const d = new Date(baseFor(target) ?? Date.now());
    const draft =
      target === editTarget ? `${editHH}:${editMM}` : drafts[target];
    if (draft == null) return d;
    const [hh, mm] = draft.split(':');
    const h = Math.min(23, Math.max(0, parseInt(hh, 10) || 0));
    const m = Math.min(59, Math.max(0, parseInt(mm, 10) || 0));
    if (h !== d.getHours() || m !== d.getMinutes()) d.setHours(h, m, 0, 0);
    return d;
  };

  // Manual HH/MM edits clear the active preset highlight.
  const onEditHH = (v: string) => {
    setEditHH(v);
    setActivePreset(null);
  };
  const onEditMM = (v: string) => {
    setEditMM(v);
    setActivePreset(null);
  };

  const applyPreset = (kind: 'down5' | 'down15' | 'now') => {
    const d = kind === 'now' ? new Date() : editedDate();
    if (kind === 'down5') {
      d.setMinutes(d.getMinutes() - (d.getMinutes() % 5), 0, 0);
    } else if (kind === 'down15') {
      d.setMinutes(d.getMinutes() - (d.getMinutes() % 15), 0, 0);
    }
    setEditHH(two(d.getHours()));
    setEditMM(two(d.getMinutes()));
    setActivePreset(kind);
  };

  const saveTimeEdit = () => {
    if (!editSegment) return;
    const startAt = editedDate('start');
    const finishAt = editedDate('finish');
    const start = startAt.getTime();
    const finish = finishAt.getTime();
    const [prevStart, prevFinish] = rangeOf(editSegment);
    const startChanged = start !== prevStart;
    const finishChanged = finish !== prevFinish;
    const isOpen = editSegment.finishTime == null;
    const endsJob = isOpen && finishChanged;
    if (!startChanged && !finishChanged) {
      setEditing(false);
      return;
    }
    const reject = (text1: string) => Toast.show({ type: 'error', text1 });

    if (Math.max(start, finish) > Date.now() + 5 * 60_000) {
      reject('That time is in the future.');
      return;
    }
    if (finish <= start) {
      reject('The start has to be before the finish.');
      return;
    }
    if (
      endsJob &&
      segments.some(s => s.finishTime == null && s.id !== editSegment.id && rangeOf(s)[0] >= finish)
    ) {
      reject('Someone clocked in after that time.');
      return;
    }
    const overlaps = segments.some(s => {
      if (s.id === editSegment.id || s.memberId !== editSegment.memberId) {
        return false;
      }
      const [otherStart, otherFinish] = rangeOf(s);
      return Math.min(finish, otherFinish) - Math.max(start, otherStart) > 60_000;
    });
    if (overlaps) {
      reject('That overlaps other time on this job.');
      return;
    }

    if (endsJob) {
      setFinishDate(finishAt);
      setTimeEdited(true);
    }
    setEdits(prev => ({
      ...prev,
      [editSegment.id]: {
        ...prev[editSegment.id],
        ...(startChanged ? { start: startAt } : {}),
        ...(finishChanged && !isOpen ? { finish: finishAt } : {}),
        reason: editReason.trim() || null,
      },
    }));
    setEditing(false);
  };

  // ----- Step 2: after photos -----
  const addAfterPhoto = async () => {
    if (capturing) return;
    if (offlineActionBlocked()) return;
    const [asset] = await acquirePhotos({ quality: 0.7, maxSize: 1600 });
    if (!asset) return;
    setCapturing(true);
    const stamp = Date.now();
    const items = [
      {
        phase: 'after' as const,
        uri: asset.uri,
        base64: asset.base64,
        type: asset.type,
        clientKey: `${params.jobId}-${stamp}`,
      },
    ];
    const queueOffline = async () => {
      await enqueue({
        id: `${params.jobId}:photos:${stamp}`,
        kind: 'job.addPhotos',
        payload: {
          clientId: `${params.jobId}-${stamp}`,
          jobId: params.jobId,
          photos: items,
        },
      });
      setAfterPhotos(prev => [
        ...prev,
        { id: items[0].clientKey, uri: asset.uri, time: fmtClock(new Date()) },
      ]);
      setPhotoCounts(prev => ({ ...prev, after: prev.after + 1 }));
      toastSuccess('Saved offline. The photo uploads when you reconnect.');
    };
    try {
      const { uploaded } = await addJobPhotos({
        jobId: params.jobId,
        photos: items,
      });
      if (!uploaded) {
        await queueOffline();
        return;
      }
      await loadAfterPhotos(params.jobId);
    } catch (e) {
      if (isNetworkError(e)) {
        await queueOffline();
      } else {
        toastError(e, 'Could not upload the photo.');
      }
    } finally {
      setCapturing(false);
    }
  };

  const openNewMaterial = () => {
    setItemName('');
    setItemUnit(null);
    setItemQty('1');
    setItemCost('');
    setMatSheet('new');
  };

  const openEditMaterial = (m: JobMaterial) => {
    setItemName(m.description);
    setItemUnit(m.unit);
    setItemQty(String(m.quantity));
    setItemCost(m.unitCost ? String(m.unitCost) : '');
    setMatSheet(m.id);
  };

  const onPickMaterial = (m: SelectedMaterial) => {
    setItemName(m.name);
    setItemUnit(m.unit);
    if (m.sellPrice != null) setItemCost(String(m.sellPrice));
  };

  const saveMaterial = async () => {
    if (!detail || !itemName.trim() || !matSheet || savingItem) return;
    if (offlineActionBlocked()) return;
    setSavingItem(true);
    const qty = Math.max(1, parseFloat(itemQty.replace(',', '.')) || 1);
    const cost = parseFloat(itemCost.replace(',', '.')) || 0;
    try {
      if (matSheet === 'new') {
        const { queued, material } = await addMaterialOffline({
          jobId: detail.id,
          description: itemName.trim(),
          quantity: qty,
          unitCost: cost,
          unit: itemUnit,
          source: 'van_stock',
        });
        if (queued) {
          const next = [...materials, material];
          setMaterials(next);
          saveJobCache(detail.id, { materials: next });
        } else {
          setMaterials(await fetchJobMaterials(detail.id));
        }
        setMatSheet(null);
        toastSuccess(
          queued ? 'Saved offline. It syncs when you’re back online.' : 'Item logged.',
        );
      } else {
        const editedId = matSheet;
        const { queued } = await editMaterialOffline(editedId, {
          description: itemName.trim(),
          quantity: qty,
          unitCost: cost,
        });
        if (queued) {
          const next = materials.map(m =>
            m.id === editedId
              ? { ...m, description: itemName.trim(), quantity: qty, unitCost: cost }
              : m,
          );
          setMaterials(next);
          saveJobCache(detail.id, { materials: next });
        } else {
          setMaterials(await fetchJobMaterials(detail.id));
        }
        setMatSheet(null);
        toastSuccess(
          queued ? 'Saved offline. It syncs when you’re back online.' : 'Item updated.',
        );
      }
    } catch (e) {
      toastError(e, 'Could not save the item.');
    } finally {
      setSavingItem(false);
    }
  };

  const removeMaterial = async () => {
    if (!detail || matSheet === 'new' || !matSheet || savingItem) return;
    if (offlineActionBlocked()) return;
    setSavingItem(true);
    const removedId = matSheet;
    try {
      const { queued } = await removeMaterialOffline(removedId);
      if (queued) {
        const next = materials.filter(m => m.id !== removedId);
        setMaterials(next);
        saveJobCache(detail.id, { materials: next });
      } else {
        setMaterials(await fetchJobMaterials(detail.id));
      }
      setMatSheet(null);
      toastSuccess(
        queued ? 'Saved offline. It syncs when you’re back online.' : 'Item removed.',
      );
    } catch (e) {
      toastError(e, 'Could not remove the item.');
    } finally {
      setSavingItem(false);
    }
  };

  const toggleChip = (phrase: string) =>
    setSummary(prev =>
      prev.trim() ? `${prev.trimEnd()}\n${phrase}.` : `${phrase}.`,
    );

  // ----- Step 5: submit -----
  const submit = async () => {
    if (submitting || !finishDate) return;
    if (offlineActionBlocked()) return;
    setSubmitting(true);
    const finishIso = finishDate.toISOString();
    const changes = segments.flatMap(s => {
      const edit = edits[s.id];
      if (!edit) return [];
      return [
        {
          entryId: s.id,
          startIso: edit.start?.toISOString(),
          finishIso: edit.finish?.toISOString(),
          reason: edit.reason,
        },
      ];
    });
    try {
      await confirmJobMaterials(params.jobId).catch(() => {});
      for (const { entryId, ...patch } of changes) {
        await editSegmentTimes(entryId, patch);
      }
      const total = await finishJob({
        jobId: params.jobId,
        summary,
        totalHours: Number(hours.toFixed(2)),
        atIso: finishIso,
      });
      setFinalHours(isOwner ? total || hours : shownHours);
      dispatch(fetchJobs());
      setSubmittedAt(fmtClock(new Date()));
      setResult('success');
    } catch (e) {
      if (isNetworkError(e)) {
        await enqueue({
          id: `${params.jobId}:confirmMaterials:${finishIso}`,
          kind: 'job.confirmMaterials',
          payload: { jobId: params.jobId },
        });
        for (const change of changes) {
          await enqueue({
            id: `${change.entryId}:edit:${finishIso}`,
            kind: 'segment.edit',
            payload: { jobId: params.jobId, ...change },
          });
        }
        await queueFinish({
          jobId: params.jobId,
          summary: summary.trim() || null,
          totalHours: null,
          atIso: finishIso,
        });
        dispatch(patchJobStatus({ id: params.jobId, status: 'awaiting_review' }));
        dispatch(
          setPendingJobStatus({ id: params.jobId, status: 'awaiting_review' }),
        );
        if (detail) {
          saveJobCache(params.jobId, {
            detail: { ...detail, status: 'awaiting_review' },
          });
        }
        setFinalHours(shownHours);
        setSubmittedAt(fmtClock(new Date()));
        setResult('offline');
      } else if (isAccessRevoked(e)) {
        dispatch(signOut());
      } else {
        Toast.show({
          type: 'error',
          text1:
            e instanceof Error ? humaniseLifecycle(e.message) : 'Submit failed.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const othersWorking = segments.filter(
    s => s.finishTime == null && s.memberId !== myMemberId,
  );

  const continueTomorrow = async () => {
    if (pausing) return;
    if (offlineActionBlocked()) return;
    setPausing(true);
    const atIso = new Date().toISOString();
    try {
      await pauseJob(params.jobId, atIso);
      if (!othersWorking.length) {
        dispatch(patchJobStatus({ id: params.jobId, status: 'paused' }));
      }
      dispatch(fetchJobs());
      toastSuccess('Paused. See you tomorrow.');
      resetToCalendar();
    } catch (e) {
      if (isNetworkError(e)) {
        await enqueueAction({
          id: `${params.jobId}:pause:${atIso}`,
          jobId: params.jobId,
          kind: 'pause',
          atIso,
          crew: false,
        });
        const paused = !othersWorking.length;
        if (paused) {
          dispatch(patchJobStatus({ id: params.jobId, status: 'paused' }));
          dispatch(setPendingJobStatus({ id: params.jobId, status: 'paused' }));
        }
        if (detail) {
          saveJobCache(params.jobId, {
            detail: paused ? { ...detail, status: 'paused' } : detail,
            segments: segments.map(s =>
              s.finishTime == null && s.memberId === myMemberId
                ? {
                    ...s,
                    finishTime: atIso,
                    hours: Math.max(
                      0,
                      (Date.parse(atIso) - Date.parse(s.startTime)) / 3_600_000,
                    ),
                  }
                : s,
            ),
          });
        }
        Toast.show({ type: 'info', text1: 'Saved offline. It will sync.' });
        resetToCalendar();
      } else if (isAccessRevoked(e)) {
        dispatch(signOut());
      } else {
        Toast.show({
          type: 'error',
          text1: e instanceof Error ? humaniseLifecycle(e.message) : 'Could not pause.',
        });
      }
    } finally {
      setPausing(false);
    }
  };

  const onBack = () => {
    if (editing) return setEditing(false);
    if (step > 1) return setStep(s => s - 1);
    navigation.goBack();
  };

  // ---------------- Result screens ----------------
  if (result) {
    const success = result === 'success';
    const owner = detail?.createdByName ?? 'Your office';
    return (
      <View style={styles.flex}>
        <JobHeader
          title=""
          onBack={() => resetToCalendar()}
          right={<Text style={styles.resultLogo}>TRAYD</Text>}
        />

        <View style={styles.resultBody}>
          <View
            style={[
              styles.resultIcon,
              { backgroundColor: success ? colors.primary : colors.surfaceMuted },
            ]}
          >
            <Ionicons
              name={success ? 'checkmark' : 'cloud-offline-outline'}
              size={40}
              color={success ? colors.onPrimary : colors.textMuted}
            />
          </View>

          <Text style={styles.resultEyebrow}>
            {success
              ? `SUBMITTED${submittedAt ? ` · ${submittedAt}` : ''}`
              : `SAVED OFFLINE${submittedAt ? ` · ${submittedAt}` : ''}`}
          </Text>
          <Text style={styles.resultTitle}>
            {success ? 'Good work. 👋' : 'Saved on your phone.'}
          </Text>
          <Text style={styles.resultText}>
            {success
              ? `${owner} has been notified. You’ll get a push when the invoice is approved.`
              : 'Nothing to do. Trayd will send this automatically when signal returns.'}
          </Text>

          <View style={styles.resultCard}>
            <View style={styles.resultCardHead}>
              <Text style={styles.resultCardName} numberOfLines={1}>
                {(detail?.customerName ?? 'Job').toUpperCase()}
              </Text>
              <View style={styles.reviewBadge}>
                <Text style={styles.reviewBadgeText}>
                  {success ? 'AWAITING REVIEW' : 'WAITING TO SYNC'}
                </Text>
              </View>
            </View>
            <Text style={styles.resultCardStat}>
              {`${fmtHoursMin(finalHours)} · ${fmtMoney(materialsTotal)} materials`}
            </Text>
          </View>
        </View>

        <JobFooter>
          <Button
            label="Back to jobs"
            fullWidth
            onPress={() => resetToCalendar()}
          />
          {success ? (
            <Pressable
              onPress={() =>
                navigation.reset({
                  index: 1,
                  routes: [
                    { name: 'Tabs' },
                    {
                      name: 'StartJob',
                      params: isOwner ? undefined : { intent: 'start' },
                    },
                  ],
                })
              }
              hitSlop={8}
              style={styles.linkBtn}
            >
              <Text style={styles.linkText}>Start another job</Text>
            </Pressable>
          ) : null}
        </JobFooter>
      </View>
    );
  }

  if (loading || !detail) {
    return (
      <View style={[styles.flex, styles.centered]}>
        <ActivityIndicator color={colors.secondary} />
      </View>
    );
  }

  // ---------------- Multi-day decision screen ----------------
  if (phase === 'decision') {
    // Current day's portion (mds §5.5): segments/materials tagged to the day.
    const dayIds = Array.from(
      new Set(segments.map(s => s.jobDayId).filter(Boolean)),
    );
    const currentDayId =
      openSegment?.jobDayId ?? dayIds[dayIds.length - 1] ?? null;
    const dayHours = currentDayId
      ? mySegments
          .filter(s => s.jobDayId === currentDayId)
          .reduce((sum, s) => {
            if (s.finishTime == null) {
              return sum + Math.max(0, (now - new Date(s.startTime).getTime()) / 3_600_000);
            }
            return sum + (s.hours ?? 0);
          }, 0)
      : shownHours;
    const dayMats = currentDayId
      ? materials
          .filter(m => m.jobDayId === currentDayId)
          .reduce((sum, m) => sum + m.quantity * m.unitCost, 0)
      : materialsTotal;
    const dayNumber = Math.max(1, dayIds.length || 1);

    return (
      <View style={styles.flex}>
        <JobHeader title="Wrapping up" onBack={() => navigation.goBack()} />

        <View style={styles.decisionBody}>
          <Text style={styles.decisionEyebrow}>
            {(detail.customerName ?? 'JOB').toUpperCase()}
          </Text>
          <Text style={styles.decisionTitle}>
            Finishing today, or back tomorrow?
          </Text>
          <Text style={styles.decisionSubtitle}>
            If you’re back tomorrow, the timer pauses and the job stays open.
            Materials, photos, and notes all roll into one invoice on the last
            day.
          </Text>

          <View style={styles.recommendCard}>
            <View style={styles.recommendTop}>
              <Text style={styles.recommendBadge}>JOB’S COMPLETE</Text>
              <Ionicons name="checkmark" size={18} color={colors.onPrimary} />
            </View>
            <Text style={styles.recommendTitle}>Finish &amp; submit</Text>
            <Text style={styles.recommendText}>
              Submit to your office now · one draft invoice for the whole job.
            </Text>
            <View style={styles.recommendStat}>
              <Text style={styles.recommendStatText}>
                {`Day ${dayNumber} so far · ${fmtHoursMin(dayHours)} · ${fmtMoney(dayMats)} materials`}
              </Text>
            </View>
          </View>

          <View style={styles.altCard}>
            <View style={styles.altCardHead}>
              <Text style={styles.altCardTitle}>Continue tomorrow</Text>
              <Ionicons name="time-outline" size={18} color={colors.secondary} />
            </View>
            <Text style={styles.altCardText}>
              Job stays open · status changes to{' '}
              <Text style={styles.recommendStrong}>Paused</Text> · everything
              carries over.
            </Text>
          </View>
        </View>

        <JobFooter>
          <Button
            label="Finish & submit"
            fullWidth
            disabled={pausing}
            onPress={() => setPhase('wizard')}
          />
          <Button
            label="Continue tomorrow"
            variant="outlined"
            color="secondary"
            fullWidth
            loading={pausing}
            onPress={continueTomorrow}
          />
        </JobFooter>
      </View>
    );
  }

  // ---------------- Wizard ----------------
  // The owner ("Síle" in the design) — fall back to a generic label.
  const ownerName = detail.createdByName ?? 'your office';
  const customerNotes = notes.filter(
    n => n.visibility === 'customer_visible',
  ).length;
  const notesValue =
    notes.length === 0
      ? '-'
      : customerNotes === 0
      ? `${notes.length} employer-only`
      : `${notes.length} note${notes.length === 1 ? '' : 's'}`;

  let title = '';
  let subtitle: string | undefined;
  let body: React.ReactNode = null;
  let footer: React.ReactNode = null;

  if (step === 1 && editing) {
    const base = baseFor(editTarget) ?? new Date();
    const editD = editedDate();
    const diffMin = Math.round((editD.getTime() - base.getTime()) / 60_000);
    const presets: { k: 'down5' | 'down15' | 'now'; label: string }[] = [
      { k: 'down5', label: 'Round down 5m' },
      { k: 'down15', label: 'Round down 15m' },
      ...(editTarget === 'finish' && editSegment?.finishTime == null
        ? [{ k: 'now' as const, label: `Now · ${fmtClock(new Date())}` }]
        : []),
    ];
    title = 'Edit job times';
    subtitle =
      'Use this if you forgot to start or stop the timer. Your office sees a small note that the time was edited.';
    body = (
      <View style={styles.gap16}>
        <View style={styles.segToggle}>
          {(['start', 'finish'] as const).map(t => (
            <Pressable
              key={t}
              style={[styles.segItem, editTarget === t && styles.segItemOn]}
              onPress={() => switchTarget(t)}
            >
              <Text
                style={[styles.segText, editTarget === t && styles.segTextOn]}
              >
                {t === 'start' ? 'Start time' : 'Finish time'}
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.dateRow}>
          <Text style={styles.dateLabel}>DATE</Text>
          <Text style={styles.dateValue}>{fmtDateLong(editD)}</Text>
        </View>

        <View style={styles.timeEditCard}>
          <View style={styles.timeEditRow}>
            <Input
              value={editHH}
              onChangeText={onEditHH}
              keyboardType="number-pad"
              maxLength={2}
              style={styles.timeBox}
              containerStyle={styles.timeBoxWrap}
            />
            <Text style={styles.timeColon}>:</Text>
            <Input
              value={editMM}
              onChangeText={onEditMM}
              keyboardType="number-pad"
              maxLength={2}
              style={styles.timeBox}
              containerStyle={styles.timeBoxWrap}
            />
          </View>
          <View style={styles.timeEditFoot}>
            <Text style={styles.timeEditFootLabel}>
              {editTarget === 'start' ? 'START AT' : 'FINISH AT'}
            </Text>
            <Text style={styles.timeEditFootValue}>{`${editHH}:${editMM}`}</Text>
          </View>
        </View>

        <Text style={styles.presetHeading}>QUICK PRESETS</Text>
        <View style={styles.presetWrap}>
          {presets.map(p => {
            const on = activePreset === p.k;
            return (
              <Pressable
                key={p.k}
                style={[styles.preset, on && styles.presetOn]}
                onPress={() => applyPreset(p.k)}
              >
                <Text style={[styles.presetText, on && styles.presetTextOn]}>
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Details list */}
        <View style={styles.detailList}>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Logged time</Text>
            <Text style={styles.detailMuted}>{fmtClock(base)}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>You&apos;re setting</Text>
            <Text style={styles.detailStrong}>{`${editHH}:${editMM}`}</Text>
          </View>
          <View style={[styles.detailRow, styles.detailRowLast]}>
            <Text style={styles.detailLabel}>Difference</Text>
            <Text style={styles.detailDiff}>{diffLabelFor(diffMin)}</Text>
          </View>
        </View>

        <Input
          label="Reason for edit (optional)"
          placeholder={`Forgot to stop the timer when I left site.`}
          value={editReason}
          onChangeText={setEditReason}
          multiline
          numberOfLines={3}
          style={styles.reasonInput}
        />
      </View>
    );
    footer = (
      <Button
        label="Save times"
        fullWidth
        onPress={saveTimeEdit}
      />
    );
  } else if (step === 1) {
    const myHours = unionHours(mySegments.map(rangeOf));
    title = 'Finishing now?';
    subtitle =
      dayGroups.length > 1
        ? 'Check the times for each day before you finish.'
        : 'Check your times before you finish.';
    body = (
      <View style={styles.gap12}>
        {dayGroups.map(g => {
          const single = g.segs.length === 1;
          return (
          <View key={g.key} style={styles.dayCard}>
            <View style={styles.dayHead}>
              <View style={styles.dayHeadMain}>
                <Text style={styles.dayTitle} numberOfLines={1}>
                  {`Day ${g.number} · ${fmtDateLong(g.date)}`}
                </Text>
                {single ? (
                  <Pressable
                    onPress={() => openEditor(g.segs[0], 'start')}
                    hitSlop={12}
                    accessibilityRole="button"
                    accessibilityLabel={`Edit day ${g.number} times`}
                  >
                    <Text style={styles.editLink}>Edit</Text>
                  </Pressable>
                ) : null}
              </View>
              <Text style={styles.dayHours}>
                {fmtHoursMin(unionHours(g.segs.map(rangeOf)))}
              </Text>
            </View>
            {g.segs.map((s, i) => {
              return (
                <View
                  key={s.id}
                  style={i > 0 && styles.dayRowDivider}
                >
                  {!single ? (
                    <View style={styles.dayRowHead}>
                      <Text style={styles.dayName}>{`Session ${i + 1}`}</Text>
                      <Pressable
                        onPress={() => openEditor(s, 'start')}
                        hitSlop={12}
                        accessibilityRole="button"
                      >
                        <Text style={styles.editLink}>Edit</Text>
                      </Pressable>
                    </View>
                  ) : null}
                  <View style={styles.dayTimes}>
                    {(['start', 'finish'] as const).map(t => {
                      const at = timeFor(s, t);
                      const live =
                        t === 'finish' && s.finishTime == null && !timeEdited;
                      const changed =
                        t === 'start'
                          ? edits[s.id]?.start != null
                          : s.finishTime == null
                          ? timeEdited
                          : edits[s.id]?.finish != null;
                      const otherDay = dateKey(at) !== dateKey(g.date);
                      const note = [
                        otherDay ? fmtDMY(at) : null,
                        changed ? 'Edited' : live ? 'Now' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ');
                      return (
                        <Pressable
                          key={t}
                          style={({ pressed }) => [
                            styles.dayTime,
                            t === 'finish' && styles.dayTimeSplit,
                            pressed && styles.dayTimePressed,
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel={`${
                            t === 'start' ? 'Started' : 'Finished'
                          } ${fmtClock(at)}, edit`}
                          onPress={() => openEditor(s, t)}
                        >
                          <Text style={styles.timeLabel}>
                            {t === 'start' ? 'STARTED' : 'FINISHED'}
                          </Text>
                          <View style={styles.dayTimeLine}>
                            <Text style={styles.dayTimeValue}>
                              {fmtClock(at)}
                            </Text>
                            {note ? (
                              <Text style={styles.dayTimeNote}>{note}</Text>
                            ) : null}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </View>
          );
        })}
        {mySegments.length === 0 ? (
          <View style={styles.sumCard}>
            <Text style={styles.sumNote}>You have no time logged on this job.</Text>
          </View>
        ) : null}
        <View style={styles.sumCard}>
          <Text style={styles.totalLabel}>HOURS WORKED</Text>
          <Text style={styles.sumValue}>{fmtHoursMin(myHours)}</Text>
        </View>
        <View style={styles.warnBox}>
          <Ionicons name="alert-circle" size={18} color={colors.warning} />
          <Text style={styles.warnText}>
            <Text style={styles.warnStrong}>Wrong time? </Text>
            Tap it to fix it. We log the change so {ownerName} can see it.
          </Text>
        </View>
      </View>
    );
    footer = (
      <>
        <Button
          label={
            anyOpen && finishDate
              ? `Finish at ${fmtClock(finishDate)} ✓`
              : 'Finish job'
          }
          fullWidth
          onPress={() => setStep(2)}
        />
        <Pressable
          onPress={() => navigation.goBack()}
          hitSlop={8}
          style={styles.linkBtn}
        >
          <Text style={styles.linkText}>Not yet, keep working</Text>
        </Pressable>
      </>
    );
  } else if (step === 2) {
    title = 'Snap after photos.';
    subtitle =
      'Two or three of the finished work. They sit next to the before shots.';
    body = (
      <View style={styles.gap16}>
        {afterPhotos.length ? (
          <PhotoStrip
            photos={afterPhotos.map(p => ({
              label: p.time ? `AFTER · ${p.time}` : 'AFTER',
              uri: p.uri,
            }))}
            grouped
          />
        ) : null}

        <Pressable style={styles.photoTile} onPress={addAfterPhoto}>
          {capturing ? (
            <ActivityIndicator color={colors.textMuted} />
          ) : (
            <>
              <Ionicons
                name="camera-outline"
                size={28}
                color={colors.textMuted}
              />
              <Text style={styles.photoTileText}>Add another</Text>
            </>
          )}
        </Pressable>

        {refPhotos.length ? (
          <PhotoStrip
            photos={refPhotos.map(p => ({ label: p.label, uri: p.uri }))}
            grouped
          />
        ) : null}
      </View>
    );
    footer = (
      <>
        <Button label="Continue" fullWidth onPress={() => setStep(3)} />
        <Pressable onPress={() => setStep(3)} hitSlop={8} style={styles.linkBtn}>
          <Text style={styles.linkText}>Skip</Text>
        </Pressable>
      </>
    );
  } else if (step === 3) {
    title = 'What got done?';
    subtitle =
      'A line or two. This is the description your office and the customer may see on the invoice.';
    body = (
      <View style={styles.gap16}>
        <Input
          placeholder="e.g. Replaced 22mm ball valve and 1m of copper pipe behind boiler. Pressure tested, no leaks remaining."
          value={summary}
          onChangeText={setSummary}
          multiline
          numberOfLines={5}
          style={styles.summaryInput}
        />
        <View>
          <Text style={styles.quickAddLabel}>QUICK ADD</Text>
          <View style={styles.chipWrap}>
            {SUMMARY_CHIPS.map(c => (
              <Pressable
                key={c}
                style={styles.chip}
                onPress={() => toggleChip(c)}
              >
                <Text style={styles.chipText}>+ {c}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        <View style={styles.infoBox}>
          <Text style={styles.infoText}>
            AI uses this as the description line, so keep it factual. Trayd will
            not reword it.
          </Text>
        </View>
      </View>
    );
    footer = <Button label="Continue" fullWidth onPress={() => setStep(4)} />;
  } else if (step === 4) {
    const scanReceipt = () =>
      navigation.navigate('AddReceipt', { jobId: params.jobId });
    title = 'Materials look right?';
    subtitle =
      'Everything logged across the day, in one list. Make sure nothing’s missing before submitting.';
    body = (
      <View style={styles.gap12}>
        <View style={styles.card}>
          {materials.length ? (
            materials.map((m, i) => (
              <Pressable
                key={m.id}
                onPress={() => openEditMaterial(m)}
                style={[
                  styles.matRow,
                  i < materials.length - 1 && styles.matDivider,
                ]}
              >
                <View style={styles.matMain}>
                  <Text style={styles.matName}>{m.description}</Text>
                  <View style={styles.matMeta}>
                    <View style={styles.matChip}>
                      <Text style={styles.matChipText}>
                        {m.source === 'receipt' ? 'RECEIPT' : 'VAN STOCK'}
                      </Text>
                    </View>
                    <Text style={styles.matQty}>{`qty ${m.quantity}`}</Text>
                  </View>
                </View>
                <Text style={styles.matAmount}>
                  {fmtMoney(m.quantity * m.unitCost)}
                </Text>
              </Pressable>
            ))
          ) : (
            <Text style={styles.emptyText}>Nothing logged.</Text>
          )}
          <Pressable style={styles.addItemBtn} onPress={openNewMaterial}>
            <Ionicons name="add" size={16} color={colors.secondary} />
            <Text style={styles.addItemText}>Add item</Text>
          </Pressable>
        </View>

        <View style={styles.materialsTotalBar}>
          <Text style={styles.materialsTotalBarLabel}>MATERIALS TOTAL</Text>
          <Text style={styles.materialsTotalBarValue}>
            {fmtMoney(materialsTotal)}
          </Text>
        </View>
      </View>
    );
    footer = (
      <>
        <Button
          label="Looks right, continue"
          fullWidth
          onPress={() => setStep(5)}
        />
        <Pressable onPress={scanReceipt} hitSlop={8} style={styles.linkBtn}>
          <Text style={styles.editLink}>Scan a receipt</Text>
        </Pressable>
      </>
    );
  } else {
    const stillWorking = Array.from(
      new Set(
        othersWorking.map(
          s => team.find(m => m.id === s.memberId)?.name ?? 'a team member',
        ),
      ),
    ).join(', ');
    const crewCount = new Set(segments.map(s => s.memberId)).size;
    const labourCrew = crewCount <= 1 ? 'just you' : `team of ${crewCount}`;
    const dayIds = Array.from(
      new Set(segments.map(s => s.jobDayId).filter(Boolean)),
    );
    const totalDays = Math.max(1, dayIds.length);
    const jobMeta = [
      detail.customerEircode,
      totalDays > 1 ? `day ${totalDays} of ${totalDays}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    title = `Send this to ${ownerName}?`;
    subtitle = `This is a draft summary, not the final invoice. ${ownerName} reviews the full line-by-line and edits before sending. Catch anything wrong now.`;
    body = (
      <View style={styles.gap12}>
        <View style={styles.draftCard}>
          <View style={styles.draftHead}>
            <Text style={styles.draftEyebrow}>JOB</Text>
            <View style={styles.reviewBadge}>
              <Text style={styles.reviewBadgeText}>AWAITING REVIEW</Text>
            </View>
          </View>
          <Text style={styles.draftCustomer}>
            {detail.customerName ?? 'Customer'}
          </Text>
          {jobMeta ? <Text style={styles.draftMeta}>{jobMeta}</Text> : null}

          <View style={styles.draftDivider} />
          <DraftRow
            label={isOwner ? `Labour · ${labourCrew}` : 'Your time'}
            value={fmtHoursMin(shownHours)}
          />
          <DraftRow
            label={`Materials · ${materials.length} line${materials.length === 1 ? '' : 's'}`}
            value={fmtMoney(materialsTotal)}
          />
          <DraftRow
            label="Before / after photos"
            value={`${photoCounts.beforeMid} + ${photoCounts.after}`}
          />
          <DraftRow label="Notes" value={notesValue} last />

          <View style={styles.draftTotalRow}>
            <View>
              <Text style={styles.draftTotalLabel}>DRAFT TOTAL</Text>
              <Text style={styles.draftTotalSub}>{`INCL. ${vatRate}% VAT`}</Text>
            </View>
            <Text style={styles.draftTotalValue}>{fmtMoney(draftTotal)}</Text>
          </View>
          <Text style={styles.draftCaveat}>
            {ownerName}&apos;s review may change this
          </Text>
        </View>

        {othersWorking.length && myMemberId ? (
          <View style={styles.warnBox}>
            <Ionicons name="alert-circle" size={18} color={colors.warning} />
            <Text style={styles.warnText}>
              {`Still working: ${stillWorking}. Finishing clocks them out.`}
            </Text>
          </View>
        ) : null}

        <View style={styles.warnBox}>
          <Ionicons name="information-circle" size={18} color={colors.warning} />
          <Text style={styles.warnText}>
            You won’t see the final invoice document. Once {ownerName} approves,
            this job goes Approved.
          </Text>
        </View>
      </View>
    );
    footer = (
      <>
        <Button
          label={`Submit to ${ownerName}`}
          leftIcon="paper-plane"
          fullWidth
          loading={submitting}
          onPress={submit}
        />
        <Pressable onPress={() => setStep(1)} hitSlop={8} style={styles.linkBtn}>
          <Text style={styles.linkText}>Go back and fix something</Text>
        </Pressable>
      </>
    );
  }

  return (
    <>
      <WizardScaffold
        step={step}
        total={TOTAL}
        flowLabel="Wrap up"
        title={title}
        subtitle={subtitle}
        onBack={onBack}
        onCancel={() => navigation.goBack()}
        footer={footer}
      >
        {body}
      </WizardScaffold>
      <MaterialSheet
        mode={matSheet}
        itemName={itemName}
        itemUnit={itemUnit}
        itemQty={itemQty}
        itemCost={itemCost}
        saving={savingItem}
        onPick={onPickMaterial}
        onChangeQty={setItemQty}
        onChangeCost={setItemCost}
        onSave={saveMaterial}
        onRemove={removeMaterial}
        onClose={() => setMatSheet(null)}
      />
    </>
  );
};

const DraftRow = ({
  label,
  value,
  last,
}: {
  label: string;
  value: string;
  last?: boolean;
}) => {
  const styles = useThemedStyles(makeWrapUpStyles);
  return (
    <View style={[styles.draftRow, last && styles.draftRowLast]}>
      <Text style={styles.draftRowLabel}>{label}</Text>
      <Text style={styles.draftRowValue}>{value}</Text>
    </View>
  );
};

export default WrapUpJobScreen;
