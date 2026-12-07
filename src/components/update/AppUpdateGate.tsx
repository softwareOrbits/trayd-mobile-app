import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@react-native-vector-icons/ionicons';

import {
  checkForUpdate,
  openStore,
  storeName,
  type UpdateCheck,
} from '@/services/appUpdate';
import { palette, useTheme, type Theme } from '@/theme';
import { useThemedStyles } from '@/utils/useThemedStyles';

const SUBTITLE = '#A8BCD3';
const AMBER_TEXT = '#C97F18';
const SHADE = 'rgba(14,26,45,0.55)';

const AppUpdateGate = () => {
  const [update, setUpdate] = useState<UpdateCheck | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const running = useRef(false);

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      const result = await checkForUpdate();
      setUpdate(result);
    } finally {
      running.current = false;
    }
  }, []);

  useEffect(() => {
    run();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') run();
    });
    return () => sub.remove();
  }, [run]);

  if (!update) return null;
  if (update.kind === 'required') return <RequiredUpdateSheet update={update} />;
  if (dismissed) return null;
  return <OptionalUpdatePopup update={update} onDismiss={() => setDismissed(true)} />;
};

const VersionBox = ({ update }: { update: UpdateCheck }) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.versions}>
      <View>
        <Text style={styles.versionLabel}>YOUR VERSION</Text>
        <Text style={styles.versionMine}>v{update.installed}</Text>
      </View>
      {update.latest ? (
        <>
          <View style={styles.arrow}>
            <Ionicons name="arrow-forward" size={13} color={colors.primary} />
          </View>
          <View style={styles.versionRight}>
            <Text style={styles.versionLabel}>LATEST</Text>
            <Text style={styles.versionLatest}>v{update.latest}</Text>
          </View>
        </>
      ) : null}
    </View>
  );
};

const WhatsNew = ({ notes }: { notes: string[] }) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [open, setOpen] = useState(false);
  if (!notes.length) return null;
  return (
    <View style={styles.whatsNew}>
      <Pressable
        style={styles.whatsNewBtn}
        onPress={() => setOpen(o => !o)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        hitSlop={6}
      >
        <Text style={styles.whatsNewText}>What’s new</Text>
        <Ionicons
          name={open ? 'chevron-up' : 'chevron-down'}
          size={14}
          color={colors.secondary}
        />
      </Pressable>
      {open
        ? notes.map(note => (
            <View key={note} style={styles.note}>
              <View style={styles.tick}>
                <Ionicons name="checkmark" size={11} color={colors.secondary} />
              </View>
              <Text style={styles.noteText}>{note}</Text>
            </View>
          ))
        : null}
    </View>
  );
};

const UpdateNowButton = () => {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <Pressable
      style={({ pressed }) => [styles.now, pressed && styles.pressed]}
      onPress={() => openStore().catch(() => undefined)}
      accessibilityRole="button"
    >
      <Ionicons name="download-outline" size={18} color={colors.secondary} />
      <Text style={styles.nowText}>Update now</Text>
    </Pressable>
  );
};

const Header = ({
  eyebrow,
  title,
  onClose,
}: {
  eyebrow: string;
  title: string;
  onClose?: () => void;
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.head}>
      <View style={styles.headIcon}>
        <Ionicons name="download-outline" size={20} color={colors.secondary} />
      </View>
      <View style={styles.headText}>
        <Text style={styles.eyebrow}>{eyebrow}</Text>
        <Text style={styles.title}>{title}</Text>
      </View>
      {onClose ? (
        <Pressable
          style={styles.close}
          onPress={onClose}
          accessibilityLabel="Dismiss"
          hitSlop={6}
        >
          <Ionicons name="close" size={22} color={colors.white} />
        </Pressable>
      ) : null}
    </View>
  );
};

