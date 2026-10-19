import { Pressable as NativePressable, type PressableProps } from 'react-native';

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
export function Pressable(props: PressableProps) {
  return <NativePressable {...props} cssInterop={false} />;
}
