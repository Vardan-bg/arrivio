import { Colors } from '@/constants/theme';
import { useThemeContext } from '@/contexts/theme';

export function useTheme() {
  const { preference } = useThemeContext();
  return Colors[preference];
}

export function useResolvedTheme() {
  return useThemeContext().preference;
}
