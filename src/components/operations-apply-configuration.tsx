import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Check, Plus, Minus, X, Save } from 'lucide-react-native';
import { apiFetch, ApiError } from '@/lib/api-client';
import { useTheme } from '@/hooks/use-theme';
import { Button } from './button';
import { ThemedText } from './themed-text';

export type CategoryDelta = { operatorId: string; add: string[]; remove: string[] };
type Review = {
  revision: string;
  changed: boolean;
  affectedQueues: number;
  operators: {
    operatorId: string;
    name: string;
    add: { id: string; name: string }[];
    remove: { id: string; name: string }[];
  }[];
};

/** The review is live, unlike historical simulation. A revision is checked again
 * atomically on Apply; editing the draft hides the old review immediately. */
export function OperationsApplyConfiguration({
  queueId,
  changes,
  onApplied,
}: {
  queueId: string;
  changes: CategoryDelta[];
  onApplied: () => void;
}) {
  const { t } = useTranslation(),
    theme = useTheme();
  const key = (name: string) => t(`operations.apply.${name}`);
  const signature = JSON.stringify([queueId, changes]);
  const [review, setReview] = useState<{ signature: string; value: Review } | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    signature: string;
    error?: string;
    success?: boolean;
  } | null>(null);
  const current = review?.signature === signature ? review.value : null;
  const status = result?.signature === signature ? result : null;
  async function request(apply: boolean) {
    setBusy(true);
    setResult(null);
    try {
      const value = await apiFetch<Review>(
        `/api/queues/${queueId}/operations/configuration/${apply ? 'apply' : 'preview'}`,
        {
          method: 'POST',
          body: { changes, ...(apply ? { revision: current?.revision } : {}) },
        },
      );
      if (apply) {
        setReview(null);
        setResult({ signature, success: true });
        onApplied();
      } else setReview({ signature, value });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      setReview(null);
      setResult({
        signature,
        error:
          code &&
          [
            'configuration_changed',
            'operator_inactive',
            'assignment_unavailable',
            'uncovered_assignment',
            'queue_inactive',
            'shared_scope_forbidden',
            'configuration_busy',
            'forbidden',
            'premium_required',
          ].includes(code)
            ? code
            : 'failed',
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 10 }} testID="scenario-apply">
      {!current && !status?.success && (
        <Button
          title={key('review')}
          icon={Save}
          variant="secondary"
          accessibilityRole="button"
          disabled={!changes.length || busy}
          loading={busy}
          onPress={() => void request(false)}
        />
      )}
      {current && (
        <View
          style={{
            gap: 10,
            padding: 12,
            borderWidth: 1,
            borderRadius: 10,
            borderColor: theme.buttonBorder,
          }}
        >
          <ThemedText type="smallBold">{key('title')}</ThemedText>
          <ThemedText type="small">{key('now')}</ThemedText>
          <ThemedText type="small">{key('preserve')}</ThemedText>
          {current.affectedQueues > 1 && (
            <ThemedText type="small" style={{ color: theme.warning }}>
              {t('operations.apply.shared', { count: current.affectedQueues })}
            </ThemedText>
          )}
          {current.operators
            .filter((op) => op.add.length || op.remove.length)
            .map((op) => (
              <View key={op.operatorId} style={{ gap: 5 }}>
                <ThemedText type="smallBold">{op.name || key('operator')}</ThemedText>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {[
                    ...op.add.map((a) => ({ ...a, added: true })),
                    ...op.remove.map((a) => ({ ...a, added: false })),
                  ].map((a) => {
                    const Icon = a.added ? Plus : Minus;
                    const color = a.added ? theme.brand : theme.danger;
                    return (
                      <View
                        key={a.id}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                      >
                        <Icon size={16} color={color} aria-hidden />
                        <ThemedText
                          style={{ color, textDecorationLine: a.added ? 'none' : 'line-through' }}
                        >
                          {a.name}
                        </ThemedText>
                      </View>
                    );
                  })}
                </View>
              </View>
            ))}
          {!current.changed && <ThemedText>{key('same')}</ThemedText>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Button
              title={key('confirm')}
              icon={Check}
              accessibilityRole="button"
              disabled={!current.changed || busy}
              loading={busy}
              onPress={() => void request(true)}
            />
            <Button
              title={t('common.cancel')}
              icon={X}
              variant="ghost"
              accessibilityRole="button"
              disabled={busy}
              onPress={() => setReview(null)}
            />
          </View>
        </View>
      )}
      {status?.error && (
        <ThemedText accessibilityRole="alert" style={{ color: theme.danger }}>
          {key(status.error)}
        </ThemedText>
      )}
      {status?.success && (
        <ThemedText accessibilityRole="alert" style={{ color: theme.brand }}>
          {key('success')}
        </ThemedText>
      )}
    </View>
  );
}
