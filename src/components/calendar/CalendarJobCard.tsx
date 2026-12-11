import { Pressable, Text, View } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons';

import { useTheme } from '@/theme';
import { useThemedStyles } from '@/utils/useThemedStyles';
import { timeOf } from '@/utils/datetime';
import {
  CALENDAR_TINTS,
  makeCalendarJobStyles,
} from '@/styles/calendar.styles';
import type { CalendarEntry } from '@/services/bookings';
import { JOB_TYPE_LABEL } from '@/types';
import { dayTags, jobName, jobStatus, type StatusTone } from './calendar.helpers';

type Props = {
  job: CalendarEntry;
  onOpen: () => void;
  action?: { label: string; onPress: () => void } | null;
  compact?: boolean;
};

export const CalendarJobCard = ({ job, onOpen, action, compact }: Props) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeCalendarJobStyles);
  const released = job.day?.released === true;
  const status = released
    ? { label: 'Released', tone: 'muted' as const }
    : jobStatus(job);
  const tones: Record<StatusTone, { bg: string; fg: string }> = {
    scheduled: { bg: CALENDAR_TINTS.scheduledBg, fg: colors.secondary },
    done: { bg: CALENDAR_TINTS.doneBg, fg: colors.green },
    live: { bg: colors.warningBg, fg: CALENDAR_TINTS.liveText },
    muted: { bg: colors.surfaceMuted, fg: colors.textMuted },
  };
  const tone = tones[status.tone];
  const timing = [
    timeOf(job.scheduledStartTime),
    JOB_TYPE_LABEL[job.jobType],
    ...dayTags(job),
  ]
    .filter(Boolean)
    .join(' · ');
  const address = job.customerAddress?.trim() || 'Location to be confirmed';
  const eircode = job.customerEircode?.trim().toUpperCase() || null;

  return (
    <View style={[styles.card, released && styles.cardReleased]}>
      <Pressable
        style={({ pressed }) => [
          styles.open,
          compact && styles.openCompact,
          pressed && styles.pressed,
        ]}
        onPress={onOpen}
        accessibilityRole="button"
      >
        <View style={styles.top}>
          <Text style={[styles.name, compact && styles.nameCompact]}>
            {jobName(job)}
          </Text>
          <View style={[styles.status, { backgroundColor: tone.bg }]}>
            <Text style={[styles.statusText, { color: tone.fg }]}>
              {status.label}
            </Text>
          </View>
          <Ionicons
            name="chevron-forward"
            size={14}
            color={colors.placeholder}
            style={styles.chevron}
          />
        </View>
        <Text style={styles.time}>{timing}</Text>
        <View style={styles.loc}>
          <Ionicons name="location" size={14} color={CALENDAR_TINTS.pin} />
          <Text style={styles.address} numberOfLines={1}>
            {address}
          </Text>
          {eircode ? <Text style={styles.eircode}>{eircode}</Text> : null}
        </View>
      </Pressable>
      {action && !released ? (
        <View style={[styles.action, compact && styles.actionCompact]}>
          <Pressable
            style={({ pressed }) => [
              styles.actionBtn,
              pressed && styles.pressed,
            ]}
            onPress={action.onPress}
            accessibilityRole="button"
            accessibilityLabel={`${action.label}: ${jobName(job)}`}
          >
            <Ionicons name="play" size={14} color={colors.onPrimary} />
            <Text style={styles.actionText}>{action.label}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
};

export default CalendarJobCard;
