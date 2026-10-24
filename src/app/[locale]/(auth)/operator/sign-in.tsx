import { lhref } from '@/lib/i18n/href';
import { monitorRedirectPath } from '@/lib/auth-redirect';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, type TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { authErrorMessage } from '@/lib/auth-utils';
import { router, useLocalSearchParams } from 'expo-router';

export default function OperatorSignInScreen() {
  const { t } = useTranslation();
  const { queueId } = useLocalSearchParams<{ queueId?: string }>();
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const passwordRef = useRef<TextInput | null>(null);

  async function handleSignIn() {
    if (loading) return;
    if (!email.trim() || !password.trim()) {
      setError(t('auth.errRequired'));
      return;
    }
    setLoading(true);
    setError(null);
    const { error, profile, monitorQueueId } = await signIn(email, password, 'operator');
    if (error) {
      setError(authErrorMessage(error, t));
      setLoading(false);
      return;
    }
    if (monitorQueueId) {
      router.replace(monitorRedirectPath(monitorQueueId) as any);
    } else if (profile?.is_operator) {
      router.replace(
        (queueId ? `${lhref('')}/operator/queues/${queueId}` : `${lhref('')}/operator`) as any,
      );
    } else {
      setError(t('role.operatorOnly'));
    }
    setLoading(false);
  }

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.inner}>
        <Pressable onPress={() => router.back()}>
          <ThemedText type="link">{t('common.back')}</ThemedText>
        </Pressable>

        <ThemedText type="title">{t('role.operator')}</ThemedText>
        <ThemedText type="small">{t('role.operatorSignInHint')}</ThemedText>

        <ThemedInput
          style={styles.input}
          placeholder={t('auth.email')}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <ThemedInput
          ref={passwordRef}
          style={styles.input}
          placeholder={t('auth.password')}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          returnKeyType="go"
          onSubmitEditing={() => void handleSignIn()}
        />

        {error && <ThemedText style={styles.error}>{error}</ThemedText>}

        <Pressable style={styles.button} onPress={handleSignIn} disabled={loading}>
          <ThemedText style={styles.buttonText}>
            {loading ? t('common.loading') : t('auth.signIn')}
          </ThemedText>
        </Pressable>
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center' },
  inner: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    padding: Spacing.four,
    gap: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.28)',
  },
  input: {
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.45)',
    borderRadius: 8,
    padding: Spacing.two,
    fontSize: 16,
  },
  button: {
    backgroundColor: '#333',
    padding: Spacing.two,
    borderRadius: 8,
    alignItems: 'center',
  },
  buttonText: { color: '#fff', fontWeight: '600' },
  error: { color: 'red' },
});
