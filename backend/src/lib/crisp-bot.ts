import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import type { TransactionSql } from 'postgres';
import { isDeepStrictEqual } from 'node:util';
import { config } from '../config';
import { sql } from '../db';
import {
  createCrispClient,
  CrispRequestError,
  isRecord,
  type CrispClient,
  type CrispRecord,
} from './crisp-client';
import { crispReplyText, type CrispDialogue } from './crisp-bot-dialogue';
import { crispConversationTurn } from './crisp-bot-conversation';
import { supportBotReply } from './support-bot';
import { SUPPORT_CONTEXT_KEY, verifySupportAccountContext } from './support-account-context';
import { ensureCrispBotControl, lockCrispBotControl } from './crisp-bot-settings';
import { containsSupportSecret, supportControlIntent } from './support-intent';
import {
  SUPPORT_LANGUAGE_KEY,
  verifySupportLanguageContext,
  initializeSupportLanguage,
  detectSupportLanguage,
  changeSupportLanguage,
  localizeSupportReply,
} from './support-language';

type Settings = typeof config.crispBot;
type Db = typeof sql | TransactionSql;
type Event = { website_id: string; event: string; data: CrispRecord; timestamp: number };
type Conversation = {
  disabled: boolean;
  revision: string;
  context: CrispDialogue['context'];
  pending_guide: string | null;
  choices: string[];
  resumed_at: string;
};
type Job = Conversation & {
  workspace_revision: string;
  event_key: string;
  session_id: string;
  payload: string;
  fingerprint: string | null;
  response: string | null;
};
const events = new Set([
  'message:send',
  'message:received',
  'session:set_state',
  'session:removed',
]);
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const COOLDOWN_NOTICE =
  'We have reached the automatic reply limit for now. Please try again in about an hour, or ask for a human. This chat will be able to use the assistant again automatically.';

export function validWebhookKey(actual: unknown, expected: string): boolean {
  return (
    typeof actual === 'string' &&
    expected.length >= 32 &&
    timingSafeEqual(
      createHash('sha256').update(actual).digest(),
      createHash('sha256').update(expected).digest(),
    )
  );
}

export function parseCrispEvent(value: unknown, websiteId: string): Event | null {
  if (
    !isRecord(value) ||
    value.website_id !== websiteId ||
    typeof value.event !== 'string' ||
    !events.has(value.event) ||
    !isRecord(value.data) ||
    !Number.isSafeInteger(value.timestamp) ||
    typeof value.data.session_id !== 'string' ||
    !/^session_[a-zA-Z0-9-]{1,100}$/.test(value.data.session_id) ||
    (value.data.website_id !== undefined && value.data.website_id !== websiteId)
  )
    return null;
  if (
    value.event.startsWith('message:') &&
    (!Number.isSafeInteger(value.data.fingerprint) ||
      Number(value.data.fingerprint) < 0 ||
      !Number.isSafeInteger(value.data.timestamp))
  )
    return null;
  return value as Event;
}

/** Off is the default. Live serves the workspace; pilot remains available for isolated testing. */
export function crispBotReady(settings: Settings) {
  return (
    (settings.mode === 'pilot' || settings.mode === 'live') &&
    !!settings.websiteId &&
    !!settings.identifier &&
    !!settings.key &&
    settings.webhookKey.length >= 32 &&
    settings.encryptionKey.length >= 32
  );
}

