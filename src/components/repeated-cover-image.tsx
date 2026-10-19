import { useEffect, useId, useState } from 'react';
import {
  Image as NativeImage,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Svg, { Defs, Image, Pattern, Rect } from 'react-native-svg';
import { EntityCover } from '@/components/entity-cover';
import { coverTileLayout } from '@/lib/cover-image-layout';

export type RepeatedCoverImageProps = {
  uri: string;
  tileWidth: number;
  repeat: 'repeat' | 'repeat-x' | 'repeat-y';
  positionX: number;
  positionY: number;
  style: StyleProp<ViewStyle>;
};

/** Native pattern tiling matches the web CSS background, including one-axis repeats. */
export function RepeatedCoverImage({
  uri,
  tileWidth,
  repeat,
  positionX,
  positionY,
  style,
}: RepeatedCoverImageProps) {
  const patternId = `cover-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [bounds, setBounds] = useState({ width: 0, height: 0 });
  const [source, setSource] = useState<{ uri: string; width: number; height: number } | null>(null);
  useEffect(() => {
    let active = true;
    void NativeImage.getSize(uri)
      .then((size) => {
        if (active && size.width > 0 && size.height > 0) setSource({ uri, ...size });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [uri]);
  const tile =
    source?.uri === uri && bounds.width > 0 && bounds.height > 0
      ? coverTileLayout(
          bounds.width,
          bounds.height,
          source.width,
          source.height,
          tileWidth,
          repeat,
          positionX,
          positionY,
        )
      : null;
  return (
    <View
      testID="repeated-cover-image"
      accessible={false}
      onLayout={(event) => setBounds(event.nativeEvent.layout)}
      style={[style, { overflow: 'hidden' }]}
    >
      {tile ? (
        <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} accessible={false}>
          <Defs>
            <Pattern
              id={patternId}
              x={tile.patternX}
              y={tile.patternY}
              width={tile.patternWidth}
              height={tile.patternHeight}
              patternUnits="userSpaceOnUse"
              viewBox={`0 0 ${tile.patternWidth} ${tile.patternHeight}`}
              preserveAspectRatio="none"
            >
              <Image
                testID="cover-repeat-tile"
                href={{ uri }}
                x={tile.imageX}
                y={tile.imageY}
                width={tile.tileWidth}
                height={tile.tileHeight}
                preserveAspectRatio="none"
              />
            </Pattern>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${patternId})`} />
        </Svg>
      ) : (
        <EntityCover uri={uri} contentFit="contain" style={StyleSheet.absoluteFill} />
      )}
    </View>
  );
}
