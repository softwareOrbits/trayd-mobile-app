import { Children, Fragment, type ComponentProps, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons';

import { useTheme } from '@/theme';
import { useThemedStyles } from '@/utils/useThemedStyles';
import { makeCalendarStyles } from '@/styles/calendar.styles';

type Props = {
  title: string;
  icon: ComponentProps<typeof Ionicons>['name'];
  count: number;
  empty?: string;
  children?: ReactNode;
};

export const CalendarSection = ({
  title,
  icon,
  count,
  empty,
  children,
}: Props) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeCalendarStyles);
  const items = Children.toArray(children);

  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Ionicons name={icon} size={17} color={colors.primary} />
        <Text style={styles.sectionTitle}>{title}</Text>
        <View style={styles.sectionCount}>
          <Text style={styles.sectionCountText}>{count}</Text>
        </View>
      </View>
      {items.length ? (
        items.map((item, i) => (
          <Fragment key={i}>
            {i > 0 ? <View style={styles.divider} /> : null}
            {item}
          </Fragment>
        ))
      ) : empty ? (
        <Text style={styles.sectionEmpty}>{empty}</Text>
      ) : null}
    </View>
  );
};

export default CalendarSection;
