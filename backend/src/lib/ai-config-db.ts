import { sql } from '../db';
import { decryptSecret, encryptSecret } from './attendance-secrets';
import {
  LABELS,
  aiProviderCatalog,
  envSnapshot,
  setAiRuntimeSnapshot,
  textProviderCatalog,
  type AiConfigShape,
  type AiReasoningTier,
  type AiRuntimeConfig,
  type TextTranslatorId,
} from './ai-runtime';

/**
 * DB-backed AI/translator credentials. Env remains the source of truth until an
 * admin initializes the managed table (`ai_config.initialized_at`); afterwards
 * the table is authoritative even when empty, so deleting a connection really
 * removes it instead of re-exposing an env key.
 */

export type AiConnectionKind = 'ai' | 'text';

export type AiConnectionRow = {
  id: string;
  kind: AiConnectionKind;
  provider: string;
  slug: string;
  api_key_encrypted: string | null;
  base_url: string | null;
  model: string | null;
  chat_model: string | null;
  account_id: string | null;
  region: string | null;
  reasoning: string | null;
  tiers: unknown;
  enabled: boolean;
  priority: number;
  chat_priority: number | null;
  updated_at: string;
};

export type AiConnectionView = {
  id: string;
  kind: AiConnectionKind;
  provider: string;
  label: string;
  editable: boolean;
  apiKeySet: boolean;
  apiKey: string | null;
  baseUrl: string | null;
  model: string | null;
  chatModel: string | null;
  accountId: string | null;
  region: string | null;
  reasoning: string | null;
  tiers: Record<AiReasoningTier, string[]> | null;
  enabled: boolean;
  priority: number;
  chatPriority: number | null;
  updatedAt: string | null;
};

export type AiAdminConfigView = {
  initialized: boolean;
  source: 'env' | 'db';
  connections: AiConnectionView[];
  catalog: {
    ai: ReturnType<typeof aiProviderCatalog>;
    text: ReturnType<typeof textProviderCatalog>;
  };
};

export class AiConfigInitializedError extends Error {
  constructor() {
    super('ai_config_already_initialized');
  }
}

function tiersFrom(value: unknown): Record<AiReasoningTier, string[]> | null {
  if (!value || typeof value !== 'object') return null;
  const source = value as Record<string, unknown>;
  const list = (key: AiReasoningTier) =>
    Array.isArray(source[key]) ? (source[key] as unknown[]).map(String).filter(Boolean) : [];
  const tiers = {
    nonReasoning: list('nonReasoning'),
    light: list('light'),
    heavy: list('heavy'),
  };
  return tiers.nonReasoning.length || tiers.light.length || tiers.heavy.length ? tiers : null;
}

function labelFor(kind: AiConnectionKind, provider: string): string {
  if (kind === 'ai') return LABELS[provider] ?? provider;
  return provider === 'google' ? 'Google Cloud Translation v2' : 'Azure Translator';
}

function view(row: AiConnectionRow): AiConnectionView {
  return {
    id: row.id,
    kind: row.kind,
    provider: row.provider,
    label: labelFor(row.kind, row.provider),
    editable: true,
    apiKeySet: Boolean(row.api_key_encrypted),
    apiKey: decryptSecret(row.api_key_encrypted),
    baseUrl: row.base_url,
    model: row.model,
    chatModel: row.chat_model,
    accountId: row.account_id,
    region: row.region,
    reasoning: row.reasoning,
    tiers: tiersFrom(row.tiers),
    enabled: row.enabled,
    priority: row.priority,
    chatPriority: row.chat_priority,
    updatedAt: row.updated_at,
  };
}

function sortRows(rows: AiConnectionRow[]): AiConnectionRow[] {
  return [...rows].sort(
    (a, b) =>
      a.priority - b.priority ||
      a.provider.localeCompare(b.provider) ||
      a.slug.localeCompare(b.slug) ||
      a.id.localeCompare(b.id),
  );
}

