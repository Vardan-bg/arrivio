import Svg, { Path } from 'react-native-svg';

// Draw on a finer grid at an integer 2× scale: each pixel stays crisp while
// ears, muzzles, paws and tails have room to read at the actual card size.
const CAT = [
  [
    '#49372f',
    'M4 1h2v1h1v1h1v1h6V3h1V2h1V1h2v5h1v5h-1v2h-2v3h1v4h2v-1h1v-5h1v-1h2v1h1v6h-1v2h-3v1H4v-1H3v-2h1v-4h1v-3H4v-1H3V6h1z',
  ],
  [
    '#e6a65b',
    'M5 3h1v1h1v1h8V4h1V3h1v4h1v4h-1v1h-2v2H6v-2H5v-1H4V7h1z M6 14h8v2h1v4h2v2H5v-2H5v-4h1z M17 21h3v-1h1v-5h1v5h-1v1h-1v1h-3z',
  ],
  ['#b86d3c', 'M9 5h1v2H9z M12 5h1v2h-1z M5 16h2v1H5z M5 18h2v1H5z M14 17h1v3h-1z'],
  ['#efa4a0', 'M5 4h1v1h1v1H5z M16 4h1v2h-2V5h1z'],
  [
    '#fff0d6',
    'M8 10h6v1h2v1h-2v1H8v-1H6v-1h2z M9 16h3v4H9z M5 21h3v1H5z M12 21h3v1h-3z M21 15h1v2h-1z',
  ],
  [
    '#302d32',
    'M7 8h2v2H7z M13 8h2v2h-2z M10 10h2v1h-2z M11 11h1v1h-1z M1 10h3v1H1z M2 12h3v1H2z M18 10h3v1h-3z M17 12h3v1h-3z',
  ],
  ['#ffffff', 'M7 8h1v1H7z M13 8h1v1h-1z'],
  ['accent', 'M6 14h9v1H6z'],
  ['#f6cb61', 'M10 15h2v1h-2z'],
] as const;

const DOG = [
  [
    '#49372f',
    'M8 2h8v1h2v1h3v2h1v7h-1v1h-3v-1h-1v2h-1v3h1v2h2v-1h1v-2h2v1h1v3h-1v1h-4v1H5v-1H4v-3h1v-4h1v-2H5v1H2v-1H1V6h1V4h4V3h2z',
  ],
  [
    '#c88b50',
    'M8 3h8v1h1v2h1v5h-1v2h-2v2H7v-2H6V6h1V4h1z M7 15h7v3h1v3h2v1H6v-3h1z M17 21h3v-1h1v-2h1v3h-1v1h-4z',
  ],
  ['#865438', 'M3 5h3v6H5v2H3v-1H2V7h1z M18 5h2v2h1v5h-1v1h-2z M7 7h3v3H7z M14 17h1v4h-1z'],
  ['#ffe9c6', 'M11 4h2v6h3v3h-2v1H9v-1H7v-3h4z M9 17h3v3H9z M6 21h3v1H6z M12 21h3v1h-3z'],
  ['#302d32', 'M8 8h2v2H8z M14 8h2v2h-2z M10 10h4v1h-1v1h-2v-1h-1z M9 12h2v1H9z M13 12h2v1h-2z'],
  ['#ffffff', 'M8 8h1v1H8z M14 8h1v1h-1z'],
  ['#ed9695', 'M11 12h2v2h-2z'],
  ['accent', 'M7 15h8v1H7z'],
  ['#f6cb61', 'M10 16h2v1h-2z'],
] as const;

export function OperationsPet({ dog = false, color }: { dog?: boolean; color: string }) {
  return (
    <Svg
      aria-hidden={true}
      pointerEvents="none"
      testID={dog ? 'operations-dog-art' : 'operations-cat-art'}
      width={48}
      height={48}
      viewBox="0 0 24 24"
    >
      {(dog ? DOG : CAT).map(([fill, d], i) => (
        <Path key={i} fill={fill === 'accent' ? color : fill} d={d} />
      ))}
    </Svg>
  );
}

/** Reuse the scene pets' faces, clipped above their bodies for compact rows. */
export function OperationsPetHead({ dog = false }: { dog?: boolean }) {
  return (
    <Svg
      aria-hidden
      pointerEvents="none"
      testID={dog ? 'operations-dog-head' : 'operations-cat-head'}
      width={18}
      height={14}
      viewBox="0 0 24 15"
      style={{ overflow: 'hidden' }}
    >
      {(dog ? DOG : CAT).map(([fill, d], i) => (
        <Path key={i} fill={fill === 'accent' ? '#e6a65b' : fill} d={d} />
      ))}
    </Svg>
  );
}
