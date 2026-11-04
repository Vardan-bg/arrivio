import { Image, type ImageProps } from 'expo-image';

/** Expo's web img uses accessibilityLabel for alt, including an empty label. */
export function DecorativeImage(props: ImageProps) {
  return <Image {...props} accessible={false} alt="" accessibilityLabel="" />;
}
