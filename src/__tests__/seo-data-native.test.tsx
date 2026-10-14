import { render } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { SeoData } from '@/components/seo-head';

/**
 * Regression: `SeoData` renders a raw `<script>` host element, which has no
 * native view config — on iOS/Android it threw "View config getter callback for
 * component `script` must be a function" on every entity page (queue/event/org)
 * via `EntitySeo`. It must be a no-op on native and still emit on web.
 */
describe('SeoData', () => {
  it('renders nothing on native, the script on web', async () => {
    const tree = await render(<SeoData cacheKey="queue:abc" data={{ a: 1 }} />);
    if (Platform.OS === 'web') {
      expect(tree.toJSON()).not.toBeNull();
    } else {
      expect(tree.toJSON()).toBeNull();
    }
  });
});
