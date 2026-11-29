// Builds Pelikone's complete scoresheet document (PUT game-data) from a
// finished Upsi game. Pure: no I/O.
import type { GameData, RosterEntry, Side } from '@/pelikone/api';
import type { Game, GameEvent, PelikoneGameInfo, Player } from '@/types/game';

const OFFICIAL_SUFFIX = 'Upsi-app';

/** Pelikone's scorekeeper field: "<name> with Upsi-app", at most 50 characters. */
export function formatOfficial(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (!trimmed) return OFFICIAL_SUFFIX;
  const suffix = ` with ${OFFICIAL_SUFFIX}`;
  return `${trimmed.slice(0, 50 - suffix.length).trim()}${suffix}`;
}

export class GameDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GameDataError';
  }
}

function jerseyNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d{1,3}$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n <= 255 ? n : null;
}

// Players on Pelikone's defence sheet can't be deselected in game setup, so
// they are always among the selected players here.
function rosterFor(players: Player[]): RosterEntry[] {
  const out: RosterEntry[] = [];
  const seen = new Set<number>();
  players.forEach((player) => {
    if (typeof player.pelikoneId !== 'number' || seen.has(player.pelikoneId)) return;
    seen.add(player.pelikoneId);
    out.push({
      player_id: player.pelikoneId,
      number: jerseyNumber(player.number),
      captain: player.captain === true,
      spirit_captain: player.spiritCaptain === true,
    });
  });
  return out;
}

function findPlayer(
  players: Player[],
  id: string | undefined,
  number: string | undefined,
  name: string | undefined,
): Player | null {
  if (id) {
    const byId = players.find((p) => p.id === id);
    if (byId) return byId;
  }
  // Events recorded before ids were stored on them: match by number and name.
  const byBoth = players.find((p) => p.number === (number ?? '') && p.name === (name ?? ''));
  return byBoth ?? null;
}

/**
 * Converts the game into Pelikone's document.
 *
 * `events` is Upsi's event list, newest first (as stored). Goal times that would
 * run backwards (after an edit in the game log) are raised to the previous
 * goal's time, because Pelikone refuses times that go backwards.
 */
export function buildGameData(
  game: Game,
  events: GameEvent[],
  info: PelikoneGameInfo,
): GameData {
  const chronological = [...events].reverse();
  const sides: Record<Side, Player[]> = {
    home: game.homeTeam.players,
    away: game.awayTeam.players,
  };

  const rosters = {
    home: rosterFor(sides.home),
    away: rosterFor(sides.away),
  };

  let previousTime = 0;
  let home = 0;
  let away = 0;
  const goals: GameData['goals'] = [];
  chronological
    .filter((event) => event.type === 'goal')
    .forEach((event, index) => {
      const side: Side = event.teamId === 'away' ? 'away' : 'home';
      const scorer = findPlayer(sides[side], event.scorerId, event.scorerNumber, event.scorerName);
      const assist =
        event.assistId || event.assistNumber || event.assistName
          ? findPlayer(sides[side], event.assistId, event.assistNumber, event.assistName)
          : null;

      if (scorer && typeof scorer.pelikoneId !== 'number') {
        throw new GameDataError(
          `Goal ${index + 1}: the scorer ${scorer.name} is not a Pelikone player.`,
        );
      }
      if (assist && typeof assist.pelikoneId !== 'number') {
        throw new GameDataError(
          `Goal ${index + 1}: the assist ${assist.name} is not a Pelikone player.`,
        );
      }

      let time: number | null = null;
      if (!info.hideTimes) {
        const raw = typeof event.gameClockSeconds === 'number' ? event.gameClockSeconds : previousTime;
        time = Math.min(32767, Math.max(previousTime, Math.round(raw)));
        previousTime = time;
      }

      const scorerId = scorer?.pelikoneId ?? null;
      let assistId = assist?.pelikoneId ?? null;
      if (assistId !== null && assistId === scorerId) assistId = null;

      goals.push({ side, scorer_id: scorerId, assist_id: assistId, callahan: false, time });
      if (side === 'home') home += 1;
      else away += 1;
    });

  const timeouts: GameData['timeouts'] = { home: [], away: [] };
  chronological
    .filter((event) => event.type === 'timeout')
    .forEach((event) => {
      const side: Side = event.teamId === 'away' ? 'away' : 'home';
      const time = Math.max(0, Math.min(86400, Math.round(event.gameClockSeconds ?? 0)));
      timeouts[side].push({ time });
    });
  (['home', 'away'] as const).forEach((side) => {
    if (timeouts[side].length > info.timeoutsPerTeam) {
      throw new GameDataError(
        `${side === 'home' ? game.homeTeam.name : game.awayTeam.name} has ${timeouts[side].length} timeouts; Pelikone allows ${info.timeoutsPerTeam} per team.`,
      );
    }
  });

  // Pelikone's halftime is the time the half-time ends.
  const halftimeEvent = chronological.find((event) => event.type === 'halftime');
  const halftimeRaw = halftimeEvent
    ? (halftimeEvent.halftimeEndSeconds ?? halftimeEvent.gameClockSeconds)
    : undefined;
  const halftime =
    typeof halftimeRaw === 'number' ? Math.max(0, Math.min(86400, Math.round(halftimeRaw))) : null;

  return {
    version: 1,
    home_team_id: info.homeTeamId,
    away_team_id: info.awayTeamId,
    rosters,
    goals,
    timeouts,
    spirit_stoppages: { home: [], away: [] },
    result: goals.length > 0 ? { home, away, state: 'final' } : null,
    starting_offence: game.attackStartTeam ?? null,
    halftime,
    official: info.official ? info.official.slice(0, 50) : null,
  };
}
