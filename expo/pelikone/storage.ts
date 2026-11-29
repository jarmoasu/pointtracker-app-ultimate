// Paired Pelikone installations and their secrets.
//
// The list of paired roots lives in AsyncStorage; the app tokens and the
// scorekeeping link tokens live in SecureStore (Keychain / Keystore). On web,
// where SecureStore is not available, AsyncStorage is used instead.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { sameRoot } from '@/pelikone/links';

export interface PairedServer {
  root: string;
  pairedAt: string;
}

const SERVERS_KEY = 'pointtracker.pelikoneServers.v1';

// SecureStore keys allow only [A-Za-z0-9._-]; a short hash keeps them unique per root.
function hashRoot(root: string): string {
  let h = 5381;
  for (let i = 0; i < root.length; i += 1) {
    h = ((h << 5) + h + root.charCodeAt(i)) >>> 0;
  }
  return h.toString(16);
}

const appTokenKey = (root: string) => `pelikone_app_${hashRoot(root)}`;
const linkTokenKey = (root: string, gameId: number) => `pelikone_link_${hashRoot(root)}_${gameId}`;

async function secureGet(key: string): Promise<string | null> {
  if (Platform.OS === 'web') return AsyncStorage.getItem(key);
  return SecureStore.getItemAsync(key);
}

async function secureSet(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function secureDelete(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export async function listServers(): Promise<PairedServer[]> {
  try {
    const raw = await AsyncStorage.getItem(SERVERS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((s): s is PairedServer => s && typeof s.root === 'string')
      : [];
  } catch {
    return [];
  }
}

export async function saveServer(root: string, appToken: string): Promise<PairedServer[]> {
  const existing = await listServers();
  // Pairing again, also with or without "www.", replaces the earlier pairing.
  await Promise.all(
    existing
      .filter((s) => s.root !== root && sameRoot(s.root, root))
      .map((s) => secureDelete(appTokenKey(s.root))),
  );
  await secureSet(appTokenKey(root), appToken);
  const servers = existing.filter((s) => !sameRoot(s.root, root));
  const next = [{ root, pairedAt: new Date().toISOString() }, ...servers];
  await AsyncStorage.setItem(SERVERS_KEY, JSON.stringify(next));
  return next;
}

export async function removeServer(root: string): Promise<PairedServer[]> {
  await secureDelete(appTokenKey(root));
  const next = (await listServers()).filter((s) => s.root !== root);
  await AsyncStorage.setItem(SERVERS_KEY, JSON.stringify(next));
  return next;
}

/** The paired root for a root from a link; "www." differences are ignored. */
export async function findPairedRoot(root: string): Promise<string | null> {
  const servers = await listServers();
  return (servers.find((s) => s.root === root) ?? servers.find((s) => sameRoot(s.root, root)))?.root ?? null;
}

export async function getAppToken(root: string): Promise<string | null> {
  const paired = await findPairedRoot(root);
  return paired ? secureGet(appTokenKey(paired)) : null;
}

export async function saveLinkToken(root: string, gameId: number, linkToken: string): Promise<void> {
  await secureSet(linkTokenKey(root, gameId), linkToken);
}

export async function getLinkToken(root: string, gameId: number): Promise<string | null> {
  return secureGet(linkTokenKey(root, gameId));
}

export async function deleteLinkToken(root: string, gameId: number): Promise<void> {
  await secureDelete(linkTokenKey(root, gameId));
}
