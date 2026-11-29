// Client for the Pelikone (Ultiorganizer) scorekeeping app API.
// Written from the server's documentation (docs/api.md, "Scorekeeping app
// endpoints") and its OpenAPI description at <root>/api/v1/openapi.
import Constants from 'expo-constants';

export type Side = 'home' | 'away';

export interface EligiblePlayer {
  player_id: number;
  name: string;
  number: number | null;
  /** Present only when the event requires accreditation. */
  accredited?: boolean;
}

export interface RosterEntry {
  player_id: number;
  number: number | null;
  captain: boolean;
  spirit_captain: boolean;
}

export interface EntryTeam {
  team_id: number | null;
  name: string | null;
  eligible_players: EligiblePlayer[];
  roster: RosterEntry[];
}

export interface EntryContext {
  game: {
    game_id: number;
    time: string | null;
    field: string | null;
    location: string | null;
    pool: { pool_id: number | null; name: string | null };
    division: string | null;
    event: { event_id: string; name: string | null; timezone: string | null };
  };
  home: EntryTeam;
  away: EntryTeam;
  result: { home: number; away: number; state: 'ongoing' | 'final' } | null;
  goals: { num: number; side: Side; home_score: number; away_score: number }[];
  timeouts: { home: { time: number }[]; away: { time: number }[] };
  metadata: {
    starting_offence: Side | null;
    halftime: number | null;
    official: string | null;
  };
  rules: {
    hide_time_on_scoresheet: boolean;
    timeouts_per_team: number;
    require_accreditation: boolean;
  };
  retained: {
    forfeit: 'none' | 'home' | 'away' | 'both';
    defenses: { referenced_player_ids: number[] };
  };
  token: string;
}

export interface LinkGame {
  game_id: number;
  time: string | null;
  field: string | null;
  location: string | null;
  pool: { pool_id: number | null; name: string | null };
  home: { team_id: number | null; name: string | null };
  away: { team_id: number | null; name: string | null };
  result: { state: string; home: number | null; away: number | null };
}

export interface LinkGames {
  games: LinkGame[];
  available_from: string | null;
  upcoming: {
    time: string | null;
    field: string | null;
    location: string | null;
    home: string | null;
    away: string | null;
  } | null;
}

export interface GameData {
  version: 1;
  home_team_id: number;
  away_team_id: number;
  rosters: { home: RosterEntry[]; away: RosterEntry[] };
  goals: {
    side: Side;
    scorer_id: number | null;
    assist_id: number | null;
    callahan: boolean;
    time: number | null;
  }[];
  timeouts: { home: { time: number }[]; away: { time: number }[] };
  spirit_stoppages: { home: { time: number }[]; away: { time: number }[] };
  result: { home: number; away: number; state: 'ongoing' | 'final' } | null;
  starting_offence: Side | null;
  halftime: number | null;
  official: string | null;
}

export interface UploadResult {
  game_id: number;
  token: string;
  result: { home: number; away: number; state: string } | null;
}

export class PelikoneApiError extends Error {
  /** HTTP status; 0 for a network failure or timeout. */
  status: number;
  code: string;
  path?: string;

  constructor(status: number, code: string, message: string, path?: string) {
    super(message);
    this.name = 'PelikoneApiError';
    this.status = status;
    this.code = code;
    this.path = path;
  }

  /** True when resending the same request (same Idempotency-Key) may succeed. */
  get isRetryable(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500 || this.code === 'bad_body';
  }
}

const TIMEOUT_MS = 20000;

function userAgent(): string {
  const version = Constants.expoConfig?.version ?? '0';
  return `Upsi/${version} (Ultimate Point Streamer)`;
}

function errorMessageFor(code: string, fallback: string): string {
  switch (code) {
    case 'missing_token':
    case 'invalid_token':
      return 'Pelikone did not accept the app token. Pair Upsi with Pelikone again in Settings.';
    case 'invalid_scorekeeping_token':
      return 'The scorekeeping link is unknown or has been replaced. Scan the game QR code again.';
    case 'scorekeeping_app_not_allowed':
      return "This event does not allow scorekeeping apps for your account (event setting 'Scorekeeping app').";
    case 'event_scope_mismatch':
      return 'The app token belongs to another event.';
    case 'game_not_covered':
      return 'The scorekeeping link no longer covers this game (it works on the game day plus 4 hours).';
    case 'event_readonly':
      return 'The event is read-only in Pelikone.';
    case 'stale_token':
      return 'The scoresheet in Pelikone has changed since this game was opened in Upsi.';
    case 'fixture_changed':
      return 'The teams of this game have changed in Pelikone.';
    case 'forfeit':
      return 'The game is marked as a forfeit in Pelikone.';
    case 'retained_defense':
      return 'Players recorded on the defence sheet must stay on the roster.';
    case 'network':
      return 'Could not reach Pelikone. Check the connection and try again.';
    default:
      return fallback;
  }
}

