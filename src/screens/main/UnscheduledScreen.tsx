import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Ionicons from '@react-native-vector-icons/ionicons';

import {
  CalendarJobCard,
  CalendarSection,
  CalendarTaskRow,
  useCalendarData,
} from '@/components/calendar';
import { useTheme } from '@/theme';
import { useThemedStyles } from '@/utils/useThemedStyles';
import { usePullRefresh } from '@/utils/usePullRefresh';
import { dateKey } from '@/utils/datetime';
import { makeCalendarStyles } from '@/styles/calendar.styles';
import type { MainStackParamList } from '@/types';

const UnscheduledScreen = () => {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeCalendarStyles);
  const insets = useSafeAreaInsets();
  const navigation =
    useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const { leaves, undatedJobs, undatedTasks, reload } = useCalendarData();
  const refreshControl = usePullRefresh(reload);

  const todayKey = dateKey(new Date());
  const onLeave = leaves.some(
    l => l.startDate <= todayKey && l.endDate >= todayKey,
  );

  return (
    <View style={styles.flex}>
      <View style={[styles.pageHead, { paddingTop: insets.top + 7 }]}>
        <Pressable
          style={styles.pageBack}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={6}
        >
          <Ionicons name="chevron-back" size={22} color={colors.white} />
        </Pressable>
        <View style={styles.pageTitleWrap}>
          <Ionicons name="construct" size={17} color={colors.primary} />
          <Text style={styles.pageTitle}>Unscheduled</Text>
        </View>
        <View style={styles.pageBack} />
      </View>

      <ScrollView
        refreshControl={refreshControl}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.pageContent,
          { paddingBottom: insets.bottom + 24 },
        ]}
      >
        <CalendarSection
          title="Jobs"
          icon="construct"
          count={undatedJobs.length}
          empty="No unscheduled jobs."
        >
          {undatedJobs.map(job => (
            <CalendarJobCard
              key={job.id}
              job={job}
              onOpen={() => navigation.navigate('JobDetail', { jobId: job.id })}
              action={
                onLeave ||
                (job.status !== 'scheduled' && job.status !== 'paused')
                  ? null
                  : {
                      label:
                        job.status === 'paused' ? 'Resume job' : 'Start job',
                      onPress: () =>
                        navigation.navigate('JobDetail', { jobId: job.id }),
                    }
              }
            />
          ))}
        </CalendarSection>
        {undatedTasks.length ? (
          <CalendarSection
            title="Tasks"
            icon="checkbox-outline"
            count={undatedTasks.length}
          >
            {undatedTasks.map(task => (
              <CalendarTaskRow
                key={task.id}
                task={task}
                onPress={() =>
                  navigation.navigate('TaskDetail', { taskId: task.id })
                }
              />
            ))}
          </CalendarSection>
        ) : null}
      </ScrollView>
    </View>
  );
};

export default UnscheduledScreen;
