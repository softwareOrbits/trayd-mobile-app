import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Clipboard,
  Image,
  KeyboardAvoidingView,
  Platform,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@react-native-vector-icons/ionicons';

import { useTheme, type Theme } from '@/theme';
import { useThemedStyles } from '@/utils/useThemedStyles';
import { toastError, toastSuccess } from '@/utils/toast';
import FootnoteInput from './FootnoteInput';

export type PreviewFile = {
  uri: string;
  label?: string;
  kind?: 'image' | 'file';
  id?: string;
  footnote?: string | null;
};

export type SaveFootnote = (id: string, text: string) => Promise<string | null>;

const FOOTNOTE_CLAMP = 3;

const DOCUMENT_EXT = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|zip)(\?|$)/i;

export const previewKindOf = (file: PreviewFile): 'image' | 'file' =>
  file.kind ?? (DOCUMENT_EXT.test(file.uri) ? 'file' : 'image');

export const FilePreview = ({
  visible,
  items,
  startIndex = 0,
  onClose,
  onSaveFootnote,
}: {
  visible: boolean;
  items: PreviewFile[];
  startIndex?: number;
  onClose: () => void;
  onSaveFootnote?: SaveFootnote;
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const scrollRef = useRef<ScrollView>(null);
  const [index, setIndex] = useState(startIndex);
  const [loaded, setLoaded] = useState<Record<number, boolean>>({});
  const [broken, setBroken] = useState<Record<number, boolean>>({});
  const [overrides, setOverrides] = useState<Record<string, string | null>>({});
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setIndex(startIndex);
    setLoaded({});
    setBroken({});
    setOverrides({});
    setEditing(false);
  }, [visible, startIndex]);

  useEffect(() => {
    setEditing(false);
    setExpanded(false);
  }, [index]);

  const current = items[index];
  const footnoteOf = (file?: PreviewFile) =>
    file?.id && file.id in overrides ? overrides[file.id] : file?.footnote ?? null;
  const footnote = footnoteOf(current);
  const canEditNote = Boolean(onSaveFootnote && current?.id && current.uri.startsWith('http'));

  const copyFootnote = () => {
    const text = footnoteOf(items[index]);
    if (!text) return;
    Clipboard.setString(text);
    toastSuccess('Footnote copied.');
  };

  const startEdit = () => {
    setDraft(footnote ?? '');
    setEditing(true);
  };

  const saveNote = async () => {
    const target = items[index];
    if (!onSaveFootnote || !target?.id || savingNote) return;
    setSavingNote(true);
    try {
      const next = await onSaveFootnote(target.id, draft);
      setOverrides(prev => ({ ...prev, [target.id as string]: next }));
      setEditing(false);
      toastSuccess(next ? 'Footnote saved.' : 'Footnote removed.');
    } catch (e) {
      toastError(e, 'Could not save the footnote.');
    } finally {
      setSavingNote(false);
    }
  };
  const openExternally = async (uri: string) => {
    try {
      const supported = await Linking.canOpenURL(uri);
      if (!supported) throw new Error('unsupported');
      await Linking.openURL(uri);
    } catch {
      toastError(new Error('No app on this phone can open that file.'), '');
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={[styles.bar, { paddingTop: insets.top + 10 }]}>
          <Pressable style={styles.barBtn} onPress={onClose} hitSlop={10}>
            <Ionicons name="close" size={22} color={colors.secondary} />
          </Pressable>
          {items.length > 1 ? (
            <Text style={styles.counter}>{`${index + 1} / ${items.length}`}</Text>
          ) : (
            <View style={styles.barSpacer} />
          )}
          <View style={styles.barSpacer} />
        </View>

        <ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          scrollEnabled={items.length > 1}
          onLayout={() =>
            scrollRef.current?.scrollTo({
              x: startIndex * width,
              animated: false,
            })
          }
          onMomentumScrollEnd={e =>
            setIndex(
              Math.max(
                0,
                Math.min(
                  items.length - 1,
                  Math.round(e.nativeEvent.contentOffset.x / width),
                ),
              ),
            )
          }
        >
          {items.map((file, i) => (
            <View key={`${file.uri}-${i}`} style={{ width, height }}>
              {previewKindOf(file) === 'image' ? (
                <View style={styles.page}>
                  {broken[i] ? (
                    <View style={styles.fileCard}>
                      <Ionicons
                        name="image-outline"
                        size={40}
                        color={colors.white}
                      />
                      <Text style={styles.fileText}>
                        This image could not be loaded.
                      </Text>
                    </View>
                  ) : (
                    <Image
                      source={{ uri: file.uri }}
                      style={styles.image}
                      resizeMode="contain"
                      onLoadEnd={() =>
                        setLoaded(prev => ({ ...prev, [i]: true }))
                      }
                      onError={() =>
                        setBroken(prev => ({ ...prev, [i]: true }))
                      }
                    />
                  )}
                  {!loaded[i] && !broken[i] ? (
                    <ActivityIndicator
                      style={styles.spinner}
                      color={colors.white}
                    />
                  ) : null}
                </View>
              ) : (
                <View style={styles.page}>
                  <View style={styles.fileCard}>
                    <Ionicons
                      name="document-text-outline"
                      size={44}
                      color={colors.white}
                    />
                    <Text style={styles.fileText}>
                      {file.label ?? 'Attached document'}
                    </Text>
                    <Pressable
                      style={styles.openBtn}
                      onPress={() => openExternally(file.uri)}
                    >
                      <Ionicons
                        name="open-outline"
                        size={16}
                        color={colors.onPrimary}
                      />
                      <Text style={styles.openText}>Open file</Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </View>
          ))}
        </ScrollView>

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.footer}
          pointerEvents="box-none"
        >
          <View style={{ paddingBottom: insets.bottom + 16 }}>
            {current?.label ? (
              <Text style={styles.label} numberOfLines={2}>
                {current.label}
              </Text>
            ) : null}
            {editing ? (
              <View style={styles.noteCard}>
                <FootnoteInput
                  value={draft}
                  onChange={setDraft}
                  editable={!savingNote}
                  autoFocus
                />
                <View style={styles.noteActions}>
                  <Pressable
                    style={styles.noteGhost}
                    onPress={() => setEditing(false)}
                    disabled={savingNote}
                  >
                    <Text style={styles.noteGhostText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.notePrimary, savingNote && styles.noteBusy]}
                    onPress={saveNote}
                    disabled={savingNote}
                  >
                    {savingNote ? (
                      <ActivityIndicator color={colors.onPrimary} />
                    ) : (
                      <Text style={styles.notePrimaryText}>Save footnote</Text>
                    )}
                  </Pressable>
                </View>
              </View>
            ) : footnote ? (
              <View style={styles.noteCard}>
                <Text style={styles.noteTitle}>Footnote</Text>
                <Text
                  style={styles.noteBody}
                  numberOfLines={expanded ? undefined : FOOTNOTE_CLAMP}
                >
                  {footnote}
                </Text>
                <View style={styles.noteLinks}>
                  {footnote.length > 120 ? (
                    <Pressable onPress={() => setExpanded(v => !v)} hitSlop={8}>
                      <Text style={styles.noteLink}>
                        {expanded ? 'Show less' : 'Show more'}
                      </Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    style={styles.copyBtn}
                    onPress={copyFootnote}
                    accessibilityRole="button"
                  >
                    <Ionicons name="copy-outline" size={16} color={colors.onPrimary} />
                    <Text style={styles.copyBtnText}>Copy footnote</Text>
                  </Pressable>
                  {canEditNote ? (
                    <Pressable style={styles.noteLinkRow} onPress={startEdit} hitSlop={8}>
                      <Ionicons name="create-outline" size={15} color={colors.text} />
                      <Text style={styles.noteLink}>Edit</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : canEditNote ? (
              <Pressable style={styles.addNote} onPress={startEdit}>
                <Ionicons name="add" size={16} color={colors.white} />
                <Text style={styles.addNoteText}>Add footnote</Text>
              </Pressable>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
};

export const useFilePreview = () => {
  const [state, setState] = useState<{
    items: PreviewFile[];
    index: number;
  } | null>(null);

  const close = () => setState(null);

  return {
    open: (items: PreviewFile[], index = 0) => {
      const usable = items.filter(f => !!f.uri);
      if (!usable.length) return;
      setState({ items: usable, index: Math.max(0, Math.min(index, usable.length - 1)) });
    },
    close,
    props: {
      visible: state !== null,
      items: state?.items ?? [],
      startIndex: state?.index ?? 0,
      onClose: close,
    },
  };
};

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(8,12,20,0.96)' },
    bar: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      zIndex: 2,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 14,
      paddingBottom: 10,
    },
    barBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.white,
    },
    barSpacer: { width: 40, height: 40 },
    counter: {
      overflow: 'hidden',
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 999,
      backgroundColor: theme.colors.white,
      fontSize: theme.typography.size.sm,
      fontFamily: theme.fonts.monoBold,
      letterSpacing: 1,
      color: theme.colors.secondary,
    },
    page: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    image: { width: '100%', height: '100%' },
    spinner: { position: 'absolute' },
    fileCard: { alignItems: 'center', gap: 14, paddingHorizontal: 32 },
    fileText: {
      fontSize: theme.typography.size.md,
      fontFamily: theme.fonts.semibold,
      color: theme.colors.white,
      textAlign: 'center',
    },
    openBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 18,
      paddingVertical: 11,
      borderRadius: theme.radii.pill,
      backgroundColor: theme.colors.primary,
    },
    openText: {
      fontSize: theme.typography.size.sm,
      fontFamily: theme.fonts.bold,
      color: theme.colors.onPrimary,
    },
    footer: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      paddingHorizontal: 20,
      paddingTop: 14,
    },
    label: {
      fontSize: theme.typography.size.sm,
      fontFamily: theme.fonts.semibold,
      color: theme.colors.white,
      textAlign: 'center',
    },
    noteCard: {
      marginTop: 10,
      padding: 14,
      borderRadius: theme.radii.lg,
      backgroundColor: theme.colors.surface,
    },
    noteTitle: {
      fontSize: theme.typography.size.sm,
      fontFamily: theme.fonts.bold,
      color: theme.colors.text,
      marginBottom: 6,
    },
    noteBody: {
      fontSize: theme.typography.size.sm,
      fontFamily: theme.fonts.regular,
      color: theme.colors.text,
      lineHeight: 20,
    },
    noteLinks: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 18,
      marginTop: 10,
    },
    noteLinkRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    copyBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: theme.radii.md,
      backgroundColor: theme.colors.primary,
    },
    copyBtnText: {
      fontSize: theme.typography.size.sm,
      fontFamily: theme.fonts.bold,
      color: theme.colors.onPrimary,
    },
    noteLink: {
      fontSize: theme.typography.size.sm,
      fontFamily: theme.fonts.bold,
      color: theme.colors.text,
    },
    noteActions: { flexDirection: 'row', gap: 10, marginTop: 12 },
    noteGhost: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 12,
      borderRadius: theme.radii.pill,
      borderWidth: 1,
      borderColor: theme.colors.borderMuted,
    },
    noteGhostText: {
      fontSize: theme.typography.size.sm,
      fontFamily: theme.fonts.bold,
      color: theme.colors.text,
    },
    notePrimary: {
      flex: 2,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 12,
      borderRadius: theme.radii.pill,
      backgroundColor: theme.colors.primary,
    },
    noteBusy: { opacity: 0.7 },
    notePrimaryText: {
      fontSize: theme.typography.size.sm,
      fontFamily: theme.fonts.bold,
      color: theme.colors.onPrimary,
    },
    addNote: {
      alignSelf: 'center',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 10,
      paddingHorizontal: 16,
      paddingVertical: 9,
      borderRadius: theme.radii.pill,
      backgroundColor: 'rgba(255,255,255,0.14)',
    },
    addNoteText: {
      fontSize: theme.typography.size.sm,
      fontFamily: theme.fonts.bold,
      color: theme.colors.white,
    },
  });

export default FilePreview;
