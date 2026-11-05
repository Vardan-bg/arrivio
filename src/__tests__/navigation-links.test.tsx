import { fireEvent, render } from '@testing-library/react-native';
import { Linking, Platform, Text } from 'react-native';
import { router } from 'expo-router';
import { Pressable } from '@/components/ui/pressable';
import { Button } from '@/components/button';
import { AuthLinks, AuthTabs } from '@/components/auth-screen';
import { PremiumButton } from '@/components/premium';
import { Colors } from '@/constants/theme';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn() } }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const originalOS = Platform.OS;
function click(extra = {}) {
  return {
    button: 0,
    defaultPrevented: false,
    preventDefault: jest.fn(function (this: { defaultPrevented: boolean }) {
      this.defaultPrevented = true;
    }),
    ...extra,
  };
}
afterEach(() => {
  Platform.OS = originalOS;
  jest.clearAllMocks();
});

it('exposes href on web without changing button styles, including pressed feedback', async () => {
  Platform.OS = 'web';
  const ui = await render(
    <>
      <Button testID="action" title="Save" variant="secondary" />
      <Button
        testID="link"
        title="Plans"
        variant="secondary"
        href="/hy/account/subscription?kind=owner"
      />
    </>,
  );
  expect(ui.getByTestId('link').props.href).toBe('/hy/account/subscription?kind=owner');
  expect(ui.getByRole('link', { name: 'Plans' }).props.style).toEqual(
    ui.getByTestId('action').props.style,
  );
  await fireEvent(ui.getByTestId('link'), 'pressIn');
  expect(ui.getByTestId('link')).toHaveStyle({
    backgroundColor: Colors.light.buttonPressedBackground,
  });
});

it('runs companion actions and navigates once for an ordinary click or keyboard activation', async () => {
  Platform.OS = 'web';
  const closeMenu = jest.fn();
  const ui = await render(
    <Pressable testID="link" href="/es/owner" replace onPress={closeMenu}>
      <Text>Business</Text>
    </Pressable>,
  );
  const event = click({ detail: 0 });
  await fireEvent.press(ui.getByTestId('link'), event);
  expect(closeMenu).toHaveBeenCalledTimes(1);
  expect(event.preventDefault).toHaveBeenCalledTimes(1);
  expect(router.replace).toHaveBeenCalledWith('/es/owner');
  expect(router.push).not.toHaveBeenCalled();
});

it.each([
  { ctrlKey: true },
  { metaKey: true },
  { shiftKey: true },
  { altKey: true },
  { button: 1 },
  { button: 2 },
  { defaultPrevented: true },
])('leaves browser gestures untouched (%j)', async (extra) => {
  Platform.OS = 'web';
  const sideEffect = jest.fn();
  const ui = await render(<Button title="Open" href="/en/events/1" onPress={sideEffect} />);
  const event = click(extra);
  await fireEvent.press(ui.getByRole('link'), event);
  expect(sideEffect).not.toHaveBeenCalled();
  expect(event.preventDefault).not.toHaveBeenCalled();
  expect(router.push).not.toHaveBeenCalled();
});

it.each([{ disabled: true }, { loading: true }])(
  'removes the destination while unavailable (%j)',
  async (props) => {
    Platform.OS = 'web';
    const ui = await render(<Button testID="link" title="Open" href="/en/owner" {...props} />);
    expect(ui.getByTestId('link').props.href).toBeUndefined();
    await fireEvent.press(ui.getByTestId('link'), click());
    expect(router.push).not.toHaveBeenCalled();
  },
);

it('allows a companion handler to cancel navigation', async () => {
  Platform.OS = 'web';
  const ui = await render(
    <Button title="Open" href="/en/owner" onPress={(event) => event.preventDefault()} />,
  );
  await fireEvent.press(ui.getByRole('link'), click());
  expect(router.push).not.toHaveBeenCalled();
});

it('preserves external anchors and new-window attributes on web', async () => {
  Platform.OS = 'web';
  const ui = await render(
    <Button title="Share" href="https://example.com/share" target="_blank" />,
  );
  const link = ui.getByRole('link');
  expect(link.props.hrefAttrs).toEqual({ target: '_blank', rel: 'noopener noreferrer' });
  const event = click();
  await fireEvent.press(link, event);
  expect(event.preventDefault).not.toHaveBeenCalled();
  expect(router.push).not.toHaveBeenCalled();
});

it.each(['ios', 'android'] as const)(
  'keeps native navigation and external URL handling on %s',
  async (os) => {
    Platform.OS = os;
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const ui = await render(
      <>
        <Button title="Queue" href="/hy/queues/1" />
        <Button title="Email" href="mailto:hello@example.com" />
      </>,
    );
    await fireEvent.press(ui.getByRole('link', { name: 'Queue' }));
    expect(router.push).toHaveBeenCalledWith('/hy/queues/1');
    await fireEvent.press(ui.getByRole('link', { name: 'Email' }));
    expect(openURL).toHaveBeenCalledWith('mailto:hello@example.com');
    openURL.mockRestore();
  },
);

it('passes auth and premium destinations through while retaining action-only controls', async () => {
  Platform.OS = 'web';
  const ui = await render(
    <>
      <AuthLinks
        items={[
          { label: 'Recover', href: '/es/forgot-password' },
          { label: 'Sign out', onPress: jest.fn() },
        ]}
      />
      <AuthTabs
        tabs={[
          {
            label: 'Business',
            active: false,
            href: '/es/owner/sign-in?redirect=%2Fes%2Fowner',
            replace: true,
          },
        ]}
      />
      <PremiumButton title="Analytics" href="/es/owner/analytics" />
    </>,
  );
  expect(ui.getByRole('link', { name: 'Recover' }).props.href).toBe('/es/forgot-password');
  expect(ui.getByRole('button', { name: 'Sign out' }).props.href).toBeUndefined();
  expect(ui.getByRole('tab', { name: 'Business' }).props.href).toContain('redirect=%2Fes%2Fowner');
  expect(ui.getByRole('link', { name: 'Analytics' }).props.href).toBe('/es/owner/analytics');
});
