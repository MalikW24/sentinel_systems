<h1 align="center">🌊 Sentinel Systems</h1>
<h3 align="center">Houston Flood-Aware Route Planner</h3>

<p align="center">
  <a href="https://sentinelsystems.vercel.app"><b>🔗 Try the live site</b></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" alt="React">
  <img src="https://img.shields.io/badge/Vite-build-646CFF?logo=vite&logoColor=white" alt="Vite">
  <img src="https://img.shields.io/badge/Leaflet-map-199900?logo=leaflet&logoColor=white" alt="Leaflet">
  <img src="https://img.shields.io/badge/Supabase-reports-3ECF8E?logo=supabase&logoColor=white" alt="Supabase">
  <img src="https://img.shields.io/badge/Hosted%20on-Vercel-000000?logo=vercel&logoColor=white" alt="Vercel">
</p>

---

## 📖 About

A web app that plans driving routes in Houston and checks them against **live National Weather Service flood alerts** and **community flood reports**. If your route crosses a flood risk, it suggests a safer alternative.

> [!NOTE]
> Use the <ins>live site</ins> to try the app. There is nothing to install. The steps below are only for running your own copy.

## ✨ Features

- 🔎 Destination search with suggestions for Houston places
- 🗺️ Fastest route plus alternates on an interactive map
- ⛈️ Live NWS flood alerts checked along every route
- 🚦 **Low**, **Moderate** or **High** risk rating per route, with a one-click safer route
- 📍 Community flood reports (tap the map to report water on the road)
- 🧪 Demo mode: add `?demo=warning`, `?demo=watch` or `?demo=advisory` to the URL

---

## 🛠️ Installation

**Requires** [Node.js](https://nodejs.org) 20.19 or newer.

```bash
git clone <repo-url>
cd sentinel_systems
npm install
npm run dev
```

Open the address Vite prints (usually `http://localhost:5173`) and allow location access.

### Optional: turn on community reports

Create a file named `.env.local` in the project root:

```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

Without these values the app still works and the reporting feature is hidden. Restart the dev server after editing this file.

> [!WARNING]
> Do not commit `.env.local` to GitHub. Add it to your `.gitignore`.

---

## 📦 Dependencies

| Package | Purpose |
| --- | --- |
| **React** and **React DOM** | User interface |
| **Leaflet** and **React-Leaflet** | Interactive map |
| **Vite** | Dev server and build |
| **Oxlint** | Linting |

**Data services** (no API keys needed except Supabase)

| Service | Used for |
| --- | --- |
| National Weather Service API | Flood alerts |
| OSRM | Routes |
| Nominatim and Photon | Place search |
| OpenStreetMap | Map tiles |
| Supabase | Community reports |

---

## 🧠 Implementation notes

### Risk rating

The app samples points along each route and checks them against active NWS flood alerts.

| Source | Result |
| --- | --- |
| 🔴 Flood Warning | **High** |
| 🟠 Flood Watch or 🟡 Advisory | **Moderate** |
| 📍 Confirmed community reports within 150 m | Can raise the rating |

The risk shown is the higher of the NWS rating and the community rating.

### Community reports

- A report only appears once <ins>at least 3 reports</ins> are within 200 m of each other.
- Reports expire after <ins>3 hours</ins>.
- Each device can send <ins>one report every 10 minutes</ins>.
- Users can hide all reports with the **Community reports** checkbox.
- Reports are anonymous and unverified, so they supplement official alerts and do not replace them.

<details>
<summary><b>Supabase table setup</b> (click to expand)</summary>

<br>

Reports are stored in a `reports` table:

| Column | Notes |
| --- | --- |
| `id` | Primary key |
| `lat` | Latitude |
| `lng` | Longitude |
| `severity` | `minor` or `impassable` |
| `created_at` | Timestamp, defaults to now |

Enable row level security with read and insert policies only.

</details>

<details>
<summary><b>Settings you can change</b> (click to expand)</summary>

<br>

| Setting | File | Default |
| --- | --- | --- |
| `CONFIRM_COUNT` | `src/App.jsx` | 3 reports |
| `CONFIRM_RADIUS_M` | `src/App.jsx` | 200 m |
| `COOLDOWN_MS` | `src/App.jsx` | 10 minutes |
| `MAX_AGE_MS` | `src/reports.js` | 3 hours |

</details>

<details>
<summary><b>Project files</b> (click to expand)</summary>

<br>

- `src/App.jsx`: map, routing, risk logic and reporting UI
- `src/reports.js`: Supabase calls
- `src/PlaceSearchBox.jsx`, `localPlaces.js`, `placeSuggestions.js`: destination search
- `src/harveyData.js`: Hurricane Harvey high-water marks (reference data, not yet used)

</details>

> [!CAUTION]
> The app only knows about flooding that the NWS has alerted on or that users have reported. Always check local conditions before driving and **never drive through flooded roads**.

---

## 👥 Team

**Sentinel Systems**
