import { Fragment, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { LucideIcon } from 'lucide-react-native';
import ArrowDown from 'lucide-react-native/icons/arrow-down';
import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import ArrowRight from 'lucide-react-native/icons/arrow-right';
import ArrowUp from 'lucide-react-native/icons/arrow-up';
import Calendar from 'lucide-react-native/icons/calendar';
import Columns2 from 'lucide-react-native/icons/columns-2';
import EyeOff from 'lucide-react-native/icons/eye-off';
import GripVertical from 'lucide-react-native/icons/grip-vertical';
import Heading from 'lucide-react-native/icons/heading';
import ImageIcon from 'lucide-react-native/icons/image';
import MapPin from 'lucide-react-native/icons/map-pin';
import Rows2 from 'lucide-react-native/icons/rows-2';
import Tag from 'lucide-react-native/icons/tag';
import TextIcon from 'lucide-react-native/icons/text-align-start';
import Ticket from 'lucide-react-native/icons/ticket';
import Users from 'lucide-react-native/icons/users';
import Building2 from 'lucide-react-native/icons/building';
import CircleQuestionMark from 'lucide-react-native/icons/circle-question-mark';
import { Button } from '@/components/button';
import { PageBlockDrag, PageRowDrop } from '@/components/page-block-drag';
import { ThemedText } from '@/components/themed-text';
import { Pressable } from '@/components/ui/pressable';
import { useTheme } from '@/hooks/use-theme';
import type { AttendancePageDocument, PageBlock } from '@/lib/attendance-page';
import {
  movePageBlockRow,
  pageBlockGroups,
  placePageBlock,
  type PageBlockPlacement,
} from '@/lib/attendance-page-layout';

const iconA11y = Platform.OS === 'web' ? { 'aria-hidden': true as const } : { accessible: false };

const icons: Record<PageBlock['type'], LucideIcon> = {
  cover: ImageIcon,
  title: Heading,
  'event-details': Calendar,
  location: MapPin,
  about: TextIcon,
  capacity: Users,
  category: Tag,
  organizer: Building2,
  rsvp: Ticket,
  'discovery-faq': CircleQuestionMark,
};

function MoveAction({
  icon: Icon,
  label,
  disabled,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...(Platform.OS === 'web' ? { title: label } : {})}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.moveAction,
        {
          borderColor: theme.buttonBorder,
          backgroundColor: pressed ? theme.buttonPressedBackground : 'transparent',
          opacity: disabled ? 0.4 : 1,
        },
      ]}
    >
      <Icon size={18} color={theme.buttonText} {...iconA11y} />
    </Pressable>
  );
}

