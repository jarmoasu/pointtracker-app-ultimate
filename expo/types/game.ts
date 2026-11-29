export interface Player {
  id: string;
  name: string;
  number: string;
  teamId: string;
  // Set when the player comes from Pelikone: the player's id there. Such a
  // player can't be edited in Upsi, because Pelikone identifies players by id.
  pelikoneId?: number;
  captain?: boolean;
  spiritCaptain?: boolean;
}

export interface Team {
  id: string;
  name: string;
  abbreviation: string;
  color: string;
  players: Player[];
}

export type GameStatus = 'live' | 'final' | 'upcoming' | 'halftime';

export interface GameScore {
  home: number;
  away: number;
}

export interface CaptainSignature {
  name: string;
  number: string;
  // ISO timestamp captured automatically when the signature was received.
  signedAt: string;
}

export interface Game {
  id: string;
  homeTeam: Team;
  awayTeam: Team;
  score: GameScore;
  status: GameStatus;
  period: number;
  gameTime: string;
  date: string;
  time: string;
  pointNumber: number;
  homeCaptainSignature?: CaptainSignature;
  awayCaptainSignature?: CaptainSignature;
  // Which team started on offense in the first point. Not derivable from the
  // event log, so it's captured manually alongside the captain signatures.
  attackStartTeam?: 'home' | 'away';
  // Present when the game was kept for a Pelikone game ("Pelikone mode").
  pelikone?: PelikoneSync;
}

// The Pelikone game an Upsi game is kept for, as read from Pelikone's entry
// context when the game was opened.
export interface PelikoneGameInfo {
  root: string;
  gameId: number;
  eventName: string | null;
  homeTeamId: number;
  awayTeamId: number;
  // Concurrency token from the entry context; the upload sends it as If-Match.
  token: string;
  hideTimes: boolean;
  timeoutsPerTeam: number;
  official: string | null;
  // Players on Pelikone's defence sheet; they must stay on the uploaded roster.
  retainedPlayerIds: number[];
}

export type PelikoneSyncStatus = 'pending' | 'sending' | 'synced' | 'failed' | 'conflict';

export interface PelikoneSync extends PelikoneGameInfo {
  status: PelikoneSyncStatus;
  // Reused when the same upload is resent, so a retry never saves twice.
  idempotencyKey: string;
  lastError?: string;
  syncedAt?: string;
}

export type EventType = 'goal' | 'timeout' | 'halftime' | 'game_start' | 'game_end';

export interface GameEvent {
  id: string;
  type: EventType;
  teamId?: string;
  teamName?: string;
  // Upsi player ids of the scorer and assist (Player.id).
  scorerId?: string;
  assistId?: string;
  scorerNumber?: string;
  scorerName?: string;
  assistNumber?: string;
  assistName?: string;
  gameTime: string;
  gameClockSeconds?: number;
  // Raw (unrounded) elapsed-seconds captured at the moment the triggering
  // button was pressed. Drives live running-timer displays so they start
  // ticking immediately, while `gameClockSeconds` keeps the rounded-to-10s
  // value used for the log/backend.
  startElapsedSeconds?: number;
  scoreAtEvent?: GameScore;
  description?: string;
  isSynced: boolean;
  // Timeout-specific fields (type === 'timeout'). `gameTime`/`gameClockSeconds`
  // above hold the timeout START time; these hold the end/running state.
  isTimeoutActive?: boolean;
  timeoutEndTime?: string;
  timeoutEndSeconds?: number;
  timeoutDurationSeconds?: number;
  // True when this timeout was started while still in the between-points
  // window (i.e. before the next point had resumed play).
  isBetweenPointsTimeout?: boolean;
  // Halftime-specific fields (type === 'halftime'). `gameTime`/`gameClockSeconds`
  // above hold the halftime START time (always the last goal's time); these
  // hold the end/running state.
  isHalftimeActive?: boolean;
  halftimeEndTime?: string;
  halftimeEndSeconds?: number;
  // Raw (unrounded) elapsed-seconds captured when halftime ended — lets
  // "time between points" resume ticking immediately afterward instead of
  // waiting for the rounded `halftimeEndSeconds` value.
  halftimeEndElapsedSeconds?: number;
  halftimeDurationSeconds?: number;
}

export interface SeasonSummary {
  totalGames: number;
  winRate: number;
  totalPoints: number;
  avgScore: number;
}
