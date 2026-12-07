import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppToast, Button } from '@/components/ui';
import { requestVan, type VanRequest } from '@/services/fleet';
import { useTheme } from '@/theme';
import { useThemedStyles } from '@/utils/useThemedStyles';
import { toastError, toastSuccess } from '@/utils/toast';
import { makeReportVanIssueStyles } from '@/styles/reportVanIssue.styles';

type Props = {
  visible: boolean;
  onClose: () => void;
  onSent: (request: VanRequest) => void;
};

export const RequestVanSheet = ({ visible, onClose, onSent }: Props) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeReportVanIssueStyles);
  const insets = useSafeAreaInsets();
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);

  const close = () => {
    if (sending) return;
    onClose();
  };

  const send = async () => {
    setSending(true);
    try {
      const request = await requestVan(note);
      setNote('');
      onSent(request);
      onClose();
      toastSuccess('Request sent to your manager');
    } catch (e) {
      toastError(e, 'Could not send the request.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        style={styles.kav}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} />
          <View
            style={[styles.sheetCard, styles.requestSheet, { paddingBottom: insets.bottom + 16 }]}
          >
            <Text style={styles.sheetTitle}>Request a van</Text>
            <Text style={styles.label}>NOTE · OPTIONAL</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="e.g. Need a van for Dublin tomorrow"
              placeholderTextColor={colors.placeholder}
              value={note}
              onChangeText={setNote}
              maxLength={500}
              multiline
            />
            <Button
              label="Send request"
              leftIcon="send"
              fullWidth
              loading={sending}
              disabled={sending}
              onPress={send}
            />
            <Text style={styles.tagline}>
              Your manager gets a notification in Trayd.
            </Text>
          </View>
        </View>
      </KeyboardAvoidingView>
      <AppToast />
    </Modal>
  );
};

export default RequestVanSheet;
