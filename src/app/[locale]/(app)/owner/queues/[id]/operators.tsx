import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { lhref } from '@/lib/i18n/href';

import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { RefreshableScrollView } from '@/components/refreshable';
import { Spacing, MaxContentWidth } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useTheme } from '@/hooks/use-theme';
import { useRefresh } from '@/hooks/use-refresh';
import { supabase } from '@/lib/supabase';
import {
  getQueueOperators,
  inviteOperator,
  setOperatorAssignments,
  setOperatorStatus,
  removeOperator,
  getPendingInvitations,
  setInvitationAssignments,
  removePendingInvitation,
} from '@/lib/api/operators';
import { getAllAssignments } from '@/lib/api/queue-assignments';
import { getQueueModeConfig } from '@/lib/queue-modes';

type OperatorRow = Awaited<ReturnType<typeof getQueueOperators>>[number];
type PendingInvitation = Awaited<ReturnType<typeof getPendingInvitations>>[number];
type Person = { type: 'op'; data: OperatorRow } | { type: 'inv'; data: PendingInvitation };

export default function QueueOperatorsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);

  const [orgId, setOrgId] = useState<string | null>(null);
  const [mode, setMode] = useState<string>('booking');
  const modeCfg = getQueueModeConfig(mode);
  const [operators, setOperators] = useState<OperatorRow[]>([]);
  const [globalAssignments, setGlobalAssignments] = useState<Awaited<ReturnType<typeof getAllAssignments>>['global']>([]);
  const [queueAssignments, setQueueAssignments] = useState<Awaited<ReturnType<typeof getAllAssignments>>['local']>([]);
  const [pendingInvites, setPendingInvites] = useState<PendingInvitation[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteResult, setInviteResult] = useState<string | null>(null);
  const [editOpId, setEditOpId] = useState<string | null>(null);
  const [editAssignments, setEditAssignments] = useState<string[]>([]);
  const [inviteEditId, setInviteEditId] = useState<string | null>(null);
  const [inviteEditAssignments, setInviteEditAssignments] = useState<string[]>([]);
  const [shareOpen, setShareOpen] = useState<string | null>(null);
  const [workspaceLinkCopied, setWorkspaceLinkCopied] = useState(false);

  const operatorWorkspaceUrl = useMemo(
      () => (id ? Linking.createURL(lhref('/queues/' + id + '/operator/sign-in')) : ''),
    [id],
  );
  const allAssignments = [...globalAssignments, ...queueAssignments];

  const inviteUrl = useCallback((inviteEmail: string, token?: string) => {
    const base = typeof window !== 'undefined' && window.location
      ? `${window.location.protocol}//${window.location.host}`
      : '';
    const params = new URLSearchParams({ email: inviteEmail });
    if (token) params.set('token', token);
    return `${base}${lhref('/queues/' + id + '/operator')}?${params}`;
  }, [id]);

  function openShareLink(url: string) {
    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      Linking.openURL(url);
    }
    setShareOpen(null);
  }

  const people: Person[] = [
    ...operators.map((op) => ({ type: 'op' as const, data: op })),
    ...pendingInvites.map((inv) => ({ type: 'inv' as const, data: inv })),
  ];

  const load = useCallback(async () => {
    if (!id || !user) return;
    const { data: queue } = await supabase
      .from('queues')
      .select('organization_id, mode')
      .eq('id', id)
      .single();
    const oid = queue?.organization_id ?? null;
    setOrgId(oid);
    setMode(queue?.mode ?? 'booking');
    const [ops, allAsgns, invites] = await Promise.all([
      getQueueOperators(id, oid ?? undefined),
      getAllAssignments(id, oid ?? ''),
      getPendingInvitations(id),
    ]);
    setOperators(ops);
    setGlobalAssignments(allAsgns.global);
    setQueueAssignments(allAsgns.local);
    setPendingInvites(invites);
  }, [id, user]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load().finally(() => setLoading(false));
    }, [load]),
  );

  const { refreshing, onRefresh } = useRefresh(load);

  // --- Tree helpers ---

  function leafIds(asgnId: string): string[] {
    const children = allAssignments.filter((a) => a.parent_id === asgnId);
    if (children.length === 0) return [asgnId];
    return children.flatMap((c) => leafIds(c.id));
  }

  function expandToLeaves(nodeIds: string[]): string[] {
    const result: string[] = [];
    for (const id of nodeIds) {
      result.push(...leafIds(id));
    }
    return [...new Set(result)];
  }

  function toggleBranch(val: string, list: string[], setter: (v: string[]) => void) {
    const leaves = leafIds(val);
    if (leaves.some((id) => list.includes(id))) {
      setter(list.filter((x) => !leaves.includes(x)));
    } else {
      setter([...list, ...leaves.filter((x) => !list.includes(x))]);
    }
  }

  // --- Invite ---

  async function handleInvite() {
    if (!id || !inviteEmail.trim()) return;
    try {
      await inviteOperator(id, inviteEmail.trim(), []);
      setInviteEmail('');
      setInviteResult(null);
      const invites = await getPendingInvitations(id);
      setPendingInvites(invites);
    } catch {
      setInviteResult(t('queue.manage.inviteAlreadyOp'));
    }
  }

  // --- Operator edit/remove ---

  async function handleEditAssignments(opId: string) {
    await setOperatorAssignments(opId, editAssignments, id!, orgId ?? undefined);
    setEditOpId(null);
    const ops = await getQueueOperators(id!, orgId ?? undefined);
    setOperators(ops);
  }

  async function handleToggleStatus(opId: string, current: string) {
    const next = current === 'active' ? 'inactive' : 'active';
    await setOperatorStatus(opId, next);
    setOperators((prev) => prev.map((o) => (o.id === opId ? { ...o, status: next } : o)));
  }

  async function handleRemoveOperator(opId: string) {
    await removeOperator(opId);
    setOperators((prev) => prev.filter((o) => o.id !== opId));
  }

  // --- Invite edit/remove ---

  async function handleEditInvite(invId: string) {
    if (!id) return;
    await setInvitationAssignments(invId, inviteEditAssignments);
    setInviteEditId(null);
    const invites = await getPendingInvitations(id);
    setPendingInvites(invites);
  }

  async function handleRemoveInvite(invId: string) {
    await removePendingInvitation(invId);
    setPendingInvites((prev) => prev.filter((i) => i.id !== invId));
  }

  if (loading) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: theme.backgroundElement }]} edges={['left', 'right', 'bottom']}>
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.backgroundElement }]} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('queue.manage.sectionOperators'), headerBackTitle: t('common.back') }} />

      <RefreshableScrollView
        contentContainerStyle={[styles.scroll, { maxWidth: MaxContentWidth }]}
        refreshing={refreshing}
        onRefresh={onRefresh}
      >
        <ThemedView style={[styles.linkSection, { backgroundColor: 'transparent' }]}>
          <ThemedText type="subtitle">{t('queue.manage.operatorSignInLink')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('queue.manage.operatorSignInLinkHint')}
          </ThemedText>
          <ThemedView style={[styles.row, { backgroundColor: 'transparent' }]}>
            <ThemedInput
              value={operatorWorkspaceUrl}
              editable={false}
              selectTextOnFocus
              style={{ flex: 1, backgroundColor: 'transparent', borderColor: theme.border }}
            />
            <Pressable
              accessibilityRole="button"
              style={styles.textAction}
              onPress={() => {
                void Clipboard.setStringAsync(operatorWorkspaceUrl).then(() =>
                  setWorkspaceLinkCopied(true),
                );
              }}
            >
              <ThemedText style={[styles.navLink, { color: theme.primary, fontWeight: '600' }]}>
                {workspaceLinkCopied ? t('queue.manage.linkCopied') : t('common.copy')}
              </ThemedText>
            </Pressable>
          </ThemedView>
        </ThemedView>

        {modeCfg.assignments && allAssignments.length === 0 && (
          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="subtitle">{t('queue.manage.sectionAssignments')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t('queue.manage.noAssignments')}
            </ThemedText>
            <Button
              title={t('queue.manage.sectionAssignments')}
              variant="secondary"
              onPress={() => router.push(`/owner/queues/${id}/assignments` as any)}
            />
          </ThemedView>
        )}

        {/* Invite form */}
        <ThemedView type="backgroundElement" style={styles.card}>
          <ThemedText type="subtitle">{t('queue.manage.inviteOperators')}</ThemedText>
          <ThemedInput value={inviteEmail} onChangeText={setInviteEmail} placeholder={t('queue.manage.emailPlaceholder')} keyboardType="email-address" />
          {inviteResult && <ThemedText type="small" style={{ color: 'red' }}>{inviteResult}</ThemedText>}
          <Button title={t('queue.manage.inviteBtn')} onPress={handleInvite} />
        </ThemedView>

        {/* People (operators + pending invites merged) */}
        <ThemedView style={[styles.section, { backgroundColor: 'transparent' }]}>
          <ThemedText type="subtitle">{t('queue.manage.sectionOperators')}</ThemedText>
          {people.length === 0 && <ThemedText type="small">{t('queue.manage.noOperators')}</ThemedText>}
          {people.map((person) =>
            person.type === 'op' ? (
              <ThemedView
                key={person.data.id}
                style={[styles.personCard, { borderColor: theme.border, backgroundColor: 'transparent' }]}
              >
                <ThemedView style={[styles.row, { backgroundColor: 'transparent' }]}>
                  <ThemedView style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.one, backgroundColor: 'transparent' }}>
                    <ThemedText>
                      {(person.data.profile?.first_name ?? '') + ' ' + (person.data.profile?.last_name ?? '')}
                    </ThemedText>
                    <ThemedText type="small" style={{ color: person.data.status === 'active' ? 'green' : 'orange' }}>({person.data.status})</ThemedText>
                  </ThemedView>
                  <Pressable onPress={() => handleToggleStatus(person.data.id, person.data.status)}>
                    <ThemedText style={[styles.navLink, { color: theme.primary }]}>{person.data.status === 'active' ? 'Deactivate' : 'Activate'}</ThemedText>
                  </Pressable>
                  {modeCfg.assignments && (
                    <Pressable
                      onPress={() => {
                        if (editOpId === person.data.operator_id) {
                          setEditOpId(null);
                          return;
                        }
                        setEditOpId(person.data.operator_id);
                        setEditAssignments(expandToLeaves(person.data.assignments.map((a) => a.id)));
                      }}
                    >
                      <ThemedText style={[styles.navLink, { color: theme.primary }]}>{t('queue.manage.editAssignments')}</ThemedText>
                    </Pressable>
                  )}
                  <Pressable onPress={() => handleRemoveOperator(person.data.id)}>
                    <ThemedText style={{ color: 'red' }}>{t('common.remove')}</ThemedText>
                  </Pressable>
                </ThemedView>
                {person.data.profile?.email && (
                  <ThemedText type="small" themeColor="textSecondary">
                    {person.data.profile.email}
                  </ThemedText>
                )}
                {modeCfg.assignments && (
                  <ThemedText type="small">{person.data.assignments.length} {t('queue.manage.sectionAssignments')}</ThemedText>
                )}
                {modeCfg.assignments && editOpId === person.data.operator_id && (
                  <ThemedView style={[styles.assignmentEditor, { borderColor: theme.border }]}>
                    <ThemedText type="smallBold">Global Assignments</ThemedText>
                    {globalAssignments.length > 0 ? (
                      <AssignmentsCheckTree
                        all={globalAssignments}
                        selected={editAssignments}
                        toggle={(id) => toggleBranch(id, editAssignments, setEditAssignments)}
                        t={t}
                      />
                    ) : (
                      <ThemedText type="small">None</ThemedText>
                    )}
                    <ThemedText type="smallBold" style={{ marginTop: Spacing.one }}>Queue Assignments</ThemedText>
                    {queueAssignments.length > 0 ? (
                      <AssignmentsCheckTree
                        all={queueAssignments}
                        selected={editAssignments}
                        toggle={(id) => toggleBranch(id, editAssignments, setEditAssignments)}
                        t={t}
                      />
                    ) : (
                      <ThemedText type="small">None</ThemedText>
                    )}
                    <Button title={t('common.save')} onPress={() => handleEditAssignments(person.data.operator_id)} />
                  </ThemedView>
                )}
              </ThemedView>
            ) : (
              <ThemedView
                key={person.data.id}
                style={[styles.personCard, { borderColor: theme.border, backgroundColor: 'transparent' }]}
              >
                <ThemedView style={[styles.row, { backgroundColor: 'transparent' }]}>
                  <ThemedView style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.one, backgroundColor: 'transparent' }}>
                    <ThemedText>{person.data.email}</ThemedText>
                    <ThemedText type="small" style={{ color: theme.textSecondary }}>({t('queue.manage.pending')})</ThemedText>
                  </ThemedView>
                  {modeCfg.assignments && (
                    <Pressable
                      onPress={() => {
                        if (inviteEditId === person.data.id) {
                          setInviteEditId(null);
                          return;
                        }
                        setInviteEditId(person.data.id);
                        setInviteEditAssignments(
                          expandToLeaves((person.data.metadata as any)?.assignment_ids ?? []),
                        );
                      }}
                    >
                      <ThemedText style={[styles.navLink, { color: theme.primary }]}>{t('queue.manage.editAssignments')}</ThemedText>
                    </Pressable>
                  )}
                  <Pressable onPress={() => setShareOpen(shareOpen === person.data.id ? null : person.data.id)}>
                    <ThemedText style={[styles.navLink, { color: theme.primary }]}>Share</ThemedText>
                  </Pressable>
                  <Pressable onPress={() => handleRemoveInvite(person.data.id)}>
                    <ThemedText style={{ color: 'red' }}>{t('common.remove')}</ThemedText>
                  </Pressable>
                </ThemedView>
                {modeCfg.assignments && (
                  <ThemedText type="small">{((person.data.metadata as any)?.assignment_ids ?? []).length} {t('queue.manage.sectionAssignments')}</ThemedText>
                )}
                {shareOpen === person.data.id && (
                  <ThemedView style={styles.shareRow}>
                    {(() => {
                      const url = inviteUrl(person.data.email, person.type === 'inv' ? person.data.token : undefined);
                      return (<>
                        <Pressable onPress={() => openShareLink(`https://t.me/share/url?url=${encodeURIComponent(url)}`)}>
                          <ThemedText style={[styles.navLink, { color: theme.primary }]}>Telegram</ThemedText>
                        </Pressable>
                        <Pressable onPress={() => openShareLink(`https://wa.me/?text=${encodeURIComponent(url)}`)}>
                          <ThemedText style={[styles.navLink, { color: theme.primary }]}>WhatsApp</ThemedText>
                        </Pressable>
                        <Pressable onPress={() => { Clipboard.setStringAsync(url); setShareOpen(null); }}>
                          <ThemedText style={[styles.navLink, { color: theme.primary }]}>{t('common.copy')}</ThemedText>
                        </Pressable>
                      </>);
                    })()}
                  </ThemedView>
                )}
                {modeCfg.assignments && inviteEditId === person.data.id && (
                  <ThemedView style={[styles.assignmentEditor, { borderColor: theme.border }]}>
                    <ThemedText type="smallBold">Global Assignments</ThemedText>
                    {globalAssignments.length > 0 ? (
                      <AssignmentsCheckTree
                        all={globalAssignments}
                        selected={inviteEditAssignments}
                        toggle={(id) => toggleBranch(id, inviteEditAssignments, setInviteEditAssignments)}
                        t={t}
                      />
                    ) : (
                      <ThemedText type="small">None</ThemedText>
                    )}
                    <ThemedText type="smallBold" style={{ marginTop: Spacing.one }}>Queue Assignments</ThemedText>
                    {queueAssignments.length > 0 ? (
                      <AssignmentsCheckTree
                        all={queueAssignments}
                        selected={inviteEditAssignments}
                        toggle={(id) => toggleBranch(id, inviteEditAssignments, setInviteEditAssignments)}
                        t={t}
                      />
                    ) : (
                      <ThemedText type="small">None</ThemedText>
                    )}
                    <Button title={t('common.save')} onPress={() => handleEditInvite(person.data.id)} />
                  </ThemedView>
                )}
              </ThemedView>
            ),
          )}
        </ThemedView>
      </RefreshableScrollView>
    </SafeAreaView>
  );
}

