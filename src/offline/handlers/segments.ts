import { editSegmentTimes } from '@/services/jobs';

import { classifyOutcome } from '../errors';
import type { FlushOutcome, Handler, MutationKind } from '../types';

export type SegmentEditPayload = {
  jobId?: string;
  entryId: string;
  startIso?: string;
  finishIso?: string;
  reason?: string | null;
};

const edit = async (p: SegmentEditPayload): Promise<FlushOutcome> => {
  try {
    await editSegmentTimes(p.entryId, {
      startIso: p.startIso,
      finishIso: p.finishIso,
      reason: p.reason,
    });
    return 'done';
  } catch (e) {
    return classifyOutcome(e);
  }
};

export const segmentHandlers: Record<
  Extract<MutationKind, 'segment.edit'>,
  Handler
> = {
  'segment.edit': p => edit(p as SegmentEditPayload),
};
