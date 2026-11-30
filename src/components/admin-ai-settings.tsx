import { useCallback, useState } from 'react';
import { Switch, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { Plus } from '@/components/icons';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  createAdminAiConnection,
  deleteAdminAiConnection,
  getAdminAiConfig,
  probeAdminAiConnection,
  updateAdminAiConnection,
  type AdminAiConfig,
  type AdminAiConnection,
  type AdminAiConnectionInput,
  type AdminAiKind,
  type AdminAiProviderInfo,
  type AdminAiTiers,
  type AdminAiUsageProbe,
} from '@/lib/api/admin-ai';

type TierDraft = { nonReasoning: string; light: string; heavy: string };

type Draft = {
  provider: string;
  apiKey: string;
  baseUrl: string;
  model: string;
  chatModel: string;
  accountId: string;
  region: string;
  reasoning: string;
  tiers: TierDraft;
  enabled: boolean;
  priority: string;
  chatPriority: string;
};

const EMPTY_TIERS: TierDraft = { nonReasoning: '', light: '', heavy: '' };

const list = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

function draftFrom(connection: AdminAiConnection): Draft {
  return {
    provider: connection.provider,
    apiKey: connection.apiKey ?? '',
    baseUrl: connection.baseUrl ?? '',
    model: connection.model ?? '',
    chatModel: connection.chatModel ?? '',
    accountId: connection.accountId ?? '',
    region: connection.region ?? '',
    reasoning: connection.reasoning ?? '',
    tiers: connection.tiers
      ? {
          nonReasoning: connection.tiers.nonReasoning.join(', '),
          light: connection.tiers.light.join(', '),
          heavy: connection.tiers.heavy.join(', '),
        }
      : EMPTY_TIERS,
    enabled: connection.enabled,
    priority: String(connection.priority),
    chatPriority: connection.chatPriority == null ? '' : String(connection.chatPriority),
  };
}

function emptyDraft(
  kind: AdminAiKind,
  provider: { id: string; defaultModel?: string; baseUrl?: string },
  index: number,
): Draft {
  return {
    provider: provider.id,
    apiKey: '',
    baseUrl: provider.baseUrl ?? '',
    model: kind === 'ai' ? (provider.defaultModel ?? '') : '',
    chatModel: '',
    accountId: '',
    region: '',
    reasoning: '',
    tiers: EMPTY_TIERS,
    enabled: true,
    priority: String(index),
    chatPriority: '',
  };
}

function inputFrom(kind: AdminAiKind, draft: Draft): AdminAiConnectionInput {
  const tiers: AdminAiTiers | null =
    draft.tiers.nonReasoning || draft.tiers.light || draft.tiers.heavy
      ? {
          nonReasoning: list(draft.tiers.nonReasoning),
          light: list(draft.tiers.light),
          heavy: list(draft.tiers.heavy),
        }
      : null;
  const chatPriority = draft.chatPriority.trim();
  return {
    kind,
    provider: draft.provider,
    ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : { clearKey: true }),
    baseUrl: draft.baseUrl.trim() || null,
    model: kind === 'ai' ? draft.model.trim() || null : null,
    chatModel: kind === 'ai' ? draft.chatModel.trim() || null : null,
    accountId: draft.accountId.trim() || null,
    region: draft.region.trim() || null,
    reasoning: kind === 'ai' ? draft.reasoning.trim() || null : null,
    tiers: kind === 'ai' ? tiers : null,
    enabled: draft.enabled,
    priority: Number(draft.priority) || 0,
    chatPriority: kind === 'ai' && chatPriority ? Number(chatPriority) || 0 : null,
  };
}

function validDraft(
  kind: AdminAiKind,
  draft: Draft,
  catalog: AdminAiProviderInfo[],
  textCatalog: { id: string; label: string }[],
) {
  const info =
    kind === 'ai'
      ? catalog.find((item) => item.id === draft.provider)
      : textCatalog.find((item) => item.id === draft.provider);
  if (!info) return false;
  const tiers =
    draft.tiers.nonReasoning.trim() || draft.tiers.light.trim() || draft.tiers.heavy.trim();
  // OpenRouter is tier-driven; a single model pin is optional there.
  if (!draft.model.trim() && kind === 'ai' && !(draft.provider === 'openrouter' && tiers))
    return false;
  if (draft.provider === 'custom' && !draft.baseUrl.trim()) return false;
  return true;
}