const OptionalUpdatePopup = ({
  update,
  onDismiss,
}: {
  update: UpdateCheck;
  onDismiss: () => void;
}) => {
  const styles = useThemedStyles(makeStyles);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onDismiss} statusBarTranslucent>
      <View style={styles.center}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onDismiss} />
        <View style={styles.card}>
          <Header
            eyebrow="UPDATE AVAILABLE · RECOMMENDED"
            title="A new version of Trayd is ready"
            onClose={onDismiss}
          />
          <View style={styles.body}>
            <Text style={styles.text}>
              Update to get the latest features and fixes.{' '}
              <Text style={styles.textStrong}>You can keep using Trayd</Text> while you decide.
            </Text>
            <VersionBox update={update} />
            <WhatsNew notes={update.notes} />
            <View style={styles.actions}>
              <Pressable
                style={({ pressed }) => [styles.later, pressed && styles.pressed]}
                onPress={onDismiss}
                accessibilityRole="button"
              >
                <Text style={styles.laterText}>Not now</Text>
              </Pressable>
              <View style={styles.nowWrap}>
                <UpdateNowButton />
              </View>
            </View>
            <Text style={styles.store}>Opens {storeName}</Text>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const RequiredUpdateSheet = ({ update }: { update: UpdateCheck }) => {
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={() => {}} statusBarTranslucent>
      <View style={styles.bottom}>
        <View style={[styles.sheet, { paddingBottom: insets.bottom }]}>
          <Header eyebrow="UPDATE REQUIRED" title="Update Trayd to keep going" />
          <View style={styles.body}>
            <Text style={styles.text}>
              This version is no longer supported.{' '}
              <Text style={styles.textStrong}>Update to keep using Trayd.</Text>
            </Text>
            <VersionBox update={update} />
            <WhatsNew notes={update.notes} />
            <View style={styles.single}>
              <UpdateNowButton />
            </View>
            <Text style={styles.store}>Opens {storeName}</Text>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    center: {
      flex: 1,
      justifyContent: 'center',
      padding: theme.spacing.lg,
      backgroundColor: SHADE,
    },
    bottom: { flex: 1, justifyContent: 'flex-end', backgroundColor: SHADE },
    card: {
      borderRadius: 20,
      overflow: 'hidden',
      backgroundColor: theme.colors.surface,
    },
    sheet: {
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      overflow: 'hidden',
      backgroundColor: theme.colors.surface,
    },
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 14,
      paddingLeft: 14,
      paddingRight: 8,
      backgroundColor: theme.colors.secondary,
    },
    headIcon: {
      width: 40,
      height: 40,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.primary,
    },
    headText: { flex: 1, minWidth: 0 },
    eyebrow: {
      fontFamily: theme.fonts.monoBold,
      fontSize: 9.5,
      letterSpacing: 1.6,
      color: SUBTITLE,
    },
    title: {
      marginTop: 2,
      fontFamily: theme.fonts.bold,
      fontSize: 16,
      lineHeight: 20,
      color: theme.colors.white,
    },
    close: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    body: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 14 },
    text: {
      fontFamily: theme.fonts.regular,
      fontSize: 13.5,
      lineHeight: 20,
      color: theme.colors.textMuted,
    },
    textStrong: { fontFamily: theme.fonts.semibold, color: theme.colors.secondary },
    versions: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      marginTop: 12,
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: palette.creamBorder,
      backgroundColor: palette.creamSurface,
    },
    versionRight: { alignItems: 'flex-end' },
    versionLabel: {
      fontFamily: theme.fonts.monoBold,
      fontSize: 9,
      letterSpacing: 1.4,
      color: theme.colors.textMuted,
    },
    versionMine: {
      marginTop: 2,
      fontFamily: theme.fonts.monoBold,
      fontSize: 15,
      color: AMBER_TEXT,
    },
    versionLatest: {
      marginTop: 2,
      fontFamily: theme.fonts.monoBold,
      fontSize: 15,
      color: theme.colors.secondary,
    },
    arrow: {
      width: 26,
      height: 26,
      borderRadius: 13,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.secondary,
    },
    whatsNew: { marginTop: 10 },
    whatsNewBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 4,
      alignSelf: 'flex-start',
    },
    whatsNewText: {
      fontFamily: theme.fonts.semibold,
      fontSize: 13,
      color: theme.colors.secondary,
    },
    note: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 7 },
    tick: {
      width: 18,
      height: 18,
      borderRadius: 9,
      marginTop: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.primary,
    },
    noteText: {
      flex: 1,
      fontFamily: theme.fonts.medium,
      fontSize: 13,
      lineHeight: 18,
      color: theme.colors.secondary,
    },
    actions: { flexDirection: 'row', gap: 10, marginTop: 12 },
    later: {
      flex: 1,
      height: 46,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.colors.inputBorder,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surface,
    },
    laterText: {
      fontFamily: theme.fonts.bold,
      fontSize: 14.5,
      color: theme.colors.text,
    },
    nowWrap: { flex: 1.4 },
    single: { marginTop: 14 },
    now: {
      height: 46,
      borderRadius: 12,
      flexDirection: 'row',
      gap: 8,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.primary,
    },
    nowText: {
      fontFamily: theme.fonts.bold,
      fontSize: 14.5,
      color: theme.colors.secondary,
    },
    pressed: { opacity: 0.85 },
    store: {
      marginTop: 8,
      textAlign: 'center',
      fontFamily: theme.fonts.regular,
      fontSize: 11.5,
      color: theme.colors.textMuted,
    },
  });

export default AppUpdateGate;
