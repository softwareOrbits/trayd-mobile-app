import { useEffect, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Ionicons from '@react-native-vector-icons/ionicons';

import {
  AppToast,
  Button,
  FilePreview,
  FootnoteInput,
  useFilePreview,
} from '@/components/ui';
import {
  addJobPhotos,
  cleanFootnote,
  fetchJobPhotos,
  PHOTO_FOOTNOTE_MAX,
  type JobPhoto,
  type JobPhotoPhase,
} from '@/services/jobs';
import { loadJobCache, saveJobCache } from '@/services/jobCache';
import { enqueue, offlineActionBlocked } from '@/offline';
import { isOnline } from '@/offline/connectivity';
import { isNetworkError } from '@/offline/errors';
import { useTheme } from '@/theme';
import { useThemedStyles } from '@/utils/useThemedStyles';
import { makeAddJobPhotoStyles } from '@/styles/addJobPhoto.styles';
import { acquirePhotos } from '@/utils/capturePhoto';
import { goBackSafe } from '@/utils/navigation';
import { toastError, toastSuccess } from '@/utils/toast';
import { withTimeout } from '@/utils/withTimeout';
import type { MainStackParamList } from '@/types';

const PHASES: { key: JobPhotoPhase; label: string }[] = [
  { key: 'before', label: 'Before' },
  { key: 'during', label: 'Mid-job' },
  { key: 'after', label: 'After' },
];

const PHOTO_UPLOAD_TIMEOUT_MS = 20_000;

type PhotoAsset = {
  uri: string;
  base64?: string;
  type?: string | null;
  phase: JobPhotoPhase;
  footnote: string;
};

const AddJobPhotoScreen = () => {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeAddJobPhotoStyles);
  const insets = useSafeAreaInsets();
  const navigation =
    useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const { params } = useRoute<RouteProp<MainStackParamList, 'AddJobPhoto'>>();

  const [phase, setPhase] = useState<JobPhotoPhase>(
    params.photoCount === 0 ? 'before' : 'during',
  );
  const [photos, setPhotos] = useState<PhotoAsset[]>([]);
  const preview = useFilePreview();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<JobPhoto[]>([]);

  useEffect(() => {
    let active = true;
    const jobId = params.jobId;
    loadJobCache(jobId)
      .then(cached => {
        if (active && cached?.photos) setSaved(cached.photos);
      })
      .catch(() => {});
    if (isOnline()) {
      fetchJobPhotos(jobId)
        .then(rows => {
          if (!active) return;
          setSaved(rows);
          saveJobCache(jobId, { photos: rows });
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [params.jobId]);

  const addPhotos = async () => {
    const assets = await acquirePhotos({
      quality: 0.7,
      maxSize: 1600,
      selectionLimit: 6,
    });
    if (assets.length) {
      setPhotos(prev => [
        ...prev,
        ...assets.map(a => ({ ...a, phase, footnote: '' })),
      ]);
    }
  };

  const removePhoto = (idx: number) =>
    setPhotos(prev => prev.filter((_, i) => i !== idx));

  const setFootnote = (idx: number, text: string) =>
    setPhotos(prev =>
      prev.map((p, i) =>
        i === idx ? { ...p, footnote: text.slice(0, PHOTO_FOOTNOTE_MAX) } : p,
      ),
    );

  const save = async () => {
    const pending = photos.filter(p => p.uri);
    if (!pending.length || saving) return;
    if (offlineActionBlocked()) return;
    setSaving(true);
    const stamp = Date.now();
    const items = pending.map((p, i) => ({
      phase: p.phase,
      uri: p.uri,
      base64: p.base64,
      type: p.type,
      clientKey: `${params.jobId}-${stamp}-${i}`,
      footnote: cleanFootnote(p.footnote),
    }));
    const queueOffline = async () => {
      await enqueue({
        id: `${params.jobId}:photos:${stamp}`,
        kind: 'job.addPhotos',
        payload: { clientId: `${params.jobId}-${stamp}`, jobId: params.jobId, photos: items },
      });
      const takenAt = new Date().toISOString();
      const newPhotos: JobPhoto[] = items.map(it => ({
        id: it.clientKey,
        phase: it.phase,
        takenAt,
        url: it.uri,
        storagePath: '',
        footnote: it.footnote,
      }));
      const cached = await loadJobCache(params.jobId);
      await saveJobCache(params.jobId, {
        photos: [...(cached?.photos ?? []), ...newPhotos],
      });
      toastSuccess('Saved offline. Photos upload when you’re back online.');
      goBackSafe(navigation);
    };
    try {
      const { uploaded, failed } = await withTimeout(
        addJobPhotos({ jobId: params.jobId, photos: items }),
        PHOTO_UPLOAD_TIMEOUT_MS,
      );
      if (!uploaded) {
        await queueOffline();
        return;
      }
      if (failed) {
        toastError(
          new Error('partial_upload'),
          `${failed} photo${failed === 1 ? '' : 's'} didn’t upload.`,
        );
      } else {
        toastSuccess(uploaded === 1 ? 'Photo added.' : 'Photos added.');
      }
      goBackSafe(navigation);
    } catch (e) {
      if (isNetworkError(e)) {
        await queueOffline();
      } else {
        toastError(e, 'Could not upload the photos.');
        setSaving(false);
      }
    }
  };

  const onBack = () => goBackSafe(navigation);

  return (
    <View style={[styles.flex, { paddingTop: insets.top + 8 }]}>
      <View style={styles.header}>
        <Pressable onPress={onBack} hitSlop={8}>
          <Text style={styles.cancel}>Cancel</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Job photo</Text>
        <Text style={styles.counter}>
          {params.photoCount + photos.length} so far
        </Text>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
      <ScrollView
        style={styles.content}
        contentContainerStyle={styles.contentInner}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.phaseRow}>
          {PHASES.map(p => {
            const selected = phase === p.key;
            return (
              <Pressable
                key={p.key}
                style={[styles.phasePill, selected && styles.phasePillOn]}
                onPress={() => setPhase(p.key)}
              >
                <Text
                  style={[styles.phaseText, selected && styles.phaseTextOn]}
                >
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {PHASES.map(p => {
          const inPhase = photos
            .map((photo, idx) => ({ photo, idx }))
            .filter(x => x.photo.phase === p.key);
          const savedInPhase = saved.filter(
            x => x.phase === p.key && !!x.url,
          );
          const isActive = phase === p.key;
          if (!inPhase.length && !savedInPhase.length && !isActive) {
            return null;
          }
          return (
            <View key={p.key} style={styles.phaseSection}>
              <Text style={styles.sectionLabel}>
                {`${p.label.toUpperCase()} · ${savedInPhase.length + inPhase.length}`}
              </Text>
              <View style={styles.photoGrid}>
                {savedInPhase.map((x, i) => (
                  <Pressable
                    key={x.id}
                    onPress={() =>
                      preview.open(
                        savedInPhase.map(item => ({
                          uri: item.url as string,
                          label: p.label.toUpperCase(),
                          footnote: item.footnote ?? null,
                        })),
                        i,
                      )
                    }
                    accessibilityRole="imagebutton"
                    accessibilityLabel={`Saved ${p.label.toLowerCase()} photo ${i + 1}`}
                  >
                    <Image
                      source={{ uri: x.url as string }}
                      style={styles.photoThumb}
                    />
                  </Pressable>
                ))}
                {isActive ? (
                  <Pressable
                    style={styles.photoAddTile}
                    onPress={addPhotos}
                    disabled={saving}
                  >
                    <Ionicons
                      name="camera-outline"
                      size={26}
                      color={colors.textMuted}
                    />
                    <Text style={styles.photoText}>
                      {inPhase.length || savedInPhase.length ? 'Add another' : 'Add photo'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              {inPhase.map(({ photo, idx }, n) => (
                <View key={photo.uri} style={styles.photoCard}>
                  <View style={styles.photoCardRow}>
                    <Pressable
                      onPress={() =>
                        preview.open(
                          photos.map(x => ({ uri: x.uri, label: x.phase.toUpperCase() })),
                          idx,
                        )
                      }
                    >
                      <Image source={{ uri: photo.uri }} style={styles.photoCardImg} />
                    </Pressable>
                    <Text style={styles.photoCardTitle}>{`Photo ${n + 1}`}</Text>
                    <Pressable
                      onPress={() => removePhoto(idx)}
                      hitSlop={12}
                      disabled={saving}
                    >
                      <Text style={styles.photoCardRemove}>Remove</Text>
                    </Pressable>
                  </View>
                  <View style={styles.footnoteWrap}>
                    <FootnoteInput
                      value={photo.footnote}
                      onChange={t => setFootnote(idx, t)}
                      editable={!saving}
                    />
                  </View>
                </View>
              ))}
            </View>
          );
        })}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <Button
          label={
            photos.length > 1 ? `Save ${photos.length} photos` : 'Save photo'
          }
          fullWidth
          loading={saving}
          disabled={!photos.length}
          onPress={save}
        />
      </View>
      </KeyboardAvoidingView>
      <FilePreview {...preview.props} />
      <AppToast />
    </View>
  );
};

export default AddJobPhotoScreen;
