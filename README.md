Sentinel Systems: Houston Flood-Aware Route Planner

A web app that plans driving routes in Houston and checks them against live National Weather Service flood alerts and community flood reports. If your route crosses a flood risk, it suggests a safer alternative.

Live site: https://sentinelsystems.vercel.app

Use the live site to try the app. There is nothing to install. The steps below are only for running your own copy.

Features
Destination search with suggestions for Houston places
Fastest route plus alternates, drawn on an interactive map
Live NWS flood alerts checked along every route
Low, Moderate or High risk rating per route, with a one-click safer route
Community flood reports (tap the map to report water on the road)
Demo mode: add ?demo=warning, ?demo=watch or ?demo=advisory to the URL
Installation

Requires Node.js 20.19 or newer.

bash
git clone <repo-url>
cd sentinel_systems
npm install
npm run dev

Open the address Vite prints (usually http://localhost:5173) and allow location access.

Community reports are optional. To turn them on, create a .env.local file in the project root:

VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key

Without these values the app still works and the reporting feature is hidden. Restart the dev server after editing this file.

Dependencies
React and React DOM
Leaflet and React-Leaflet (map)
Vite (dev server and build)
Oxlint (linting)

Data services used (no API keys needed except Supabase):

National Weather Service API for flood alerts
OSRM for routes
Nominatim and Photon for place search
OpenStreetMap for map tiles
Supabase for community reports
Implementation notes

Risk rating. The app samples points along each route and checks them against active NWS flood alerts. A Flood Warning rates a route High. Any other flood alert rates it Moderate. Confirmed community reports within 150 m of a route can raise the rating too. The risk shown is the higher of the two.

Community reports.

A report only appears once at least 3 reports are within 200 m of each other.
Reports expire after 3 hours.
Each device can send one report every 10 minutes.
Users can hide all reports with the "Community reports" checkbox.
Reports are anonymous and unverified, so they supplement official alerts and do not replace them.

Supabase table. Reports are stored in a reports table with the columns id, lat, lng, severity (minor or impassable) and created_at. Enable row level security with read and insert policies only.

Settings you can change in src/App.jsx and src/reports.js: CONFIRM_COUNT, CONFIRM_RADIUS_M, COOLDOWN_MS and MAX_AGE_MS.

Project files.

src/App.jsx: map, routing, risk logic and reporting UI
src/reports.js: Supabase calls
src/PlaceSearchBox.jsx, localPlaces.js, placeSuggestions.js: destination search
src/harveyData.js: Hurricane Harvey high-water marks (reference data, not yet used)

Limitations. The app only knows about flooding that the NWS has alerted on or that users have reported. Always check local conditions before driving and never drive through flooded roads.

Team

Sentinel Systems
