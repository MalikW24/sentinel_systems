import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  MapContainer,
  TileLayer,
  Marker,
  Polyline,
  Popup,
  GeoJSON,
  CircleMarker,
  Tooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import './App.css';
import { fetchReports, submitReport, REPORTS_ENABLED } from './reports.js';
import RouteForm from './components/RouteForm.jsx';
import SearchProgress from './components/SearchProgress.jsx';
import FloodAlertBanner from './components/FloodAlertBanner.jsx';
import RiskRoute from './components/RiskRoute.jsx';
import RiskSummary from './components/RiskSummary.jsx';
import SafetyGuidance from './components/SafetyGuidance.jsx';
import MapLongPress from './components/MapLongPress.jsx';
import { scoreRoute } from './risk/scoreRoute.js';
import { guidanceFor } from './risk/safetyGuidance.js';
import { SAMPLE_FLOOD_POINTS } from './data/sampleFloodPoints.js';
import { HOUSTON_AREA, reverseGeocode, searchAddress, suggestPlaces } from './geo/places.js';
import {
  canRoute,
  CURRENT_LOCATION,
  EMPTY,
  isEmpty,
  pinDetail,
  pinEndpoint,
  placeEndpoint,
  resolveEndpoint,
} from './route/endpoints.js';
import L from 'leaflet';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

// Flood points behind the 0-100 score. By default there are none, so the site
// only uses live NWS alerts and community reports. Add ?samplePoints=1 to the URL
// to use made-up test points along central Houston roads instead, to demo
// low, moderate and high risk.
const USE_SAMPLE_POINTS =
  new URLSearchParams(window.location.search).get('samplePoints') === '1';
const FLOODS = USE_SAMPLE_POINTS ? SAMPLE_FLOOD_POINTS : [];

const HOUSTON_CENTER = [29.7604, -95.3698];
// The map can't be dragged outside the area the place search covers.
const HOUSTON_BOUNDS = [
  [HOUSTON_AREA.south, HOUSTON_AREA.west],
  [HOUSTON_AREA.north, HOUSTON_AREA.east],
];

// Zooms the map to show the whole route whenever a new one is drawn.
function FitToRoute({ points }) {
  const map = useMap();
  useEffect(() => {
    if (points && points.length > 1) map.fitBounds(points, { padding: [40, 40] });
  }, [map, points]);
  return null;
}

// An NWS alert feature -> the shape the alert banner shows.
function toBannerAlert(a) {
  const p = a.properties;
  return {
    id: a.id,
    event: p.event,
    severity: p.severity || 'Unknown',
    headline: p.headline || p.event,
    ends: p.ends || p.expires || null,
    url: 'https://www.weather.gov/hgx',
    sample: DEMO,
  };
}

// ---------- Demo mode ----------
// Add to the URL:  ?demo=1 or ?demo=warning (red) | ?demo=watch (orange) | ?demo=advisory (yellow)
const DEMO_PARAM = new URLSearchParams(window.location.search).get('demo');
const DEMO = DEMO_PARAM !== null;
const demoEvent =
  DEMO_PARAM === 'watch'
    ? 'Flood Watch (DEMO)'
    : DEMO_PARAM === 'advisory'
    ? 'Flood Advisory (DEMO)'
    : 'Flash Flood Warning (DEMO)';

// Demo only: place a small alert box on the part of the fastest route that is
// farthest from the alternate routes, so an alternate can go around it.
function makeDemoAlert(routes) {
  const base = routes[0].points;
  const lo = Math.floor(base.length * 0.15);
  const hi = Math.ceil(base.length * 0.85);
  let center = base[Math.floor(base.length / 2)];
  let h = 0.004; // half-width of the box in degrees (about 0.4 km)

  if (routes.length > 1) {
    let bestDist = -1;
    for (let i = lo; i < hi; i += 3) {
      let nearest = Infinity;
      for (let r = 1; r < routes.length; r++) {
        const alt = routes[r].points;
        for (let j = 0; j < alt.length; j += 3) {
          const d = Math.hypot(base[i][0] - alt[j][0], base[i][1] - alt[j][1]);
          if (d < nearest) nearest = d;
        }
      }
      if (nearest > bestDist) {
        bestDist = nearest;
        center = base[i];
      }
    }
    // Keep the box small enough that the alternates stay outside it
    h = Math.max(0.0008, Math.min(0.004, bestDist / 2));
  }

  const [lat, lng] = center;
  return {
    id: 'demo-1',
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [lng - h, lat - h],
        [lng + h, lat - h],
        [lng + h, lat + h],
        [lng - h, lat + h],
        [lng - h, lat - h],
      ]],
    },
    properties: {
      event: demoEvent,
      headline: 'DEMO ONLY: not a real alert',
      areaDesc: 'Demo area on your fastest route',
    },
  };
}

