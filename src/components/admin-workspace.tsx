import { ScrollView, StyleSheet, View, Modal, useWindowDimensions } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from './button';
import {
  Activity,
  BarChart3,
  Building2,
  CalendarSearch,
  Globe2,
  Languages,
  LifeBuoy,
  List,
  Megaphone,
  Sparkles,
  Tag,
  Users,
  ChevronDown,
} from '@/components/icons';
import { useTranslation } from 'react-i18next';
import { ThemedText } from './themed-text';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/constants/theme';

import { type AdminSection } from '@/lib/admin-routes';
export { ADMIN_SECTIONS, type AdminSection } from '@/lib/admin-routes';
const navigation = [
  {
    group: 'platform',
    items: [
      { id: 'overview', icon: BarChart3 },
      { id: 'health', icon: Activity },
      { id: 'users', icon: Users },
      { id: 'queues', icon: List },
      { id: 'orgs', icon: Building2 },
    ],
  },
  {
    group: 'content',
    items: [
      { id: 'editorial', icon: CalendarSearch },
      { id: 'indexing', icon: Globe2 },
      { id: 'languages', icon: Languages },
      { id: 'discovery', icon: Activity },
    ],
  },
  {
    group: 'operations',
    items: [
      { id: 'promotions', icon: Megaphone },
      { id: 'pricing', icon: Tag },
      { id: 'support', icon: LifeBuoy },
      { id: 'ai', icon: Sparkles },
    ],
  },
] as const;

export function AdminWorkspace({
  section,
  onSelect,
  sectionHref,
  children,
}: {
  section: AdminSection;
  onSelect: (section: AdminSection) => void;
  sectionHref?: (section: AdminSection) => string;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const wide = useWindowDimensions().width >= 1000;
  const [navOpen, setNavOpen] = useState(false);
  const item = (entry: (typeof navigation)[number]['items'][number]) => {
    const Icon = entry.icon;
    const selected = section === entry.id;
    return (
      <Pressable
        key={entry.id}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        href={sectionHref?.(entry.id)}
        onPress={(event) => {
          // The parent uses router.navigate to retain its existing history behavior.
          event?.preventDefault();
          onSelect(entry.id);
          setNavOpen(false);
        }}
        style={({ pressed }) => [
          styles.item,
          {
            backgroundColor: selected
              ? theme.backgroundSelected
              : pressed
                ? theme.buttonPressedBackground
                : 'transparent',
          },
          !wide && styles.mobileItem,
        ]}
      >
        <Icon size={18} color={selected ? theme.primary : theme.textSecondary} />
        <ThemedText type={selected ? 'smallBold' : 'small'}>
          {t(`adminWorkspace.sections.${entry.id}`)}
        </ThemedText>
      </Pressable>
    );
  };
  return (
    <View style={[styles.root, { flexDirection: wide ? 'row' : 'column' }]}>
      {wide ? (
        <View
          style={[styles.sidebar, { borderColor: theme.border, backgroundColor: theme.background }]}
        >
          <ThemedText type="smallBold" style={styles.sidebarTitle}>
            {t('adminWorkspace.title')}
          </ThemedText>
          <ScrollView showsVerticalScrollIndicator={false}>
            {navigation.map((group) => (
              <View key={group.group} style={styles.group}>
                <ThemedText type="small" themeColor="textSecondary" style={styles.groupTitle}>
                  {t(`adminWorkspace.groups.${group.group}`)}
                </ThemedText>
                {group.items.map(item)}
              </View>
            ))}
          </ScrollView>
        </View>
      ) : (
        <>
          <View style={[styles.mobileSelector, { borderColor: theme.border }]}>
            <Button
              variant="secondary"
              icon={ChevronDown}
              accessibilityLabel={t('adminWorkspace.switchSection')}
              title={t(`adminWorkspace.sections.${section}`)}
              onPress={() => setNavOpen(true)}
            />
          </View>
          <Modal
            transparent
            animationType="fade"
            visible={navOpen}
            onRequestClose={() => setNavOpen(false)}
          >
            <View style={styles.backdrop}>
              <SafeAreaView style={[styles.mobileMenu, { backgroundColor: theme.background }]}>
                <View style={styles.menuHeader}>
                  <ThemedText type="smallBold">{t('adminWorkspace.title')}</ThemedText>
                  <Button
                    variant="ghost"
                    title={t('common.cancel')}
                    onPress={() => setNavOpen(false)}
                  />
                </View>
                <ScrollView>
                  {navigation.map((group) => (
                    <View key={group.group} style={styles.group}>
                      <ThemedText type="small" themeColor="textSecondary" style={styles.groupTitle}>
                        {t(`adminWorkspace.groups.${group.group}`)}
                      </ThemedText>
                      {group.items.map(item)}
                    </View>
                  ))}
                </ScrollView>
              </SafeAreaView>
            </View>
          </Modal>
        </>
      )}
      <View style={styles.main}>
        <View style={[styles.heading, { borderColor: theme.border }]}>
          <ThemedText type="subtitle">{t(`adminWorkspace.sections.${section}`)}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t(`adminWorkspace.hints.${section}`)}
          </ThemedText>
        </View>
        {children}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  mobileSelector: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderBottomWidth: 1,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.three,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  mobileMenu: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '90%',
    padding: Spacing.three,
    borderRadius: 16,
  },
  menuHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.two,
  },
  root: { flex: 1, minHeight: 0 },
  sidebar: { width: 232, padding: Spacing.three, borderRightWidth: 1 },
  sidebarTitle: { paddingHorizontal: Spacing.two, paddingVertical: Spacing.three },
  group: { gap: Spacing.half, marginBottom: Spacing.four },
  groupTitle: { paddingHorizontal: Spacing.two, marginBottom: Spacing.one },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.three,
    borderRadius: 10,
    minHeight: 44,
  },
  mobileNav: { flexGrow: 0, borderBottomWidth: 1, maxHeight: 68 },
  mobileItem: { paddingVertical: Spacing.two },
  main: { flex: 1, minWidth: 0, minHeight: 0 },
  heading: {
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    gap: Spacing.one,
    borderBottomWidth: 1,
  },
});
