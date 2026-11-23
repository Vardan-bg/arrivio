import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router } from 'expo-router';

import { Button } from '@/components/button';
import { PublicLink } from '@/components/public-link';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { useAppAnalytics } from '@/contexts/app-analytics';
import { authErrorMessage } from '@/lib/auth-utils';
import { lhref } from '@/lib/i18n/href';

/**
 * Password change and the store-required self-service deletion flow. Deletion
 * needs the current password and a typed email confirmation; the backend also
 * refuses admin/reviewer accounts. Owner deletion removes the organization and
 * its queues (and bookings in them), so that warning is explicit here.
 */
export default function AccountSecurityScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { user, profile, changePassword, deleteAccount } = useAuth();
  const appAnalytics = useAppAnalytics();
  // Social-only accounts have no password to compare. They can still set one
  // through the password-reset flow, and they delete with the typed
  // confirmation alone.
  const socialOnly = profile?.has_password === false;
  const confirmationTarget = (user?.email ?? 'delete').toLowerCase();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleChangePassword() {
    setPasswordError(null);
    setPasswordMessage(null);
    if (next.length < 6) {
      setPasswordError(t('auth.errPasswordTooShort'));
      return;
    }
    if (next !== confirm) {
      setPasswordError(t('auth.errPasswordMismatch'));
      return;
    }
    setPasswordBusy(true);
    try {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      setPasswordMessage(t('account.security.passwordChanged'));
    } catch (e) {
      setPasswordError(authErrorMessage(e, t));
    } finally {
      setPasswordBusy(false);
    }
  }

  async function handleDelete() {
    setDeleteError(null);
    if (!socialOnly && !deletePassword) {
      setDeleteError(t('auth.errRequired'));
      return;
    }
    if (deleteConfirmation.trim().toLowerCase() !== confirmationTarget) {
      setDeleteError(t('auth.errConfirmationMismatch'));
      return;
    }
    setDeleteBusy(true);
    try {
      await deleteAccount(socialOnly ? '' : deletePassword, deleteConfirmation.trim());
      router.replace(`${lhref('/sign-in')}?deleted=1` as never);
    } catch (e) {
      setDeleteError(authErrorMessage(e, t));
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('account.security.title') }} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <ThemedText type="title">{t('account.security.title')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('account.security.subtitle')}
        </ThemedText>

        <ThemedView style={[styles.card, { borderColor: theme.border }]}>
          <ThemedText type="subtitle">{t('account.security.changePassword')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('account.security.changePasswordHint')}
          </ThemedText>
          {socialOnly ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('account.security.socialAccountHint')}
            </ThemedText>
          ) : (
            <>
              <ThemedInput
                placeholder={t('account.security.currentPassword')}
                value={current}
                onChangeText={setCurrent}
                secureTextEntry
                autoComplete="current-password"
              />
              <ThemedInput
                placeholder={t('account.security.newPassword')}
                value={next}
                onChangeText={setNext}
                secureTextEntry
                autoComplete="new-password"
              />
              <ThemedInput
                placeholder={t('account.security.confirmPassword')}
                value={confirm}
                onChangeText={setConfirm}
                secureTextEntry
                autoComplete="new-password"
              />
              {passwordError ? (
                <ThemedText type="small" style={{ color: theme.danger }}>
                  {passwordError}
                </ThemedText>
              ) : null}
              {passwordMessage ? (
                <ThemedText type="small" style={{ color: theme.success }}>
                  {passwordMessage}
                </ThemedText>
              ) : null}
              <Button
                title={passwordBusy ? t('common.loading') : t('account.security.savePassword')}
                onPress={handleChangePassword}
                loading={passwordBusy}
                disabled={passwordBusy}
              />
            </>
          )}
        </ThemedView>

        {Platform.OS !== 'web' ? (
          <ThemedView style={[styles.card, { borderColor: theme.border }]}>
            <ThemedText type="subtitle">{t('appAnalytics.settingsTitle')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t('appAnalytics.settingsBody')}
            </ThemedText>
            <Button
              title={
                appAnalytics.enabled ? t('appAnalytics.disable') : t('appAnalytics.enable')
              }
              variant={appAnalytics.enabled ? 'secondary' : undefined}
              onPress={() => appAnalytics.choose(appAnalytics.enabled ? 'denied' : 'granted')}
            />
          </ThemedView>
        ) : null}

        <ThemedView style={[styles.card, { borderColor: theme.danger }]}>
          <ThemedText type="subtitle" style={{ color: theme.danger }}>
            {t('account.security.deleteTitle')}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('account.security.deleteBody')}
          </ThemedText>
          {profile?.is_queue_owner ? (
            <ThemedText type="small" style={{ color: theme.danger }}>
              {t('account.security.deleteOwnerWarning')}
            </ThemedText>
          ) : null}
          <ThemedText type="small" themeColor="textSecondary">
            {t('account.security.deleteRetention')}
          </ThemedText>
          <View style={styles.legalRow}>
            <PublicLink href={lhref('/legal/account-deletion')} label={t('legal.accountDeletion.title')}>
              <ThemedText type="linkPrimary">{t('legal.accountDeletion.title')}</ThemedText>
            </PublicLink>
          </View>
          {socialOnly ? null : (
            <ThemedInput
              placeholder={t('account.security.deletePassword')}
              value={deletePassword}
              onChangeText={setDeletePassword}
              secureTextEntry
              autoComplete="current-password"
            />
          )}
          <ThemedInput
            placeholder={
              user?.email
                ? t('account.security.deleteConfirmation', { email: user.email })
                : t('account.security.socialDeleteConfirmation')
            }
            value={deleteConfirmation}
            onChangeText={setDeleteConfirmation}
            autoCapitalize="none"
            keyboardType={user?.email ? 'email-address' : 'default'}
          />
          {deleteError ? (
            <ThemedText type="small" style={{ color: theme.danger }}>
              {deleteError}
            </ThemedText>
          ) : null}
          <Button
            title={deleteBusy ? t('common.loading') : t('account.security.deleteButton')}
            variant="danger"
            onPress={handleDelete}
            loading={deleteBusy}
            disabled={deleteBusy}
          />
        </ThemedView>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  card: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  legalRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
