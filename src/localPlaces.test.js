import { afterEach, describe, expect, it, vi } from 'vitest';
import { getRecentPlaces, LOCAL_PLACES, matchLocalPlaces, MAX_RECENT, rememberPlace } from './localPlaces.js';

afterEach(() => vi.unstubAllGlobals());

function fakeStorage() {
  const data = {};
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = v; } };
}

describe('matchLocalPlaces', () => {
  it('finds a place by the start of its name', () => {
    expect(matchLocalPlaces('nrg')[0].label).toBe('NRG Stadium');
    expect(matchLocalPlaces('Texas Med')[0].label).toBe('Texas Medical Center');
  });

  it('finds a place by an alias', () => {
    expect(matchLocalPlaces('tsu')[0].label).toBe('Texas Southern University');
    expect(matchLocalPlaces('iah')[0].label).toBe('George Bush Intercontinental Airport');
  });

  it('ignores case, punctuation and extra spaces', () => {
    expect(matchLocalPlaces('  TEXAS   southern, ')[0].label).toBe('Texas Southern University');
  });

  it('matches words in the middle of a name', () => {
    const labels = matchLocalPlaces('medical').map((p) => p.label);
    expect(labels.includes('Texas Medical Center')).toBe(true);
  });

  it('puts better matches first', () => {
    // "park" starts Park-names? None start with it, so word matches come after a name that starts with it.
    const labels = matchLocalPlaces('hermann').map((p) => p.label);
    expect(labels[0]).toBe('Hermann Park');
  });

  it('returns nothing for too-short or unknown text', () => {
    expect(matchLocalPlaces('t')).toEqual([]);
    expect(matchLocalPlaces('')).toEqual([]);
    expect(matchLocalPlaces('zzzzzz')).toEqual([]);
  });

  it('respects the limit and tags results as local', () => {
    const results = matchLocalPlaces('ho', { limit: 2 });
    expect(results.length <= 2).toBe(true);
    expect(results.every((p) => p.source === 'local')).toBe(true);
  });

  it('every built-in place sits in the Houston area', () => {
    for (const p of LOCAL_PLACES) {
      expect(p.lat > 29.45 && p.lat < 30.2).toBe(true);
      expect(p.lng > -95.95 && p.lng < -94.9).toBe(true);
    }
  });
});

describe('recent places', () => {
  it('remembers newest first and skips repeats', () => {
    vi.stubGlobal('localStorage', fakeStorage());
    rememberPlace({ label: 'A', detail: 'x', lat: 29.7, lng: -95.3 });
    rememberPlace({ label: 'B', detail: 'y', lat: 29.8, lng: -95.4 });
    rememberPlace({ label: 'a', detail: 'X', lat: 29.7, lng: -95.3 });
    expect(getRecentPlaces().map((p) => p.label)).toEqual(['a', 'B']);
    expect(getRecentPlaces()[0].source).toBe('recent');
  });

  it('keeps only the latest few', () => {
    vi.stubGlobal('localStorage', fakeStorage());
    for (let i = 0; i < MAX_RECENT + 3; i++) rememberPlace({ label: `P${i}`, detail: '', lat: 29.7, lng: -95.3 });
    expect(getRecentPlaces().length).toBe(MAX_RECENT);
    expect(getRecentPlaces()[0].label).toBe(`P${MAX_RECENT + 2}`);
  });

  it('skips dropped pins and bad data', () => {
    vi.stubGlobal('localStorage', fakeStorage());
    rememberPlace({ label: 'Dropped pin', detail: '29.1, -95.1', lat: 29.1, lng: -95.1 });
    rememberPlace({ label: '', detail: '', lat: 1, lng: 2 });
    rememberPlace({ label: 'No coords', detail: '' });
    expect(getRecentPlaces()).toEqual([]);
  });

  it('does not crash when storage is blocked', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    expect(getRecentPlaces()).toEqual([]);
    rememberPlace({ label: 'A', detail: '', lat: 29.7, lng: -95.3 });
  });
});
