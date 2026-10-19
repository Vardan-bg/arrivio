import 'react-native';

declare module 'react-native' {
  interface PressableProps {
    /**
     * NativeWind JSX-runtime escape hatch: when false, the element is rendered
     * as a plain React Native component without css interop.
     */
    cssInterop?: boolean;
  }
}