// --- AssignmentsCheckTree (vertical checkbox tree) ---

type AssignmentsCheckTreeProps = {
  all: { id: string; name: string; parent_id: string | null }[];
  selected: string[];
  toggle: (id: string) => void;
  t: (k: string) => string;
};

function AssignmentsCheckTree({ all, selected, toggle, t }: AssignmentsCheckTreeProps) {
  const roots = all.filter((a) => !a.parent_id).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <View style={{ gap: Spacing.one }}>
      {roots.map((root) => (
        <AssignmentsCheckItem key={root.id} asgn={root} all={all} depth={0} selected={selected} toggle={toggle} t={t} />
      ))}
    </View>
  );
}

type AssignmentsCheckItemProps = {
  asgn: { id: string; name: string; parent_id: string | null };
  all: { id: string; name: string; parent_id: string | null }[];
  depth: number;
  selected: string[];
  toggle: (id: string) => void;
  t: (k: string) => string;
};

function nodeChecked(asgn: { id: string }, all: { id: string; parent_id: string | null }[], selected: string[]): boolean {
  const children = all.filter((a) => a.parent_id === asgn.id);
  if (children.length === 0) return selected.includes(asgn.id);
  return children.every((c) => nodeChecked(c, all, selected));
}

function AssignmentsCheckItem({ asgn, all, depth, selected, toggle, t }: AssignmentsCheckItemProps) {
  const children = all.filter((a) => a.parent_id === asgn.id).sort((a, b) => a.name.localeCompare(b.name));
  const isSelected = nodeChecked(asgn, all, selected);
  return (
    <View>
      <Pressable style={styles.checkRow} onPress={() => toggle(asgn.id)}>
        <ThemedText style={{ width: 20, marginLeft: depth * 24, textAlign: 'center' }}>{isSelected ? '☑' : '☐'}</ThemedText>
        <ThemedText>{asgn.name}</ThemedText>
      </Pressable>
      {children.length > 0 && children.map((child) => (
        <AssignmentsCheckItem key={child.id} asgn={child} all={all} depth={depth + 1} selected={selected} toggle={toggle} t={t} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: Spacing.two, gap: Spacing.two, alignSelf: 'center', width: '100%' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  section: { gap: Spacing.two },
  linkSection: { gap: Spacing.two },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.two },
  assignmentEditor: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
    gap: Spacing.two,
  },
  personCard: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
    gap: Spacing.two,
    marginBottom: Spacing.two,
  },
  textAction: { paddingHorizontal: Spacing.two, paddingVertical: Spacing.one },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  checkRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4, gap: Spacing.one },
  navLink: { textDecorationLine: 'underline' },
  shareRow: { flexDirection: 'row', gap: Spacing.two, paddingLeft: Spacing.two },
});
