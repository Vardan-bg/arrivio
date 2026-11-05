import { Linking, Platform, Pressable as NativePressable, type PressableProps } from 'react-native';
import { router } from 'expo-router';

export type AppPressableProps = PressableProps & {
  /** Navigation keeps the same pressable layout while exposing a real anchor on web. */
  href?: string;
  replace?: boolean;
  target?: '_blank' | '_self';
  rel?: string;
};

/**
 * Pressable that NativeWind must leave alone.
 *
 * NativeWind maps `className` to `style` on Pressable, and react-native-css-interop
 * treats a `style` prop on that mapping as an inline style: when the prop is the
 * `(state) => style` function form it spreads the function into `{}` and replaces
 * the prop, so every layout style is dropped on native (web is unaffected). That
 * stacked the home navigation icon above its label. No Pressable in this app uses
 * `className`, so skip the interop and let React Native resolve the function form.
 */
export function Pressable({ href, replace, target, rel, onPress, ...props }: AppPressableProps) {
  const role =
    href && (!props.accessibilityRole || props.accessibilityRole === 'button')
      ? 'link'
      : props.accessibilityRole;
  const external = !!href && /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href);
  const handlePress: PressableProps['onPress'] = (event) => {
    if (props.disabled) return;
    if (!href) {
      onPress?.(event);
      return;
    }
    if (event?.defaultPrevented) return;
    if (Platform.OS === 'web') {
      const click = (event ?? {}) as unknown as {
        button?: number;
        metaKey?: boolean;
        ctrlKey?: boolean;
        shiftKey?: boolean;
        altKey?: boolean;
      };
      // Leave new-tab/window clicks entirely to the browser, including any
      // companion callback (e.g. closing a menu or switching the current role).
      if (
        target === '_blank' ||
        (click.button != null && click.button !== 0) ||
        click.metaKey ||
        click.ctrlKey ||
        click.shiftKey ||
        click.altKey
      )
        return;
    }
    onPress?.(event);
    if (event?.defaultPrevented) return;
    if (external) {
      if (Platform.OS !== 'web') void Linking.openURL(href);
      return;
    }
    event?.preventDefault();
    if (replace) router.replace(href as never);
    else router.push(href as never);
  };
  // RN Web's Pressable forwards href to View, which renders an <a>. Removing
  // href while disabled also blocks context-menu/middle-click navigation.
  const webLink =
    Platform.OS === 'web' && href && !props.disabled
      ? {
          href,
          hrefAttrs: {
            target,
            rel: rel ?? (target === '_blank' ? 'noopener noreferrer' : undefined),
          },
        }
      : {};
  const state =
    Platform.OS === 'web' && role === 'link'
      ? { ...props.accessibilityState, selected: undefined }
      : props.accessibilityState;
  return (
    <NativePressable
      {...props}
      {...webLink}
      accessibilityRole={role}
      accessibilityState={state}
      {...(Platform.OS === 'web' && role === 'link' && props.accessibilityState?.selected
        ? { 'aria-current': 'page' }
        : {})}
      onPress={handlePress}
      cssInterop={false}
    />
  );
}
