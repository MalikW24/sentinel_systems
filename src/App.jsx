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

  // Re-check live NWS alerts whenever a new route is drawn (includes DEMO)
  useEffect(() => {
  if (DEMO) {
    setFloodAlerts(routePoints ? [demoAlert] : []);
    return;
  }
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

  // Warnings = flooding happening or imminent. Watches/advisories = possible.
  const hasWarning = floodAlerts.some((a) =>
    a.properties.event.includes('Warning')
  );
  const liveRisk = hasWarning
    ? 'High'
    : floodAlerts.length > 0
    ? 'Moderate'
    : 'Low';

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
        <span>
          <span style={{ color: '#2563eb' }}>■</span> Active NWS flood alert
          area
        </span>
        <span style={{ opacity: 0.8 }}>
          Live data from the National Weather Service (api.weather.gov)
        </span>
      </div>

      {routePoints && (
        <div
          style={{
            padding: '10px',
            background: hasWarning
              ? '#7f1d1d'
              : floodAlerts.length > 0
              ? '#92400e'
              : '#14532d',
            color: '#fff',
            fontSize: '15px',
          }}
        >
          {floodAlerts.length > 0 ? (
            <>
              <strong>⚠ Live NWS alert:</strong> {floodAlerts.length} active
              flood alert{floodAlerts.length === 1 ? '' : 's'} along your
              route. Risk: {liveRisk}. Consider an alternate route and check
              current conditions before you go.
              <ul style={{ margin: '6px 0 0', paddingLeft: '20px' }}>
                {floodAlerts.map((a) => (
                  <li key={a.id}>
                    <strong>{a.properties.event}</strong>:{' '}
                    {a.properties.headline}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              No active NWS flood alerts along this route right now. This does
              not guarantee the roads are clear.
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

          {floodAlerts
            .filter((a) => a.geometry)
            .map((a) => (
              <GeoJSON
                key={a.id}
                data={a}
                pathOptions={{
                  color: '#2563eb',
                  weight: 2,
                  fillOpacity: 0.15,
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
