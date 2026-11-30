import { render } from '@testing-library/react-native';
import { View } from 'react-native';
import { PublicShell } from '@/components/public/public-shell';

jest.mock('expo-router', () => ({
  Stack: {
    Screen: () => null,
  },
  usePathname: () => '/en/news',
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children, edges }: { children: React.ReactNode; edges: string[] }) => {
    const { View } = jest.requireActual('react-native');
    return (
      <View testID="shell-safe-area" accessibilityLabel={edges.join(',')}>
        {children}
      </View>
    );
  },
}));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/components/attndio-logo', () => ({ AttndioLogo: () => null }));
jest.mock('@/components/header-locale-auth', () => ({ HeaderLocaleAuth: () => null }));
jest.mock('@/components/public/public-nav', () => ({
  PublicNav: () => {
    const { View } = jest.requireActual('react-native');
    return <View testID="public-nav" />;
  },
}));
jest.mock('@/components/legal-footer', () => ({ LegalFooter: () => null }));
jest.mock('@/components/public-link', () => ({
  PublicLink: ({ children }: { children: React.ReactNode }) => children,
}));

it('uses the standard stack header and avoids a second top safe-area inset', async () => {
  const screen = await render(
    <PublicShell title="Events" stackHeader>
      <View />
    </PublicShell>,
  );
  expect(screen.queryByText('attnd.io')).toBeNull();
  expect(screen.getByTestId('shell-safe-area').props.accessibilityLabel).toBe('left,right,bottom');
});

it('preserves the custom header for other public pages', async () => {
  const screen = await render(<PublicShell title="Events" />);
  expect(screen.getByText('attnd.io')).toBeTruthy();
  expect(screen.getByTestId('public-nav')).toBeTruthy();
});

it('puts the top inset on the custom header, not the page body', async () => {
  const screen = await render(<PublicShell title="Events" />);
  const edges = screen.getAllByTestId('shell-safe-area').map((n) => n.props.accessibilityLabel);
  expect(edges).toContain('top');
  expect(edges).toContain('left,right,bottom');
  expect(edges).not.toContain('top,left,right,bottom');
});