export function createCrispBot(
  options: { settings?: Settings; client?: CrispClient; answer?: typeof supportBotReply } = {},
) {
  const settings = options.settings ?? config.crispBot;
  const answer = options.answer ?? supportBotReply;
  const client = () =>
    options.client ?? createCrispClient({ ...settings, websiteId: settings.websiteId });
  const key = () => createHash('sha256').update(settings.encryptionKey).digest();
  const encrypt = (value: unknown) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key(), iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), data].map((part) => part.toString('base64url')).join('.');
  };
  const decrypt = <T>(value: string): T => {
    const [iv, tag, data] = value.split('.').map((part) => Buffer.from(part, 'base64url'));
    const cipher = createDecipheriv('aes-256-gcm', key(), iv);
    cipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([cipher.update(data), cipher.final()]).toString('utf8')) as T;
  };
  const allowed = (session: string) =>
    crispBotReady(settings) &&
    (settings.mode === 'live' || settings.sessionAllowlist.includes(session));

  async function disable(session: string, reason: string, db: Db = sql) {
    await db`update crisp_bot_conversations set disabled = true, reason = ${reason},
      revision = revision + 1, updated_at = now() where website_id = ${settings.websiteId} and session_id = ${session}`;
  }
  async function isOwnMessage(session: string, message: CrispRecord, db: Db = sql) {
    if (!Number.isSafeInteger(message.fingerprint)) return false;
    const [event] = await db<
      { event_key: string; response: string | null }[]
    >`select event_key, response from crisp_bot_events
      where website_id = ${settings.websiteId} and session_id = ${session}
      and fingerprint = ${Number(message.fingerprint)} and status in ('sending','sent','uncertain')`;
    if (!event?.response) return false;
    return (
      message.from === 'operator' &&
      message.automated === true &&
      message.type === 'text' &&
      isRecord(message.properties) &&
      message.properties['attndio-event'] === event.event_key.slice(0, 60) &&
      message.properties['attndio-bot'] === 'support-v1' &&
      message.content === decrypt<string>(event.response)
    );
  }
  async function ingest(event: Event) {
    const session = String(event.data.session_id);
    if (!allowed(session)) return 'ignored';
    const messageEvent = event.event.startsWith('message:');
    const eventKey = digest(
      JSON.stringify([
        event.website_id,
        session,
        event.event,
        messageEvent ? event.data.fingerprint : [event.timestamp, event.data.state ?? null],
      ]),
    );
    const own = event.event === 'message:received' && (await isOwnMessage(session, event.data));
    await ensureCrispBotControl(settings.websiteId);
    return sql.begin(async (tx) => {
      const control = await lockCrispBotControl(tx, settings.websiteId);
      await tx`insert into crisp_bot_conversations (website_id, session_id)
        values (${settings.websiteId}, ${session}) on conflict do nothing`;
      const [conversation] = await tx`select * from crisp_bot_conversations
        where website_id = ${settings.websiteId} and session_id = ${session} for update`;
      if ((await tx`select 1 from crisp_bot_events where event_key = ${eventKey}`).length)
        return 'duplicate';
      let reason: string | null = null;
      let pending = false;
      let explicitControl: ReturnType<typeof supportControlIntent> = null;
      // Delayed hooks cannot undo an explicit resume; removal still purges history.
      const afterResume =
        Number(messageEvent ? event.data.timestamp : event.timestamp) >=
        Number(conversation.resumed_at);
      if (afterResume && event.event === 'message:received' && !own)
        reason = 'human_or_other_automation';
      if (event.event === 'session:removed') reason = 'removed';
      if (afterResume && event.event === 'session:set_state' && event.data.state === 'resolved')
        reason = 'resolved';
      if (afterResume && event.event === 'message:send') {
        const text = typeof event.data.content === 'string' ? event.data.content.trim() : '';
        if (event.data.from !== 'user') reason = 'human_or_other_automation';
        else {
          explicitControl = event.data.type === 'text' ? supportControlIntent(text) : null;
          if (explicitControl && !conversation.disabled)
            reason = explicitControl === 'handoff' ? 'human_requested' : 'visitor_stop';
          pending =
            !conversation.disabled &&
            Number(event.data.timestamp) >= Number(conversation.latest_timestamp) &&
            Number(event.data.timestamp) >= Date.now() - 24 * 60 * 60_000 &&
            Number(event.data.timestamp) <= Date.now() + 60_000;
        }
      }
      const revision = Number(conversation.revision) + (pending || reason ? 1 : 0);
      await tx`update crisp_bot_conversations set revision = ${revision},
        disabled = disabled or ${reason !== null}, reason = coalesce(${reason}, reason),
        latest_timestamp = greatest(latest_timestamp, ${event.event === 'message:send' ? Number(event.data.timestamp) : 0}),
        updated_at = now() where website_id = ${settings.websiteId} and session_id = ${session}`;
      const status =
        pending && control.enabled && (!reason || explicitControl) ? 'pending' : 'done';
      await tx`insert into crisp_bot_events(event_key, website_id, session_id, revision, payload, status)
        values (${eventKey}, ${settings.websiteId}, ${session}, ${revision},
        ${status === 'pending' ? encrypt(event.data) : null}, ${status})`;
      if (reason === 'removed') {
        await tx`update crisp_bot_events set payload = null, response = null
          where website_id = ${settings.websiteId} and session_id = ${session}`;
        await tx`update crisp_bot_conversations set context = '{"locale":"en"}', choices = '[]', pending_guide = null
          where website_id = ${settings.websiteId} and session_id = ${session}`;
      }
      return 'accepted';
    });
  }

  async function safeRemote(job: Job, input: CrispRecord, acknowledgment = false) {
    const remote = client();
    const [conversation, messages] = await Promise.all([
      remote.getConversation(job.session_id),
      remote.getMessages(job.session_id),
    ]);
    if (!['pending', 'unresolved'].includes(String(conversation.state))) return 'remote_state';
    if (conversation.is_blocked === true) return 'blocked';
    if (isRecord(conversation.assigned) && conversation.assigned.user_id) return 'human_assigned';
    if (
      isRecord(conversation.compose) &&
      isRecord(conversation.compose.operator) &&
      conversation.compose.operator.type === 'start' &&
      Number(conversation.compose.operator.timestamp) >= Date.now() - 30_000
    )
      return 'human_typing';
    // The latest batch is deliberately sufficient only when it contains this exact visitor message.
    // Never treat incomplete history or a failed REST read as permission to reply.
    const original = messages.find((message) => message.fingerprint === input.fingerprint);
    if (
      !original ||
      original.from !== 'user' ||
      original.type !== input.type ||
      !isDeepStrictEqual(original.content, input.content) ||
      original.edited === true
    )
      return 'message_unverified';
    for (const message of messages) {
      if (
        !acknowledgment &&
        message.from === 'user' &&
        Number(message.timestamp) > Number(input.timestamp)
      )
        return 'superseded';
      if (
        message.from === 'operator' &&
        Number(message.timestamp) >= Number(job.resumed_at) &&
        !(await isOwnMessage(job.session_id, message))
      )
        return 'human_history';
    }
    return messages;
  }

  async function finish(job: Job, status: string, db: Db = sql) {
    await db`update crisp_bot_events set status = ${status}, payload = null,
      response = case when ${status} in ('sent','uncertain') then response else null end
      where event_key = ${job.event_key}`;
  }
  async function reconcile(job: Job, db: Db = sql) {
    try {
      const message = await client().getMessage(job.session_id, Number(job.fingerprint));
      if (message && (await isOwnMessage(job.session_id, message, db))) {
        await finish(job, 'sent', db);
        return true;
      }
    } catch {
      /* Ambiguous delivery remains paused, never resent. */
    }
    return false;
  }
  async function processNext() {
    if (!crispBotReady(settings) || (settings.mode !== 'live' && !settings.sessionAllowlist.length))
      return false;
    await ensureCrispBotControl(settings.websiteId);
    // Scope every claim to this workspace; pilot additionally restricts session IDs.
    const job = await sql.begin<Job | null>(async (tx) => {
      const control = await lockCrispBotControl(tx, settings.websiteId);
      if (!control.enabled) return null;
      const [candidate] = await tx<
        Job[]
      >`select e.*, c.context, c.pending_guide, c.choices, c.resumed_at, c.disabled
        from crisp_bot_events e join crisp_bot_conversations c using (website_id, session_id)
        where e.website_id = ${settings.websiteId}
          and (${settings.mode === 'live'} or e.session_id = any(${settings.sessionAllowlist}::text[]))
          and e.status = 'pending' and (not c.disabled or c.reason in ('human_requested','visitor_stop')) and e.revision = c.revision
          and not exists (select 1 from crisp_bot_events active where active.website_id = e.website_id
            and active.session_id = e.session_id and active.status in ('processing','sending'))
        order by e.created_at limit 1 for update of c skip locked`;
      if (!candidate) return null;
      await tx`update crisp_bot_events set status = 'processing', claimed_at = now() where event_key = ${candidate.event_key}`;
      return { ...candidate, workspace_revision: String(control.revision) };
    });
    if (!job) return false;
    let sending = false;
    try {
      const input = decrypt<CrispRecord>(job.payload);
      const control = input.type === 'text' ? supportControlIntent(String(input.content)) : null;
      const check = await safeRemote(job, input, !!control);
      if (typeof check === 'string') {
        if (check !== 'superseded') await disable(job.session_id, check);
        await finish(job, 'suppressed');
        return true;
      }
      // Read current remote metadata for every turn; never reuse a saved account snapshot.
      let account;
      let languageIdentity: ReturnType<typeof verifySupportLanguageContext>;
      try {
        const data = await client().getSessionData(job.session_id);
        account = verifySupportAccountContext(
          data[SUPPORT_CONTEXT_KEY],
          settings.websiteId,
          job.session_id,
          settings.encryptionKey,
        );
        languageIdentity = verifySupportLanguageContext(
          data[SUPPORT_LANGUAGE_KEY],
          settings.websiteId,
        );
      } catch {
        /* Context failure leaves the visitor anonymous, without blocking help. */
      }
      // Use only a bounded, verified slice of this conversation. Never retain raw history in our context JSON.
      const ordered = check
        .filter((message) => Number(message.timestamp) >= Number(job.resumed_at))
        .sort(
          (a, b) =>
            Number(a.timestamp) - Number(b.timestamp) ||
            Number(a.fingerprint) - Number(b.fingerprint),
        );
      const history: NonNullable<import('../shared/support-bot').SupportBotRequest['history']> = [];
      for (const message of ordered.slice(-12)) {
        if (
          message.type !== 'text' ||
          typeof message.content !== 'string' ||
          message.content.length > 2000 ||
          containsSupportSecret(message.content)
        )
          continue;
        if (message.fingerprint === input.fingerprint) continue;
        if (message.from === 'user') history.push({ role: 'user', content: message.content });
        else if (await isOwnMessage(job.session_id, message))
          history.push({ role: 'assistant', content: message.content.slice(0, 1600) });
      }
      const supportedText =
        input.type === 'text' && typeof input.content === 'string' && input.content.length <= 2000;
      let fragments: string[] = [];
      const answeredIndex = ordered.findIndex(
        (message) => message.fingerprint === job.context.lastAnsweredFingerprint,
      );
      for (const message of ordered.slice(answeredIndex + 1)) {
        if (message.from === 'operator') fragments = [];
        else if (
          message.from === 'user' &&
          message.type === 'text' &&
          typeof message.content === 'string' &&
          !containsSupportSecret(message.content)
        )
          fragments.push(message.content);
      }
      const combined = fragments.slice(-5).join('\n');
      const question =
        supportedText &&
        !containsSupportSecret(String(input.content)) &&
        combined &&
        combined.length <= 2000
          ? combined
          : String(input.content);
      let locale = job.context.locale;
      const appLocale = languageIdentity?.appLocale ?? job.context.appLocale ?? job.context.locale;
      if (languageIdentity)
        locale = await initializeSupportLanguage(languageIdentity.subject, {
          speaker: 'user',
          text: supportedText
            ? String(
                ordered.find((message) => message.from === 'user' && message.type === 'text')
                  ?.content ?? input.content,
              )
            : '',
          appLocale: languageIdentity.appLocale,
        });
      const requestedLanguage =
        supportedText && !control && languageIdentity
          ? await detectSupportLanguage(question, locale, 'switch')
          : undefined;
      const changedLanguage = !!requestedLanguage && requestedLanguage !== locale;
      if (changedLanguage && languageIdentity) {
        locale = requestedLanguage!;
        await changeSupportLanguage(languageIdentity.subject, locale);
      }
      const [capacity] =
        await sql`select count(*)::int as count from crisp_bot_events where website_id=${settings.websiteId}
        and session_id=${job.session_id} and status in ('sent','sending','uncertain') and created_at > now()-interval '1 hour'`;
      const atLimit = !control && capacity.count >= 20;
      const turn: Pick<
        Awaited<ReturnType<typeof crispConversationTurn>>,
        'context' | 'reply'
      > = control
        ? {
            context: { locale },
            reply: { kind: control, text: '', engine: 'knowledge' as const, sourceRevision: '' },
          }
        : atLimit
          ? {
              context: { ...job.context, locale },
              reply: {
                kind: 'no_answer',
                text: COOLDOWN_NOTICE,
                engine: 'knowledge',
                sourceRevision: '',
              },
            }
          : requestedLanguage
            ? {
                context: { ...job.context, locale },
                reply: {
                  kind: 'greeting',
                  text: 'I will use this language for our chats from now on.',
                  engine: 'knowledge',
                  sourceRevision: '',
                },
              }
            : !supportedText
              ? {
                  context: { ...job.context, locale },
                  reply: {
                    kind: 'no_answer' as const,
                    text: 'I can help with text messages. Please describe the screenshot or attachment, or send a shorter message. You can also ask for a human.',
                    engine: 'knowledge' as const,
                    sourceRevision: '',
                  },
                }
              : await crispConversationTurn(
                  question,
                  {
                    context: { ...job.context, locale, appLocale, account },
                    pendingGuide: job.pending_guide,
                    choices: job.choices,
                    history: history.slice(-8),
                  },
                  answer,
                );
      const result = turn.reply;
      // Context is ephemeral: expiry/sign-out cannot leave verified roles in our dialogue JSON.
      delete turn.context.account;
      let content = crispReplyText(result, config.appWebUrl);
      if ((result.textLocale ?? 'en') !== locale || result.guide)
        content = await localizeSupportReply(content, locale);
      const secondCheck = await safeRemote(job, input, !!control);
      if (typeof secondCheck === 'string') {
        if (secondCheck !== 'superseded') await disable(job.session_id, secondCheck);
        await finish(job, 'suppressed');
        return true;
      }
      // Freeze the reply and mark the send before touching the network. A crash can never re-send it.
      const fingerprint = parseInt(job.event_key.slice(0, 12), 16);
      const prepared = await sql.begin(async (tx) => {
        const workspaceControl = await lockCrispBotControl(tx, settings.websiteId);
        if (
          !workspaceControl.enabled ||
          String(workspaceControl.revision) !== job.workspace_revision
        )
          return false;
        const [current] = await tx`select * from crisp_bot_conversations
          where website_id = ${settings.websiteId} and session_id = ${job.session_id} for update`;
        if (
          !allowed(job.session_id) ||
          (current.disabled &&
            !(
              control &&
              current.reason === (control === 'handoff' ? 'human_requested' : 'visitor_stop')
            )) ||
          String(current.revision) !== String(job.revision)
        )
          return false;
        const [quota] =
          await tx`select count(*)::int as count, min(created_at) as oldest from crisp_bot_events
          where website_id = ${settings.websiteId} and session_id = ${job.session_id}
          and status in ('sent','sending','uncertain') and created_at > now() - interval '1 hour'`;
        if (!control && quota.count >= 20) {
          if ((job.context.cooldownUntil ?? 0) > Date.now()) return false;
          turn.context.cooldownUntil = new Date(quota.oldest).getTime() + 60 * 60_000;
        } else {
          delete turn.context.cooldownUntil;
        }
        await tx`update crisp_bot_events set status = 'sending', response = ${encrypt(content)}, fingerprint = ${fingerprint}
          where event_key = ${job.event_key}`;
        return true;
      });
      if (!prepared) {
        await finish(job, 'suppressed');
        return true;
      }
      job.fingerprint = String(fingerprint);
      const dispatched = await sql.begin(async (tx) => {
        const workspaceControl = await lockCrispBotControl(tx, settings.websiteId);
        if (
          !workspaceControl.enabled ||
          String(workspaceControl.revision) !== job.workspace_revision
        )
          return false;
        const [current] = await tx`select disabled, reason, revision from crisp_bot_conversations
          where website_id=${settings.websiteId} and session_id=${job.session_id} for update`;
        const [event] = await tx`select status from crisp_bot_events
          where event_key=${job.event_key} for update`;
        if (
          !current ||
          !allowed(job.session_id) ||
          String(current.revision) !== String(job.revision) ||
          event?.status !== 'sending' ||
          (current.disabled &&
            !(
              control &&
              current.reason === (control === 'handoff' ? 'human_requested' : 'visitor_stop')
            ))
        )
          return false;
        if (result.kind === 'handoff' || result.kind === 'stopped')
          await tx`update crisp_bot_conversations set disabled = true, reason = ${result.kind === 'handoff' ? 'human_requested' : 'visitor_stop'} where website_id = ${settings.websiteId} and session_id = ${job.session_id}`;
        // Suppressed replies must not advance walkthroughs or answered-message markers.
        turn.context.lastAnsweredFingerprint = Number(input.fingerprint);
        await tx`update crisp_bot_conversations set context = ${tx.json(turn.context)},
          pending_guide = ${turn.context.walkthrough?.guideId ?? result.guide?.id ?? (result.kind === 'clarify' ? (result.topics?.[0]?.id ?? job.pending_guide) : null)},
          choices = ${tx.json((result.topics ?? []).map((topic) => topic.id))}, updated_at = now()
          where website_id = ${settings.websiteId} and session_id = ${job.session_id}`;
        // A pause waits for an already-started send; no stale send can start after its acknowledgment.
        sending = true;
        await client().sendMessage(job.session_id, {
          content,
          fingerprint,
          eventKey: job.event_key,
        });
        if (!(await reconcile(job, tx))) {
          await finish(job, 'uncertain', tx);
          await disable(job.session_id, 'delivery_uncertain', tx);
        }
        return true;
      });
      if (!dispatched) {
        await finish(job, 'suppressed');
      }
    } catch (error) {
      // No remote bodies, prompts, visitor content or credentials in diagnostic errors.
      await finish(job, sending ? 'uncertain' : 'suppressed');
      await disable(
        job.session_id,
        error instanceof CrispRequestError
          ? error.message
          : sending
            ? 'delivery_uncertain'
            : 'processing_failed',
      );
    }
    return true;
  }

  async function maintain() {
    if (!crispBotReady(settings)) return;
    await sql.begin(async (tx) => {
      // Lock conversations before events, as delivery does; skip a send still settling.
      const stale = await tx`select c.session_id from crisp_bot_conversations c
        where c.website_id=${settings.websiteId} and exists (
          select 1 from crisp_bot_events e where e.website_id=c.website_id and e.session_id=c.session_id
          and e.status in ('processing','sending') and e.claimed_at < now()-interval '2 minutes'
        ) for update of c skip locked`;
      for (const item of stale) {
        const interrupted = await tx`update crisp_bot_events set status='uncertain', payload=null
          where website_id=${settings.websiteId} and session_id=${item.session_id}
          and status in ('processing','sending') and claimed_at < now()-interval '2 minutes'
          returning event_key`;
        if (interrupted.length)
          await tx`update crisp_bot_conversations set disabled = true, reason = 'interrupted', revision = revision + 1
          where website_id = ${settings.websiteId} and session_id = ${item.session_id}`;
      }
      await tx`update crisp_bot_events e set status = 'suppressed', payload = null
        from crisp_bot_conversations c where e.website_id = ${settings.websiteId}
        and e.website_id = c.website_id and e.session_id = c.session_id and e.status = 'pending'
        and ((c.disabled and c.reason not in ('human_requested','visitor_stop')) or e.revision <> c.revision or e.created_at < now() - interval '24 hours')`;
      await tx`update crisp_bot_events set response = null, payload = null
        where website_id = ${settings.websiteId} and created_at < now() - interval '7 days'
          and (response is not null or payload is not null)`;
    });
  }
  async function setEnabled(session: string, enabled: boolean) {
    if (enabled && !allowed(session)) return false;
    return sql.begin(async (tx) => {
      const rows =
        await tx`select 1 from crisp_bot_conversations where website_id = ${settings.websiteId} and session_id = ${session} for update`;
      if (!rows.length) return false;
      if (
        enabled &&
        (
          await tx`select 1 from crisp_bot_events where website_id = ${settings.websiteId} and session_id = ${session}
        and status in ('processing','sending')`
        ).length
      )
        return false;
      await tx`update crisp_bot_conversations set disabled = ${!enabled}, reason = ${enabled ? null : 'admin'},
        revision = revision + 1, context = '{"locale":"en"}', pending_guide = null, choices = '[]',
        resumed_at = ${Date.now()}, updated_at = now() where website_id = ${settings.websiteId} and session_id = ${session}`;
      return true;
    });
  }
  return { ingest, processNext, maintain, setEnabled };
}

export const crispBot = createCrispBot();
