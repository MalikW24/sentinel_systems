import { useState, useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, Popup, GeoJSON } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import './App.css';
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

// ---------- Demo mode: add ?demo=1 to the URL to simulate an alert ----------
const DEMO = new URLSearchParams(window.location.search).get('demo') === '1';

const demoAlert = {
  id: 'demo-1',
  type: 'Feature',
  geometry: {
    type: 'Polygon',
    coordinates: [[
      [-95.40, 29.74],
      [-95.34, 29.74],
      [-95.34, 29.78],
      [-95.40, 29.78],
      [-95.40, 29.74],
    ]],
  },
  properties: {
    event: 'Flash Flood Warning (DEMO)',
    headline: 'DEMO ONLY: not a real alert',
    areaDesc: 'Downtown Houston (demo area)',
  },
};

// ---------- Helpers ----------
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

// Take ~8 evenly spaced points along the route
function sampleRoute(route, count = 8) {
  if (route.length <= count) return route;
  const step = (route.length - 1) / (count - 1);
  return Array.from({ length: count }, (_, i) => route[Math.round(i * step)]);
}

// Ask the NWS for active alerts at each sampled point, keep only flood ones
async function fetchFloodAlerts(route) {
  const points = sampleRoute(route);

  const results = await Promise.all(
    points.map(async ([lat, lng]) => {
      try {
        const url = `https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lng.toFixed(4)}`;
        const res = await fetch(url);
        if (!res.ok) return [];
        const data = await res.json();
        return data.features || [];
      } catch {
        return [];
      }
    })
  );

  const byId = new Map();
  results.flat().forEach((f) => {
    if (f.properties.event && f.properties.event.includes('Flood')) {
      byId.set(f.id, f);
    }
  });
  return [...byId.values()];
}

// Alerts affecting one route (uses the fake alert in demo mode)
async function alertsForRoute(route) {
  if (DEMO) {
    const ring = demoAlert.geometry.coordinates[0];
    const hit = route.some(([lat, lng]) => pointInPolygon([lng, lat], ring));
    return hit ? [demoAlert] : [];
  }
  return fetchFloodAlerts(route);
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

  // Whenever new routes arrive, check every one against live alerts
  useEffect(() => {
    setAlertsByRoute([]);
    if (routes.length === 0) return;
    let cancelled = false;
    Promise.all(routes.map((r) => alertsForRoute(r.points))).then((res) => {
      if (!cancelled) setAlertsByRoute(res);
    });
    return () => {
      cancelled = true;
    };
  }, [routes]);

  async function handleSearch() {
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
  const risk = riskLevel(floodAlerts);

  // Find the best alternative that has LOWER risk than the current route
  let saferIndex = -1;
  if (alertsReady && risk > 0) {
    routes.forEach((r, i) => {
      if (i === activeIndex) return;
      const r2 = riskLevel(alertsByRoute[i]);
      if (r2 >= risk) return;
      if (saferIndex === -1) {
        saferIndex = i;
        return;
      }
      const best = riskLevel(alertsByRoute[saferIndex]);
      if (
        r2 < best ||
        (r2 === best && r.duration < routes[saferIndex].duration)
      ) {
        saferIndex = i;
      }
    });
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
        <input
          type="text"
          placeholder="Type a destination in Houston..."
          value={destinationText}
          onChange={(e) => setDestinationText(e.target.value)}
          style={{ flex: 1, padding: '8px', fontSize: '16px' }}
        />
        <button
          onClick={handleSearch}
          style={{ padding: '8px 16px', fontSize: '16px' }}
        >
          Search
        </button>
      </div>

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
      </div>

      {routePoints && !alertsReady && (
        <div style={{ padding: '10px', background: '#374151', color: '#fff', fontSize: '15px' }}>
          Checking live flood alerts for your route(s)...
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
          {floodAlerts.length > 0 ? (
            <>
              <strong>⚠ Live NWS alert:</strong> {floodAlerts.length} active
              flood alert{floodAlerts.length === 1 ? '' : 's'} along this
              route. Risk: {RISK_LABELS[risk]}.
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
                    , risk: {RISK_LABELS[riskLevel(alertsByRoute[saferIndex])]})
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

          {/* Alternate routes: gray dashed, click to switch */}
          {routes.map((r, i) =>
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

          {floodAlerts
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
