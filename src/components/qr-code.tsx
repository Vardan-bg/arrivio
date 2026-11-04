import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';

/**
 * Renders a QR code as a data URL. `qrcode` is imported lazily so the library
 * stays out of the critical entry bundle; the component shows an empty box
 * until the chunk resolves. The code itself is visual — surrounding copy (the
 * confirmation code / check-in instructions) carries the same information, so
 * the image is decorative for assistive tech.
 */
export function QRCodeDisplay({ data, size = 200 }: { data: string; size?: number }) {
  const [uri, setUri] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void import('qrcode')
      .then((QRCode) => QRCode.toDataURL(data, { width: size, margin: 2 }))
      .then((value) => {
        if (active) setUri(value);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [data, size]);

  if (!uri) return <View style={{ width: size, height: size }} />;

  return (
    <Image
      source={{ uri }}
      style={{ width: size, height: size }}
      accessible={false}
      alt=""
    />
  );
}
