import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { OperationsPet, OperationsPetHead } from './operations-pet';
import { OperationsTicketSign } from './operations-ticket-sign';
import { useTheme } from '@/hooks/use-theme';

/** Render only actual active service, never a decoration for completed totals.
 * Category comes from the service record, not the operator's first eligibility. */
export function OperationsServingTicket({
  serviceId,
  number,
  category,
  color,
  compact = false,
  decorative = true,
}: {
  serviceId: string;
  number: string | null;
  category: string;
  color: string;
  compact?: boolean;
  decorative?: boolean;
}) {
  const { t } = useTranslation(),
    theme = useTheme();
  return (
    <View
      testID={`operations-serving-ticket-${serviceId}`}
      accessible
      accessibilityLabel={`${t('operations.room.nowServing')} · ${number ?? '—'} · ${category}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: compact ? 0 : 6,
        flexShrink: 1,
        maxWidth: compact ? undefined : 140,
      }}
    >
      {!compact && <OperationsTicketSign number={number} color={color} />}
      {decorative && (
        <View style={{ position: 'relative' }}>
          {compact ? <OperationsPetHead /> : <OperationsPet color={color} />}
          <View
            testID={`operations-serving-category-${serviceId}`}
            style={{
              position: 'absolute',
              right: -1,
              bottom: compact ? 0 : 3,
              width: compact ? 6 : 8,
              height: compact ? 6 : 8,
              borderRadius: 4,
              backgroundColor: color,
              borderWidth: 1,
              borderColor: theme.background,
            }}
          />
        </View>
      )}
    </View>
  );
}
