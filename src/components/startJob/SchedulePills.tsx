import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons';

import { CalendarModal } from '@/components/ui';
import type { BookingConflict } from '@/services/bookings';
import { makeNewJobStyles } from '@/styles/newJob.styles';
import { useTheme } from '@/theme';
import { fmtDateWeekday } from '@/utils/datetime';
import { useThemedStyles } from '@/utils/useThemedStyles';

type Props = {
  date: string | null;
  endDate: string | null;
  time: string | null;
  conflicts: BookingConflict[];
  onPickDate: () => void;
  onPickTime: () => void;
  onEndDate: (date: string | null) => void;
};

export const SchedulePills = ({
  date,
  endDate,
  time,
  conflicts,
  onPickDate,
  onPickTime,
  onEndDate,
}: Props) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeNewJobStyles);
  const [endPicker, setEndPicker] = useState(false);
  const shownEnd = endDate ?? date;

  return (
    <>
      <View style={styles.pills2}>
        <View style={styles.pillCol}>
          <Text style={styles.pillLabel}>Start date</Text>
          <Pressable style={styles.pillbtn} onPress={onPickDate}>
            <Ionicons name="calendar-outline" size={18} color={colors.secondary} />
            <Text
              style={date ? styles.pillValue : styles.pillPlaceholder}
              numberOfLines={1}
            >
              {date ? fmtDateWeekday(date) : 'Pick a date'}
            </Text>
          </Pressable>
        </View>
        <View style={styles.pillCol}>
          <Text style={styles.pillLabel}>End date</Text>
          <Pressable
            style={styles.pillbtn}
            onPress={() => (date ? setEndPicker(true) : onPickDate())}
          >
            <Ionicons name="calendar-outline" size={18} color={colors.secondary} />
            <Text
              style={shownEnd ? styles.pillValue : styles.pillPlaceholder}
              numberOfLines={1}
            >
              {shownEnd ? fmtDateWeekday(shownEnd) : 'Same day'}
            </Text>
          </Pressable>
        </View>
      </View>
      <View style={[styles.pillsTight, styles.pillStack]}>
        <Text style={styles.pillLabel}>
          {endDate ? 'Start time, first day' : 'Start time'}
        </Text>
        <Pressable style={styles.pillbtn} onPress={onPickTime}>
          <Ionicons name="time-outline" size={18} color={colors.secondary} />
          <Text style={time ? styles.pillValue : styles.pillPlaceholder}>
            {time ?? 'Pick a time'}
          </Text>
        </Pressable>
      </View>

      {conflicts.map(c => (
        <View
          key={c.key}
          style={[styles.conflict, c.blocking && styles.conflictBlocking]}
        >
          <Ionicons
            name={c.blocking ? 'close-circle' : 'alert-circle'}
            size={18}
            color={c.blocking ? colors.error : colors.warning}
          />
          <Text style={styles.conflictText}>{c.message}</Text>
        </View>
      ))}

      <CalendarModal
        visible={endPicker}
        value={shownEnd}
        min={date}
        title="Last planned day"
        onSelect={d => onEndDate(date && d > date ? d : null)}
        onClose={() => setEndPicker(false)}
      />
    </>
  );
};

export default SchedulePills;
