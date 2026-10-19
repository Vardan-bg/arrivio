/** Match CSS background-position for native repeating image patterns. */
export function coverTileLayout(
  width: number,
  height: number,
  sourceWidth: number,
  sourceHeight: number,
  tileWidth: number,
  repeat: 'repeat' | 'repeat-x' | 'repeat-y',
  positionX: number,
  positionY: number,
) {
  const tileHeight = (tileWidth * sourceHeight) / sourceWidth;
  const x = ((width - tileWidth) * positionX) / 100;
  const y = ((height - tileHeight) * positionY) / 100;
  const repeatX = repeat !== 'repeat-y';
  const repeatY = repeat !== 'repeat-x';
  return {
    patternX: repeatX ? x : 0,
    patternY: repeatY ? y : 0,
    patternWidth: repeatX ? tileWidth : width,
    patternHeight: repeatY ? tileHeight : height,
    imageX: repeatX ? 0 : x,
    imageY: repeatY ? 0 : y,
    tileWidth,
    tileHeight,
  };
}
