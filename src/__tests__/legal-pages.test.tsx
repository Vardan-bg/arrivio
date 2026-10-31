import { render } from '@testing-library/react-native';

import { LegalDocument } from '@/components/legal-document';

jest.mock('react-i18next', () => {
  const english = jest.requireActual('@/i18n/locales/en.json');
  return {
    useTranslation: () => ({
      t: (key: string, options: Record<string, unknown> = {}) => {
        const value = key.split('.').reduce<any>((node, part) => node?.[part], english);
        const text = typeof value === 'string' ? value : key;
        return text.replace(/\{\{(\w+)\}\}/g, (_, field: string) =>
          String(options[field] ?? ''),
        );
      },
      i18n: { resolvedLanguage: 'en' },
    }),
  };
});
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ locale: 'en' }),
}));
jest.mock('@/components/attndio-logo', () => ({ AttndioLogo: () => null }));
jest.mock('@/components/seo-head', () => ({ SeoHead: () => null }));
jest.mock('@/lib/seo/generator', () => ({ generateSeo: () => ({}) }));
jest.mock('@/lib/seo/available-locales', () => ({ availableLocales: () => ['en'] }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));

describe('legal document rendering', () => {
  it('renders the privacy title, operator and first section', async () => {
    const view = await render(<LegalDocument id="privacy" />);
    expect(view.getByText('Privacy Policy')).toBeTruthy();
    expect(view.getByText(/Scope and controller/)).toBeTruthy();
    expect(view.getAllByText(/attnd\.io/).length).toBeGreaterThan(0);
  });

  it('renders the account deletion route with its warning', async () => {
    const view = await render(<LegalDocument id="account-deletion" />);
    expect(view.getByText('Account Deletion Policy')).toBeTruthy();
    expect(view.getByText(/^5\. If you own an organization$/)).toBeTruthy();
  });
});
