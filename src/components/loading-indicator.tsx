import { ActivityIndicator, type ActivityIndicatorProps } from 'react-native';

type LoadingIndicatorProps = ActivityIndicatorProps & {
  /**
   * Accessible name for a standalone spinner. Omit it when the spinner is
   * decorative (inside a labelled button or next to loading copy) so the app
   * does not expose unlabelled `progressbar` nodes to assistive tech.
   */
  label?: string;
};

/** Central ActivityIndicator wrapper with an explicit accessibility contract. */
export function LoadingIndicator({ label, ...props }: LoadingIndicatorProps) {
  if (!label) {
    return (
      <ActivityIndicator
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        {...props}
      />
    );
  }
  return <ActivityIndicator accessibilityLabel={label} {...props} />;
}
