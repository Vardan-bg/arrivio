import { createElement, type ReactNode } from 'react';
import { Platform, Pressable } from 'react-native';
import { router } from 'expo-router';

/**
 * Internal link for public navigation. On web it renders a **real `<a href>`**
 * (so search crawlers can follow it and pass link equity) while intercepting
 * the click for client-side navigation; on native it is a plain Pressable.
 *
 * The link itself carries no styling — a raw `<a>` cannot take React Native
 * style props, so a `style` here would be silently ignored on web. Style the
 * content instead (the chip/card `ThemedView`), as `EventCard`/`ServiceCard` do,
 * so both platforms look the same.
 *
 * `replace` is for links that must not stack history (the header logo's
 * "go home"): it pops back to the target when that screen is already in the
 * stack and falls back to replacing the current route otherwise. The screen
 * left behind therefore has no back entry either way.
 */
export function PublicLink({
  href,
  children,
  label,
  replace,
  onPress,
}: {
  href: string;
  children: ReactNode;
  label?: string;
  replace?: boolean;
  /** Ordinary same-tab activation only; modifier-clicks stay native. */
  onPress?: () => void;
}) {
  const navigate = () => {
    onPress?.();
    if (replace) router.dismissTo(href as never);
    else router.push(href as never);
  };
  if (Platform.OS === 'web') {
    return createElement(
      'a',
      {
        href,
        // On web the visible anchor content *is* the accessible name. Setting a
        // shorter aria-label here made cards fail label-content-name-mismatch
        // (the label omitted venue/org/price visible inside the link). The
        // visible text is also what crawlers use, so keep `label` native-only.
        style: { textDecoration: 'none', color: 'inherit', display: 'block' },
        onClick: (event: {
          preventDefault: () => void;
          metaKey?: boolean;
          ctrlKey?: boolean;
          shiftKey?: boolean;
          altKey?: boolean;
          button?: number;
          defaultPrevented?: boolean;
        }) => {
          // Let modifier-clicks (new tab/window) behave natively.
          if (
            event.defaultPrevented ||
            (event.button != null && event.button !== 0) ||
            event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
          ) return;
          event.preventDefault();
          navigate();
        },
      },
      children,
    );
  }
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={navigate}>
      {children}
    </Pressable>
  );
}