/** Turn enabled rows into the exact shape the provider chain consumes. */
export function snapshotFromRows(rows: AiConnectionRow[]): AiRuntimeConfig {
  const enabled = rows.filter((row) => row.enabled);
  const aiRows = sortRows(enabled.filter((row) => row.kind === 'ai'));
  const chatRows = [...aiRows].sort(
    (a, b) =>
      (a.chat_priority ?? a.priority) - (b.chat_priority ?? b.priority) ||
      a.priority - b.priority ||
      a.provider.localeCompare(b.provider) ||
      a.slug.localeCompare(b.slug),
  );
  const providers: AiConfigShape['providers'] = {};
  let custom: AiConfigShape['custom'] = { apiKey: '', baseUrl: '', model: '' };
  const connections: NonNullable<AiConfigShape['connections']> = [];
  for (const row of aiRows) {
    const apiKey = decryptSecret(row.api_key_encrypted) ?? '';
    const tiers = tiersFrom(row.tiers);
    if (row.provider === 'custom') {
      custom = { apiKey, baseUrl: row.base_url ?? '', model: row.model ?? '' };
    } else {
      providers[row.provider] = {
        apiKey,
        model: row.model ?? '',
        chatModel: row.chat_model ?? '',
        baseUrl: row.base_url ?? '',
        ...(row.account_id ? { accountId: row.account_id } : {}),
        ...(row.reasoning ? { reasoning: row.reasoning } : {}),
        ...(tiers ? { tiers } : {}),
      };
    }
    connections.push({
      id: row.slug,
      provider: row.provider,
      apiKey,
      model: row.model ?? '',
      chatModel: row.chat_model ?? '',
      baseUrl: row.base_url ?? '',
      ...(row.account_id ? { accountId: row.account_id } : {}),
      ...(row.reasoning ? { reasoning: row.reasoning } : {}),
      ...(tiers ? { tiers } : {}),
      priority: row.priority,
      chatPriority: row.chat_priority,
    });
  }

  const textRows = sortRows(enabled.filter((row) => row.kind === 'text'));
  const order = textRows
    .map((row) => row.provider)
    .filter((id): id is TextTranslatorId => id === 'google' || id === 'azure');
  const google = textRows.find((row) => row.provider === 'google');
  const azure = textRows.find((row) => row.provider === 'azure');

  return {
    initialized: true,
    source: 'db',
    ai: {
      providerOrder: aiRows.map((row) => row.slug),
      chatProviderOrder: chatRows.map((row) => row.slug),
      providers,
      custom,
      connections,
    },
    text: {
      order,
      googleApiKey: decryptSecret(google?.api_key_encrypted ?? null) ?? '',
      azureKey: decryptSecret(azure?.api_key_encrypted ?? null) ?? '',
      azureRegion: azure?.region ?? '',
    },
  };
}

async function readMeta(): Promise<{ initialized_at: string | null } | undefined> {
  const [meta] = await sql<{ initialized_at: string | null }[]>`
    select initialized_at from ai_config where id = true`;
  return meta;
}

/** Reload the runtime snapshot. Called at startup, after edits and periodically. */
export async function refreshAiConfig(): Promise<AiRuntimeConfig> {
  const meta = await readMeta();
  if (!meta) throw new Error('ai_config_missing');
  if (!meta.initialized_at) {
    const env = envSnapshot();
    setAiRuntimeSnapshot(env);
    return env;
  }
  const rows = await sql<AiConnectionRow[]>`
    select id, kind, provider, api_key_encrypted, base_url, model, chat_model,
      account_id, region, reasoning, tiers, enabled, priority, chat_priority, slug, updated_at
    from ai_connections order by priority, provider`;
  const next = snapshotFromRows(rows);
  setAiRuntimeSnapshot(next);
  return next;
}

/**
 * The admin panel is the hand-off point: the first visit copies the env values
 * into the managed table (or marks an empty start when env has no keys), so the
 * list is always editable and there is no separate import step.
 */
export async function ensureAiInitialized(): Promise<void> {
  const meta = await readMeta();
  if (!meta) throw new Error('ai_config_missing');
  if (meta.initialized_at) return;
  try {
    await initializeAiConnections('env');
  } catch (error) {
    // Another replica won the one-time seed; its rows are equally valid.
    if (!(error instanceof AiConfigInitializedError)) throw error;
  }
}

