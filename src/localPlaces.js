// Suggestions that come from the app itself instead of a web service:
//   1. LOCAL_PLACES: a hand-made list of well-known Houston places, matched
//      as soon as the user types 2 letters (no network, so no waiting).
//   2. Recent places: the last few places the user picked, kept in this
//      browser's localStorage.
//
// Coordinates are approximate (good enough to drop a route pin). Add or fix
// places here; each one needs {label, detail, lat, lng}. "aliases" are
// other things people type for it ("tsu", "iah", "tmc").

export const LOCAL_PLACES = [
  { label: 'Downtown Houston', detail: 'Houston', lat: 29.7604, lng: -95.3698, aliases: ['downtown', 'city hall'] },
  { label: 'NRG Stadium', detail: 'Kirby Dr, Houston', lat: 29.6847, lng: -95.4107, aliases: ['nrg', 'rodeo'] },
  { label: 'Toyota Center', detail: 'Texas Ave, Downtown Houston', lat: 29.7508, lng: -95.3621, aliases: ['rockets arena'] },
  { label: 'Daikin Park', detail: 'Texas Ave, Downtown Houston', lat: 29.7573, lng: -95.3555, aliases: ['minute maid park', 'astros'] },
  { label: 'Discovery Green', detail: 'Downtown Houston', lat: 29.7527, lng: -95.3591, aliases: [] },
  { label: 'Texas Medical Center', detail: 'Houston', lat: 29.7076, lng: -95.401, aliases: ['tmc', 'medical center'] },
  { label: 'Texas Southern University', detail: 'Cleburne St, Third Ward, Houston', lat: 29.7226, lng: -95.3588, aliases: ['tsu'] },
  { label: 'University of Houston', detail: 'Cullen Blvd, Houston', lat: 29.7199, lng: -95.3422, aliases: ['uh'] },
  { label: 'Rice University', detail: 'Main St, Houston', lat: 29.7174, lng: -95.4018, aliases: [] },
  { label: 'Houston Galleria', detail: 'Post Oak Blvd, Uptown, Houston', lat: 29.7392, lng: -95.4619, aliases: ['galleria', 'uptown'] },
  { label: 'George Bush Intercontinental Airport', detail: 'North Houston', lat: 29.9902, lng: -95.3368, aliases: ['iah', 'bush airport', 'intercontinental'] },
  { label: 'William P. Hobby Airport', detail: 'Southeast Houston', lat: 29.6454, lng: -95.2789, aliases: ['hou', 'hobby'] },
  { label: 'Houston Zoo', detail: 'Hermann Park, Houston', lat: 29.714, lng: -95.3902, aliases: [] },
  { label: 'Hermann Park', detail: 'Museum District, Houston', lat: 29.7186, lng: -95.39, aliases: [] },
  { label: 'Memorial Park', detail: 'Houston', lat: 29.765, lng: -95.44, aliases: [] },
  { label: 'Buffalo Bayou Park', detail: 'Houston', lat: 29.7627, lng: -95.3897, aliases: ['buffalo bayou'] },
  { label: 'Museum District', detail: 'Houston', lat: 29.7234, lng: -95.3903, aliases: ['museums'] },
  { label: 'Midtown Houston', detail: 'Houston', lat: 29.7431, lng: -95.3779, aliases: ['midtown'] },
  { label: 'Montrose', detail: 'Houston', lat: 29.7413, lng: -95.3955, aliases: [] },
  { label: 'The Heights', detail: 'Houston', lat: 29.7983, lng: -95.3985, aliases: ['heights'] },
];

export const MIN_LOCAL_LENGTH = 2;

// "Texas  SOUTHERN, Univ." -> "texas southern univ"
function normalize(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// 0 is the best match, null means no match.
//   0 exact · 1 starts with the query · 2 a word starts with it
//   (or every typed word starts a word) · 3 contains it (3+ letters only)
function scoreTerm(term, query, tokens) {
  if (term === query) return 0;
  if (term.startsWith(query)) return 1;
  const words = term.split(' ');
  if (words.some((w) => w.startsWith(query))) return 2;
  if (tokens.length > 1 && tokens.every((t) => words.some((w) => w.startsWith(t)))) return 2;
  if (query.length >= 3 && term.includes(query)) return 3;
  return null;
}

/**
 * Places from `places` that fit what the user has typed so far, best first.
 * Matches the name and any alias, ignores case and punctuation.
 */
export function matchLocalPlaces(query, { places = LOCAL_PLACES, limit = 5 } = {}) {
  const q = normalize(query);
  if (q.length < MIN_LOCAL_LENGTH) return [];
  const tokens = q.split(' ');

  const scored = [];
  for (const place of places) {
    const terms = [place.label, ...(place.aliases || [])].map(normalize);
    const scores = terms.map((t) => scoreTerm(t, q, tokens)).filter((s) => s !== null);
    if (scores.length) scored.push({ place, score: Math.min(...scores) });
  }
  scored.sort((a, b) => a.score - b.score || a.place.label.localeCompare(b.place.label));
  return scored.slice(0, limit).map(({ place }) => ({
    label: place.label,
    detail: place.detail,
    lat: place.lat,
    lng: place.lng,
    source: 'local',
  }));
}

// ---- Recent places (this browser only) -------------------------------

const RECENT_KEY = 'sentinel.recentPlaces';
export const MAX_RECENT = 5;

const isUsable = (p) =>
  p && typeof p.label === 'string' && p.label.trim() !== '' && Number.isFinite(p.lat) && Number.isFinite(p.lng);
const sameKey = (a, b) => `${a.label}|${a.detail}`.toLowerCase() === `${b.label}|${b.detail}`.toLowerCase();

export function getRecentPlaces() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(list) ? list.filter(isUsable).map((p) => ({ ...p, source: 'recent' })) : [];
  } catch {
    return []; // storage blocked or corrupted: just show no recents
  }
}

/** Remembers a picked place, newest first, without repeats. Dropped pins are skipped. */
export function rememberPlace(place) {
  if (!isUsable(place) || place.label === 'Dropped pin') return;
  const clean = { label: place.label, detail: place.detail || '', lat: place.lat, lng: place.lng };
  const rest = getRecentPlaces()
    .filter((p) => !sameKey(p, clean))
    .map(({ label, detail, lat, lng }) => ({ label, detail, lat, lng }));
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([clean, ...rest].slice(0, MAX_RECENT)));
  } catch {
    // Storage full or blocked: recents are a convenience, so ignore it.
  }
}
