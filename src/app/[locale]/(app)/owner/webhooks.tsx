import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { WebhookSettings } from '@/components/webhook-settings';

export default function OwnerWebhooksScreen() {
  const { t } = useTranslation();
  return (
    <>
      <Stack.Screen options={{ title: t('webhooks.title') }} />
      <WebhookSettings />
    </>
  );
}
