import { useEffect, useRef, useState } from 'react';
import { getRecentPlaces, matchLocalPlaces, rememberPlace } from './localPlaces.js';
import { MIN_SUGGEST_LENGTH, suggestPlaces, uniquePlaces } from './placeSuggestions.js';

const SUGGEST_DELAY_MS = 350;
// Small tag for suggestions that come from the app, not the web search.
const SOURCE_TAG = { local: 'Popular', recent: 'Recent' };

// The destination box with a suggestions dropdown.
//   value / onChange(text)  the typed text (kept by the parent)
//   onSubmit()              Enter pressed with no suggestion highlighted
//   onPick(place)           a suggestion was chosen: {label, detail, lat, lng}
// Order of suggestions: the app's own matches (instant), recent places (only
// while the box is empty), then web suggestions (after a short delay).
export default function PlaceSearchBox({ value, onChange, onSubmit, onPick, placeholder }) {
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [recents, setRecents] = useState([]);
  const [webError, setWebError] = useState(false);
  // Only suggest after the user types, not after picking one.
  const typedRef = useRef(false);
  const typedText = value.trim();

  useEffect(() => {
    if (!typedRef.current || typedText.length < MIN_SUGGEST_LENGTH) {
      setSuggestions([]);
      setWebError(false);
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      suggestPlaces(typedText, { signal: controller.signal })
        .then((places) => {
          if (!typedRef.current) return; // the user searched or left while this loaded
          setSuggestions(places);
          setWebError(false);
          setActive(-1);
          setOpen(true);
        })
        .catch((err) => {
          if (err?.name === 'AbortError' || !typedRef.current) return;
          console.warn('Place suggestions failed:', err);
          setSuggestions([]);
          setWebError(true);
          setOpen(true);
        });
    }, SUGGEST_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [typedText]);

  const localMatches = typedRef.current ? matchLocalPlaces(typedText) : [];
  const recentPlaces = typedText === '' ? recents : [];
  const localNames = new Set(localMatches.map((p) => p.label.toLowerCase()));
  const webMatches = suggestions.filter((p) => !localNames.has(p.label.toLowerCase()));
  const options = uniquePlaces([...localMatches, ...recentPlaces, ...webMatches]);
  const showError = webError && typedText.length >= MIN_SUGGEST_LENGTH;
  const showList = open && (options.length > 0 || showError);

  function pick(place) {
    typedRef.current = false;
    setOpen(false);
    setSuggestions([]);
    rememberPlace(place);
    onPick(place);
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter') {
      if (showList && active >= 0 && options[active]) {
        e.preventDefault();
        pick(options[active]);
      } else {
        typedRef.current = false; // a pending suggestion request must not reopen the list
        setOpen(false);
        onSubmit();
      }
      return;
    }
    if (!showList) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (i + 1) % Math.max(options.length, 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (i <= 0 ? options.length - 1 : i - 1));
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  return (
    <div style={{ flex: 1, position: 'relative', minWidth: 0 }}>
      <input
        id="destination-input"
        type="text"
        role="combobox"
        aria-label="Destination"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls="destination-suggestions"
        aria-activedescendant={showList && active >= 0 ? `destination-option-${active}` : undefined}
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          typedRef.current = true;
          setActive(-1);
          setOpen(true);
          onChange(e.target.value);
        }}
        onKeyDown={handleKeyDown}
        onFocus={() => {
          setRecents(getRecentPlaces());
          setOpen(true);
        }}
        onBlur={() => {
          typedRef.current = false;
          setOpen(false);
        }}
        style={{ width: '100%', boxSizing: 'border-box', padding: '8px', fontSize: '16px' }}
      />
      {showList && (
        <ul
          id="destination-suggestions"
          role="listbox"
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 1200, // above the map, whose controls sit at 1000
            margin: '4px 0 0',
            padding: '4px 0',
            listStyle: 'none',
            background: '#fff',
            color: '#111',
            borderRadius: '6px',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.25)',
            textAlign: 'left',
          }}
        >
          {options.map((option, i) => (
            <li
              key={`${option.label}|${option.detail}`}
              id={`destination-option-${i}`}
              role="option"
              aria-selected={i === active}
              // Keep focus in the input so the click registers before blur closes the list.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(option)}
              onMouseEnter={() => setActive(i)}
              style={{ padding: '7px 10px', cursor: 'pointer', background: i === active ? '#e0f2fe' : 'transparent' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'baseline' }}>
                <span style={{ fontWeight: 600, fontSize: '15px' }}>{option.label}</span>
                {SOURCE_TAG[option.source] && (
                  <span style={{ fontSize: '12px', color: '#555', flex: 'none' }}>{SOURCE_TAG[option.source]}</span>
                )}
              </div>
              {option.detail && <div style={{ fontSize: '13px', color: '#555' }}>{option.detail}</div>}
            </li>
          ))}
          {showError && (
            <li role="presentation" style={{ padding: '7px 10px', fontSize: '13px', color: '#92400e', background: '#fffbeb' }}>
              Web suggestions aren't available right now. Press Enter to search for what you typed.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
