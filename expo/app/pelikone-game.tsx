import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Stack, useRouter } from 'expo-router';
import type { Href } from 'expo-router';
import { QrCode, ChevronRight } from 'lucide-react-native';

import Colors from '@/constants/colors';
import QrScannerModal from '@/components/QrScannerModal';
import { useGameSetup } from '@/app/game-setup-context';
import {
  getEntryContext,
  getLinkGames,
  PelikoneApiError,
  type LinkGame,
  type LinkGames,
} from '@/pelikone/api';
import { parseScorekeepingLink, type ScorekeepingLink } from '@/pelikone/links';
import { findPairedRoot, getAppToken, saveLinkToken } from '@/pelikone/storage';
import { gameInfoFromContext, playerOptionsFromContext } from '@/pelikone/sync';

function formatGameTime(raw: string | null): string {
  if (!raw) return '';
  // Pelikone sends local "YYYY-MM-DD HH:MM:SS".
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(raw);
  return match ? `${match[3]}.${match[2]}. ${match[4]}:${match[5]}` : raw;
}

function errorText(e: unknown): string {
  if (e instanceof PelikoneApiError) return e.message;
  return e instanceof Error ? e.message : 'Unknown error';
}

export default function PelikoneGameScreen() {
  const router = useRouter();
  const { startPelikoneGame } = useGameSetup();
  const [linkInput, setLinkInput] = useState<string>('');
  const [isScannerVisible, setIsScannerVisible] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [link, setLink] = useState<(ScorekeepingLink & { appToken: string }) | null>(null);
  const [linkGames, setLinkGames] = useState<LinkGames | null>(null);

  const openLink = useCallback(async (raw: string) => {
    const parsed = parseScorekeepingLink(raw);
    if (!parsed) {
      Alert.alert(
        'Not a scorekeeping link',
        "Scan the game's or the field's scorekeeping QR code, or paste a link like https://…/scorekeeper/?t=…",
      );
      return;
    }
    // The link's own root is used for the API; the pairing may differ by "www.".
    if (!(await findPairedRoot(parsed.root))) {
      Alert.alert(
        'Pelikone not paired',
        `Pair Upsi with ${parsed.root} first in Settings › Pelikone.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open settings', onPress: () => router.push('/pelikone-pair' as Href) },
        ],
      );
      return;
    }
    const appToken = await getAppToken(parsed.root);
    if (!appToken) {
      Alert.alert('Pelikone not paired', 'Pair Upsi with Pelikone again in Settings › Pelikone.');
      return;
    }

    setIsLoading(true);
    try {
      const games = await getLinkGames(parsed.root, appToken, parsed.linkToken);
      setLink({ ...parsed, appToken });
      setLinkGames(games);
    } catch (e) {
      Alert.alert('Could not open the link', errorText(e));
    } finally {
      setIsLoading(false);
    }
  }, [router]);

  const chooseGame = useCallback(
    async (game: LinkGame) => {
      if (!link) return;
      setIsLoading(true);
      try {
        const ctx = await getEntryContext(link.root, link.appToken, link.linkToken, game.game_id);
        if (ctx.home.team_id === null || ctx.away.team_id === null) {
          Alert.alert('Teams not set', 'The teams of this game are not decided yet in Pelikone.');
          return;
        }
        if (ctx.retained?.forfeit && ctx.retained.forfeit !== 'none') {
          Alert.alert('Forfeit', 'This game is marked as a forfeit in Pelikone.');
          return;
        }

        const homeName = ctx.home.name ?? 'Home';
        const awayName = ctx.away.name ?? 'Away';
        const existing =
          ctx.result && (ctx.goals.length > 0 || ctx.result.home > 0 || ctx.result.away > 0)
            ? `\n\nPelikone already has a score for this game (${ctx.result.home}–${ctx.result.away}${ctx.result.state === 'final' ? ', final' : ''}). The scoresheet Upsi sends at the end of the game will replace it.`
            : '';

        const start = async () => {
          await saveLinkToken(link.root, ctx.game.game_id, link.linkToken);
          startPelikoneGame({
            info: gameInfoFromContext(link.root, ctx),
            homeName,
            awayName,
            home: playerOptionsFromContext(ctx, 'home'),
            away: playerOptionsFromContext(ctx, 'away'),
            startingOffence: ctx.metadata?.starting_offence ?? null,
          });
          router.back();
        };

        Alert.alert(
          'Use Pelikone mode?',
          `${homeName} – ${awayName}\n\nTeams and players come from Pelikone, which identifies every player by its own id. Player details can't be edited or added in Upsi; you only choose who is present. To change a player, change it in Pelikone and open the game again.${existing}`,
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Use Pelikone mode', onPress: () => void start() },
          ],
        );
      } catch (e) {
        Alert.alert('Could not open the game', errorText(e));
      } finally {
        setIsLoading(false);
      }
    },
    [link, router, startPelikoneGame],
  );

  const handleScanned = (data: string) => {
    setIsScannerVisible(false);
    // Let the scanner modal close before any alert is shown (iOS drops alerts
    // presented while a modal is dismissing).
    setTimeout(() => void openLink(data), 400);
  };

  const upcoming = linkGames?.upcoming;

  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{
          title: 'Pelikone game',
          headerTitleStyle: { fontWeight: '700' as const, color: Colors.dark },
          headerStyle: { backgroundColor: Colors.white },
          headerTintColor: Colors.dark,
        }}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.cardText}>
            Scan the game’s or the field’s scorekeeping QR code from Pelikone, or paste its link.
          </Text>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => setIsScannerVisible(true)}
            disabled={isLoading}
            testID="pelikone-game-scan"
          >
            <QrCode size={18} color={Colors.white} />
            <Text style={styles.primaryBtnText}>Scan scorekeeping QR code</Text>
          </TouchableOpacity>
          <View style={styles.pasteRow}>
            <TextInput
              style={styles.input}
              value={linkInput}
              onChangeText={setLinkInput}
              placeholder="https://…/scorekeeper/?t=…"
              placeholderTextColor={Colors.textTertiary}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              testID="pelikone-game-link"
            />
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={() => void openLink(linkInput)}
              disabled={isLoading}
              testID="pelikone-game-open"
            >
              <Text style={styles.secondaryBtnText}>Open</Text>
            </TouchableOpacity>
          </View>
        </View>

        {isLoading ? <ActivityIndicator style={styles.loading} color={Colors.primary} /> : null}

        {linkGames ? (
          <>
            <Text style={styles.sectionLabel}>GAMES</Text>
            {linkGames.games.length === 0 ? (
              <Text style={styles.emptyText}>
                {linkGames.available_from
                  ? `The link opens on the game day (${linkGames.available_from}).`
                  : 'The link covers no games right now.'}
                {upcoming
                  ? `\n${[upcoming.home && upcoming.away ? `${upcoming.home} – ${upcoming.away}` : null, upcoming.field, formatGameTime(upcoming.time)].filter(Boolean).join(' · ')}`
                  : ''}
              </Text>
            ) : (
              linkGames.games.map((game) => (
                <TouchableOpacity
                  key={game.game_id}
                  style={styles.gameRow}
                  onPress={() => void chooseGame(game)}
                  disabled={isLoading}
                  testID={`pelikone-game-${game.game_id}`}
                >
                  <View style={styles.gameText}>
                    <Text style={styles.gameTeams}>
                      {game.home.name ?? '?'} – {game.away.name ?? '?'}
                    </Text>
                    <Text style={styles.gameMeta}>
                      {[formatGameTime(game.time), game.field, game.pool?.name]
                        .filter(Boolean)
                        .join(' · ')}
                      {game.result?.home !== null && game.result?.away !== null && game.result
                        ? `  ·  ${game.result.home}–${game.result.away}`
                        : ''}
                    </Text>
                  </View>
                  <ChevronRight size={18} color={Colors.textSecondary} />
                </TouchableOpacity>
              ))
            )}
          </>
        ) : null}
      </ScrollView>

      <QrScannerModal
        visible={isScannerVisible}
        title="Scan scorekeeping code"
        hint="The game's or the field's scorekeeping QR code"
        onClose={() => setIsScannerVisible(false)}
        onScanned={handleScanned}
      />
    </View>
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
  pasteRow: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    flex: 1,
    fontSize: 15,
    color: Colors.dark,
    backgroundColor: Colors.gray100,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.gray200,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  secondaryBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.primary,
    paddingHorizontal: 16,
  },
  secondaryBtnText: {
    color: Colors.primary,
    fontSize: 15,
    fontWeight: '700' as const,
  },
  loading: {
    marginTop: 20,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700' as const,
    color: Colors.textSecondary,
    letterSpacing: 1,
    marginBottom: 10,
    marginTop: 24,
  },
  emptyText: {
    fontSize: 14,
    color: Colors.textSecondary,
    lineHeight: 21,
  },
  gameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.gray200,
    padding: 14,
    marginBottom: 10,
  },
  gameText: {
    flex: 1,
  },
  gameTeams: {
    fontSize: 15,
    fontWeight: '700' as const,
    color: Colors.dark,
  },
  gameMeta: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 3,
  },
});
