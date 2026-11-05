import { render } from '@testing-library/react-native';
import { LegalFooter } from '@/components/legal-footer';

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/cookie-consent', () => ({ useCookieConsent: () => ({ reopen: jest.fn() }) }));
jest.mock('@/components/store-badges', () => ({ StoreBadges: () => null }));
jest.mock('@/components/public-link', () => ({
  PublicLink: ({ children }: { children: React.ReactNode }) => children,
}));

test.each([false, true])(
  'centers the footer links and contact in compact=%s mode',
  async (compact) => {
    const screen = await render(<LegalFooter locale="en" compact={compact} />);
    expect(screen.getByTestId('legal-footer-links')).toHaveStyle({
      width: '100%',
      justifyContent: 'center',
      flexWrap: 'wrap',
    });
    expect(screen.getByText('legal.contactLine')).toHaveStyle({ textAlign: 'center' });
    expect(screen.getByText('launch.how')).toBeTruthy();
  },
);
