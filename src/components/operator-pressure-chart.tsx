import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@/hooks/use-theme';
import { ThemedText } from './themed-text';
import type { PressurePoint } from '@/lib/operations';

export function OperatorPressureChart({
  name,
  points,
  from,
  to,
  clock,
  compact = false,
}: {
  name: string;
  points: PressurePoint[];
  from: number;
  to: number;
  clock: (time: number) => string;
  compact?: boolean;
}) {
  const theme = useTheme(),
    { t } = useTranslation();
  const gradientId = `pressure${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const latest = points.at(-1);
  const previous = points.at(-2);
  const status =
    !latest || latest.at !== to || latest.slots === null
      ? 'pressureUnknown'
      : latest.slots <= 0
        ? 'pressureOnTime'
        : previous?.slots != null && latest.slots < previous.slots
          ? 'pressureRecovering'
          : previous?.slots != null && latest.slots > previous.slots
            ? 'pressureRising'
            : 'pressureRemaining';
  let path = '',
    connected = false;
  for (const point of points) {
    if (point.slots === null) {
      connected = false;
      continue;
    }
    const x = 8 + Math.max(0, Math.min(1, (point.at - from) / Math.max(1, to - from))) * 264;
    const y = 76 - (Math.min(3, Math.max(0, point.slots)) / 3) * 64;
    path += `${connected ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)} `;
    connected = true;
  }
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={t('operations.room.pressureFor', { name })}
      accessibilityValue={{ text: t(`operations.room.${status}`) }}
      style={{ gap: 4 }}
    >
      {!compact && (
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 4,
          }}
        >
          <ThemedText type="smallBold">{t('operations.room.pressureTitle')}</ThemedText>
          <ThemedText type="small">{t(`operations.room.${status}`)}</ThemedText>
        </View>
      )}
      <Svg
        aria-hidden={true}
        width="100%"
        height={compact ? 32 : 86}
        viewBox="0 0 280 86"
        preserveAspectRatio="none"
      >
        <Defs>
          <LinearGradient
            id={gradientId}
            x1="0"
            y1="76"
            x2="0"
            y2="12"
            gradientUnits="userSpaceOnUse"
          >
            <Stop offset="0" stopColor="#22a06b" />
            <Stop offset="0.12" stopColor="#e5a123" />
            <Stop offset="0.22" stopColor="#e66728" />
            <Stop offset="0.35" stopColor="#dc2626" />
            <Stop offset="1" stopColor="#991b1b" />
          </LinearGradient>
        </Defs>
        <Path d="M8 76H272" stroke={theme.textSecondary} strokeWidth={1} strokeDasharray="4 4" />
        <Path d="M8 12H272" stroke={theme.border} strokeWidth={1} />
        {path ? (
          <Path
            testID="operator-pressure-line"
            d={path}
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth={2.5}
          />
        ) : null}
      </Svg>
      {compact && status === 'pressureUnknown' && (
        <ThemedText
          type="small"
          style={{ position: 'absolute', right: 0, top: 0, color: theme.textSecondary }}
        >
          ?
        </ThemedText>
      )}
      {!compact && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <ThemedText type="small">{clock(from)}</ThemedText>
          <ThemedText type="small">{clock(to)}</ThemedText>
        </View>
      )}
    </View>
  );
}
