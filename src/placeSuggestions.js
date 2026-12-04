// Web suggestions for the search box, from Photon (free OpenStreetMap search
// that is built for search-as-you-type). Streets, addresses, businesses and
// neighborhoods come from here; the short built-in list is in localPlaces.js.
//
// The search area matches the map's maxBounds in App.jsx, so a suggestion is
// never somewhere the map can't show. Photon's public server can throttle or
// go down, so errors are thrown (the search box shows a message) and repeat
// searches are reused.

// Same box as houstonBounds in App.jsx.
export const SEARCH_AREA = { west: -95.85, south: 29.45, east: -94.95, north: 30.15 };
const HOUSTON_CENTER = { lat: 29.7604, lng: -95.3698 };

export const MIN_SUGGEST_LENGTH = 3;
const CACHE_MS = 10 * 60 * 1000;
const CACHE_MAX = 50;
const cache = new Map(); // "text|limit" -> {at, places}

export function formatPhotonPlace(feature) {
  const p = feature.properties;
  const street = [p.housenumber, p.street].filter(Boolean).join(' ');
  const label = p.name || street;
  const area = p.city || p.district || p.county;
  return {
    label,
    detail: [street !== label ? street : '', area, p.postcode].filter(Boolean).join(', '),
    lat: feature.geometry.coordinates[1],
    lng: feature.geometry.coordinates[0],
  };
}

// Drops places with no name and repeats of the same label + detail.
export function uniquePlaces(places) {
  const seen = new Set();
  return places.filter((place) => {
    const key = `${place.label}|${place.detail}`.toLowerCase();
    if (!place.label || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Suggestions for a partly typed place, nearest Houston first. Throws if Photon fails. */
export async function suggestPlaces(query, { signal, limit = 5 } = {}) {
  if (query.trim().length < MIN_SUGGEST_LENGTH) return [];
  const key = `${query.trim().toLowerCase()}|${limit}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.places;

  const { west, south, east, north } = SEARCH_AREA;
  const params = new URLSearchParams({
    q: query,
    limit: String(limit + 3),
    bbox: `${west},${south},${east},${north}`, // minLon,minLat,maxLon,maxLat
    lat: String(HOUSTON_CENTER.lat),
    lon: String(HOUSTON_CENTER.lng),
    lang: 'en',
  });
  const response = await fetch(`https://photon.komoot.io/api/?${params}`, { signal });
  if (response.ok === false) throw new Error(`Photon answered ${response.status}`);
  const data = await response.json();
  if (!data || !Array.isArray(data.features)) throw new Error('Photon sent an unexpected reply');

  const usable = data.features.filter((f) => f && f.properties && Array.isArray(f.geometry?.coordinates));
  const places = uniquePlaces(usable.map(formatPhotonPlace)).slice(0, limit);

  cache.set(key, { at: Date.now(), places });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return places;
}
