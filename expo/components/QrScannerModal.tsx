import React, { useEffect, useRef } from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';

import Colors from '@/constants/colors';

type Props = {
  visible: boolean;
  title: string;
  hint?: string;
  onClose: () => void;
  /** Called once per opening with the scanned text. */
  onScanned: (data: string) => void;
};

export default function QrScannerModal({ visible, title, hint, onClose, onScanned }: Props) {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const handledRef = useRef(false);

  useEffect(() => {
    if (visible) {
      handledRef.current = false;
      if (permission && !permission.granted && permission.canAskAgain) {
        void requestPermission();
      }
    }
  }, [visible, permission, requestPermission]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.header}>
          <Text style={styles.title}>{title}</Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} testID="qr-scanner-close">
            <X size={22} color={Colors.white} />
          </TouchableOpacity>
        </View>

        {!permission ? (
          <View style={styles.center}>
            <ActivityIndicator color={Colors.white} />
          </View>
        ) : !permission.granted ? (
          <View style={styles.center}>
            <Text style={styles.message}>Upsi needs camera access to scan QR codes.</Text>
            {permission.canAskAgain ? (
              <TouchableOpacity style={styles.permissionBtn} onPress={() => void requestPermission()}>
                <Text style={styles.permissionBtnText}>Allow camera</Text>
              </TouchableOpacity>
            ) : (
              <Text style={styles.message}>Allow camera access for Upsi in the phone settings.</Text>
            )}
          </View>
        ) : (
          <View style={styles.cameraWrap}>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={(result) => {
                if (handledRef.current || !result.data) return;
                handledRef.current = true;
                onScanned(result.data);
              }}
            />
            <View style={styles.frame} pointerEvents="none" />
          </View>
        )}

        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.dark,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  title: {
    color: Colors.white,
    fontSize: 18,
    fontWeight: '700' as const,
  },
  closeBtn: {
    padding: 6,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 16,
  },
  message: {
    color: Colors.white,
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
  },
  permissionBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  permissionBtnText: {
    color: Colors.white,
    fontWeight: '700' as const,
  },
  cameraWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  frame: {
    width: 240,
    height: 240,
    borderWidth: 3,
    borderColor: Colors.white,
    borderRadius: 20,
  },
  hint: {
    color: Colors.gray300,
    fontSize: 14,
    textAlign: 'center',
    paddingHorizontal: 24,
    paddingVertical: 16,
    lineHeight: 20,
  },
});
