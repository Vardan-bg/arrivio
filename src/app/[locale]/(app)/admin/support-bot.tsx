import { useEffect, useRef, useState } from 'react';
import { Link, Redirect, Stack } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { NoIndexHead } from '@/components/no-index-head';
import { Segmented } from '@/components/segmented';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { contentColumn, Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useLocale } from '@/contexts/locale';
import { useSupport } from '@/contexts/support';
import { useTheme } from '@/hooks/use-theme';
import {
  askSupportBot,
  getSupportBotInfo,
  type SupportBotInfo,
  type SupportBotReply,
} from '@/lib/api/support-bot';
import { lhref } from '@/lib/i18n/href';

type Message = { id: number; user?: string; reply?: SupportBotReply };

export default function SupportBotScreen() {
  const { profile, user, isLoading } = useAuth();
  if (isLoading) return null;
  if (!profile?.is_admin) return <Redirect href={lhref('/') as never} />;
  return <SupportBotConversation key={user?.id ?? 'admin'} />;
}

function SupportBotConversation() {
  const { t } = useTranslation();
  const { locale } = useLocale();
  const openSupport = useSupport();
  const theme = useTheme();
  const [info, setInfo] = useState<SupportBotInfo | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [message, setMessage] = useState('');
  const [role, setRole] = useState<'owner' | 'user' | 'operator'>('owner');
  const [mode, setMode] = useState<'' | 'booking' | 'attendance'>('');
  const [busy, setBusy] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const version = useRef(0);
  const inFlight = useRef(false);
  const sequence = useRef(0);
  const previousGuideId = useRef<string | undefined>(undefined);
  const previousSourceIds = useRef<string[]>([]);
  const mounted = useRef(true);
  const scroll = useRef<ScrollView>(null);

  useEffect(() => {
    let disposed = false;
    mounted.current = true;
    void getSupportBotInfo()
      .then((value) => {
        if (!disposed) setInfo(value);
      })
      .catch(() => {
        if (!disposed) setError(true);
      });
    return () => {
      disposed = true;
      mounted.current = false;
      inFlight.current = false;
    };
  }, [refresh]);

  function clearConversation() {
    ++version.current;
    inFlight.current = false;
    previousGuideId.current = undefined;
    previousSourceIds.current = [];
    setMessages([]);
    setMessage('');
    setBusy(false);
    setError(false);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  function restart() {
    clearConversation();
    setStopped(false);
  }

  async function send(text = message, guideId?: string) {
    if (!text.trim() || inFlight.current || stopped || !info) return;
    inFlight.current = true;
    const current = ++version.current;
    setBusy(true);
    setError(false);
    setMessage('');
    setMessages((items) => [...items, { id: ++sequence.current, user: text.trim() }]);
    try {
      const answer = await askSupportBot({
        message: text.trim(),
        context: { role, ...(mode ? { mode } : {}), locale },
        ...(guideId ? { guideId } : {}),
        ...(previousGuideId.current ? { previousGuideId: previousGuideId.current } : {}),
        ...(previousSourceIds.current.length
          ? { previousSourceIds: previousSourceIds.current }
          : {}),
      });
      if (current !== version.current || !mounted.current) return;
      if (answer.guide) previousGuideId.current = answer.guide.id;
      else if (answer.kind !== 'clarify') previousGuideId.current = undefined;
      if (answer.kind === 'answer') previousSourceIds.current = answer.sourceIds ?? [];
      else if (answer.kind !== 'clarify') previousSourceIds.current = [];
      setMessages((items) => [...items, { id: ++sequence.current, reply: answer }]);
      if (answer.kind === 'stopped' || answer.kind === 'handoff') setStopped(true);
    } catch {
      if (current === version.current && mounted.current) setError(true);
    } finally {
      if (current === version.current && mounted.current) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }

  async function humanSupport() {
    // Stop locally before opening Crisp; a late answer must never appear over the human path.
    ++version.current;
    inFlight.current = false;
    setBusy(false);
    setStopped(true);
    setError(false);
    try {
      await openSupport(locale);
    } catch {
      setError(true);
    }
  }

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.background }}
      edges={['left', 'right', 'bottom']}
    >
      <NoIndexHead />
      <Stack.Screen options={{ title: t('supportBot.title') }} />
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => {
          if (messages.length) scroll.current?.scrollToEnd({ animated: true });
        }}
      >
        <ThemedText type="title">{t('supportBot.title')}</ThemedText>
        <ThemedText>{t('supportBot.intro')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('supportBot.limitations')}
        </ThemedText>
        <ThemedText type="smallBold">{t('supportBot.context')}</ThemedText>
        <Segmented
          value={role}
          onChange={(value) => {
            clearConversation();
            setRole(value);
          }}
          options={[
            { value: 'owner', label: t('role.owner') },
            { value: 'user', label: t('role.user') },
            { value: 'operator', label: t('role.operator') },
          ]}
        />
        <Segmented
          value={mode}
          onChange={(value) => {
            clearConversation();
            setMode(value);
          }}
          options={[
            { value: '', label: t('supportBot.notSure') },
            { value: 'booking', label: t('queue.modeBooking') },
            { value: 'attendance', label: t('queue.modeAttendance') },
          ]}
        />
        {info && (
          <ThemedText type="small" themeColor="textSecondary">
            {t(info.aiAvailable ? 'supportBot.aiReady' : 'supportBot.guidesReady')}
          </ThemedText>
        )}
        {!messages.length && info && (
          <View style={styles.stack}>
            <ThemedText type="smallBold">{t('supportBot.topics')}</ThemedText>
            {info.topics.map((topic) => (
              <Button
                key={topic.id}
                variant="secondary"
                title={topic.title}
                onPress={() => void send(topic.title, topic.id)}
                disabled={busy || stopped}
              />
            ))}
          </View>
        )}
        {messages.map((item) => (
          <ThemedView
            key={item.id}
            style={[
              styles.bubble,
              {
                borderColor: theme.border,
                backgroundColor: item.user ? theme.backgroundElement : theme.background,
              },
            ]}
          >
            <ThemedText type="smallBold">
              {t(item.user ? 'supportBot.you' : 'supportBot.assistant')}
            </ThemedText>
            {item.user ? (
              <ThemedText>{item.user}</ThemedText>
            ) : (
              item.reply && (
                <View style={styles.stack}>
                  <ThemedText accessibilityLiveRegion="polite">{item.reply.text}</ThemedText>
                  {item.reply.guide && (
                    <>
                      {item.reply.guide.prerequisites.map((text, index) => (
                        <ThemedText key={`pre-${index}`} type="small">
                          {text}
                        </ThemedText>
                      ))}
                      {item.reply.guide.steps.map((step, index) =>
                        step.href ? (
                          <Link
                            key={index}
                            href={step.href as never}
                            style={{ color: theme.primary }}
                          >
                            {index + 1}. {step.text}
                          </Link>
                        ) : (
                          <ThemedText key={index}>
                            {index + 1}. {step.text}
                          </ThemedText>
                        ),
                      )}
                      <ThemedText>{item.reply.guide.outcome}</ThemedText>
                      {item.reply.guide.cautions.map((text, index) => (
                        <ThemedText key={`note-${index}`} type="small" themeColor="textSecondary">
                          {text}
                        </ThemedText>
                      ))}
                      {role === 'owner' && (
                        <Link href={lhref('/owner') as never} style={{ color: theme.primary }}>
                          {t('supportBot.ownerDashboard')}
                        </Link>
                      )}
                    </>
                  )}
                  {item.reply.topics?.map((topic) => (
                    <Button
                      key={topic.id}
                      variant="secondary"
                      title={topic.title}
                      onPress={() => void send(topic.title, topic.id)}
                      disabled={busy || stopped}
                    />
                  ))}
                </View>
              )
            )}
          </ThemedView>
        ))}
        {error && (
          <View style={styles.stack}>
            <ThemedText accessibilityRole="alert">{t('supportBot.error')}</ThemedText>
            {!info && (
              <Button
                title={t('common.retry')}
                variant="secondary"
                onPress={() => setRefresh((value) => value + 1)}
              />
            )}
          </View>
        )}
        {stopped && (
          <ThemedText accessibilityLiveRegion="polite">{t('supportBot.stopped')}</ThemedText>
        )}
        <ThemedInput
          accessibilityLabel={t('supportBot.question')}
          placeholder={t('supportBot.placeholder')}
          value={message}
          onChangeText={setMessage}
          multiline
          maxLength={2000}
          editable={!busy && !stopped}
          style={{ minHeight: 84 }}
        />
        <Button
          title={busy ? t('supportBot.thinking') : t('supportBot.send')}
          loading={busy}
          disabled={!message.trim() || stopped || !info}
          onPress={() => void send()}
        />
        <View style={styles.actions}>
          <Button
            title={t('supportBot.human')}
            variant="secondary"
            onPress={() => void humanSupport()}
          />
          <Button title={t('supportBot.restart')} variant="ghost" onPress={restart} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: {
    ...contentColumn(800),
    padding: Spacing.four,
    gap: Spacing.three,
    paddingBottom: Spacing.six,
  },
  stack: { gap: Spacing.two },
  bubble: { padding: Spacing.three, borderWidth: 1, borderRadius: 12, gap: Spacing.two },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
