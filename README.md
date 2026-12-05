<h1 align="center">🌊 Sentinel Systems</h1>
<h3 align="center">Houston Flood-Aware Route Planner</h3>

<p align="center">
  <a href="https://sentinelsystems.vercel.app"><b>🔗 Try the live site</b></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" alt="React">
  <img src="https://img.shields.io/badge/Vite-build-646CFF?logo=vite&logoColor=white" alt="Vite">
  <img src="https://img.shields.io/badge/Leaflet-map-199900?logo=leaflet&logoColor=white" alt="Leaflet">
  <img src="https://img.shields.io/badge/Vitest-63%20tests-6E9F18?logo=vitest&logoColor=white" alt="Vitest">
  <img src="https://img.shields.io/badge/Supabase-reports-3ECF8E?logo=supabase&logoColor=white" alt="Supabase">
  <img src="https://img.shields.io/badge/Hosted%20on-Vercel-000000?logo=vercel&logoColor=white" alt="Vercel">
</p>

---

## 📖 About

A web app that plans driving routes in Houston and shows how risky each one is for flooding. Most navigation apps pick the fastest route, not the safest one. This app scores each route before you drive it, checks it against **live National Weather Service flood alerts** and **community flood reports**, and suggests a safer route when one exists.

> [!NOTE]
> Use the <ins>live site</ins> to try the app. There is nothing to install. The steps below are only for running your own copy.

## ✨ Features

- 🔎 **Start and destination fields** with suggestions, popular Houston places, recent places and a swap button
- 📌 **Long-press (or right-click) the map** to drop a pin and choose "Start here" or "Go here"
- 🗺️ **Fastest route plus alternates** on an interactive map
- 🔢 **Flood score from 0 to 100** for each route, with the route colored stretch by stretch (patterns and icons also work without color vision)
- ⛈️ **Live NWS flood alerts** checked along every route, shown in an alert banner
- 🚦 **Live risk rating** (Low, Moderate or High) with a one-click **safer route** suggestion
- 🆘 **Safety guidance screen** with 911 and 311 buttons for dangerous routes
- 📍 **Community flood reports** (tap the map to report water on the road)
- ✅ **63 automated tests** (`npm test`)
- 🧪 **Demo modes** for testing (see below)

---

## 🛠️ Installation

**Requires** [Node.js](https://nodejs.org) 20.19 or newer.

```bash
git clone <repo-url>
cd Sentinel-Systems
npm install
npm run dev
```

Open the address Vite prints (usually `http://localhost:5173`) and allow location access.

Other commands:

| Command | What it does |
| --- | --- |
| `npm test` | Runs the 63 automated tests |
| `npm run build` | Creates a production build in `dist/` |
| `npm run lint` | Runs Oxlint |

### Optional: turn on community reports

Copy `.env.example` to `.env.local` and fill in your Supabase values:

```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
VITE_REPORTS_ENABLED=true
```

Without these values the app still works and the reporting feature is hidden. Set `VITE_REPORTS_ENABLED=false` to turn reports off without removing the keys. Restart the dev server after editing this file.

> [!WARNING]
> Do not commit `.env.local` to GitHub. It is already listed in `.gitignore`.

### Demo modes

Add these to the URL (for example `http://localhost:5173/?demo=warning&samplePoints=1`):

| URL option | Effect |
| --- | --- |
| `?demo=warning` | Simulated Flash Flood Warning on your fastest route (red) |
| `?demo=watch` | Simulated Flood Watch (orange) |
| `?demo=advisory` | Simulated Flood Advisory (yellow) |
| `?samplePoints=1` | Uses made-up flood points along central Houston roads for the flood score, so the score and safety screen are easy to demonstrate |

Both demo modes are labeled on screen as simulated data.

---

## 📦 Dependencies

| Package | Purpose |
| --- | --- |
| **React** and **React DOM** | User interface |
| **Leaflet** and **React-Leaflet** | Interactive map |
| **Vite** | Dev server and build |
| **Vitest** | Automated tests |
| **Oxlint** | Linting |

**Data services** (no API keys needed except Supabase)

| Service | Used for |
| --- | --- |
| National Weather Service API | Live flood alerts |
| OSRM | Routes |
| Nominatim and Photon | Place search |
| OpenStreetMap | Map tiles |
| Supabase | Community reports |

---

## 🧠 Implementation notes

### Two kinds of risk

Each route shows two separate measures:

| Measure | Based on | Shown as |
| --- | --- | --- |
| **Live risk** | Active NWS flood alerts plus confirmed community reports | Low, Moderate or High bar, with the safer-route button |
| **Flood score (0 to 100)** | Hurricane Harvey (2017) high-water marks near the route | Score card, and the color and pattern of the route line |

The flood score is historical. It shows where flooding has been recorded, not where water is right now. Live risk comes from the NWS: a Flood Warning is High and any other flood alert is Moderate.

### Flood score

Each known flood point within 150 m of the route adds a contribution based on how close it is and how deep the water was. The contributions combine into one score from 0 to 100, and a score of 60 or more opens the safety guidance screen. The full method is in [`docs/risk-score.md`](docs/risk-score.md). Usability results are in [`docs/usability-check.md`](docs/usability-check.md).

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
| `HIGH_RISK_SCORE` | `src/risk/safetyGuidance.js` | 60 |

</details>

<details>
<summary><b>Project files</b> (click to expand)</summary>

<br>

- `src/App.jsx`: map, routing, live alerts, reporting and page layout
- `src/components/`: route form, risk summary, safety guidance, alert banner and map pieces
- `src/risk/`: flood score, route styling and safety guidance rules
- `src/route/`, `src/geo/`, `src/search/`: start and destination handling, place search and progress messages
- `src/alerts/`: alert display rules
- `src/localPlaces.js`: built-in Houston places and recent places
- `src/reports.js`: Supabase calls
- `src/harveyData.js` and `src/data/`: flood point data
- `docs/`: flood score method and usability check

</details>

> [!CAUTION]
> The app only knows about flooding that the NWS has alerted on, that users have reported or that was recorded during Hurricane Harvey. It does not know about every flooded road. Always check local conditions before driving and **never drive through flooded roads**.

---

## 👥 Team

**Sentinel Systems**: Malik Williams, Kailen Brown, Shawn Anthony Webb and Youmbo Fatima Ane. CS 499 Senior Project, Texas Southern University, Fall 2026.
