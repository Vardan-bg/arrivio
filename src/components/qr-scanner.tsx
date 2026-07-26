import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';

import { Spacing } from '@/constants/theme';

export function QRScanner({ onScan, onClose }: { onScan: (data: string) => void; onClose: () => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);

  if (!permission) {
    return (
      <View style={styles.overlay}>
        <Text style={styles.text}>Requesting camera permission…</Text>
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={styles.overlay}>
        <Text style={styles.text}>Camera permission not granted</Text>
        <Pressable style={styles.btn} onPress={requestPermission}>
          <Text style={styles.btnText}>Grant Permission</Text>
        </Pressable>
        <Pressable style={[styles.btn, { backgroundColor: '#6b7280' }]} onPress={onClose}>
          <Text style={styles.btnText}>Cancel</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.overlay}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={scanned ? undefined : (result) => {
          setScanned(true);
          onScan(result.data);
        }}
      />
      <Pressable style={styles.closeBtn} onPress={onClose}>
        <Text style={styles.closeText}>✕</Text>
      </Pressable>
      <View style={styles.viewfinder}>
        <View style={styles.viewfinderBorder} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: '#000', justifyContent: 'center', alignItems: 'center', zIndex: 999 },
  text: { color: '#fff', fontSize: 16, marginBottom: Spacing.two },
  btn: { backgroundColor: '#2563eb', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 8, marginTop: Spacing.one },
  btnText: { color: '#fff', fontWeight: '600' },
  closeBtn: { position: 'absolute', top: 60, right: 20, zIndex: 10, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.2)', justifyContent: 'center', alignItems: 'center' },
  closeText: { color: '#fff', fontSize: 22, fontWeight: '700' },
  viewfinder: { position: 'absolute', width: 250, height: 250, justifyContent: 'center', alignItems: 'center' },
  viewfinderBorder: { width: 250, height: 250, borderWidth: 2, borderColor: '#fff', borderRadius: 16, opacity: 0.5 },
});
