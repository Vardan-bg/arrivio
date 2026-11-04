import { render } from '@testing-library/react-native';

import { LoadingIndicator } from '@/components/loading-indicator';

it('hides a decorative spinner from assistive technology', async () => {
  const ui = await render(<LoadingIndicator testID="spinner" />);
  expect(ui.getByTestId('spinner', { includeHiddenElements: true }).props).toMatchObject({
    accessible: false,
    accessibilityElementsHidden: true,
    importantForAccessibility: 'no-hide-descendants',
  });
});

it('names a standalone spinner explicitly', async () => {
  const ui = await render(<LoadingIndicator testID="spinner" label="Loading…" />);
  expect(ui.getByTestId('spinner', { includeHiddenElements: true }).props.accessibilityLabel).toBe('Loading…');
  expect(ui.getByTestId('spinner', { includeHiddenElements: true }).props.accessible).toBeUndefined();
});