// ---------- Risk helpers ----------
// Red = warning, orange = watch, yellow = advisory/other
function alertColor(event) {
  if (event.includes('Warning')) return '#e02424';
  if (event.includes('Watch')) return '#ea580c';
  return '#eab308';
}

// 0 = low, 1 = moderate (watch/advisory), 2 = high (warning)
function riskLevel(alerts) {
  if (alerts.some((a) => a.properties.event.includes('Warning'))) return 2;
  return alerts.length > 0 ? 1 : 0;
}
const RISK_LABELS = ['Low', 'Moderate', 'High'];

// ---------- Geometry helpers ----------
// Ray-casting point-in-polygon. point = [lng, lat], ring = [[lng, lat], ...]
function pointInPolygon(point, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const crosses =
      yi > point[1] !== yj > point[1] &&
      point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

// Outer rings of an alert's shape (NWS uses Polygon or MultiPolygon, or null)
function geometryRings(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates[0]];
  if (geometry.type === 'MultiPolygon')
    return geometry.coordinates.map((p) => p[0]);
  return [];
}

// Does any point of the route fall inside the alert's shape?
function alertHitsRoute(alert, route) {
  return geometryRings(alert.geometry).some((ring) =>
    route.some(([lat, lng]) => pointInPolygon([lng, lat], ring))
  );
}

// Take evenly spaced points along the route (always includes first and last)
function sampleRoute(route, count = 10) {
  if (route.length <= count) return route;
  const step = (route.length - 1) / (count - 1);
  return Array.from({ length: count }, (_, i) => route[Math.round(i * step)]);
}

// ---------- Community reports ----------
const REPORT_RADIUS_M = 150; // a report counts if it's this close to the route
const CONFIRM_RADIUS_M = 200; // reports this close together count as one cluster
const CONFIRM_COUNT = 3; // reports needed in a cluster before it shows for everyone
const COOLDOWN_MS = 10 * 60 * 1000; // one report per device every 10 minutes
const COOLDOWN_KEY = 'lastReportAt';

// Haversine: distance in meters between two [lat, lng] points
function distanceMeters([lat1, lng1], [lat2, lng2]) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Reports within REPORT_RADIUS_M of any point on the route
function reportsNearRoute(reports, points) {
  return reports.filter((rep) =>
    points.some((p) => distanceMeters(p, [rep.lat, rep.lng]) <= REPORT_RADIUS_M)
  );
}

// Keep a report only if enough reports (including itself) are close by
function confirmedReports(reports) {
  return reports.filter(
    (r) =>
      reports.filter(
        (o) =>
          distanceMeters([r.lat, r.lng], [o.lat, o.lng]) <= CONFIRM_RADIUS_M
      ).length >= CONFIRM_COUNT
  );
}

// 0 = low, 1 = moderate, 2 = high (same scale as riskLevel)
// One report alone = moderate. High needs corroboration.
function communityRisk(nearby) {
  const impassable = nearby.filter((r) => r.severity === 'impassable').length;
  if (impassable >= 2 || nearby.length >= 3) return 2;
  return nearby.length >= 1 ? 1 : 0;
}

// Invisible component that listens for map clicks (must live inside MapContainer)
function ReportPicker({ active, onPick }) {
  useMapEvents({
    click(e) {
      if (active) onPick([e.latlng.lat, e.latlng.lng]);
    },
  });
  return null;
}

