import { apiFetch } from '@/lib/api-client';
import type {
  SupportBotInfo,
  SupportBotReply,
  SupportBotRequest,
} from '../../../backend/src/shared/support-bot';

export type { SupportBotInfo, SupportBotReply, SupportBotRequest };
export function getSupportBotInfo() {
  return apiFetch<SupportBotInfo>('/api/admin/support-bot');
}
export function askSupportBot(body: SupportBotRequest) {
  return apiFetch<SupportBotReply>('/api/admin/support-bot/reply', { method: 'POST', body });
}
