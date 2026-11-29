// Uploading a finished Upsi game to Pelikone as one complete scoresheet.
import {
  getEntryContext,
  PelikoneApiError,
  uploadGameData,
  type EntryContext,
} from '@/pelikone/api';
import { buildGameData, GameDataError } from '@/pelikone/gameData';
import { deleteLinkToken, getAppToken, getLinkToken } from '@/pelikone/storage';
import type { Game, GameEvent, PelikoneGameInfo, PelikoneSync, Player } from '@/types/game';

export const createIdempotencyKey = () =>
  `upsi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** The game description Upsi keeps from Pelikone's entry context. */
export function gameInfoFromContext(root: string, ctx: EntryContext): PelikoneGameInfo {
  return {
    root,
    gameId: ctx.game.game_id,
    eventName: ctx.game.event?.name ?? null,
    homeTeamId: ctx.home.team_id ?? 0,
    awayTeamId: ctx.away.team_id ?? 0,
    token: ctx.token,
    hideTimes: ctx.rules.hide_time_on_scoresheet === true,
    timeoutsPerTeam: ctx.rules.timeouts_per_team,
    official: ctx.metadata?.official ?? null,
    retainedPlayerIds: ctx.retained?.defenses?.referenced_player_ids ?? [],
  };
}

export type PelikonePlayerOption = Player & {
  /** False when the event requires accreditation and the player has none. */
  selectable: boolean;
  /** On Pelikone's defence sheet: must stay on the roster. */
  required: boolean;
};

/** The players a side can choose from, and which of them start selected. */
export function playerOptionsFromContext(
  ctx: EntryContext,
  side: 'home' | 'away',
): { options: PelikonePlayerOption[]; selectedIds: string[] } {
  const team = ctx[side];
  const rosterById = new Map(team.roster.map((r) => [r.player_id, r]));
  const retained = new Set(ctx.retained?.defenses?.referenced_player_ids ?? []);
  const requireAccreditation = ctx.rules.require_accreditation === true;

  const options: PelikonePlayerOption[] = team.eligible_players.map((p) => {
    const rosterEntry = rosterById.get(p.player_id);
    const number = rosterEntry?.number ?? p.number;
    return {
      id: `pk-${p.player_id}`,
      name: p.name,
      number: number === null || number === undefined ? '' : String(number),
      teamId: side,
      pelikoneId: p.player_id,
      captain: rosterEntry?.captain ?? false,
      spiritCaptain: rosterEntry?.spirit_captain ?? false,
      selectable: !requireAccreditation || p.accredited !== false,
      required: retained.has(p.player_id),
    };
  });

  // A roster already saved in Pelikone wins; otherwise everyone eligible starts selected.
  const hasServerRoster = team.roster.length > 0;
  const selectedIds = options
    .filter((o) => o.required || (o.selectable && (!hasServerRoster || rosterById.has(o.pelikoneId!))))
    .map((o) => o.id);

  return { options, selectedIds };
}

export type UploadOutcome = { sync: PelikoneSync; result?: { home: number; away: number } };

/**
 * Uploads the game. With `overwrite`, the entry context is fetched again first
 * and its token used, so Upsi's version replaces whatever Pelikone has now.
 * Never throws: the outcome's sync status says what happened.
 */
export async function uploadGame(
  game: Game,
  events: GameEvent[],
  opts: { overwrite?: boolean } = {},
): Promise<UploadOutcome> {
  const base = game.pelikone;
  if (!base) throw new Error('Not a Pelikone game');
  let sync: PelikoneSync = { ...base };

  const fail = (status: PelikoneSync['status'], message: string): UploadOutcome => ({
    sync: { ...sync, status, lastError: message },
  });

  const appToken = await getAppToken(sync.root);
  if (!appToken) {
    return fail('failed', 'Upsi is not paired with this Pelikone any more. Pair it again in Settings.');
  }
  const linkToken = await getLinkToken(sync.root, sync.gameId);
  if (!linkToken) {
    return fail('failed', 'The scorekeeping link of this game is missing on this phone.');
  }

  try {
    if (opts.overwrite) {
      const ctx = await getEntryContext(sync.root, appToken, linkToken, sync.gameId);
      if (ctx.home.team_id !== sync.homeTeamId || ctx.away.team_id !== sync.awayTeamId) {
        return fail('failed', 'The teams of this game have changed in Pelikone.');
      }
      sync = {
        ...sync,
        token: ctx.token,
        hideTimes: ctx.rules.hide_time_on_scoresheet === true,
        timeoutsPerTeam: ctx.rules.timeouts_per_team,
        retainedPlayerIds: ctx.retained?.defenses?.referenced_player_ids ?? [],
        idempotencyKey: createIdempotencyKey(),
      };
    }

    const document = buildGameData(game, events, sync);
    const answer = await uploadGameData(sync.root, appToken, linkToken, sync.gameId, {
      token: sync.token,
      idempotencyKey: sync.idempotencyKey,
      document,
    });

    void deleteLinkToken(sync.root, sync.gameId).catch(() => {});
    return {
      sync: {
        ...sync,
        token: answer.token ?? sync.token,
        status: 'synced',
        lastError: undefined,
        syncedAt: new Date().toISOString(),
      },
      result: answer.result ? { home: answer.result.home, away: answer.result.away } : undefined,
    };
  } catch (e) {
    if (e instanceof GameDataError) return fail('failed', e.message);
    if (e instanceof PelikoneApiError) {
      if (e.code === 'stale_token') return fail('conflict', e.message);
      return fail('failed', e.message);
    }
    return fail('failed', e instanceof Error ? e.message : 'Unknown error');
  }
}
