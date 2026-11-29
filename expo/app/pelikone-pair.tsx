import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Stack } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { QrCode, Trash2 } from 'lucide-react-native';

import Colors from '@/constants/colors';
import QrScannerModal from '@/components/QrScannerModal';
import { checkConnection, PelikoneApiError } from '@/pelikone/api';
import { normalizeRoot, parsePairingLink } from '@/pelikone/links';
import { listServers, removeServer, saveServer, type PairedServer } from '@/pelikone/storage';

export default function PelikonePairScreen() {
  const headerHeight = useHeaderHeight();
  const [servers, setServers] = useState<PairedServer[]>([]);
  const [rootInput, setRootInput] = useState<string>('');
  const [tokenInput, setTokenInput] = useState<string>('');
  const [isScannerVisible, setIsScannerVisible] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  useEffect(() => {
    void listServers().then(setServers);
  }, []);

  const pair = useCallback(async (rawRoot: string, rawToken: string) => {
    const root = normalizeRoot(rawRoot);
    const token = rawToken.trim();
    if (!root) {
      Alert.alert('Invalid address', 'Enter the Pelikone address starting with https://.');
      return;
    }
    if (!token) {
      Alert.alert('Missing token', 'Enter the app token from Pelikone.');
      return;
    }
    setIsSaving(true);
    try {
      await checkConnection(root, token);
      const next = await saveServer(root, token);
      setServers(next);
      setRootInput('');
      setTokenInput('');
      Alert.alert('Paired', `Upsi is now paired with ${root}.`);
    } catch (e) {
      const message =
        e instanceof PelikoneApiError ? e.message : e instanceof Error ? e.message : 'Unknown error';
      Alert.alert('Pairing failed', message);
    } finally {
      setIsSaving(false);
    }
  }, []);

  // A pasted setup link fills in both fields.
  const handleRootChange = (text: string) => {
    const link = parsePairingLink(text);
    if (link) {
      setRootInput(link.root);
      setTokenInput(link.token);
      return;
    }
    setRootInput(text);
  };

  const handleScanned = (data: string) => {
    setIsScannerVisible(false);
    // Let the scanner modal close before any alert is shown.
    setTimeout(() => handleScannedText(data), 400);
  };

  const handleScannedText = (data: string) => {
    const link = parsePairingLink(data);
    if (!link) {
      Alert.alert(
        'Not a setup code',
        "That QR code is not Pelikone's app setup code. Open 'Scorekeeping app' in Pelikone's menu and scan the code shown there.",
      );
      return;
    }
    void pair(link.root, link.token);
  };

  const handleRemove = (server: PairedServer) => {
    Alert.alert('Forget Pelikone?', `Remove the pairing with ${server.root} from this phone?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          void removeServer(server.root).then(setServers);
        },
      },
    ]);
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? headerHeight : 0}
    >
      <Stack.Screen
        options={{
          title: 'Pelikone',
          headerTitleStyle: { fontWeight: '700' as const, color: Colors.dark },
          headerStyle: { backgroundColor: Colors.white },
          headerTintColor: Colors.dark,
        }}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.intro}>
          Pair Upsi with Pelikone once. Then open a game by scanning its scorekeeping QR code, and
          Upsi sends the scoresheet to Pelikone when the game ends.
        </Text>

        <Text style={styles.sectionLabel}>PAIRED</Text>
        {servers.length === 0 ? (
          <Text style={styles.emptyText}>Not paired with any Pelikone yet.</Text>
        ) : (
          servers.map((server) => (
            <View key={server.root} style={styles.serverRow} testID="pelikone-server-row">
              <View style={styles.serverText}>
                <Text style={styles.serverRoot}>{server.root}</Text>
                <Text style={styles.serverMeta}>
                  Paired {new Date(server.pairedAt).toLocaleDateString()}
                </Text>
              </View>
              <TouchableOpacity onPress={() => handleRemove(server)} style={styles.iconBtn}>
                <Trash2 size={18} color={Colors.danger} />
              </TouchableOpacity>
            </View>
          ))
        )}

        <Text style={styles.sectionLabel}>PAIR</Text>
        <View style={styles.card}>
          <Text style={styles.cardText}>
            In Pelikone, log in and open “Scorekeeping app” from the menu. Create a token there and
            scan its QR code.
          </Text>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => setIsScannerVisible(true)}
            disabled={isSaving}
            testID="pelikone-pair-scan"
          >
            <QrCode size={18} color={Colors.white} />
            <Text style={styles.primaryBtnText}>Scan setup QR code</Text>
          </TouchableOpacity>

          <Text style={[styles.cardText, styles.orText]}>
            Or paste the setup link, or enter the address and the token:
          </Text>
          <TextInput
            style={styles.input}
            value={rootInput}
            onChangeText={handleRootChange}
            placeholder="https://example.org/pelikone"
            placeholderTextColor={Colors.textTertiary}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            testID="pelikone-pair-root"
          />
          <TextInput
            style={styles.input}
            value={tokenInput}
            onChangeText={setTokenInput}
            placeholder="App token"
            placeholderTextColor={Colors.textTertiary}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            testID="pelikone-pair-token"
          />
          <TouchableOpacity
            style={[styles.secondaryBtn, isSaving && styles.disabled]}
            onPress={() => void pair(rootInput, tokenInput)}
            disabled={isSaving}
            testID="pelikone-pair-save"
          >
            {isSaving ? (
              <ActivityIndicator color={Colors.primary} />
            ) : (
              <Text style={styles.secondaryBtnText}>Pair</Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>

      <QrScannerModal
        visible={isScannerVisible}
        title="Scan setup code"
        hint="Pelikone › Scorekeeping app"
        onClose={() => setIsScannerVisible(false)}
        onScanned={handleScanned}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 40,
  },
  intro: {
    fontSize: 14,
    color: Colors.textSecondary,
    lineHeight: 21,
    marginBottom: 20,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700' as const,
    color: Colors.textSecondary,
    letterSpacing: 1,
    marginBottom: 10,
    marginTop: 8,
  },
  emptyText: {
    fontSize: 14,
    color: Colors.textTertiary,
    marginBottom: 16,
  },
  serverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.gray200,
    padding: 14,
    marginBottom: 10,
  },
  serverText: {
    flex: 1,
  },
  serverRoot: {
    fontSize: 15,
    fontWeight: '600' as const,
    color: Colors.dark,
  },
  serverMeta: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  iconBtn: {
    padding: 8,
  },
  card: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.gray200,
    padding: 18,
    gap: 12,
  },
  cardText: {
    fontSize: 14,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  orText: {
    marginTop: 8,
  },
  input: {
    fontSize: 15,
    color: Colors.dark,
    backgroundColor: Colors.gray100,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.gray200,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    borderRadius: 12,
    paddingVertical: 14,
  },
  primaryBtnText: {
    color: Colors.white,
    fontSize: 15,
    fontWeight: '700' as const,
  },
  secondaryBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.primary,
    paddingVertical: 12,
  },
  secondaryBtnText: {
    color: Colors.primary,
    fontSize: 15,
    fontWeight: '700' as const,
  },
  disabled: {
    opacity: 0.5,
  },
});
