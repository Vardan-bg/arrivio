import { lhref } from '@/lib/i18n/href';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, type TextInput } from 'react-native';

import { AuthScreen } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { LegalFooter } from '@/components/legal-footer';
import { SocialAuthButtons } from '@/components/social-auth-buttons';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { authErrorCodeMessage, authErrorMessage } from '@/lib/auth-utils';
import { monitorRedirectPath, safeRedirectPath } from '@/lib/auth-redirect';
import { router, useLocalSearchParams } from 'expo-router';

export default function SignInScreen() {
  const { t } = useTranslation();
  const { signIn } = useAuth();
  const {
    error: urlError,
    redirect,
    deleted,
    locale,
  } = useLocalSearchParams<{
    error?: string;
    redirect?: string;
    deleted?: string;
    locale?: string;
  }>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const errorShown = useRef(false);
  const passwordRef = useRef<TextInput | null>(null);

  useEffect(() => {
    if (urlError === 'not_invited' && !errorShown.current) {
      errorShown.current = true;
      // Defer setState to avoid cascading render warning
      const id = setTimeout(() => setError(t('queue.manage.inviteNotFound')), 0);
      return () => clearTimeout(id);
    }
  }, [urlError, t]);

  async function handleSignIn() {
    if (loading) return;
    if (!email.trim() || !password.trim()) {
      setError(t('auth.errRequired'));
      return;
    }
    setLoading(true);
    setError(null);
    const { error, monitorQueueId } = await signIn(email, password, 'user');
    if (error) setError(authErrorMessage(error, t));
    else if (monitorQueueId) router.replace(monitorRedirectPath(monitorQueueId, redirect) as any);
    else router.replace((safeRedirectPath(redirect) ?? lhref('/')) as any);
    setLoading(false);
  }

  return (
    <AuthScreen
      title={t('auth.signIn')}
      subtitle={t('auth.signInSubtitle')}
      footer={<LegalFooter locale={locale} />}
    >
      {deleted === '1' ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('auth.accountDeleted')}
        </ThemedText>
      ) : null}

      <ThemedInput
        label={t('auth.email')}
        placeholder={t('auth.email')}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
        autoComplete="username"
        textContentType="username"
        autoCorrect={false}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <ThemedInput
        ref={passwordRef}
        label={t('auth.password')}
        placeholder={t('auth.password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={() => void handleSignIn()}
      />

      {error ? (
        <ThemedText type="small" themeColor="danger">
          {error}
        </ThemedText>
      ) : null}

      <Button
        title={loading ? t('common.loading') : t('auth.signIn')}
        onPress={handleSignIn}
        loading={loading}
        fullWidth
      />

      <SocialAuthButtons
        redirect={redirect}
        locale={locale}
        disabled={loading}
        onError={(code) => setError(authErrorCodeMessage(code, t))}
      />

      <Pressable onPress={() => router.push(lhref('/forgot-password') as any)}>
        <ThemedText type="link">{t('auth.forgotPassword')}</ThemedText>
      </Pressable>

      <Pressable
        onPress={() =>
          router.push(
            `${lhref('/sign-up')}${redirect ? `?redirect=${encodeURIComponent(String(redirect))}` : ''}` as any,
          )
        }
      >
        <ThemedText type="link">{t('auth.signUp')}</ThemedText>
      </Pressable>

      <ThemedText type="small" style={styles.adminText} themeColor="textSecondary">
        {t('role.adminAccessQuestion')}
        <ThemedText
          type="linkPrimary"
          onPress={() => router.push(lhref('/owner/sign-in') as any)}
        >
          {' '}
          {t('role.adminAccess')}
        </ThemedText>
      </ThemedText>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  adminText: { marginTop: Spacing.one, textAlign: 'center' },
});