/** This map edits layout only; all cards remain bound to the existing event fields. */
export function AttendancePageLayoutEditor({
  document,
  selected,
  disabled = false,
  onSelect,
  onChange,
}: {
  document: AttendancePageDocument;
  selected: string | null;
  disabled?: boolean;
  onSelect: (id: string) => void;
  onChange: (document: AttendancePageDocument) => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [dragging, setDragging] = useState<string | null>(null);
  const rows = pageBlockGroups(document.blocks.filter((block) => !block.hidden));
  const hidden = document.blocks.filter((block) => block.hidden);
  const rowIndex = rows.findIndex((row) => row.some((block) => block.id === selected));
  const row = rows[rowIndex];
  const index = row?.findIndex((block) => block.id === selected) ?? -1;
  const block = row?.[index];
  const label = (item: PageBlock) => t(`attendancePage.blocks.${item.type}`);
  function place(id: string, target: string, position: PageBlockPlacement) {
    onChange(placePageBlock(document, id, target, position));
    onSelect(id);
    setDragging(null);
  }
  function rowDrop(anchor: string, position: 'row-before' | 'row-after') {
    return (
      <PageRowDrop
        id={`drop-${position}-${anchor}`}
        active={!!dragging}
        disabled={disabled}
        accent={theme.primary}
        onMove={(id) => place(id, anchor, position)}
      >
        <View
          style={[
            styles.rowDrop,
            !!dragging && {
              borderWidth: 1,
              borderStyle: 'dashed',
              borderColor: theme.buttonBorder,
            },
          ]}
        >
          {!!dragging && (
            <ThemedText style={styles.dropLabel}>{t('attendancePage.layout.dropRow')}</ThemedText>
          )}
        </View>
      </PageRowDrop>
    );
  }
  return (
    <View testID="attendance-layout-map" style={styles.root}>
      <View style={styles.heading}>
        <Columns2 size={18} color={theme.text} {...iconA11y} />
        <ThemedText type="smallBold">{t('attendancePage.blocksTitle')}</ThemedText>
      </View>
      <ThemedText type="small">{t('attendancePage.moveHint')}</ThemedText>
      <View>
        {rows.map((items, number) => (
          <Fragment key={items[0].id}>
            {rowDrop(items[0].id, 'row-before')}
            <View
              testID={`layout-row-${number}`}
              style={[styles.layoutRow, { borderColor: theme.border }]}
            >
              <View style={styles.rowHeading}>
                <ThemedText style={styles.rowLabel}>
                  {t('attendancePage.layout.row', { number: number + 1 })}
                </ThemedText>
                <ThemedText style={styles.rowLabel}>
                  {items.length === 1
                    ? t('attendancePage.full')
                    : t('attendancePage.layout.columns', { count: items.length })}
                </ThemedText>
              </View>
              <ScrollView horizontal contentContainerStyle={styles.cards}>
                {items.map((item) => {
                  const Icon = icons[item.type];
                  const active = item.id === selected;
                  return (
                    <PageBlockDrag
                      key={item.id}
                      id={item.id}
                      weight={item.weight ?? 1}
                      compact={items.length > 3}
                      disabled={disabled}
                      accent={theme.primary}
                      dragging={dragging}
                      onDraggingChange={setDragging}
                      onMove={(id, edge) => place(id, item.id, edge)}
                    >
                      <Pressable
                        accessibilityRole="button"
                        {...(Platform.OS === 'web' ? { title: label(item) } : {})}
                        {...(Platform.OS === 'web' ? { title: label(item) } : {})}
                        accessibilityLabel={`${t('attendancePage.editBlock')} ${label(item)}`}
                        accessibilityState={{ selected: active }}
                        disabled={disabled}
                        onPress={() => onSelect(item.id)}
                        style={({ pressed }) => [
                          styles.card,
                          items.length > 3 && styles.compactCard,
                          {
                            borderColor: active ? theme.primary : theme.buttonBorder,
                            backgroundColor: pressed
                              ? theme.buttonPressedBackground
                              : active
                                ? theme.backgroundSelected
                                : 'transparent',
                          },
                        ]}
                      >
                        <View style={styles.cardIcons}>
                          <Icon
                            size={17}
                            color={active ? theme.primary : theme.buttonText}
                            {...iconA11y}
                          />
                          {Platform.OS === 'web' && (
                            <GripVertical
                              size={items.length > 3 ? 10 : 14}
                              color={theme.buttonText}
                              {...iconA11y}
                            />
                          )}
                        </View>
                        {items.length <= 3 && (
                          <ThemedText style={styles.cardLabel} numberOfLines={2}>
                            {label(item)}
                          </ThemedText>
                        )}
                      </Pressable>
                    </PageBlockDrag>
                  );
                })}
              </ScrollView>
            </View>
          </Fragment>
        ))}
        {rowDrop(rows[rows.length - 1][0].id, 'row-after')}
      </View>
      {!!block && (
        <View style={[styles.selection, { borderColor: theme.border }]}>
          <ThemedText type="smallBold">{label(block)}</ThemedText>
          <View style={styles.actions}>
            <MoveAction
              icon={ArrowLeft}
              label={`${t('attendancePage.layout.moveLeft')} ${label(block)}`}
              disabled={disabled || index === 0}
              onPress={() => place(block.id, row[index - 1].id, 'before')}
            />
            <MoveAction
              icon={ArrowRight}
              label={`${t('attendancePage.layout.moveRight')} ${label(block)}`}
              disabled={disabled || index === row.length - 1}
              onPress={() => place(block.id, row[index + 1].id, 'after')}
            />
            <View style={[styles.divider, { backgroundColor: theme.border }]} />
            <MoveAction
              icon={ArrowUp}
              label={`${t('attendancePage.layout.rowUp')} ${label(block)}`}
              disabled={disabled || rowIndex === 0}
              onPress={() => onChange(movePageBlockRow(document, block.id, -1))}
            />
            <MoveAction
              icon={ArrowDown}
              label={`${t('attendancePage.layout.rowDown')} ${label(block)}`}
              disabled={disabled || rowIndex === rows.length - 1}
              onPress={() => onChange(movePageBlockRow(document, block.id, 1))}
            />
          </View>
          <View style={styles.actions}>
            <Button
              icon={Rows2}
              accessibilityRole="button"
              title={t('attendancePage.layout.ownRow')}
              variant="secondary"
              textStyle={styles.actionLabel}
              disabled={disabled || row.length === 1}
              onPress={() => place(block.id, block.id, 'row-after')}
            />
            <Button
              icon={Columns2}
              accessibilityRole="button"
              title={t('attendancePage.layout.joinAbove')}
              variant="secondary"
              textStyle={styles.actionLabel}
              disabled={disabled || rowIndex === 0}
              onPress={() => place(block.id, rows[rowIndex - 1].at(-1)!.id, 'after')}
            />
            <Button
              icon={Columns2}
              accessibilityRole="button"
              title={t('attendancePage.layout.joinBelow')}
              variant="secondary"
              textStyle={styles.actionLabel}
              disabled={disabled || rowIndex === rows.length - 1}
              onPress={() => place(block.id, rows[rowIndex + 1][0].id, 'before')}
            />
          </View>
          {row.length > 1 && (
            <>
              <ThemedText style={styles.rowLabel}>{t('attendancePage.widthShare')}</ThemedText>
              <View style={styles.actions}>
                {[1, 2, 3].map((weight) => (
                  <Pressable
                    key={weight}
                    accessibilityRole="button"
                    accessibilityLabel={t(`attendancePage.weights.${weight}`)}
                    accessibilityState={{ selected: (block.weight ?? 1) === weight }}
                    disabled={disabled}
                    onPress={() =>
                      onChange({
                        ...document,
                        blocks: document.blocks.map((item) =>
                          item.id === block.id ? { ...item, weight } : item,
                        ),
                      })
                    }
                    style={({ pressed }) => [
                      styles.weight,
                      {
                        borderColor:
                          (block.weight ?? 1) === weight ? theme.primary : theme.buttonBorder,
                        backgroundColor: pressed ? theme.buttonPressedBackground : 'transparent',
                      },
                    ]}
                  >
                    <View style={styles.weightBars}>
                      {[0, 1, 2].map((bar) => (
                        <View
                          key={bar}
                          style={{
                            width: 5,
                            height: 12,
                            borderRadius: 2,
                            backgroundColor: bar < weight ? theme.primary : theme.border,
                          }}
                        />
                      ))}
                    </View>
                    <ThemedText style={styles.actionLabel}>
                      {t(`attendancePage.weights.${weight}`)}
                    </ThemedText>
                  </Pressable>
                ))}
              </View>
            </>
          )}
        </View>
      )}
      {!!hidden.length && (
        <View style={styles.hidden}>
          <ThemedText type="small">{t('attendancePage.layout.hidden')}</ThemedText>
          <View style={styles.actions}>
            {hidden.map((item) => (
              <Button
                key={item.id}
                icon={EyeOff}
                title={label(item)}
                accessibilityLabel={`${t('attendancePage.editBlock')} ${label(item)}`}
                variant="secondary"
                textStyle={styles.actionLabel}
                disabled={disabled}
                onPress={() => onSelect(item.id)}
              />
            ))}
          </View>
        </View>
      )}
      <ThemedText type="small">{t('attendancePage.responsiveHint')}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 10 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  layoutRow: { borderWidth: 1, borderRadius: 12, padding: 8, gap: 6 },
  rowHeading: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  rowLabel: { fontSize: 12, lineHeight: 16 },
  cards: { flexGrow: 1, minWidth: '100%', flexDirection: 'row', gap: 6, padding: 2 },
  card: {
    width: '100%',
    borderWidth: 1,
    borderRadius: 8,
    padding: 8,
    minHeight: 62,
    height: '100%',
    gap: 6,
  },
  cardIcons: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  compactCard: { padding: 6, minHeight: 44, justifyContent: 'center' },
  cardLabel: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
  rowDrop: { minHeight: 22, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  dropLabel: { fontSize: 11, lineHeight: 16 },
  selection: { padding: 10, borderWidth: 1, borderRadius: 12, gap: 10 },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  moveAction: {
    width: 44,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 8,
  },
  divider: { width: 1, height: 24, marginHorizontal: 4 },
  actionLabel: { fontSize: 12, lineHeight: 16 },
  weight: {
    flexGrow: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 4,
  },
  weightBars: { flexDirection: 'row', gap: 3 },
  hidden: { gap: 6 },
});
