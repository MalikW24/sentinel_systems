import { useState, useEffect, useMemo } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, Popup, GeoJSON, CircleMarker, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import './App.css';
import PlaceSearchBox from './PlaceSearchBox.jsx';
import { fetchReports, submitReport, REPORTS_ENABLED } from './reports.js';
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
  const houstonCenter = [29.7604, -95.3698];
  const houstonBounds = [
    [29.45, -95.85], // Southwest corner
    [30.15, -94.95], // Northeast corner
  ];

  const [userLocation, setUserLocation] = useState(null);
  const [destinationText, setDestinationText] = useState('');
  const [destinationPin, setDestinationPin] = useState(null);
  const [routes, setRoutes] = useState([]); // [{ points, duration, distance }]
  const [activeIndex, setActiveIndex] = useState(0);
  const [alertsByRoute, setAlertsByRoute] = useState([]); // one alerts array per route
  const [alertError, setAlertError] = useState(false);
  const [reports, setReports] = useState([]);
  const [reportMode, setReportMode] = useState(false); // waiting for a map tap
  const [pendingPin, setPendingPin] = useState(null); // tapped, waiting for severity
  const [showReports, setShowReports] = useState(true); // user toggle
  const [reportNotice, setReportNotice] = useState(''); // message after sending

  useEffect(() => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setUserLocation([
            position.coords.latitude,
            position.coords.longitude,
          ]);
        },
        (error) => {
          alert(
            'Could not get your location, using default Houston center instead.'
          );
          setUserLocation(houstonCenter);
        }
      );
    } else {
      setUserLocation(houstonCenter);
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

  async function handleSearch() {
    if (!destinationText.trim()) return;
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
        destinationText
      )}, Houston, TX`;
      const response = await fetch(url);
      const results = await response.json();

      if (results.length === 0) {
        alert('Could not find that location. Try being more specific.');
        return;
      }

      const lat = parseFloat(results[0].lat);
      const lon = parseFloat(results[0].lon);
      setDestinationPin([lat, lon]);

      if (userLocation) {
        await getRoute(userLocation, [lat, lon]);
      }
    } catch (err) {
      alert('Something went wrong while searching. Please try again.');
    }
  }

  // A suggestion was chosen: its location is already known, so skip the address lookup.
  async function handlePickPlace(place) {
    setDestinationText(place.label);
    setDestinationPin([place.lat, place.lng]);
    try {
      if (userLocation) await getRoute(userLocation, [place.lat, place.lng]);
    } catch (err) {
      alert('Something went wrong while finding a route. Please try again.');
    }
  }

  async function getRoute(start, end) {
    const url = `https://router.project-osrm.org/route/v1/driving/${start[1]},${start[0]};${end[1]},${end[0]}?overview=full&geometries=geojson&alternatives=true`;

    const response = await fetch(url);
    const data = await response.json();

    if (data.routes && data.routes.length > 0) {
      const parsed = data.routes.map((r) => ({
        points: r.geometry.coordinates.map((p) => [p[1], p[0]]),
        duration: r.duration, // seconds
        distance: r.distance, // meters
      }));
      setActiveIndex(0);
      setRoutes(parsed);
    } else {
      alert('Could not find a route between those two points.');
    }
  }

  // ---------- Derived values ----------
  const routePoints = routes[activeIndex]?.points ?? null;
  const alertsReady =
    routes.length > 0 && alertsByRoute.length === routes.length;
  const floodAlerts = alertsReady ? alertsByRoute[activeIndex] : [];

  // Community reports near each route, and combined risk per route
  // Only confirmed clusters count, and only if the user has reports turned on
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
  const risk = riskByRoute[activeIndex] ?? 0;

  // Every distinct alert across all routes (so the map shows what a route is avoiding)
  const allAlerts = alertsReady
    ? [...new Map(alertsByRoute.flat().map((a) => [a.id, a])).values()]
    : [];
  const anyRisk =
    allAlerts.length > 0 || nearbyByRoute.some((n) => n.length > 0);

  // Safer alternative: lower risk than the current route, then fastest
  let saferIndex = -1;
  if (alertsReady && risk > 0) {
    const candidates = routes
      .map((r, i) => ({ i, risk: riskByRoute[i], time: r.duration }))
      .filter((c) => c.i !== activeIndex && c.risk < risk)
      .sort((a, b) => a.risk - b.risk || a.time - b.time);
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

  return (
    <div
      style={{
        height: '100vh',
        width: '100vw',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div
        style={{
          padding: '10px',
          background: '#222',
          display: 'flex',
          gap: '8px',
        }}
      >
        <PlaceSearchBox
          placeholder="Type a destination in Houston..."
          value={destinationText}
          onChange={setDestinationText}
          onSubmit={handleSearch}
          onPick={handlePickPlace}
        />
        <button
          onClick={handleSearch}
          style={{ padding: '8px 16px', fontSize: '16px' }}
        >
          Search
        </button>
        {REPORTS_ENABLED && (
          <>
            <button
              onClick={() => {
                setReportMode(true);
                setPendingPin(null);
              }}
              style={{ padding: '8px 16px', fontSize: '16px' }}
            >
              Report flooding
            </button>
            <label
              style={{
                color: '#eee',
                fontSize: '14px',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                whiteSpace: 'nowrap',
              }}
            >
              <input
                type="checkbox"
                checked={showReports}
                onChange={(e) => setShowReports(e.target.checked)}
              />
              Community reports
            </label>
          </>
        )}
      </div>

      {reportNotice && (
        <div style={{ padding: '10px', background: '#166534', color: '#fff', fontSize: '15px' }}>
          {reportNotice}
        </div>
      )}

      <div
        style={{
          padding: '6px 10px',
          background: '#333',
          color: '#eee',
          fontSize: '13px',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '16px',
        }}
      >
        <span>
          <span style={{ color: '#e02424' }}>■</span> Flood Warning
          (happening/imminent)
        </span>
        <span>
          <span style={{ color: '#ea580c' }}>■</span> Flood Watch (possible)
        </span>
        <span>
          <span style={{ color: '#eab308' }}>■</span> Advisory
        </span>
        <span style={{ opacity: 0.8 }}>
          Live data from the National Weather Service (api.weather.gov)
        </span>
        {DEMO && (
          <span style={{ color: '#fbbf24' }}>
            DEMO MODE: simulated alert, not real data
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

      {routePoints && alertsReady && (
        <div
          style={{
            padding: '10px',
            background:
              risk === 2 ? '#7f1d1d' : risk === 1 ? '#92400e' : '#14532d',
            color: '#fff',
            fontSize: '15px',
          }}
        >
          {floodAlerts.length > 0 || nearbyReports.length > 0 ? (
            <>
              <strong>⚠ Flood risk: {RISK_LABELS[risk]}.</strong>{' '}
              {floodAlerts.length} NWS alert
              {floodAlerts.length === 1 ? '' : 's'} and {nearbyReports.length}{' '}
              community report{nearbyReports.length === 1 ? '' : 's'} along
              this route (
              {nearbyReports.filter((r) => r.severity === 'impassable').length}{' '}
              marked impassable).
              <ul style={{ margin: '6px 0 0', paddingLeft: '20px' }}>
                {floodAlerts.map((a) => (
                  <li key={a.id}>
                    <strong>{a.properties.event}</strong>:{' '}
                    {a.properties.headline}
                  </li>
                ))}
              </ul>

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
                    , risk: {RISK_LABELS[riskByRoute[saferIndex]]})
                  </button>
                </div>
              ) : (
                <div style={{ marginTop: '8px' }}>
                  No safer alternative route was found. Check current
                  conditions before you go.
                </div>
              )}
            </>
          ) : (
            <>
              No active NWS flood alerts along this route right now. This does
              not guarantee the roads are clear.
            </>
          )}

          {activeIndex !== 0 && (
            <div>
              <button style={buttonStyle} onClick={() => setActiveIndex(0)}>
                Back to fastest route
              </button>
            </div>
          )}
        </div>
      )}

      <div style={{ flex: 1 }}>
        <MapContainer
          center={userLocation}
          zoom={12}
          minZoom={10}
          maxBounds={houstonBounds}
          maxBoundsViscosity={1.0}
          style={{ height: '100%', width: '100%' }}
        >
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution="&copy; OpenStreetMap contributors"
          />
          <Marker position={userLocation} />
          {destinationPin && <Marker position={destinationPin} />}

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

          {/* Alternate routes: gray dashed, shown only when some route has an alert */}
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

          {/* Active route on top */}
          {routePoints && (
            <Polyline positions={routePoints} color="blue" weight={5} />
          )}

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
        </MapContainer>
      </div>
    </div>
  );
}

export default App;
