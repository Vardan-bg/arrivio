/** @jest-environment jsdom */
import { staticRouteIndexable } from '@/lib/seo/route-indexability';

describe('static route indexability', () => {
  afterEach(() => {
    document.getElementById('__seo_static_index__')?.remove();
  });

  it('reads the build-time static index map from the injected script', () => {
    const script = document.createElement('script');
    script.type = 'application/json';
    script.id = '__seo_static_index__';
    script.textContent = JSON.stringify({ '/features': false, '/': true });
    document.head.appendChild(script);

    expect(staticRouteIndexable('/features')).toBe(false);
    expect(staticRouteIndexable('/')).toBe(true);
    // Missing entries stay indexable; the shell is noindex separately.
    expect(staticRouteIndexable('/unknown')).toBe(true);
  });
});