function Panel({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: theme.border,
        backgroundColor: theme.background,
        borderRadius: 12,
        padding: Spacing.three,
        gap: Spacing.two,
      }}
    >
      {children}
    </View>
  );
}

function TiersFields({
  draft,
  onChange,
}: {
  draft: Draft;
  onChange: (tiers: TierDraft) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <ThemedInput
        label={t('adminAi.tierNonReasoning')}
        value={draft.tiers.nonReasoning}
        onChangeText={(value) => onChange({ ...draft.tiers, nonReasoning: value })}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <ThemedInput
        label={t('adminAi.tierLight')}
        value={draft.tiers.light}
        onChangeText={(value) => onChange({ ...draft.tiers, light: value })}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <ThemedInput
        label={t('adminAi.tierHeavy')}
        value={draft.tiers.heavy}
        onChangeText={(value) => onChange({ ...draft.tiers, heavy: value })}
        autoCapitalize="none"
        autoCorrect={false}
      />
    </>
  );
}

function ConnectionFields({
  kind,
  draft,
  info,
  setDraft,
}: {
  kind: AdminAiKind;
  draft: Draft;
  info?: AdminAiProviderInfo;
  setDraft: (draft: Draft) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {kind === 'ai' ? (
        <>
          <ThemedInput
            label={t('adminAi.model')}
            value={draft.model}
            onChangeText={(model) => setDraft({ ...draft, model })}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <ThemedInput
            label={t('adminAi.chatModel')}
            value={draft.chatModel}
            onChangeText={(chatModel) => setDraft({ ...draft, chatModel })}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <ThemedInput
            label={t('adminAi.baseUrl')}
            value={draft.baseUrl}
            onChangeText={(baseUrl) => setDraft({ ...draft, baseUrl })}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {info?.needsAccountId ? (
            <ThemedInput
              label={t('adminAi.accountId')}
              value={draft.accountId}
              onChangeText={(accountId) => setDraft({ ...draft, accountId })}
              autoCapitalize="none"
              autoCorrect={false}
            />
          ) : null}
          {info?.supportsTiers ? (
            <TiersFields
              draft={draft}
              onChange={(tiers) => setDraft({ ...draft, tiers })}
            />
          ) : null}
          {draft.provider === 'opencode' ? (
            <>
              <ThemedInput
                label={t('adminAi.reasoning')}
                value={draft.reasoning}
                onChangeText={(reasoning) => setDraft({ ...draft, reasoning })}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="none / low / high / max"
              />
              <ThemedText type="small" themeColor="textSecondary">
                {t('adminAi.reasoningHint')}
              </ThemedText>
            </>
          ) : null}
        </>
      ) : draft.provider === 'azure' ? (
        <ThemedInput
          label={t('adminAi.region')}
          value={draft.region}
          onChangeText={(region) => setDraft({ ...draft, region })}
          autoCapitalize="none"
          autoCorrect={false}
        />
      ) : null}
      <View style={{ flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 140 }}>
          <ThemedInput
            label={t('adminAi.priority')}
            value={draft.priority}
            onChangeText={(priority) => setDraft({ ...draft, priority })}
            keyboardType="numbers-and-punctuation"
          />
        </View>
        {kind === 'ai' ? (
          <View style={{ flex: 1, minWidth: 140 }}>
            <ThemedInput
              label={t('adminAi.chatPriority')}
              value={draft.chatPriority}
              onChangeText={(chatPriority) => setDraft({ ...draft, chatPriority })}
              keyboardType="numbers-and-punctuation"
            />
          </View>
        ) : null}
      </View>
      {kind === 'ai' ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminAi.chatPriorityHint')}
        </ThemedText>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <Switch
          value={draft.enabled}
          accessibilityLabel={t('adminAi.enabled')}
          onValueChange={(enabled) => setDraft({ ...draft, enabled })}
        />
        <ThemedText type="small">{t('adminAi.enabled')}</ThemedText>
      </View>
    </>
  );
}

function usageLines(usage: Record<string, unknown>): [string, string][] {
  const lines: [string, string][] = [];
  for (const [key, value] of Object.entries(usage)) {
    if (value == null) continue;
    if (typeof value !== 'object') {
      lines.push([key, String(value)]);
      continue;
    }
    for (const [nestedKey, nested] of Object.entries(value as Record<string, unknown>)) {
      if (nested == null) continue;
      if (nestedKey === 'budgets' || nestedKey === 'effective_budget') continue;
      lines.push([
        `${key}.${nestedKey}`,
        typeof nested === 'object' ? JSON.stringify(nested).slice(0, 240) : String(nested),
      ]);
    }
  }
  return lines.slice(0, 40);
}

function ProbeDetails({ probe }: { probe: AdminAiUsageProbe }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [showModels, setShowModels] = useState(false);
  const limits = Object.entries(probe.rateLimits);
  const usage = probe.usage ? usageLines(probe.usage) : [];
  const lower = Object.fromEntries(limits.map(([key, value]) => [key.toLowerCase(), value]));
  const summary: string[] = [];
  const addPair = (remaining: string, limit: string, reset: string, key: string) => {
    if (lower[remaining] == null) return;
    summary.push(
      t(key, {
        remaining: lower[remaining],
        limit: lower[limit] ?? '—',
        reset: lower[reset] ?? '—',
      }),
    );
  };
  addPair(
    'x-ratelimit-remaining-requests',
    'x-ratelimit-limit-requests',
    'x-ratelimit-reset-requests',
    'adminAi.probeRemainingRequests',
  );
  addPair(
    'x-ratelimit-remaining-tokens',
    'x-ratelimit-limit-tokens',
    'x-ratelimit-reset-tokens',
    'adminAi.probeRemainingTokens',
  );
  const keyInfo = (probe.usage?.key ?? null) as Record<string, unknown> | null;
  if (keyInfo && keyInfo.limit_remaining != null) {
    summary.push(
      t('adminAi.probeCreditRemaining', {
        remaining: String(keyInfo.limit_remaining),
        limit: keyInfo.limit == null ? '—' : String(keyInfo.limit),
      }),
    );
  }
  const free = keyInfo?.free_model_daily_requests as Record<string, unknown> | undefined;
  if (free && free.remaining != null) {
    summary.push(
      t('adminAi.probeFreeRequests', {
        remaining: String(free.remaining),
        limit: String(free.limit ?? '—'),
      }),
    );
  }

  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: theme.border,
        borderRadius: 8,
        padding: Spacing.two,
        gap: Spacing.one,
        backgroundColor: theme.backgroundElement,
      }}
    >
      <ThemedText type="smallBold" themeColor={probe.ok ? 'success' : 'danger'}>
        {probe.ok ? t('adminAi.probeOk') : t('adminAi.probeFailed')} ·{' '}
        {probe.status == null ? '—' : `HTTP ${probe.status}`} · {probe.latencyMs} ms
      </ThemedText>
      {probe.error ? (
        <ThemedText type="small" themeColor="danger">
          {probe.error}
        </ThemedText>
      ) : null}
      {summary.map((line) => (
        <ThemedText key={line} type="smallBold" themeColor="success">
          {line}
        </ThemedText>
      ))}
      {probe.model ? (
        <ThemedText type="small">
          <ThemedText type="smallBold">{t('adminAi.probeModel')}: </ThemedText>
          {probe.model.id}
          {probe.model.context ? ` · ${probe.model.context} ctx` : ''}
          {probe.model.inputLimit ? ` · in ${probe.model.inputLimit}` : ''}
          {probe.model.outputLimit ? ` · out ${probe.model.outputLimit}` : ''}
        </ThemedText>
      ) : null}
      {limits.length > 0 ? (
        <View style={{ gap: 2 }}>
          <ThemedText type="smallBold">{t('adminAi.probeRateLimits')}</ThemedText>
          {limits.map(([key, value]) => (
            <ThemedText key={key} type="small" themeColor="textSecondary">
              {key}: {value}
            </ThemedText>
          ))}
        </View>
      ) : null}
      {usage.length > 0 ? (
        <View style={{ gap: 2 }}>
          <ThemedText type="smallBold">{t('adminAi.probeUsage')}</ThemedText>
          {usage.map(([key, value]) => (
            <ThemedText key={key} type="small" themeColor="textSecondary">
              {key}: {value}
            </ThemedText>
          ))}
        </View>
      ) : null}
      {probe.models.length > 0 ? (
        <View style={{ gap: 2 }}>
          <ThemedText type="smallBold">
            {t('adminAi.probeModels', { count: probe.models.length })}
          </ThemedText>
          {showModels
            ? probe.models.map((model) => (
                <ThemedText key={model.id} type="small" themeColor="textSecondary">
                  {model.id}
                  {model.context ? ` · ctx ${model.context}` : ''}
                  {model.inputLimit ? ` · in ${model.inputLimit}` : ''}
                  {model.outputLimit ? ` · out ${model.outputLimit}` : ''}
                </ThemedText>
              ))
            : null}
          <Button
            variant="ghost"
            title={showModels ? t('adminAi.hideModels') : t('adminAi.showModels')}
            onPress={() => setShowModels((value) => !value)}
          />
        </View>
      ) : null}
      {probe.notes.length > 0 ? (
        <View style={{ gap: 2 }}>
          <ThemedText type="smallBold">{t('adminAi.probeNotes')}</ThemedText>
          {probe.notes.map((note) => (
            <ThemedText key={note} type="small" themeColor="textSecondary">
              • {note}
            </ThemedText>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function ConnectionCard({
  connection,
  catalog,
  textCatalog,
  busy,
  run,
}: {
  connection: AdminAiConnection;
  catalog: AdminAiProviderInfo[];
  textCatalog: { id: string; label: string }[];
  busy: boolean;
  run: (action: () => Promise<AdminAiConfig>) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [draft, setDraft] = useState(() => draftFrom(connection));
  const [probe, setProbe] = useState<AdminAiUsageProbe | null>(null);
  const [probing, setProbing] = useState(false);
  const [probeError, setProbeError] = useState(false);
  const info = catalog.find((item) => item.id === connection.provider);

  const check = async () => {
    setProbing(true);
    setProbeError(false);
    try {
      setProbe(await probeAdminAiConnection(connection.id));
    } catch {
      setProbe(null);
      setProbeError(true);
    } finally {
      setProbing(false);
    }
  };

  const save = () =>
    void run(() => updateAdminAiConnection(connection.id, inputFrom(connection.kind, draft)));

  const remove = () =>
    void run(async () => {
      await deleteAdminAiConnection(connection.id);
      return getAdminAiConfig();
    });

  return (
    <View
      style={{
        borderTopWidth: 1,
        borderColor: theme.border,
        paddingTop: Spacing.three,
        gap: Spacing.two,
      }}
    >
      <View
        style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two, flexWrap: 'wrap' }}
      >
        <ThemedText type="smallBold" style={{ flex: 1 }}>
          {connection.label}
        </ThemedText>
        <Button
          variant="secondary"
          title={t('adminAi.checkLimits')}
          disabled={busy || probing}
          loading={probing}
          onPress={() => void check()}
        />
        <Button
          title={t('adminAi.update')}
          disabled={busy || !validDraft(connection.kind, draft, catalog, textCatalog)}
          loading={busy}
          onPress={save}
        />
        <Button
          variant="danger"
          title={t('adminAi.delete')}
          disabled={busy}
          onPress={() => void remove()}
        />
      </View>
      <ThemedInput
        label={t('adminAi.key')}
        value={draft.apiKey}
        onChangeText={(apiKey) => setDraft({ ...draft, apiKey })}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
      />
      <ThemedText type="small" themeColor="textSecondary">
        {t('adminAi.keyDeleteHint')}
      </ThemedText>
      <ConnectionFields kind={connection.kind} draft={draft} info={info} setDraft={setDraft} />
      {probe ? <ProbeDetails probe={probe} /> : null}
      {probeError ? (
        <ThemedText type="small" themeColor="danger">
          {t('adminAi.probeRequestFailed')}
        </ThemedText>
      ) : null}
    </View>
  );
}

function AddCard({
  kind,
  catalog,
  textCatalog,
  index,
  busy,
  run,
}: {
  kind: AdminAiKind;
  catalog: AdminAiProviderInfo[];
  textCatalog: { id: string; label: string }[];
  index: number;
  busy: boolean;
  run: (action: () => Promise<AdminAiConfig>) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(() =>
    emptyDraft(kind, kind === 'ai' ? catalog[0] : textCatalog[0], index),
  );
  const info = catalog.find((item) => item.id === draft.provider);
  const providers: { id: string; label: string; defaultModel?: string; baseUrl?: string }[] =
    kind === 'ai' ? catalog : textCatalog;

  if (!open) {
    return (
      <Button
        icon={Plus}
        title={kind === 'ai' ? t('adminAi.addAi') : t('adminAi.addText')}
        disabled={busy}
        onPress={() => setOpen(true)}
      />
    );
  }

  const add = async () => {
    const ok = await run(() =>
      createAdminAiConnection(inputFrom(kind, draft)),
    );
    if (ok) {
      setDraft(emptyDraft(kind, kind === 'ai' ? catalog[0] : textCatalog[0], index));
      setOpen(false);
    }
  };

  return (
    <View
      style={{
        borderTopWidth: 1,
        borderColor: theme.border,
        paddingTop: Spacing.three,
        gap: Spacing.two,
      }}
    >
      <ThemedText type="smallBold">
        {kind === 'ai' ? t('adminAi.addAi') : t('adminAi.addText')}
      </ThemedText>
      <View style={{ flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' }}>
        {providers.map((item) => (
          <Button
            key={item.id}
            variant={draft.provider === item.id ? 'primary' : 'secondary'}
            title={item.label}
            onPress={() => setDraft(emptyDraft(kind, item, index))}
          />
        ))}
      </View>
      <ThemedInput
        label={t('adminAi.key')}
        value={draft.apiKey}
        onChangeText={(apiKey) => setDraft({ ...draft, apiKey })}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
      />
      <ConnectionFields kind={kind} draft={draft} info={info} setDraft={setDraft} />
      <View style={{ flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' }}>
        <Button
          title={t('adminAi.add')}
          disabled={
            busy || !draft.apiKey.trim() || !validDraft(kind, draft, catalog, textCatalog)
          }
          loading={busy}
          onPress={() => void add()}
        />
        <Button variant="ghost" title={t('adminAi.cancel')} onPress={() => setOpen(false)} />
      </View>
    </View>
  );
}

export function AdminAiSettings() {
  const { t } = useTranslation();
  const [config, setConfig] = useState<AdminAiConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      setConfig(await getAdminAiConfig());
    } catch {
      setError(true);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const run = useCallback(async (action: () => Promise<AdminAiConfig>) => {
    setBusy(true);
    setError(false);
    try {
      setConfig(await action());
      return true;
    } catch {
      setError(true);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  if (!config) {
    return (
      <View style={{ padding: Spacing.three, gap: Spacing.two }}>
        <ThemedText type="small" themeColor="textSecondary">
          {error ? t('adminAi.loadError') : t('adminAi.loading')}
        </ThemedText>
        {error ? (
          <Button title={t('common.retry')} variant="secondary" onPress={() => void load()} />
        ) : null}
      </View>
    );
  }

  const ai = config.connections.filter((item) => item.kind === 'ai');
  const text = config.connections.filter((item) => item.kind === 'text');

  return (
    <View style={{ gap: Spacing.three }}>
      <Panel>
        <ThemedText type="smallBold">{t('adminAi.title')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminAi.intro')}
        </ThemedText>
        {error ? (
          <ThemedText type="small" accessibilityRole="alert" themeColor="danger">
            {t('adminAi.saveError')}
          </ThemedText>
        ) : null}
      </Panel>

      <Panel>
        <ThemedText type="smallBold">{t('adminAi.aiTitle')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminAi.aiHint')}
        </ThemedText>
        <AddCard
          kind="ai"
          catalog={config.catalog.ai}
          textCatalog={config.catalog.text}
          index={ai.length}
          busy={busy}
          run={run}
        />
        {ai.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            {t('adminAi.noConnections')}
          </ThemedText>
        ) : (
          ai.map((item) => (
            <ConnectionCard
              key={`${item.id}:${item.updatedAt ?? ''}`}
              connection={item}
              catalog={config.catalog.ai}
              textCatalog={config.catalog.text}
              busy={busy}
              run={run}
            />
          ))
        )}
      </Panel>

      <Panel>
        <ThemedText type="smallBold">{t('adminAi.textTitle')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminAi.textHint')}
        </ThemedText>
        <AddCard
          kind="text"
          catalog={config.catalog.ai}
          textCatalog={config.catalog.text}
          index={text.length}
          busy={busy}
          run={run}
        />
        {text.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            {t('adminAi.noConnections')}
          </ThemedText>
        ) : (
          text.map((item) => (
            <ConnectionCard
              key={`${item.id}:${item.updatedAt ?? ''}`}
              connection={item}
              catalog={config.catalog.ai}
              textCatalog={config.catalog.text}
              busy={busy}
              run={run}
            />
          ))
        )}
      </Panel>
    </View>
  );
}
