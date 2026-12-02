import { Pressable, Text, View } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons';

import { useTheme } from '@/theme';
import { useThemedStyles } from '@/utils/useThemedStyles';
import { timeOf } from '@/utils/datetime';
import { makeCalendarStyles } from '@/styles/calendar.styles';
import type { Task } from '@/types';

type Props = {
  task: Task;
  onPress: () => void;
  compact?: boolean;
};

export const CalendarTaskRow = ({ task, onPress, compact }: Props) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeCalendarStyles);
  const time =
    timeOf(task.deadlineTime) ?? (task.deadlineDate ? 'Any time' : 'No date');
  const meta =
    task.description?.trim() ||
    `Assigned by ${task.creator?.name ?? 'your team'}`;

  return (
    <Pressable
      style={({ pressed }) => [
        styles.taskRow,
        compact && styles.taskRowCompact,
        pressed && styles.pressed,
      ]}
      onPress={onPress}
      accessibilityRole="button"
    >
      <View style={styles.taskKey}>
        <Text style={styles.taskTime}>{time}</Text>
        <View style={styles.taskBadge}>
          <Text style={styles.taskBadgeText}>TASK</Text>
        </View>
      </View>
      <View style={styles.taskBody}>
        <Text style={styles.taskTitle} numberOfLines={1}>
          {task.title}
        </Text>
        <Text style={styles.taskMeta} numberOfLines={1}>
          {meta}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={colors.placeholder} />
    </Pressable>
  );
};

export default CalendarTaskRow;
