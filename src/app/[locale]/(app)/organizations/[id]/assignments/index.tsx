import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { RefreshableScrollView } from '@/components/refreshable';
import { Spacing, MaxContentWidth } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useTheme } from '@/hooks/use-theme';
import { useRefresh } from '@/hooks/use-refresh';
import { getOrgAssignments, createOrgAssignment, updateAssignment, deleteAssignment } from '@/lib/api/queue-assignments';

export default function OrgAssignmentsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);

  const [assignments, setAssignments] = useState<Awaited<ReturnType<typeof getOrgAssignments>>>([]);
  const [newRootName, setNewRootName] = useState('');
  const [editAsgnId, setEditAsgnId] = useState<string | null>(null);
  const [editAsgnName, setEditAsgnName] = useState('');
  const [childParentId, setChildParentId] = useState<string | null>(null);
  const [childName, setChildName] = useState('');

  const load = useCallback(async () => {
    if (!id || !user) return;
    const asgns = await getOrgAssignments(id);
    setAssignments(asgns);
  }, [id, user]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load().finally(() => setLoading(false));
    }, [load]),
  );

  const { refreshing, onRefresh } = useRefresh(load);

  async function handleAddRoot() {
    if (!id || !newRootName.trim()) return;
    const created = await createOrgAssignment(id, newRootName.trim());
    if (created) {
      setAssignments((prev) => [...prev, created]);
      setNewRootName('');
    }
  }

  async function handleAddChild(parentId: string) {
    if (!id || !childName.trim()) return;
    const created = await createOrgAssignment(id, childName.trim(), parentId);
    if (created) {
      setAssignments((prev) => [...prev, created]);
      setChildParentId(null);
      setChildName('');
    }
  }

  async function handleRenameAssignment(asgnId: string) {
    if (!editAsgnName.trim()) return;
    const updated = await updateAssignment(asgnId, { name: editAsgnName.trim() });
    if (updated) {
      setAssignments((prev) => prev.map((a) => (a.id === asgnId ? { ...a, name: updated.name } : a)));
      setEditAsgnId(null);
    }
  }

  async function handleDeleteAssignment(asgnId: string) {
    const children = assignments.filter((a) => a.parent_id === asgnId);
    const parent = assignments.find((a) => a.id === asgnId);
    for (const child of children) {
      await updateAssignment(child.id, { parent_id: parent?.parent_id ?? null });
    }
    await deleteAssignment(asgnId);
    setAssignments((prev) => prev.filter((a) => a.id !== asgnId));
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
      <Stack.Screen options={{ title: t('org.assignments'), headerBackTitle: t('common.back') }} />

      <RefreshableScrollView
        contentContainerStyle={[styles.scroll, { maxWidth: MaxContentWidth }]}
        refreshing={refreshing}
        onRefresh={onRefresh}
      >
        <ThemedView type="backgroundElement" style={styles.section}>
          <ThemedText type="subtitle">{t('org.assignments')}</ThemedText>
          {assignments.length === 0 && <ThemedText type="small">{t('org.noGlobalAssignments')}</ThemedText>}
          {assignments.filter((a) => !a.parent_id).sort((a, b) => a.sort_order - b.sort_order).map((root) => (
            <ThemedView key={root.id} style={{ paddingLeft: 0, gap: Spacing.one }}>
              <AssignmentRow
                asgn={root}
                all={assignments}
                depth={0}
                editId={editAsgnId}
                editName={editAsgnName}
                setNameEdit={(id, name) => { setEditAsgnId(id); setEditAsgnName(name); }}
                onRename={(id) => handleRenameAssignment(id)}
                onDelete={(id) => handleDeleteAssignment(id)}
                childParentId={childParentId}
                childName={childName}
                setChild={(id, name) => { setChildParentId(id); setChildName(name); }}
                setChildName={setChildName}
                onAddChild={(parentId) => handleAddChild(parentId)}
                t={t}
                theme={theme}
              />
            </ThemedView>
          ))}
          <ThemedView style={styles.row}>
            <ThemedInput value={newRootName} onChangeText={setNewRootName} placeholder={t('org.newGlobalAssignmentPlaceholder')} style={{ flex: 1 }} />
            <Button title={t('common.add')} onPress={handleAddRoot} />
          </ThemedView>
        </ThemedView>
      </RefreshableScrollView>
    </SafeAreaView>
  );
}

type AssignmentRowProps = {
  asgn: { id: string; name: string; parent_id: string | null };
  all: { id: string; name: string; parent_id: string | null }[];
  depth: number;
  editId: string | null;
  editName: string;
  setNameEdit: (id: string | null, name: string) => void;
  onRename: (id: string) => void;
  onDelete: (id: string) => void;
  childParentId: string | null;
  childName: string;
  setChild: (id: string | null, name: string) => void;
  setChildName: (name: string) => void;
  onAddChild: (parentId: string) => void;
  t: (k: string) => string;
  theme: ReturnType<typeof useTheme>;
};

function AssignmentRow(props: AssignmentRowProps) {
  const { asgn, all, depth, editId, editName, setNameEdit, onRename, onDelete, childParentId, childName, setChild, setChildName, onAddChild, t, theme } = props;
  const children = all.filter((a) => a.parent_id === asgn.id).sort((a, b) => a.name.localeCompare(b.name));
  const isEditing = editId === asgn.id;
  const isAddingChild = childParentId === asgn.id;
  return (
    <ThemedView style={{ paddingLeft: depth * 16, gap: Spacing.one }}>
      <ThemedView style={styles.row}>
        {depth > 0 && <ThemedText type="small">─ </ThemedText>}
        {isEditing ? (
          <ThemedInput value={editName} onChangeText={(text) => setNameEdit(asgn.id, text)} style={{ flex: 1, minWidth: 100 }} />
        ) : (
          <ThemedText style={{ flex: 1 }}>{asgn.name}</ThemedText>
        )}
        {isEditing ? (
          <Pressable onPress={() => onRename(asgn.id)}>
            <ThemedText style={{ color: theme.textSecondary }}>{t('common.save')}</ThemedText>
          </Pressable>
        ) : (
          <Pressable onPress={() => { setNameEdit(asgn.id, asgn.name); }}>
            <ThemedText type="small" style={{ color: theme.textSecondary }}>{t('common.edit')}</ThemedText>
          </Pressable>
        )}
        <Pressable onPress={() => setChild(asgn.id, '')}>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>+{t('common.add')}</ThemedText>
        </Pressable>
        <Pressable onPress={() => onDelete(asgn.id)}>
          <ThemedText type="small" style={{ color: 'red' }}>{t('common.delete')}</ThemedText>
        </Pressable>
      </ThemedView>
      {isAddingChild && (
        <ThemedView style={styles.row}>
          <ThemedInput value={childName} onChangeText={setChildName} placeholder={t('queue.manage.childPlaceholder')} style={{ flex: 1, minWidth: 100 }} />
          <Button title={t('common.add')} onPress={() => onAddChild(asgn.id)} />
        </ThemedView>
      )}
      {children.map((child) => (
        <AssignmentRow key={child.id} {...props} asgn={child} depth={depth + 1} />
      ))}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: Spacing.two, gap: Spacing.two, alignSelf: 'center', width: '100%' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  section: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
});
