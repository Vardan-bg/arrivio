import { useId } from 'react';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';

/**
 * The attnd.io mark (the "a" loop). Vector, so it scales and can be tinted:
 * `gradient` renders the brand teal→green gradient (used for the home icon),
 * otherwise it is filled with `color` (used as a premium-feature glyph).
 */
const LOGO_PATH =
  'M247.940 82.977 C 214.308 86.520,192.333 120.971,203.453 152.722 C 215.414 186.874,262.499 199.451,276.474 172.226 C 278.101 169.058,277.908 169.090,279.422 171.735 C 282.519 177.144,287.831 181.581,293.353 183.369 C 294.273 183.667,294.818 184.132,295.130 184.887 C 297.815 191.367,308.673 190.683,310.685 183.907 C 313.344 174.955,301.936 168.383,296.261 175.597 L 295.531 176.526 293.757 175.627 C 288.233 172.828,284.922 168.179,283.223 160.842 C 282.826 159.126,282.598 154.876,282.392 145.376 C 282.030 128.658,281.298 125.378,276.381 118.448 C 268.010 106.650,250.603 103.312,237.757 111.041 C 220.759 121.268,218.869 147.247,234.203 159.896 C 244.512 168.399,260.535 168.642,270.701 160.450 C 271.924 159.465,272.984 158.658,273.056 158.658 C 273.247 158.658,272.263 162.789,271.598 164.781 C 267.068 178.353,254.874 182.922,238.072 177.342 C 207.524 167.198,198.112 128.147,220.480 104.359 C 243.903 79.450,285.097 88.849,295.786 121.541 C 297.532 126.878,297.735 128.578,297.922 139.372 L 298.101 149.743 296.988 150.733 C 290.923 156.133,297.374 166.068,304.765 162.710 C 309.700 160.468,310.592 153.431,306.331 150.359 C 305.732 149.927,305.672 149.210,305.672 142.483 C 305.672 134.677,305.270 129.323,304.347 124.827 C 298.939 98.471,274.311 80.199,247.940 82.977 M260.126 115.314 C 275.910 120.775,279.918 143.230,267.024 153.961 C 251.996 166.467,229.936 154.955,231.221 135.277 C 232.195 120.371,246.395 110.563,260.126 115.314';

/** Cropped to the mark's bounds so it fills the box without the source padding. */
const VIEWBOX = '184 72 138 120';
const RATIO = 120 / 138;

type Props = {
  size?: number;
  color?: string;
  gradient?: boolean;
  /** Stable DOM id for the header mark (brand/logo discovery heuristics). */
  id?: string;
};

export function AttndioLogo({ size = 24, color = '#000', gradient = false, id }: Props) {
  // Router screens stay mounted when hidden. A shared SVG id can resolve to a
  // hidden screen's gradient and leave every visible brand mark unpainted.
  const gradientId = `attndio-${useId().replace(/:/g, '')}`;
  return (
    <Svg
      width={size}
      height={size * RATIO}
      viewBox={VIEWBOX}
      id={id}
      accessibilityRole="image"
      accessibilityLabel="attnd.io logo"
    >
      {gradient && (
        <Defs>
          <LinearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#3FA9A0" />
            <Stop offset="0.5" stopColor="#4FCB74" />
            <Stop offset="1" stopColor="#8FE04A" />
          </LinearGradient>
        </Defs>
      )}
      <Path d={LOGO_PATH} fill={gradient ? `url(#${gradientId})` : color} fillRule="evenodd" />
    </Svg>
  );
}
