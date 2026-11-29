// Parsing of the two kinds of links Pelikone (Ultiorganizer) gives a scorekeeping app:
//
// - the app setup link `ultiorganizer-app://pair?root=<root>&token=<app token>`,
//   shown as a QR code on Pelikone's "Scorekeeping app" page, and
// - a game or field scorekeeping link `<root>/scorekeeper/?t=<32 hex>`, the
//   same QR code the browser Scorekeeper uses.
//
// The API lives at `<root>/api/v1/`. Only https roots are accepted, except
// http to localhost / private addresses in development builds.

export type PairingLink = { root: string; token: string };
export type ScorekeepingLink = { root: string; linkToken: string };

const LINK_TOKEN_RE = /^[0-9a-f]{32}$/;

function isPrivateHost(host: string): boolean {
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '10.0.2.2' ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  );
}

/** Normalises an installation root (no trailing slash) or returns null when it is not allowed. */
export function normalizeRoot(raw: string, allowDevHttp: boolean = __DEV__): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  const match = /^(https?):\/\/([^/?#:]+)(:\d+)?(\/[^?#]*)?$/i.exec(trimmed);
  if (!match) return null;
  const scheme = match[1].toLowerCase();
  const host = match[2].toLowerCase();
  if (scheme === 'http' && !(allowDevHttp && isPrivateHost(host))) return null;
  const path = (match[4] ?? '').replace(/\/+$/, '');
  return `${scheme}://${host}${match[3] ?? ''}${path}`;
}

function queryParams(query: string): Record<string, string> {
  const out: Record<string, string> = {};
  query
    .replace(/^\?/, '')
    .split('&')
    .filter(Boolean)
    .forEach((pair) => {
      const eq = pair.indexOf('=');
      const key = eq === -1 ? pair : pair.slice(0, eq);
      const value = eq === -1 ? '' : pair.slice(eq + 1);
      try {
        out[decodeURIComponent(key)] = decodeURIComponent(value.replace(/\+/g, ' '));
      } catch {
        // skip malformed pairs
      }
    });
  return out;
}

export function parsePairingLink(raw: string): PairingLink | null {
  const trimmed = raw.trim();
  const match = /^ultiorganizer-app:\/\/pair\/?\?(.*)$/i.exec(trimmed);
  if (!match) return null;
  const params = queryParams(match[1]);
  const root = params.root ? normalizeRoot(params.root) : null;
  const token = (params.token ?? '').trim();
  if (!root || !token) return null;
  return { root, token };
}

export function parseScorekeepingLink(raw: string): ScorekeepingLink | null {
  const trimmed = raw.trim();
  const idx = trimmed.toLowerCase().indexOf('/scorekeeper/');
  if (idx <= 0) return null;
  const root = normalizeRoot(trimmed.slice(0, idx));
  if (!root) return null;
  const rest = trimmed.slice(idx + '/scorekeeper/'.length);
  const qIdx = rest.indexOf('?');
  if (qIdx === -1) return null;
  const linkToken = (queryParams(rest.slice(qIdx).split('#')[0]).t ?? '').toLowerCase();
  if (!LINK_TOKEN_RE.test(linkToken)) return null;
  return { root, linkToken };
}

/** The same installation, ignoring a leading "www." in the host. */
export function sameRoot(a: string, b: string): boolean {
  const strip = (root: string) => root.replace(/^(https?:\/\/)www\./i, '$1').toLowerCase();
  return strip(a) === strip(b);
}
