import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Ionicons from '@react-native-vector-icons/ionicons';

import { useBottomNavHeight } from '@/components/ui';
import {
  CalendarJobCard,
  CalendarSection,
  CalendarTaskRow,
  useCalendarData,
  useCalendarJobs,
} from '@/components/calendar';
import {
  WEEKDAYS,
  addDays,
  addMonths,
  byStartTime,
  calendarHeading,
  calendarRange,
  isWeekend,
  leaveByDay,
  leaveRange,
  monthWeeks,
  parseKey,
  weekKeys,
  type CalendarMode,
} from '@/components/calendar/calendar.helpers';
import { useTheme } from '@/theme';
import { useThemedStyles } from '@/utils/useThemedStyles';
import { useCollapsibleOnScroll } from '@/utils/useCollapsibleOnScroll';
import { usePullRefresh } from '@/utils/usePullRefresh';
import { dateKey } from '@/utils/datetime';
import { makeCalendarStyles } from '@/styles/calendar.styles';
import {
  type Job,
  type LeaveRequest,
  type MainStackParamList,
  type MainTabParamList,
  type Task,
} from '@/types';

const groupBy = <T,>(items: T[], keyOf: (item: T) => string | null) => {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    if (!key) continue;
    const bucket = map.get(key) ?? [];
    bucket.push(item);
    map.set(key, bucket);
  }
  return map;
};

const longDay = (key: string) =>
  parseKey(key).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

