import { View } from 'react-native';
import type { RepeatedCoverImageProps } from './repeated-cover-image';

/** CSS tiles render in static HTML too; no post-load measurements are needed on web. */
export function RepeatedCoverImage({
  uri,
  tileWidth,
  repeat,
  positionX,
  positionY,
  style,
}: RepeatedCoverImageProps) {
  return (
    <View testID="repeated-cover-image" accessible={false} style={[style, { overflow: 'hidden' }]}>
      <div
        aria-hidden
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundImage: `url(${JSON.stringify(uri)})`,
          backgroundSize: `${tileWidth}px auto`,
          backgroundRepeat: repeat,
          backgroundPosition: `${positionX}% ${positionY}%`,
        }}
      />
    </View>
  );
}
