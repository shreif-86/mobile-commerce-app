import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import {
  BarcodeScanningResult,
  CameraView,
  useCameraPermissions,
} from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../src/lib/supabase';
import { useTheme } from '../src/contexts/ThemeContext';

// Feature #18: Barcode / QR Scanner using expo-camera with duplicate-scan ref lock
export default function ScannerScreen() {
  const { colors } = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [lookingUp, setLookingUp] = useState(false);

  // Ref lock prevents duplicate queries while a barcode lookup is already running
  const scanLockRef = useRef(false);

  const handleRequestPermission = async () => {
    try {
      await requestPermission();
    } catch (err: any) {
      Alert.alert(
        'Camera Error',
        err?.message ?? 'Unable to request camera permissions.'
      );
    }
  };

  const handleBarcodeScanned = async (result: BarcodeScanningResult) => {
    if (scanLockRef.current) return;
    scanLockRef.current = true;
    setLookingUp(true);

    try {
      const scannedCode = result.data?.trim();
      if (!scannedCode) {
        scanLockRef.current = false;
        setLookingUp(false);
        return;
      }

      const { data: product, error } = await supabase
        .from('products')
        .select('id, name')
        .eq('barcode', scannedCode)
        .maybeSingle();

      if (error) {
        Alert.alert('Lookup Failed', error.message, [
          {
            text: 'Scan Again',
            onPress: () => {
              scanLockRef.current = false;
            },
          },
        ]);
        return;
      }

      if (!product) {
        Alert.alert(
          'Product Not Found',
          `No product matched barcode "${scannedCode}".`,
          [
            {
              text: 'Scan Again',
              onPress: () => {
                scanLockRef.current = false;
              },
            },
          ]
        );
        return;
      }

      router.replace(`/product/${product.id}`);
    } catch (err: any) {
      Alert.alert('Scanner Error', err?.message ?? 'Failed to process scan.', [
        {
          text: 'OK',
          onPress: () => {
            scanLockRef.current = false;
          },
        },
      ]);
    } finally {
      setLookingUp(false);
    }
  };

  if (!permission) {
    return (
      <View style={[styles.centerBox, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ color: colors.subtext, marginTop: 8 }}>
          Checking camera permission...
        </Text>
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={[styles.centerBox, { backgroundColor: colors.background }]}>
        <Ionicons name="camera-outline" size={56} color={colors.subtext} />
        <Text style={[styles.title, { color: colors.text }]}>
          Camera Access Required
        </Text>
        <Text style={[styles.subtitle, { color: colors.subtext }]}>
          Allow camera permission to scan product QR codes and EAN-13 barcodes.
        </Text>
        <TouchableOpacity
          onPress={handleRequestPermission}
          style={[styles.btn, { backgroundColor: colors.primary }]}
        >
          <Text style={styles.btnText}>Grant Permission</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{
          barcodeTypes: ['qr', 'ean13'],
        }}
        onBarcodeScanned={handleBarcodeScanned}
      />

      <View style={styles.overlay}>
        <View style={styles.scanFrame} />
        <View style={styles.captionBox}>
          {lookingUp ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.captionText}>
              Point camera at a QR or EAN-13 barcode
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 14,
    textAlign: 'center',
  },
  btn: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
  },
  btnText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
  },
  scanFrame: {
    width: 240,
    height: 180,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  captionBox: {
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
  },
  captionText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
});
