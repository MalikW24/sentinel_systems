import { useState, useEffect, useMemo } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, Popup, CircleMarker, GeoJSON } from 'react-leaflet';
import { harveyMarks } from './harveyData';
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

const NEAR_METERS = 150; // how close a flood mark must be to count as "on your route"

// Shortest distance in meters from a point to the route line
function distanceToRouteMeters(point, route) {
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.cos((point[0] * Math.PI) / 180);
  let best = Infinity;
  for (let i = 0; i < route.length - 1; i++) {
    const ax = (route[i][1] - point[1]) * mPerDegLng;
    const ay = (route[i][0] - point[0]) * mPerDegLat;
    const bx = (route[i + 1][1] - point[1]) * mPerDegLng;
    const by = (route[i + 1][0] - point[0]) * mPerDegLat;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq === 0 ? 0 : -(ax * dx + ay * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < best) best = d;
  }
  return best;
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
        // NWS requires 4 decimal places or fewer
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

  // Remove duplicates (same alert covers several points) and keep flood events
  const byId = new Map();
  results.flat().forEach((f) => {
    if (f.properties.event && f.properties.event.includes('Flood')) {
      byId.set(f.id, f);
    }
  });
  return [...byId.values()];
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
  const [routePoints, setRoutePoints] = useState(null);
  const [floodAlerts, setFloodAlerts] = useState([]);

 function harveyColor(feet) {
  if (feet >= 3) return '#e02424';  // red: deep water
  if (feet >= 1) return '#ea580c';  // orange: moderate
  return '#eab308';                 // yellow: shallow
}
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

  useEffect(() => {
  if (!routePoints) {
    setFloodAlerts([]);
    return;
  }
  fetchFloodAlerts(routePoints).then(setFloodAlerts);
}, [routePoints]);
  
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

  const nearbyMarks = useMemo(() => {
  if (!routePoints) return [];
  return harveyMarks.filter(
    (m) => distanceToRouteMeters([m.lat, m.lng], routePoints) <= NEAR_METERS
  );
}, [routePoints]);

const deepest =
  nearbyMarks.length > 0
    ? Math.max(...nearbyMarks.map((m) => m.heightAboveGround))
    : 0;
const riskLabel = deepest >= 3 ? 'High' : deepest >= 1 ? 'Moderate' : 'Low';
const hasWarning = floodAlerts.some((a) => a.properties.event.includes('Warning'));
const liveRisk = hasWarning ? 'High' : floodAlerts.length > 0 ? 'Moderate' : 'Low';
  
  async function getRoute(start, end) {
    const url = `https://router.project-osrm.org/route/v1/driving/${start[1]},${start[0]};${end[1]},${end[0]}?overview=full&geometries=geojson`;

    const response = await fetch(url);
    const data = await response.json();

    if (data.routes && data.routes.length > 0) {
      const coords = data.routes[0].geometry.coordinates.map((point) => [
        point[1],
        point[0],
      ]);
      setRoutePoints(coords);
    } else {
      alert('Could not find a route between those two points.');
    }
  }

  if (!userLocation) {
    return (
      <div style={{ padding: '20px', fontSize: '18px' }}>
        Getting your location...
      </div>
    );
  }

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
  <span><span style={{ color: '#e02424' }}>●</span> 3+ ft of water</span>
  <span><span style={{ color: '#ea580c' }}>●</span> 1–3 ft</span>
  <span><span style={{ color: '#eab308' }}>●</span> under 1 ft</span>
  <span style={{ opacity: 0.8 }}>
    Hurricane Harvey (2017) high-water marks, demonstration data
  </span>
</div>

{routePoints && (
  <div
    style={{
      padding: '10px',
      background: floodAlerts.length > 0 ? '#1e3a8a' : '#14532d',
      color: '#fff',
      fontSize: '15px',
    }}
  >
    {floodAlerts.length > 0 ? (
      <>
        <strong>🔴 Live NWS alert:</strong> {floodAlerts.length} active flood
        alert{floodAlerts.length === 1 ? '' : 's'} along your route. Risk:{' '}
        {liveRisk}.
        <ul style={{ margin: '6px 0 0', paddingLeft: '20px' }}>
          {floodAlerts.map((a) => (
            <li key={a.id}>
              <strong>{a.properties.event}</strong>: {a.properties.headline}
            </li>
          ))}
        </ul>
      </>
    ) : (
      <>
        No active NWS flood alerts along this route right now. This does not
        guarantee the roads are clear.
      </>
    )}
  </div>
)}
      
{routePoints && (
  <div
    style={{
      padding: '10px',
      background: nearbyMarks.length > 0 ? '#7f1d1d' : '#14532d',
      color: '#fff',
      fontSize: '15px',
    }}
  >
    {nearbyMarks.length > 0 ? (
      <>
        <strong>⚠ Flood warning (historical):</strong> {nearbyMarks.length}{' '}
        Hurricane Harvey high-water mark{nearbyMarks.length === 1 ? '' : 's'}{' '}
        within {NEAR_METERS} m of your route, up to {deepest.toFixed(1)} ft
        above ground. Risk: {riskLabel}. Consider an alternate route and check
        current conditions before you go.
      </>
    ) : (
      <>
        No recorded Harvey high-water marks within {NEAR_METERS} m of this
        route. This does not guarantee the route is dry.
      </>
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
  {routePoints && (
    <Polyline positions={routePoints} color="blue" weight={5} />
  )}

  {routePoints && harveyMarks.map((m) => (
    <CircleMarker ...>
      ...
    </CircleMarker>
  ))}

  {/* NEW: live NWS alert areas */}
  {floodAlerts
    .filter((a) => a.geometry)
    .map((a) => (
      <GeoJSON
        key={a.id}
        data={a}
        pathOptions={{ color: '#2563eb', weight: 2, fillOpacity: 0.15 }}
      >
        <Popup>
          <strong>{a.properties.event}</strong>
          <br />
          {a.properties.areaDesc}
        </Popup>
      </GeoJSON>
    ))}
</MapContainer>
        
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution="&copy; OpenStreetMap contributors"
          />
          <Marker position={userLocation} />
          {destinationPin && <Marker position={destinationPin} />}
          {routePoints && (
            <Polyline positions={routePoints} color="blue" weight={5} />
          )}
         
         {routePoints && harveyMarks.map((m) => (
  <CircleMarker
    key={m.id}
    center={[m.lat, m.lng]}
    radius={7}
    pathOptions={{ color: harveyColor(m.heightAboveGround) }}
  >
    <Popup>
      <strong>Harvey high-water mark</strong>
      <br />
      {m.place}
      <br />
      Water height above ground: {m.heightAboveGround} ft
    </Popup>
  </CircleMarker>
))}
        </MapContainer>
      </div>
    </div>
  );
}

export default App;
