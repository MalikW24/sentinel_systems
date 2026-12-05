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

A web app that plans driving routes in Houston and shows how risky each one is for flooding. Most navigation apps pick the fastest route, not the safest one. This app scores every route before you drive it and checks it against **live National Weather Service alerts** and **community flood reports**. When a safer route exists, it suggests it.

> [!NOTE]
> Use the <ins>live site</ins> to try the app. There is nothing to install. The steps below are only for running your own copy.

## ✨ Features

- 🔎 **Start and destination fields** with a swap button and place suggestions
- 📌 **Long-press or right-click the map** to drop a pin
- 🗺️ **Fastest route plus alternates** on an interactive map
- 🔢 **Flood score from 0 to 100** that colors the route stretch by stretch
- ⛈️ **Live NWS flood alerts** checked along every route
- 🚦 **Live risk rating** with a one-click safer route
- 🆘 **Safety guidance screen** with 911 and 311 buttons for dangerous routes
- 📍 **Community flood reports** from other drivers
- ✅ **63 automated tests**

---

## 🛠️ Installation

**Requires** [Node.js](https://nodejs.org) 20.19 or newer.

```bash
git clone <your-repo-url>
cd sentinel_systems
npm install
npm run dev
```

Open the address Vite prints (usually `http://localhost:5173`) and allow location access.

| Command | What it does |
| --- | --- |
| `npm test` | Runs the 63 automated tests |
| `npm run build` | Builds the app into `dist/` |
| `npm run lint` | Checks the code with Oxlint |

### Optional: community reports

Create a file named `.env.local` in the project root:

```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

Without these values the app still works and the report button is hidden. Add `VITE_REPORTS_ENABLED=false` to turn reports off while keeping the keys. Restart the dev server after any change.

> [!WARNING]
> Keep `.env.local` out of GitHub.

### Demo modes

Add these to the end of the URL, for example `http://localhost:5173/?demo=warning&samplePoints=1`.

| Option | Effect |
| --- | --- |
| `?demo=warning` | Simulated Flash Flood Warning on your fastest route |
| `?demo=watch` or `?demo=advisory` | Simulated Flood Watch or Advisory |
| `?samplePoints=1` | Made-up flood points on central Houston roads for the flood score |

Both modes are labeled on screen as simulated data.

---

## 📦 Dependencies

- **Libraries:** React, React DOM, Leaflet and React-Leaflet
- **Tools:** Vite for building, Vitest for tests and Oxlint for linting
- **Data services:** the National Weather Service API, OSRM for routes, Nominatim and Photon for place search, OpenStreetMap for map tiles and Supabase for community reports

Only Supabase needs a key.

---

## 🧠 Implementation notes

**Two measures of risk.** Each route gets a live rating and a flood score.

| Measure | Based on | Shown as |
| --- | --- | --- |
| **Live risk** | Active NWS alerts and confirmed community reports | Low, Moderate or High bar with the safer-route button |
| **Flood score (0 to 100)** | Hurricane Harvey (2017) high-water marks near the route | Score card and the route line's color and pattern |

A Flood Warning rates High and any other flood alert rates Moderate. The flood score is historical. It shows where flooding has been recorded and not where water is right now. A score of 60 or more opens the safety guidance screen. The method is in [`docs/risk-score.md`](docs/risk-score.md) and usability results are in [`docs/usability-check.md`](docs/usability-check.md).

**Community reports.**
- A report appears only after <ins>3 reports</ins> land within 200 m of each other
- Reports expire after <ins>3 hours</ins>
- Each device can send <ins>one report every 10 minutes</ins>
- A checkbox hides all reports
- Reports are anonymous and unverified, so they add to official alerts and never replace them

<details>
<summary><b>Supabase table</b> (click to expand)</summary>

<br>

The app reads and writes a `reports` table with the columns `id`, `lat`, `lng`, `severity` (`minor` or `impassable`) and `created_at`. Turn on row level security with read and insert policies only.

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

- `src/App.jsx` holds the map, routing, live alerts and reporting
- `src/components/` holds the route form, risk summary, safety guidance and alert banner
- `src/risk/` holds the flood score and safety rules
- `src/route/`, `src/geo/` and `src/search/` handle start and destination points, place search and progress messages
- `src/reports.js` talks to Supabase
- `src/harveyData.js` and `src/data/` hold the flood points
- `docs/` holds the score method and usability check

</details>

> [!CAUTION]
> The app only knows about flooding that the NWS has alerted on, that users have reported or that was recorded during Hurricane Harvey. It cannot see every flooded road. Check local conditions before driving and **never drive through flooded roads**.

---

## 👥 Team

**Sentinel Systems**: Malik Williams, Kailen Brown, Shawn Anthony Webb and Youmbo Fatima Ane. CS 499 Senior Project, Texas Southern University, Fall 2026.
