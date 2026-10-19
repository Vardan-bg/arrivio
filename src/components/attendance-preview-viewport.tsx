import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/button';
import { PreviewZoomSlider } from '@/components/preview-zoom-slider';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

/** Magnification is local UI state. The inner canvas always keeps its device width. */
export function AttendancePreviewViewport({
  width,
  children,
}: {
  width: number;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [availableWidth, setAvailableWidth] = useState(0);
  const [height, setHeight] = useState(1);
  const [manualZoom, setManualZoom] = useState<number | null>(null);
  const fit =
    availableWidth > 0
      ? Math.max(10, Math.min(100, Math.floor((availableWidth / width) * 100)))
      : 100;
  const zoom = manualZoom ?? fit;
  const scale = zoom / 100;
  return (
    <View style={styles.root}>
      <View style={styles.toolbar}>
        <ThemedText type="smallBold">{t('attendancePage.zoom.label')}</ThemedText>
        <View style={styles.slider}>
          <PreviewZoomSlider
            value={zoom}
            label={t('attendancePage.zoom.label')}
            onChange={setManualZoom}
          />
        </View>
        <ThemedText style={styles.percent}>{zoom}%</ThemedText>
        <Button
          title={t('attendancePage.zoom.fit')}
          accessibilityRole="button"
          variant={manualZoom === null ? 'primary' : 'secondary'}
          onPress={() => setManualZoom(null)}
        />
        <Button
          title="100%"
          accessibilityLabel={t('attendancePage.zoom.actual')}
          accessibilityRole="button"
          variant={manualZoom === 100 ? 'primary' : 'secondary'}
          onPress={() => setManualZoom(100)}
        />
      </View>
      <ThemedText type="small">{t('attendancePage.zoom.hint')}</ThemedText>
      <ScrollView
        horizontal
        testID="attendance-preview-viewport"
        onLayout={(event) => setAvailableWidth(event.nativeEvent.layout.width)}
        contentContainerStyle={styles.scroll}
      >
        <View
          testID="attendance-preview-space"
          style={{ width: width * scale, height: height * scale, overflow: 'hidden' }}
        >
          <View
            testID="attendance-preview-canvas"
            onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
            style={[
              styles.canvas,
              {
                width,
                transform: [{ scale }],
                transformOrigin: 'left top',
                borderColor: theme.border,
                backgroundColor: theme.backgroundElement,
              },
            ]}
          >
            {children}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  toolbar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  slider: { flexGrow: 1, flexShrink: 1, flexBasis: 160, maxWidth: 240 },
  percent: { minWidth: 42, fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  scroll: { alignItems: 'flex-start' },
  // Only the canvas bounds are measured, for scroll space. Block heights and responsive
  // wrapping remain the renderer's natural layout, unaffected by the visual transform.
  canvas: { position: 'absolute', top: 0, left: 0, padding: 16, borderWidth: 1, borderRadius: 20 },
});
