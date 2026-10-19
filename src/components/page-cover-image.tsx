import type { StyleProp, ViewStyle } from 'react-native';
import { EntityCover } from '@/components/entity-cover';
import { RepeatedCoverImage } from '@/components/repeated-cover-image';
import type { CoverImageOptions } from '@/lib/attendance-page';

export function PageCoverImage({
  uri,
  category,
  options = {},
  style,
}: {
  uri?: string | null;
  category?: string | null;
  options?: CoverImageOptions;
  style: StyleProp<ViewStyle>;
}) {
  if (uri && options.fit === 'repeat')
    return (
      <RepeatedCoverImage
        uri={uri}
        style={style}
        tileWidth={options.tileWidth ?? 128}
        repeat={options.repeat ?? 'repeat'}
        positionX={options.positionX ?? 50}
        positionY={options.positionY ?? 50}
      />
    );
  return (
    <EntityCover
      uri={uri}
      category={category}
      size="lg"
      style={style}
      contentFit={options.fit === 'repeat' ? 'cover' : (options.fit ?? 'cover')}
      contentPosition={{ left: `${options.positionX ?? 50}%`, top: `${options.positionY ?? 50}%` }}
    />
  );
}