type RequestOptions = {
  method?: 'GET' | 'PUT' | 'POST';
  linkToken?: string;
  headers?: Record<string, string>;
  body?: unknown;
};

async function request<T>(
  root: string,
  appToken: string,
  path: string,
  opts: RequestOptions = {},
): Promise<{ data: T; etag: string | null }> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${appToken}`,
    'User-Agent': userAgent(),
    ...(opts.linkToken ? { 'X-Scorekeeping-Token': opts.linkToken } : {}),
    ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(opts.headers ?? {}),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${root}/api/v1/${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
  } catch {
    throw new PelikoneApiError(0, 'network', errorMessageFor('network', 'Network error'));
  } finally {
    clearTimeout(timer);
  }

  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }

  const envelope = (json && typeof json === 'object' ? json : {}) as {
    status?: string;
    data?: unknown;
    error?: { code?: string; message?: string; details?: unknown };
  };

  if (!res.ok) {
    const code = envelope.error?.code ?? `http_${res.status}`;
    const serverMessage = envelope.error?.message ?? `Request failed (${res.status})`;
    let fieldPath: string | undefined;
    const details = envelope.error?.details;
    if (Array.isArray(details) && details[0] && typeof details[0] === 'object') {
      const first = details[0] as { path?: unknown; message?: unknown };
      if (typeof first.path === 'string') fieldPath = first.path;
    }
    let message = errorMessageFor(code, serverMessage);
    if (code === 'validation_failed' || code === 'invalid_document') {
      const detailText =
        Array.isArray(details) && details.length > 0
          ? details
              .slice(0, 3)
              .map((d) => {
                const row = d as { path?: unknown; message?: unknown };
                return `${String(row.path ?? '')}: ${String(row.message ?? '')}`;
              })
              .join('\n')
          : '';
      message = detailText ? `${serverMessage}\n${detailText}` : serverMessage;
    }
    throw new PelikoneApiError(res.status, code, message, fieldPath);
  }

  if (envelope.status !== 'ok' || envelope.data === undefined) {
    // A 2xx that is not the API's answer (e.g. a captive portal page).
    throw new PelikoneApiError(res.status, 'bad_body', 'Pelikone sent an unexpected response.');
  }

  return { data: envelope.data as T, etag: res.headers.get('ETag') };
}

/** Verifies the app token against the installation. */
export async function checkConnection(root: string, appToken: string): Promise<void> {
  await request<unknown>(root, appToken, 'version');
}

export async function getLinkGames(
  root: string,
  appToken: string,
  linkToken: string,
): Promise<LinkGames> {
  const { data } = await request<LinkGames>(root, appToken, 'scorekeeping/games', { linkToken });
  return { games: data.games ?? [], available_from: data.available_from ?? null, upcoming: data.upcoming ?? null };
}

export async function getEntryContext(
  root: string,
  appToken: string,
  linkToken: string,
  gameId: number,
): Promise<EntryContext> {
  const { data } = await request<EntryContext>(root, appToken, `games/${gameId}/entry-context`, {
    linkToken,
  });
  if (!data || typeof data.token !== 'string' || !data.home || !data.away || !data.rules) {
    throw new PelikoneApiError(200, 'bad_body', 'Pelikone sent an unexpected game description.');
  }
  return data;
}

export async function uploadGameData(
  root: string,
  appToken: string,
  linkToken: string,
  gameId: number,
  params: { token: string; idempotencyKey: string; document: GameData },
): Promise<UploadResult> {
  const { data } = await request<UploadResult>(root, appToken, `games/${gameId}/game-data`, {
    method: 'PUT',
    linkToken,
    headers: {
      'If-Match': `"${params.token}"`,
      'Idempotency-Key': params.idempotencyKey,
    },
    body: params.document,
  });
  return data;
}
