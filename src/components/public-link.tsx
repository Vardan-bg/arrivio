import { createElement, type ReactNode } from 'react';
import { Platform, Pressable, type StyleProp, type ViewStyle } from 'react-native';
import { router } from 'expo-router';

/**
 * Internal link for public navigation. On web it renders a **real `<a href>`**
 * (so search crawlers can follow it and pass link equity) while intercepting
 * the click for client-side navigation; on native it is a plain Pressable.
 *
 * Use this instead of a `Pressable` + `router.push` for links to public pages.
 */
export function PublicLink({
  href,
  children,
  style,
  label,
}: {
  href: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  label?: string;
}) {
  if (Platform.OS === 'web') {
    return createElement(
      'a',
      {
        href,
        'aria-label': label,
        style: { textDecoration: 'none', color: 'inherit', display: 'block' },
        onClick: (event: {
          preventDefault: () => void;
          metaKey?: boolean;
          ctrlKey?: boolean;
          shiftKey?: boolean;
          altKey?: boolean;
        }) => {
          // Let modifier-clicks (new tab/window) behave natively.
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          router.push(href as never);
        },
      },
      children,
    );
  }
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      style={style}
      onPress={() => router.push(href as never)}
    >
      {children}
    </Pressable>
  );
}
