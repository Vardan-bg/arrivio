import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { useAuth } from '@/contexts/auth';
import { useTheme } from '@/hooks/use-theme';

const STORAGE_KEY = 'attnd:first-visit:v1';

export function FirstVisitDialog({ locale, eligible }: { locale: string; eligible: boolean }) {
  const { user, isLoading } = useAuth();
  const { t } = useTranslation();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const shown = useRef(false);
  useEffect(() => {
    if (!eligible || isLoading || user) return;
    if (shown.current) return;
    let cancelled = false;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((seen) => {
        if (cancelled || seen || shown.current) return;
        shown.current = true;
        setOpen(true);
        // Remember the visit even if the tab/app closes without a dismissal.
        void AsyncStorage.setItem(STORAGE_KEY, '1').catch(() => {});
      })
      .catch(() => {
        /* Storage unavailable: keep the current page usable. */
      });
    return () => {
      cancelled = true;
      setOpen(false);
    };
  }, [eligible, isLoading, user]);
  const dismiss = () => {
    setOpen(false);
  };
  const compact = width < 600;
  return (
    <Modal
      visible={open && eligible && !user && !isLoading}
      transparent
      animationType="fade"
      onRequestClose={dismiss}
    >
      <View style={[styles.overlay, { paddingTop: insets.top + 16 }, compact && styles.mobile]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={dismiss}
          accessibilityLabel={t('common.close')}
          accessibilityRole="button"
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.card,
            { backgroundColor: theme.background, paddingBottom: Math.max(24, insets.bottom) },
            compact && styles.sheet,
          ]}
        >
          <ScrollView contentContainerStyle={styles.content}>
            <View style={styles.top}>
              <ThemedText type="subtitle">attnd.io</ThemedText>
              <Button
                title={'\u00d7'}
                variant="ghost"
                accessibilityLabel={t('common.close')}
                onPress={dismiss}
              />
            </View>
            <ThemedText type="title" accessibilityRole="header">
              {t('firstVisit.title')}
            </ThemedText>
            <ThemedText>{t('firstVisit.description')}</ThemedText>
            <Button
              title={t('firstVisit.organize')}
              href={`/${locale}/owner/register` as never}
              onPress={dismiss}
              fullWidth
            />
            <ThemedText>{t('firstVisit.organizerHint')}</ThemedText>
            <Button
              title={t('firstVisit.participate')}
              variant="secondary"
              href={`/${locale}/sign-up` as never}
              onPress={dismiss}
              fullWidth
            />
            <ThemedText>{t('firstVisit.participantHint')}</ThemedText>
            <Button title={t('firstVisit.later')} variant="ghost" onPress={dismiss} fullWidth />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.48)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  mobile: { justifyContent: 'flex-end', paddingHorizontal: 0, paddingBottom: 0 },
  card: { width: '100%', maxWidth: 480, maxHeight: '100%', borderRadius: 24, padding: 24 },
  sheet: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  content: { gap: 16 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