/** One payload for the admin panel: every managed connection, editable. */
export async function aiAdminConfigView(): Promise<AiAdminConfigView> {
  await ensureAiInitialized();
  const catalog = { ai: aiProviderCatalog(), text: textProviderCatalog() };
  const rows = await sql<AiConnectionRow[]>`
    select id, kind, provider, api_key_encrypted, base_url, model, chat_model,
      account_id, region, reasoning, tiers, enabled, priority, chat_priority, slug, updated_at
    from ai_connections order by kind, priority, provider`;
  return {
    initialized: true,
    source: 'db',
    connections: rows.map(view),
    catalog,
  };
}

type EnvConnectionRow = {
  kind: AiConnectionKind;
  provider: string;
  api_key_encrypted: string;
  base_url: string | null;
  model: string | null;
  chat_model: string | null;
  account_id: string | null;
  region: string | null;
  reasoning: string | null;
  tiers: unknown;
  priority: number;
  chat_priority: number | null;
};

function envAiRows(env: AiRuntimeConfig): EnvConnectionRow[] {
  const rows: EnvConnectionRow[] = [];
  let priority = 0;
  for (const provider of env.ai.providerOrder) {
    if (provider === 'custom') {
      const { apiKey, baseUrl, model } = env.ai.custom;
      if (!apiKey || !baseUrl || !model) continue;
      rows.push({
        kind: 'ai',
        provider,
        api_key_encrypted: encryptSecret(apiKey),
        base_url: baseUrl,
        model,
        chat_model: null,
        account_id: null,
        region: null,
        reasoning: null,
        tiers: null,
        priority: priority++,
        chat_priority: env.ai.chatProviderOrder.includes(provider)
          ? env.ai.chatProviderOrder.indexOf(provider)
          : null,
      });
      continue;
    }
    const entry = env.ai.providers[provider];
    if (!entry?.apiKey) continue;
    rows.push({
      kind: 'ai',
      provider,
      api_key_encrypted: encryptSecret(entry.apiKey),
      base_url: entry.baseUrl || null,
      model: entry.model || null,
      chat_model: entry.chatModel || null,
      account_id: entry.accountId ?? null,
      region: null,
      reasoning: entry.reasoning ?? null,
      tiers: entry.tiers ?? null,
      priority: priority++,
      chat_priority: env.ai.chatProviderOrder.includes(provider)
        ? env.ai.chatProviderOrder.indexOf(provider)
        : null,
    });
  }
  env.text.order.forEach((provider, index) => {
    rows.push({
      kind: 'text',
      provider,
      api_key_encrypted: encryptSecret(
        provider === 'google' ? env.text.googleApiKey : env.text.azureKey,
      ),
      base_url: null,
      model: null,
      chat_model: null,
      account_id: null,
      region: provider === 'azure' ? env.text.azureRegion || null : null,
      reasoning: null,
      tiers: null,
      priority: index,
      chat_priority: null,
    });
  });
  return rows;
}

/**
 * One-time hand-off: copy the current env credentials into the managed table
 * (or start empty) and mark the table authoritative. Existing admin edits are
 * never overwritten.
 */
export async function initializeAiConnections(
  source: 'env' | 'empty',
  env: AiRuntimeConfig = envSnapshot(),
): Promise<AiRuntimeConfig> {
  await sql.begin(async (tx) => {
    const [meta] = await tx<{ initialized_at: string | null }[]>`
      select initialized_at from ai_config where id = true for update`;
    if (!meta) throw new Error('ai_config_missing');
    if (meta.initialized_at) throw new AiConfigInitializedError();
    if (source === 'env') {
      for (const row of envAiRows(env)) {
        await tx`
          insert into ai_connections(
            kind, provider, slug, api_key_encrypted, base_url, model, chat_model,
            account_id, region, tiers, priority, chat_priority
          ) values (
            ${row.kind}, ${row.provider}, ${row.provider}, ${row.api_key_encrypted},
            ${row.base_url}, ${row.model}, ${row.chat_model}, ${row.account_id},
            ${row.region}, ${row.tiers ? sql.json(row.tiers as never) : null},
            ${row.priority}, ${row.chat_priority}
          ) on conflict (kind, slug) do nothing`;
      }
    }
    await tx`update ai_config set initialized_at = now(), updated_at = now() where id = true`;
  });
  return refreshAiConfig();
}