const CalendarScreen = () => {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeCalendarStyles);
  const insets = useSafeAreaInsets();
  const navHeight = useBottomNavHeight();
  const navigation =
    useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const route = useRoute<RouteProp<MainTabParamList, 'Calendar'>>();
  const { onScroll } = useCollapsibleOnScroll();
  const { jobs, tasks, leaves, undatedJobs, undatedTasks, reload } =
    useCalendarData();

  const today = dateKey(new Date());
  const [mode, setMode] = useState<CalendarMode>('month');
  const [selected, setSelected] = useState(today);

  const routeDate = route.params?.date;
  useEffect(() => {
    if (routeDate) {
      setSelected(routeDate);
      setMode('month');
    }
  }, [routeDate]);

  const month = selected.slice(0, 7);
  const { from, to } = useMemo(() => calendarRange(month), [month]);
  const { byDay: jobsByDay, reload: reloadDays } = useCalendarJobs(
    jobs,
    from,
    to,
  );
  const refreshControl = usePullRefresh(() =>
    Promise.all([reload(), reloadDays()]),
  );

  const tasksByDay = useMemo(
    () => groupBy(tasks, t => t.deadlineDate),
    [tasks],
  );
  const leaveDays = useMemo(() => leaveByDay(leaves), [leaves]);
  const todayOnLeave = leaveDays.has(today);
  const unscheduledCount = undatedJobs.length + undatedTasks.length;

  const week = useMemo(() => weekKeys(selected), [selected]);
  const visibleDays = useMemo(
    () => new Set(mode === 'week' ? week : [selected]),
    [mode, week, selected],
  );

  const inProgress = useMemo(() => {
    const shown = new Set(
      [...visibleDays].flatMap(key =>
        (jobsByDay.get(key) ?? []).map(j => j.id),
      ),
    );
    return jobs.filter(
      j =>
        (j.status === 'active' || (j.status === 'paused' && j.scheduledDate)) &&
        !shown.has(j.id),
    );
  }, [jobs, jobsByDay, visibleDays]);

  const openJob = (job: Job) =>
    navigation.navigate('JobDetail', { jobId: job.id });
  const openTask = (task: Task) =>
    navigation.navigate('TaskDetail', { taskId: task.id });
  const openLeave = (leave: LeaveRequest) =>
    navigation.navigate('LeaveRequestDetail', { request: leave });

  const actionFor = (job: Job) => {
    if (todayOnLeave) return null;
    if (job.status === 'scheduled') {
      return { label: 'Start job', onPress: () => openJob(job) };
    }
    if (job.status === 'paused') {
      return { label: 'Resume job', onPress: () => openJob(job) };
    }
    return null;
  };

  const step = (dir: number) =>
    setSelected(prev =>
      mode === 'month' ? addMonths(prev, dir) : addDays(prev, dir * 7),
    );

  const dayJobs = (key: string) =>
    (jobsByDay.get(key) ?? []).slice().sort(byStartTime);
  const dayTasks = (key: string) =>
    (tasksByDay.get(key) ?? [])
      .slice()
      .sort((a, b) =>
        (a.deadlineTime ?? '').localeCompare(b.deadlineTime ?? ''),
      );

  const renderCell = (key: string, inWeek: boolean, index: number) => {
    const on = key === selected;
    const leave = leaveDays.has(key);
    const weekend = isWeekend(key);
    const isToday = key === today;
    const count = (jobsByDay.get(key) ?? []).filter(
      j => !j.day?.released,
    ).length;
    const hasJobs = !leave && count > 0;
    return (
      <Pressable
        key={key}
        onPress={() => setSelected(key)}
        style={[
          styles.cell,
          inWeek && styles.cellWeek,
          weekend && styles.cellWeekend,
          leave && styles.cellLeave,
          leave && weekend && styles.cellLeaveWeekend,
          on && (leave ? styles.cellSelectedLeave : styles.cellSelected),
        ]}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        accessibilityLabel={`${longDay(key)}, ${
          leave ? 'approved leave' : `${count} ${count === 1 ? 'job' : 'jobs'}`
        }${isToday ? ', today' : ''}`}
      >
        {inWeek ? (
          <Text style={[styles.cellLetter, on && styles.cellLetterOn]}>
            {WEEKDAYS[index].slice(0, 1)}
          </Text>
        ) : null}
        <Text
          style={[
            styles.cellNum,
            weekend && !leave && styles.cellNumMuted,
            on && styles.cellNumOn,
            isToday && styles.cellNumToday,
          ]}
        >
          {parseKey(key).getDate()}
        </Text>
        <View
          style={hasJobs ? [styles.dot, on && styles.dotOn] : styles.dotGap}
        />
      </Pressable>
    );
  };

  const renderLeaveNotice = (leave: LeaveRequest) => (
    <Pressable
      key={leave.id}
      style={({ pressed }) => [styles.leaveNotice, pressed && styles.pressed]}
      onPress={() => openLeave(leave)}
      accessibilityRole="button"
    >
      <View style={styles.leaveIcon}>
        <Ionicons name="sunny-outline" size={20} color={colors.secondary} />
      </View>
      <View style={styles.leaveBody}>
        <Text style={styles.leaveTitle}>
          You’re on leave during this period
        </Text>
        <Text style={styles.leaveMeta}>{leaveRange(leave)}</Text>
        <View style={styles.leaveState}>
          <Text style={styles.leaveStateText}>Approved</Text>
        </View>
      </View>
    </Pressable>
  );

  const renderWeekSchedule = () => (
    <View style={styles.weekSchedule}>
      {week.map((key, i) => {
        const on = key === selected;
        const leave = leaveDays.get(key);
        const jobsOn = dayJobs(key);
        const tasksOn = dayTasks(key);
        return (
          <View
            key={key}
            style={[
              styles.weekday,
              on && styles.weekdaySelected,
              i === week.length - 1 && styles.weekdayLast,
            ]}
          >
            <Pressable
              style={[styles.weekdayBtn, on && styles.weekdayBtnOn]}
              onPress={() => setSelected(key)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={longDay(key)}
            >
              <Text style={styles.weekdayName}>{WEEKDAYS[i]}</Text>
              <Text style={styles.weekdayNum}>{parseKey(key).getDate()}</Text>
            </Pressable>
            <View style={styles.dayRows}>
              {leave ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.weekLeave,
                    pressed && styles.pressed,
                  ]}
                  onPress={() => openLeave(leave)}
                  accessibilityRole="button"
                >
                  <Ionicons
                    name="sunny-outline"
                    size={18}
                    color={colors.secondary}
                  />
                  <View style={styles.taskBody}>
                    <Text style={styles.weekLeaveTitle}>
                      You’re on leave during this period
                    </Text>
                    <Text style={styles.taskMeta}>{leaveRange(leave)}</Text>
                  </View>
                  <View style={styles.leaveState}>
                    <Text style={styles.leaveStateText}>Approved</Text>
                  </View>
                </Pressable>
              ) : (
                <>
                  {jobsOn.length ? (
                    <View style={styles.weekCard}>
                      {jobsOn.map((job, j) => (
                        <View key={job.id}>
                          {j > 0 ? <View style={styles.divider} /> : null}
                          <CalendarJobCard
                            job={job}
                            compact
                            onOpen={() => openJob(job)}
                            action={actionFor(job)}
                          />
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Text style={styles.weekEmpty}>No jobs</Text>
                  )}
                  {tasksOn.length ? (
                    <View style={styles.weekCard}>
                      {tasksOn.map((task, t) => (
                        <View key={task.id}>
                          {t > 0 ? <View style={styles.divider} /> : null}
                          <CalendarTaskRow
                            task={task}
                            compact
                            onPress={() => openTask(task)}
                          />
                        </View>
                      ))}
                    </View>
                  ) : null}
                </>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );

  const renderAgenda = () => {
    const leave = leaveDays.get(selected);
    if (leave) {
      return (
        <CalendarSection title="Leave" icon="sunny-outline" count={1}>
          {renderLeaveNotice(leave)}
        </CalendarSection>
      );
    }
    const jobsOn = dayJobs(selected);
    const tasksOn = dayTasks(selected);
    return (
      <>
        <CalendarSection
          title="Jobs"
          icon="construct"
          count={jobsOn.length}
          empty="No jobs on this date."
        >
          {jobsOn.map(job => (
            <CalendarJobCard
              key={job.id}
              job={job}
              onOpen={() => openJob(job)}
              action={actionFor(job)}
            />
          ))}
        </CalendarSection>
        {tasksOn.length ? (
          <CalendarSection
            title="Tasks"
            icon="checkbox-outline"
            count={tasksOn.length}
          >
            {tasksOn.map(task => (
              <CalendarTaskRow
                key={task.id}
                task={task}
                onPress={() => openTask(task)}
              />
            ))}
          </CalendarSection>
        ) : null}
      </>
    );
  };

  return (
    <View style={styles.flex}>
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Text style={styles.kicker}>EMPLOYEE</Text>
        <View style={styles.titleRow}>
          <Text style={styles.title}>Calendar</Text>
          <View style={styles.actions}>
            <Pressable
              style={({ pressed }) => [
                styles.newTask,
                pressed && styles.pressed,
              ]}
              onPress={() => navigation.navigate('AssignTask')}
              accessibilityRole="button"
            >
              <Text style={styles.newTaskText}>New task</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.newJob,
                pressed && styles.pressed,
              ]}
              onPress={() => navigation.navigate('StartJob')}
              accessibilityRole="button"
            >
              <View style={styles.newJobIcon}>
                <Ionicons name="add" size={18} color={colors.white} />
              </View>
              <Text style={styles.newJobText}>New job</Text>
            </Pressable>
          </View>
        </View>
      </View>

      <ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        refreshControl={refreshControl}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: navHeight + 24 },
        ]}
      >
        <View style={styles.block}>
          <View style={styles.calHead}>
            <Text style={styles.calTitle} accessibilityLiveRegion="polite">
              {calendarHeading(selected, mode)}
            </Text>
            <Pressable
              style={styles.arrow}
              onPress={() => step(-1)}
              accessibilityRole="button"
              accessibilityLabel={`Previous ${mode}`}
            >
              <Ionicons name="chevron-back" size={19} color={colors.white} />
            </Pressable>
            <Pressable
              style={styles.arrow}
              onPress={() => step(1)}
              accessibilityRole="button"
              accessibilityLabel={`Next ${mode}`}
            >
              <Ionicons name="chevron-forward" size={19} color={colors.white} />
            </Pressable>
            <Pressable
              style={styles.todayBtn}
              onPress={() => setSelected(today)}
              accessibilityRole="button"
            >
              <Text style={styles.todayText}>Today</Text>
            </Pressable>
          </View>

          <View style={styles.scales}>
            {(['month', 'week'] as const).map(key => {
              const on = mode === key;
              return (
                <Pressable
                  key={key}
                  style={[styles.scale, on && styles.scaleOn]}
                  onPress={() => setMode(key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[styles.scaleText, on && styles.scaleTextOn]}>
                    {key === 'month' ? 'Month' : 'Week'}
                  </Text>
                </Pressable>
              );
            })}
            <Pressable
              style={[styles.scale, styles.unscheduled]}
              onPress={() => navigation.navigate('Unscheduled')}
              accessibilityRole="button"
              accessibilityLabel={`Unscheduled, ${unscheduledCount}`}
            >
              <Text style={[styles.scaleText, styles.unscheduledText]}>
                Unscheduled
              </Text>
              <View style={styles.countBadge}>
                <Text style={styles.countBadgeText}>{unscheduledCount}</Text>
              </View>
            </Pressable>
          </View>

          {mode === 'month' ? (
            <View style={styles.dow}>
              {WEEKDAYS.map(d => (
                <Text key={d} style={styles.dowText}>
                  {d}
                </Text>
              ))}
            </View>
          ) : null}

          <View style={[styles.grid, mode === 'week' && styles.gridWeek]}>
            {mode === 'month' ? (
              monthWeeks(selected).map((row, r) => (
                <View key={r} style={styles.gridRow}>
                  {row.map((key, i) =>
                    key ? (
                      renderCell(key, false, i)
                    ) : (
                      <View key={`e${i}`} style={styles.cellEmpty} />
                    ),
                  )}
                </View>
              ))
            ) : (
              <View style={styles.gridRow}>
                {week.map((key, i) => renderCell(key, true, i))}
              </View>
            )}
          </View>

          <View style={styles.legend}>
            <View style={styles.legendItem}>
              <View style={styles.legendLeave} />
              <Text style={styles.legendText}>Approved leave</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={styles.dot} />
              <Text style={styles.legendText}>Days with jobs</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={styles.legendToday} />
              <Text style={styles.legendText}>Today</Text>
            </View>
          </View>

          {mode === 'week' ? renderWeekSchedule() : null}
        </View>

        {mode === 'month' ? renderAgenda() : null}

        {inProgress.length ? (
          <CalendarSection
            title="In progress"
            icon="play-circle-outline"
            count={inProgress.length}
          >
            {inProgress.map(job => (
              <CalendarJobCard
                key={job.id}
                job={job}
                onOpen={() => openJob(job)}
                action={actionFor(job)}
              />
            ))}
          </CalendarSection>
        ) : null}
      </ScrollView>
    </View>
  );
};

export default CalendarScreen;
