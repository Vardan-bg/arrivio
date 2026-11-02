import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { Star } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  getAttendanceFeedback,
  submitAttendanceFeedback,
  type AttendanceFeedbackState,
} from '@/lib/api/attendance';

const RATINGS = [1, 2, 3, 4, 5] as const;

/**
 * Post-event feedback for a checked-in guest. The future-event opt-in is a
 * separate, revocable consent: it is never inferred from submitting feedback.
 */
export function AttendanceFeedback({
  registrationId,
  manageToken,
}: {
  registrationId: string;
  manageToken?: string;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [state, setState] = useState<AttendanceFeedbackState | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [optIn, setOptIn] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getAttendanceFeedback(registrationId, manageToken).then(
      (value) => {
        if (!active) return;
        setState(value);
        if (value.feedback) {
          setRating(value.feedback.rating);
          setComment(value.feedback.comment ?? '');
          setOptIn(value.feedback.optInFuture);
          setSaved(true);
        }
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [registrationId, manageToken]);

  if (!state?.eligible) return null;

  async function handleSubmit() {
    if (rating < 1 || saving) return;
    setSaving(true);
    setError(null);
    try {
      const result = await submitAttendanceFeedback(registrationId, {
        manageToken,
        rating,
        comment: comment.trim() || null,
        optInFuture: optIn,
      });
      setState((current) => (current ? { ...current, feedback: result.feedback } : current));
      setSaved(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('attendance.feedback.error'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ThemedView style={[styles.section, { borderColor: theme.border }]}>
      <ThemedText type="subtitle">{t('attendance.feedback.title')}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {t('attendance.feedback.intro')}
      </ThemedText>
      <ThemedText type="smallBold">{t('attendance.feedback.rating')}</ThemedText>
      <View style={styles.stars}>
        {RATINGS.map((value) => {
          const selected = rating >= value;
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: rating === value }}
              accessibilityLabel={t('attendance.feedback.ratingValue', { value })}
              onPress={() => {
                setRating(value);
                setSaved(false);
              }}
              hitSlop={6}
            >
              <Star
                size={30}
                color={theme.primary}
                fill={selected ? theme.primary : 'transparent'}
              />
            </Pressable>
          );
        })}
      </View>
      <ThemedInput
        value={comment}
        onChangeText={(value) => {
          setComment(value);
          setSaved(false);
        }}
        label={t('attendance.feedback.comment')}
        placeholder={t('attendance.feedback.commentPlaceholder')}
        multiline
        maxLength={1000}
        numberOfLines={4}
        style={styles.comment}
      />
      <View style={styles.optInRow}>
        <View style={styles.optInCopy}>
          <ThemedText type="smallBold">{t('attendance.feedback.optIn')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('attendance.feedback.optInHelp')}
          </ThemedText>
        </View>
        <Switch
          value={optIn}
          onValueChange={(value) => {
            setOptIn(value);
            setSaved(false);
          }}
          trackColor={{ false: theme.border, true: theme.primary }}
          thumbColor={theme.background}
        />
      </View>
      {error && <ThemedText style={{ color: theme.danger }}>{error}</ThemedText>}
      {saved && state.feedback && (
        <ThemedText type="small">
          {t('attendance.feedback.saved')}{' '}
          {state.feedback.optInFuture
            ? t('attendance.feedback.savedOptIn')
            : t('attendance.feedback.savedNoOptIn')}
        </ThemedText>
      )}
      <Button
        title={
          saving
            ? t('common.loading')
            : state.feedback
              ? t('attendance.feedback.update')
              : t('attendance.feedback.submit')
        }
        loading={saving}
        disabled={rating < 1 || saving}
        onPress={handleSubmit}
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  section: {
    borderWidth: 1,
    borderRadius: 10,
    padding: Spacing.three,
    gap: Spacing.two,
    backgroundColor: 'transparent',
  },
  stars: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  comment: { minHeight: 90, textAlignVertical: 'top' },
  optInRow: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  optInCopy: { flex: 1, gap: 2 },
});
