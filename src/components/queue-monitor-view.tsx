import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ThemedText } from '@/components/themed-text';
import { useColorScheme } from '@/hooks/use-color-scheme';
type Theme = 'light' | 'dark';

function resolveTheme(setting: string, system: ReturnType<typeof useColorScheme>): Theme {
  if (setting === 'light') return 'light';
  if (setting === 'dark') return 'dark';
  return system === 'dark' ? 'dark' : 'light';
}

const THEMES: Record<
  Theme,
  {
    bg: string;
    cardBg: string;
    border: string;
    textMuted: string;
    text: string;
    colHeaderBg: string;
    flashBg: string;
    cardColors: Record<string, string>;
    call: { bg: string; border: string; number: string };
  }
> = {
  light: {
    bg: '#f5f5f0',
    cardBg: '#fff',
    border: '#e0ddd5',
    textMuted: '#8a8780',
    text: '#1a1a1a',
    colHeaderBg: '#eae8e2',
    flashBg: '#e6f5e6',
    cardColors: {
      waiting: '#dbeafe',
      called: '#fef3c7',
      in_progress: '#ede9fe',
      completed: '#dcfce7',
      cancelled: '#f5f5f4',
      no_show: '#fee2e2',
    },
    call: { bg: '#f0fdf4', border: '#bbf7d0', number: '#166534' },
  },
  dark: {
    bg: '#0a0a0a',
    cardBg: '#1a1a1a',
    border: '#333',
    textMuted: '#888',
    text: '#eee',
    colHeaderBg: '#222',
    flashBg: '#0a2a0a',
    cardColors: {
      waiting: '#1e3a5f',
      called: '#5c4a0e',
      in_progress: '#3b2f6e',
      completed: '#14532d',
      cancelled: '#292524',
      no_show: '#5c1a1a',
    },
    call: { bg: '#052e16', border: '#166534', number: '#4ade80' },
  },
};

function Card({
  number,
  bg,
  border: bColor,
  textColor,
}: {
  number: string;
  bg: string;
  border: string;
  textColor: string;
}) {
  return (
    <View
      style={{
        backgroundColor: bg,
        borderRadius: 8,
        padding: 10,
        marginBottom: 5,
        borderWidth: 1,
        borderColor: bColor,
      }}
    >
      <ThemedText
        style={{ fontSize: 20, fontWeight: '700', color: textColor, textAlign: 'center' }}
      >
        {number}
      </ThemedText>
    </View>
  );
}

function ColumnHeader({
  label,
  count,
  style,
}: {
  label: string;
  count: number;
  style: { bg: string; textMuted: string; text: string };
}) {
  return (
    <View
      style={{
        paddingVertical: 8,
        paddingHorizontal: 10,
        backgroundColor: style.bg,
        borderRadius: 6,
        marginBottom: 8,
      }}
    >
      <ThemedText
        style={{
          fontSize: 11,
          fontWeight: '700',
          color: style.textMuted,
          textTransform: 'uppercase',
          letterSpacing: 1,
        }}
      >
        {label}
      </ThemedText>
      <ThemedText style={{ fontSize: 22, fontWeight: '700', color: style.text, marginTop: 2 }}>
        {count}
      </ThemedText>
    </View>
  );
}

export function QueueMonitorView({
  queueName,
  monitorTheme = 'auto',
  flash = false,
  waitingTickets,
  recentTickets,
  callLog,
}: {
  queueName: string;
  monitorTheme?: string;
  flash?: boolean;
  waitingTickets: { id: string; ticket_number: string | null }[];
  recentTickets: { id: string; ticket_number: string | null; status: string }[];
  callLog: { ticketId: string; ticketNumber: string }[];
}) {
  const { t } = useTranslation();
  const T = THEMES[resolveTheme(monitorTheme, useColorScheme())];
  const bgColor = flash ? T.flashBg : T.bg;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: bgColor }}>
      <Stack.Screen
        options={{
          title: queueName ? `${queueName} — Queue Monitor` : 'Queue Monitor',
          headerBackTitle: t('common.back'),
        }}
      />

      <View style={{ flex: 1, flexDirection: 'row', padding: 4, gap: 4 }}>
        <View style={{ flex: 1 }}>
          <ColumnHeader
            label={t('queue.ticketStatus.waiting')}
            count={waitingTickets.length}
            style={{ bg: T.colHeaderBg, textMuted: T.textMuted, text: T.text }}
          />
          <ScrollView showsVerticalScrollIndicator={false}>
            {waitingTickets.map((tkt) => (
              <Card
                key={tkt.id}
                number={tkt.ticket_number ?? '—'}
                bg={T.cardColors.waiting}
                border={T.border}
                textColor={T.text}
              />
            ))}
          </ScrollView>
        </View>

        <View style={{ flex: 1 }}>
          <ColumnHeader
            label={t('queue.recent')}
            count={recentTickets.length}
            style={{ bg: T.colHeaderBg, textMuted: T.textMuted, text: T.text }}
          />
          <ScrollView showsVerticalScrollIndicator={false}>
            {recentTickets.map((tkt) => (
              <Card
                key={tkt.id}
                number={tkt.ticket_number ?? '—'}
                bg={T.cardColors[tkt.status] ?? T.border}
                border={T.border}
                textColor={T.text}
              />
            ))}
          </ScrollView>
        </View>

        <View style={{ flex: 1 }}>
          <ColumnHeader
            label={t('monitor.callLog')}
            count={callLog.length}
            style={{ bg: T.colHeaderBg, textMuted: T.textMuted, text: T.text }}
          />
          <ScrollView showsVerticalScrollIndicator={false}>
            {callLog.map((entry) => (
              <Card
                key={entry.ticketId}
                number={entry.ticketNumber}
                bg={T.call.bg}
                border={T.call.border}
                textColor={T.call.number}
              />
            ))}
          </ScrollView>
        </View>
      </View>
    </SafeAreaView>
  );
}
