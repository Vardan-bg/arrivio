import { useTheme } from '@/hooks/use-theme';
import type { PreviewZoomSliderProps } from './preview-zoom-slider';

export function PreviewZoomSlider({ value, label, onChange }: PreviewZoomSliderProps) {
  const theme = useTheme();
  return (
    <input
      type="range"
      min={10}
      max={150}
      step={1}
      value={value}
      aria-label={label}
      aria-valuetext={`${value}%`}
      onChange={(event) => onChange(Number(event.currentTarget.value))}
      style={{ width: '100%', height: 44, margin: 0, accentColor: theme.primary }}
    />
  );
}
