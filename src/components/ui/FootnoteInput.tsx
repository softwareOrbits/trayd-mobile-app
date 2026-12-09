import {
  Clipboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons';

import { useTheme, type Theme } from '@/theme';
import { useThemedStyles } from '@/utils/useThemedStyles';
import { toastSuccess } from '@/utils/toast';

export const FOOTNOTE_MAX = 300;

export const FootnoteInput = ({
  value,
  onChange,
  editable = true,
  autoFocus,
  showLabel = true,
}: {
  value: string;
  onChange: (text: string) => void;
  editable?: boolean;
  autoFocus?: boolean;
  showLabel?: boolean;
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const hasText = value.trim().length > 0;

  const copy = () => {
    if (!hasText) return;
    Clipboard.setString(value.trim());
    toastSuccess('Footnote copied.');
  };

  return (
    <View>
      {showLabel ? (
        <Text style={styles.label}>
          Footnote <Text style={styles.optional}>Optional</Text>
        </Text>
      ) : null}
      <View style={styles.box}>
        <TextInput
          value={value}
          onChangeText={t => onChange(t.slice(0, FOOTNOTE_MAX))}
          placeholder="Add a footnote"
          placeholderTextColor={colors.placeholder}
          multiline
          maxLength={FOOTNOTE_MAX}
          editable={editable}
          autoFocus={autoFocus}
          style={styles.input}
        />
        {hasText ? (
          <Pressable
            style={styles.copy}
            onPress={copy}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Copy footnote"
          >
            <Ionicons name="copy-outline" size={17} color={colors.text} />
          </Pressable>
        ) : null}
      </View>
      <Text style={styles.count}>{`${value.length} / ${FOOTNOTE_MAX}`}</Text>
    </View>
  );
};

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    label: {
      marginBottom: 8,
      fontSize: theme.typography.size.sm,
      fontFamily: theme.fonts.bold,
      color: theme.colors.text,
    },
    optional: {
      fontFamily: theme.fonts.regular,
      color: theme.colors.textMuted,
    },
    box: {
      borderWidth: 1,
      borderColor: theme.colors.inputBorder,
      borderRadius: theme.radii.md,
      backgroundColor: theme.colors.inputBackground,
    },
    input: {
      minHeight: 76,
      maxHeight: 140,
      paddingLeft: 12,
      paddingRight: 44,
      paddingTop: 10,
      paddingBottom: 10,
      fontSize: 16,
      fontFamily: theme.fonts.regular,
      color: theme.colors.text,
      textAlignVertical: 'top',
    },
    copy: {
      position: 'absolute',
      top: 6,
      right: 6,
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.background,
    },
    count: {
      marginTop: 4,
      fontSize: theme.typography.size.xs,
      fontFamily: theme.fonts.regular,
      color: theme.colors.textMuted,
    },
  });

export default FootnoteInput;
