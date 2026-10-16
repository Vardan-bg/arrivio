import { Pressable, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@/hooks/use-theme';
import { nextDate, validOperationsDate } from '@/lib/operations';
import { DateInput } from './date-input';

export function OperationsDateNavigator({
  date,
  today,
  onChange,
  compact = false,
}: {
  date: string;
  today: string;
  onChange: (date: string) => void;
  compact?: boolean;
}) {
  const { t } = useTranslation(),
    theme = useTheme();
  const change = (value: string) => {
    if (validOperationsDate(value) && value <= today) onChange(value);
  };
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: compact ? 0 : 8,
        maxWidth: 240,
        alignSelf: 'center',
        width: '100%',
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('operations.room.previousDay')}
        disabled={date <= '0001-01-01'}
        onPress={() => change(nextDate(date, -1))}
        style={{
          width: compact ? 32 : 40,
          height: 44,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <ChevronLeft size={22} color={theme.text} />
      </Pressable>
      <View style={{ flex: 1 }}>
        <DateInput
          compact={compact}
          value={date}
          onChange={change}
          maximumDate={today}
          accessibilityLabel={t('operations.room.selectDate')}
        />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('operations.room.nextDay')}
        disabled={date >= today}
        onPress={() => change(nextDate(date, 1))}
        style={{
          width: compact ? 32 : 40,
          height: 44,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: date >= today ? 0.35 : 1,
        }}
      >
        <ChevronRight size={22} color={theme.text} />
      </Pressable>
    </View>
  );
}
