import { Colors } from '@/constants/theme';

export const AppColors = {
  primary: '#2563eb',
  primaryPressed: '#1d4ed8',
  danger: '#b91c1c',
  dangerPressed: '#991b1b',
  success: '#22c55e',
  textOnPrimary: '#ffffff',
  textOnDanger: '#ffffff',
  border: Colors.light.border,
  borderDark: Colors.dark.border,
  inputBorder: '#cccccc',
} as const;

export const StatusColors = {
  pending: '#f59e0b',
  called: '#3b82f6',
  in_progress: '#8b5cf6',
  completed: '#22c55e',
  cancelled: '#6b7280',
} as const;

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