// ---------- Live NWS data ----------
async function fetchPointAlerts(lat, lng) {
  // NWS requires 4 decimal places or fewer
  const url = `https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lng.toFixed(4)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`NWS returned ${res.status}`);
  const data = await res.json();
  return (data.features || []).filter(
    (f) => f.properties.event && f.properties.event.includes('Flood')
  );
}

// Returns one array of flood alerts per route.
// 1) Ask the NWS about sampled points on each route (catches county-wide alerts)
// 2) Check every alert shape against every point of every route
//    (catches thin shapes that fall between sample points)
async function alertsForRoutes(routeList) {
  const cache = new Map();
  let failed = 0;
  let total = 0;

  const lookup = (lat, lng) => {
    const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    if (!cache.has(key)) {
      total += 1;
      cache.set(
        key,
        fetchPointAlerts(lat, lng).catch(() => {
          failed += 1;
          return [];
        })
      );
    }
    return cache.get(key);
  };

  const perRoute = await Promise.all(
    routeList.map(async (r) => {
      const lists = await Promise.all(
        sampleRoute(r.points).map(([lat, lng]) => lookup(lat, lng))
      );
      const byId = new Map();
      lists.flat().forEach((f) => byId.set(f.id, f));
      return byId;
    })
  );

  if (total > 0 && failed === total) {
    throw new Error('Could not reach the NWS');
  }

  const everyAlert = new Map();
  perRoute.forEach((m) => m.forEach((v, k) => everyAlert.set(k, v)));
  routeList.forEach((r, i) => {
    everyAlert.forEach((alert, id) => {
      if (!perRoute[i].has(id) && alertHitsRoute(alert, r.points)) {
        perRoute[i].set(id, alert);
      }
    });
  });

  return perRoute.map((m) => [...m.values()]);
}

function App() {
  const [userLocation, setUserLocation] = useState(null);
  const [from, setFrom] = useState(CURRENT_LOCATION);
  const [to, setTo] = useState(EMPTY);
  const [startPin, setStartPin] = useState(null);
  const [destinationPin, setDestinationPin] = useState(null);
  // A long-pressed point waiting for "Start here" / "Go here".
  const [pinMenu, setPinMenu] = useState(null);
  const [routes, setRoutes] = useState([]); // [{ points, duration, distance, risk }]
  const [activeIndex, setActiveIndex] = useState(0);
  const [alertsByRoute, setAlertsByRoute] = useState([]); // one alerts array per route
  const [alertError, setAlertError] = useState(false);
  const [guidance, setGuidance] = useState(null); // safety guidance screen
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState('');
  // {field: 'from' | 'to', places} when a typed place wasn't found.
  const [didYouMean, setDidYouMean] = useState(null);
  // {phase, query} while searching, {doneMs} once a route is ready.
  const [progress, setProgress] = useState(null);
  const [reports, setReports] = useState([]);
  const [reportMode, setReportMode] = useState(false); // waiting for a map tap
  const [pendingPin, setPendingPin] = useState(null); // tapped, waiting for severity
  const [showReports, setShowReports] = useState(true); // user toggle
  const [showFloodPoints, setShowFloodPoints] = useState(true); // user toggle
  const [reportNotice, setReportNotice] = useState(''); // message after sending
  const searchStartRef = useRef(0);
  const searchInputRef = useRef(null);

  const closeGuidance = useCallback(() => {
    setGuidance(null);
    searchInputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setUserLocation([position.coords.latitude, position.coords.longitude]);
        },
        () => {
          setNotice("Couldn't get your location, so routes start from downtown Houston.");
          setUserLocation(HOUSTON_CENTER);
        }
      );
    } else {
      setUserLocation(HOUSTON_CENTER);
    }
  }, []);

  // Whenever new routes arrive, check every one of them for flood alerts
  useEffect(() => {
    setAlertsByRoute([]);
    setAlertError(false);
    if (routes.length === 0) return;
    let cancelled = false;

    let check;
    if (DEMO) {
      const demo = makeDemoAlert(routes);
      const ring = demo.geometry.coordinates[0];
      check = Promise.resolve(
        routes.map((r) =>
          r.points.some(([lat, lng]) => pointInPolygon([lng, lat], ring))
            ? [demo]
            : []
        )
      );
    } else {
      check = alertsForRoutes(routes);
    }

    check
      .then((res) => {
        if (!cancelled) setAlertsByRoute(res);
      })
      .catch(() => {
        if (!cancelled) setAlertError(true);
      });

    return () => {
      cancelled = true;
    };
  }, [routes]);

  // Load community reports now, then refresh every minute
  useEffect(() => {
    if (!REPORTS_ENABLED) return;
    let cancelled = false;
    const load = () =>
      fetchReports()
        .then((r) => {
          if (!cancelled) setReports(r);
        })
        .catch(() => {}); // if it fails, just keep the last reports
    load();
    const id = setInterval(load, 60000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  async function sendReport(severity) {
    if (!pendingPin) return;

    // Cooldown: one report per device every 10 minutes
    try {
      const last = Number(localStorage.getItem(COOLDOWN_KEY) || 0);
      const waitMs = COOLDOWN_MS - (Date.now() - last);
      if (waitMs > 0) {
        alert(
          `Please wait ${Math.ceil(waitMs / 60000)} more minute(s) before sending another report.`
        );
        setPendingPin(null);
        return;
      }
    } catch (e) {
      // storage unavailable: skip the cooldown check
    }

    try {
      await submitReport(pendingPin[0], pendingPin[1], severity);
      try {
        localStorage.setItem(COOLDOWN_KEY, String(Date.now()));
      } catch (e) {
        // ignore
      }
      setPendingPin(null);
      setReportNotice(
        `Thanks! Reports show on the map once ${CONFIRM_COUNT} people nearby confirm them.`
      );
      setTimeout(() => setReportNotice(''), 8000);
      setReports(await fetchReports());
    } catch (err) {
      alert('Could not send your report. Please try again.');
    }
  }

  // Runs one search or route request at a time, clears old messages and
  // times it. firstStep is where the progress line starts.
  async function withSearching(task, firstStep) {
    if (searching) return;
    setSearching(true);
    setNotice('');
    setDidYouMean(null);
    setProgress(firstStep);
    searchStartRef.current = performance.now();
    try {
      await task();
    } finally {
      setSearching(false);
      // Keep the "ready in ..." message; clear the line if the search stopped early.
      setProgress((p) => (p && p.doneMs != null ? p : null));
    }
  }

  async function showNotFound(field, query) {
    const close = await suggestPlaces(query, { limit: 3 }).catch(() => []);
    const what = field === 'from' ? `the starting point "${query}"` : `"${query}"`;
    setNotice(
      close.length
        ? `Couldn't find ${what} in the Houston area. Did you mean:`
        : `Couldn't find ${what} in the Houston area. Try adding a street, city or ZIP code.`
    );
    setDidYouMean({ field, places: close });
  }

  // Looks up From and To (searching any typed text), then draws the routes.
  function planRoute(fromEp, toEp) {
    const typed = [fromEp, toEp].find((e) => e.kind === 'text' && e.text.trim());
    const firstStep = typed ? { phase: 'address', query: typed.text.trim() } : { phase: 'route' };
    return withSearching(async () => {
      let start;
      let end;
      try {
        start = await resolveEndpoint(fromEp, { userLocation, search: searchAddress, emptyMeansCurrent: true });
        if (start.ok) end = await resolveEndpoint(toEp, { userLocation, search: searchAddress });
      } catch {
        setGuidance(guidanceFor({ status: 'unreachable' }));
        return;
      }
      if (!start.ok) {
        await showNotFound('from', start.query);
        return;
      }
      if (!end.ok) {
        if (end.reason === 'not-found') await showNotFound('to', end.query);
        else setNotice('Choose a destination: type a place, or long-press the map to drop a pin.');
        return;
      }
      // Show the names that were found, like map apps do.
      if (start.place) setFrom(placeEndpoint(start.place));
      if (end.place) setTo(placeEndpoint(end.place));
      const fromIsYou = fromEp.kind === 'current' || isEmpty(fromEp);
      setProgress({ phase: 'route' });
      setStartPin(fromIsYou ? null : [start.point.lat, start.point.lng]);
      setDestinationPin([end.point.lat, end.point.lng]);
      await getRoute([start.point.lat, start.point.lng], [end.point.lat, end.point.lng]);
    }, firstStep);
  }

  function pickFrom(endpoint) {
    setFrom(endpoint);
    if (canRoute(endpoint, to)) planRoute(endpoint, to);
  }

  function pickTo(endpoint) {
    setTo(endpoint);
    if (canRoute(from, endpoint)) planRoute(from, endpoint);
  }

  function swapEnds() {
    setFrom(to);
    setTo(from);
    if (canRoute(to, from)) planRoute(to, from);
  }

  function pickSuggestion(field, place) {
    const endpoint = placeEndpoint(place);
    if (field === 'from') pickFrom(endpoint);
    else pickTo(endpoint);
  }

  const openPinMenu = useCallback(({ lat, lng }) => {
    setPinMenu({ lat, lng, address: null, loading: true });
    const settle = (address) =>
      setPinMenu((m) => (m && m.lat === lat && m.lng === lng ? { ...m, address, loading: false } : m));
    reverseGeocode(lat, lng).then(settle, () => settle(null));
  }, []);

  function choosePin(field) {
    const endpoint = pinEndpoint(pinMenu.lat, pinMenu.lng, pinMenu.address);
    setPinMenu(null);
    if (field === 'from') pickFrom(endpoint);
    else pickTo(endpoint);
  }

  async function getRoute(start, end) {
    const url = `https://router.project-osrm.org/route/v1/driving/${start[1]},${start[0]};${end[1]},${end[0]}?overview=full&geometries=geojson&alternatives=true`;

    let data;
    try {
      const response = await fetch(url);
      data = await response.json();
    } catch {
      setGuidance(guidanceFor({ status: 'unreachable' }));
      return;
    }

    if (data.routes && data.routes.length > 0) {
      // Score every route (fastest first, then alternates) against the flood points
      const parsed = data.routes.map((r) => {
        const points = r.geometry.coordinates.map((p) => [p[1], p[0]]);
        return {
          points,
          duration: r.duration, // seconds
          distance: r.distance, // meters
          risk: scoreRoute(points, FLOODS), // 0-100 flood score and route segments
        };
      });
      setActiveIndex(0);
      setRoutes(parsed);
      setProgress({ doneMs: performance.now() - searchStartRef.current });
      setGuidance(guidanceFor({ status: 'ok', risk: parsed[0].risk }));
    } else {
      setRoutes([]);
      setGuidance(guidanceFor({ status: 'no-route' }));
    }
  }

  // ---------- Derived values ----------
  const activeRoute = routes[activeIndex] ?? null;
  const routePoints = activeRoute?.points ?? null;
  const scoreRisk = activeRoute?.risk ?? null; // 0-100 historical flood score
  const scoreOf = (i) => routes[i]?.risk?.score ?? 0;
  const alertsReady =
    routes.length > 0 && alertsByRoute.length === routes.length;
  const floodAlerts = alertsReady ? alertsByRoute[activeIndex] : [];

  // Community reports near each route, and combined live risk per route.
  // Only confirmed clusters count, and only if the user has reports turned on.
  const visibleReports = useMemo(
    () => (REPORTS_ENABLED && showReports ? confirmedReports(reports) : []),
    [reports, showReports]
  );
  const nearbyByRoute = useMemo(
    () => routes.map((r) => reportsNearRoute(visibleReports, r.points)),
    [routes, visibleReports]
  );
  const riskByRoute = routes.map((_, i) =>
    Math.max(
      alertsReady ? riskLevel(alertsByRoute[i]) : 0,
      communityRisk(nearbyByRoute[i])
    )
  );
  const nearbyReports = nearbyByRoute[activeIndex] ?? [];
  const liveRisk = riskByRoute[activeIndex] ?? 0;
  const hasLiveRisk = floodAlerts.length > 0 || nearbyReports.length > 0;

  // Every distinct alert across all routes (so the map shows what a route is avoiding)
  const allAlerts = alertsReady
    ? [...new Map(alertsByRoute.flat().map((a) => [a.id, a])).values()]
    : [];
  const bannerAlerts = floodAlerts.map(toBannerAlert);
  const anyRisk =
    allAlerts.length > 0 ||
    nearbyByRoute.some((n) => n.length > 0) ||
    routes.some((r) => r.risk.score >= 30);

  // Safer alternative: lower live risk, or the same live risk with a clearly
  // lower flood score. Fastest wins ties.
  let saferIndex = -1;
  if (alertsReady && (liveRisk > 0 || scoreOf(activeIndex) >= 30)) {
    const candidates = routes
      .map((r, i) => ({ i, risk: riskByRoute[i], score: scoreOf(i), time: r.duration }))
      .filter(
        (c) =>
          c.i !== activeIndex &&
          (c.risk < liveRisk ||
            (c.risk === liveRisk && c.score <= scoreOf(activeIndex) - 10))
      )
      .sort((a, b) => a.risk - b.risk || a.score - b.score || a.time - b.time);
    if (candidates.length > 0) saferIndex = candidates[0].i;
  }
  const extraMinutes =
    saferIndex !== -1
      ? Math.round(
          (routes[saferIndex].duration - routes[activeIndex].duration) / 60
        )
      : 0;

  if (!userLocation) {
    return (
      <div style={{ padding: '20px', fontSize: '18px' }}>
        Getting your location...
      </div>
    );
  }

  const buttonStyle = {
    marginTop: '8px',
    marginRight: '8px',
    padding: '6px 12px',
    fontSize: '14px',
    cursor: 'pointer',
  };
  const checkLabelStyle = {
    color: '#eee',
    fontSize: '13px',
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    whiteSpace: 'nowrap',
  };

  return (
    <div
      style={{
        height: '100vh',
        width: '100vw',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <RouteForm
        from={from}
        to={to}
        onFromChange={setFrom}
        onToChange={setTo}
        onPickFrom={pickFrom}
        onPickTo={pickTo}
        onSwap={swapEnds}
        onSubmit={() => planRoute(from, to)}
        searching={searching}
        toInputRef={searchInputRef}
      />
      <SearchProgress progress={progress} />

      {notice && (
        <div
          role="status"
          style={{
            padding: '8px 12px',
            background: '#3a2e05',
            color: '#fde68a',
            fontSize: '15px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '8px',
            textAlign: 'left',
          }}
        >
          <span>{notice}</span>
          {didYouMean?.places.map((place) => (
            <button
              key={`${place.label}|${place.detail}`}
              type="button"
              onClick={() => pickSuggestion(didYouMean.field, place)}
              style={{ padding: '3px 10px', fontSize: '14px', borderRadius: '999px', border: '1px solid #fde68a', background: 'transparent', color: '#fde68a', cursor: 'pointer' }}
            >
              {place.label}
              {place.detail && <span style={{ opacity: 0.75 }}> · {place.detail}</span>}
            </button>
          ))}
        </div>
      )}

      {reportNotice && (
        <div style={{ padding: '10px', background: '#166534', color: '#fff', fontSize: '15px' }}>
          {reportNotice}
        </div>
      )}

      <FloodAlertBanner alerts={bannerAlerts} />

      <div
        style={{
          padding: '6px 10px',
          background: '#333',
          color: '#eee',
          fontSize: '13px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '12px 16px',
        }}
      >
        {REPORTS_ENABLED && (
          <>
            <button
              onClick={() => {
                setReportMode(true);
                setPendingPin(null);
              }}
              style={{ padding: '4px 12px', fontSize: '14px', cursor: 'pointer' }}
            >
              Report flooding
            </button>
            <label style={checkLabelStyle}>
              <input
                type="checkbox"
                checked={showReports}
                onChange={(e) => setShowReports(e.target.checked)}
              />
              Community reports
            </label>
          </>
        )}
        {USE_SAMPLE_POINTS && (
          <label style={checkLabelStyle}>
            <input
              type="checkbox"
              checked={showFloodPoints}
              onChange={(e) => setShowFloodPoints(e.target.checked)}
            />
            Sample flood points
          </label>
        )}
        <span>
          <span style={{ color: '#e02424' }}>■</span> Flood Warning
        </span>
        <span>
          <span style={{ color: '#ea580c' }}>■</span> Flood Watch
        </span>
        <span>
          <span style={{ color: '#eab308' }}>■</span> Advisory
        </span>
        <span style={{ opacity: 0.8 }}>
          {USE_SAMPLE_POINTS
            ? 'Alerts: live from the National Weather Service. Route line: sample flood score.'
            : 'Alerts: live from the National Weather Service.'}
        </span>
        {DEMO && (
          <span style={{ color: '#fbbf24' }}>
            DEMO MODE: simulated alert, not real data
          </span>
        )}
        {USE_SAMPLE_POINTS && (
          <span style={{ color: '#fbbf24' }}>
            SAMPLE FLOOD POINTS: made-up test data
          </span>
        )}
      </div>

      {reportMode && (
        <div style={{ padding: '10px', background: '#1e40af', color: '#fff', fontSize: '15px' }}>
          Tap the map where the road is flooded.
          <button style={buttonStyle} onClick={() => setReportMode(false)}>
            Cancel
          </button>
        </div>
      )}
      {pendingPin && (
        <div style={{ padding: '10px', background: '#1e40af', color: '#fff', fontSize: '15px' }}>
          How bad is it?
          <button style={buttonStyle} onClick={() => sendReport('minor')}>
            Water on road
          </button>
          <button style={buttonStyle} onClick={() => sendReport('impassable')}>
            Impassable
          </button>
          <button style={buttonStyle} onClick={() => setPendingPin(null)}>
            Cancel
          </button>
        </div>
      )}

      {routePoints && !alertsReady && !alertError && (
        <div style={{ padding: '10px', background: '#374151', color: '#fff', fontSize: '15px' }}>
          Checking live flood alerts for your route(s)...
        </div>
      )}

      {routePoints && alertError && (
        <div style={{ padding: '10px', background: '#374151', color: '#fff', fontSize: '15px' }}>
          Could not reach the National Weather Service, so flood alerts could
          not be checked. This does not mean the route is clear. Check current
          conditions before you go.
        </div>
      )}

      {routePoints && (
        <div style={{ display: 'flex', flexWrap: 'wrap' }}>
          {alertsReady && (
            <div
              style={{
                flex: '1 1 380px',
                padding: '10px',
                background:
                  liveRisk === 2 ? '#7f1d1d' : liveRisk === 1 ? '#92400e' : '#14532d',
                color: '#fff',
                fontSize: '15px',
                textAlign: 'left',
              }}
            >
              {hasLiveRisk ? (
                <>
                  <strong>⚠ Live flood risk: {RISK_LABELS[liveRisk]}.</strong>{' '}
                  {floodAlerts.length} NWS alert
                  {floodAlerts.length === 1 ? '' : 's'} and {nearbyReports.length}{' '}
                  community report{nearbyReports.length === 1 ? '' : 's'} along
                  this route (
                  {nearbyReports.filter((r) => r.severity === 'impassable').length}{' '}
                  marked impassable).
                </>
              ) : (
                <>
                  No active NWS flood alerts along this route right now. This
                  does not guarantee the roads are clear.
                </>
              )}

              {saferIndex !== -1 ? (
                <div>
                  <button
                    style={buttonStyle}
                    onClick={() => setActiveIndex(saferIndex)}
                  >
                    Switch to safer route (
                    {extraMinutes > 0
                      ? `+${extraMinutes} min`
                      : extraMinutes < 0
                      ? `${Math.abs(extraMinutes)} min faster`
                      : 'same time'}
                    , live risk: {RISK_LABELS[riskByRoute[saferIndex]]}, flood
                    score: {scoreOf(saferIndex)}/100)
                  </button>
                </div>
              ) : hasLiveRisk ? (
                <div style={{ marginTop: '8px' }}>
                  No safer alternative route was found. Check current
                  conditions before you go.
                </div>
              ) : null}

              {activeIndex !== 0 && (
                <div>
                  <button style={buttonStyle} onClick={() => setActiveIndex(0)}>
                    Back to fastest route
                  </button>
                </div>
              )}
            </div>
          )}
          {scoreRisk && (
            <div style={{ flex: '1 1 380px', display: 'flex' }}>
              <div style={{ flex: 1 }}>
                <RiskSummary
                  risk={scoreRisk}
                  note={
                    USE_SAMPLE_POINTS
                      ? 'Sample flood points (made-up test data, not real flooding).'
                      : 'No flood-point data is loaded. Live alerts and community reports are checked separately.'
                  }
                />
              </div>
            </div>
          )}
        </div>
      )}

      <div style={{ flex: 1, position: 'relative' }}>
        <MapContainer
          center={userLocation}
          zoom={12}
          minZoom={10}
          maxBounds={HOUSTON_BOUNDS}
          maxBoundsViscosity={1.0}
          style={{ height: '100%', width: '100%' }}
        >
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution="&copy; OpenStreetMap contributors"
          />
          <CircleMarker
            center={userLocation}
            radius={8}
            pathOptions={{ color: '#ffffff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }}
          >
            <Tooltip>Your location</Tooltip>
          </CircleMarker>
          {startPin && (
            <Marker position={startPin}>
              <Tooltip permanent direction="top" offset={[-15, -15]}>Start</Tooltip>
            </Marker>
          )}
          {destinationPin && (
            <Marker position={destinationPin}>
              <Tooltip permanent direction="top" offset={[-15, -15]}>Destination</Tooltip>
            </Marker>
          )}

          {showFloodPoints &&
            FLOODS.map((point) => (
              <CircleMarker
                key={`${point.lat},${point.lng},${point.id ?? ''}`}
                center={[point.lat, point.lng]}
                radius={4}
                pathOptions={{ color: '#0e7490', fillColor: '#22d3ee', fillOpacity: 0.7, weight: 1 }}
              >
                <Tooltip>
                  {USE_SAMPLE_POINTS ? 'Sample flood point' : 'Flood point'} ·{' '}
                  {point.depthFt ?? '?'} ft deep
                  {point.place ? ` · ${point.place}` : ''}
                </Tooltip>
              </CircleMarker>
            ))}

          <ReportPicker
            active={reportMode}
            onPick={(pos) => {
              setPendingPin(pos);
              setReportMode(false);
            }}
          />
          {pendingPin && <Marker position={pendingPin} />}
          {visibleReports.map((r) => (
            <CircleMarker
              key={r.id}
              center={[r.lat, r.lng]}
              radius={9}
              pathOptions={{
                color: r.severity === 'impassable' ? '#e02424' : '#eab308',
                fillOpacity: 0.6,
              }}
            >
              <Popup>
                Community report:{' '}
                {r.severity === 'impassable' ? 'impassable' : 'water on road'}
                <br />
                {Math.round((Date.now() - new Date(r.created_at)) / 60000)} min
                ago
              </Popup>
            </CircleMarker>
          ))}

          {/* Alternate routes: gray dashed, shown only when some route has a risk */}
          {anyRisk &&
            routes.map((r, i) =>
              i === activeIndex ? null : (
                <Polyline
                  key={`alt-${i}`}
                  positions={r.points}
                  pathOptions={{ color: '#6b7280', weight: 5, dashArray: '8 8' }}
                  eventHandlers={{ click: () => setActiveIndex(i) }}
                />
              )
            )}

          {/* Active route on top, colored stretch by stretch by flood score */}
          {scoreRisk && routePoints && <RiskRoute segments={scoreRisk.segments} />}
          <FitToRoute points={routePoints} />

          {/* Alert areas, colored by severity */}
          {allAlerts
            .filter((a) => a.geometry)
            .map((a) => (
              <GeoJSON
                key={a.id}
                data={a}
                pathOptions={{
                  color: alertColor(a.properties.event),
                  weight: 2,
                  fillOpacity: 0.25,
                }}
              >
                <Popup>
                  <strong>{a.properties.event}</strong>
                  <br />
                  {a.properties.areaDesc}
                </Popup>
              </GeoJSON>
            ))}

          <MapLongPress onPick={openPinMenu} />
          {pinMenu && (
            <Popup position={[pinMenu.lat, pinMenu.lng]} eventHandlers={{ remove: () => setPinMenu(null) }}>
              <div style={{ minWidth: '190px' }}>
                <strong>{pinMenu.address?.label || 'Dropped pin'}</strong>
                <div style={{ fontSize: '12px', color: '#555', margin: '2px 0 8px' }}>
                  {pinMenu.loading ? 'Finding address…' : pinMenu.address?.detail || pinDetail(pinMenu.lat, pinMenu.lng)}
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button type="button" onClick={() => choosePin('from')} style={{ flex: 1, padding: '6px 8px', cursor: 'pointer' }}>
                    Start here
                  </button>
                  <button
                    type="button"
                    onClick={() => choosePin('to')}
                    style={{ flex: 1, padding: '6px 8px', cursor: 'pointer', background: '#111', color: '#fff', border: 0, borderRadius: '4px' }}
                  >
                    Go here
                  </button>
                </div>
              </div>
            </Popup>
          )}
        </MapContainer>
        {guidance && (
          <SafetyGuidance
            reason={guidance.reason}
            risk={scoreRisk}
            onShowRoute={() => setGuidance(null)}
            onClose={closeGuidance}
          />
        )}
      </div>
    </div>
  );
}

export default App;
