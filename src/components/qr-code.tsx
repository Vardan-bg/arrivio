import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import * as QRCode from 'qrcode';

export function QRCodeDisplay({ data, size = 200 }: { data: string; size?: number }) {
  const [uri, setUri] = useState<string | null>(null);

  useEffect(() => {
    QRCode.toDataURL(data, { width: size, margin: 2 }).then(setUri).catch(() => {});
  }, [data, size]);

  if (!uri) return <View style={{ width: size, height: size }} />;

  return <Image source={{ uri }} style={{ width: size, height: size }} />;
}
