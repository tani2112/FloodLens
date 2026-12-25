# FloodLens

[Live demo](https://flood-lens-fl.vercel.app/) · [User guide](docs/USER_GUIDE.md) · [Engineering status](docs/SIH26161.md) · [Contributing](CONTRIBUTING.md)

Play five example floods, run a scenario on six built-in elevation grids or draw a study area and supply your own terrain. The public demo follows the deployed version and may differ from this branch.

![Velocity bands and timeline for the illustrative Bhote Koshi event](docs/dashboard-velocity.jpg)

**Try the map.** Select Dhunche in the settlement list. Zoom in to see individual mapped buildings, roads and elevation contours. Open **3D view → Focus on buildings → Dhunche** to orbit the neighbourhood. Select **Velocity** to follow the flow at the same colour thresholds throughout playback. Each legend number is the lower speed of a band in m/s.

| [Street detail](docs/settlement.jpg) | [3D terrain](docs/settlement-3d.jpg) |
| --- | --- |
| ![Dhunche roads, contours and building footprints](docs/settlement.jpg) | ![Dhunche buildings on elevation data](docs/settlement-3d.jpg) |

**Use for exploration only.** Building footprints provide visual context. The hydraulic grid is much coarser than a house, heights are approximate and mapped coverage varies. Example corridors are illustrative. Follow official flood warnings for safety decisions.

## Start the web app

Use Node.js 22 or newer. From the repository root, run these commands.

```sh
cd frontend
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173). The examples and browser simulations work without a Python server. A Web Worker computes new runs, then IndexedDB stores them for this browser profile and site. Clearing site data removes these runs. Download any results you need to keep.

## Deploy on Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/tani2112/FloodLens/tree/feat/floodlens-simulation-upgrades)

Review the [Blueprint](render.yaml) and choose **Deploy** in your Render workspace. It publishes the upgraded branch as a static site with browser simulations, map tiles and offline playback. Saved runs are local to the new site. The Python API and database are optional and deployed separately. Auto-deploys are disabled, so you can choose when to publish future changes.

## Connect the optional API

In a second terminal at the repository root, start the Python 3.12 service.

```sh
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
alembic upgrade head
python -m uvicorn backend.main:app --port 8000
```

FastAPI initializes the database on startup. Check [API health](http://localhost:8000/api/v1/health) or [interactive documentation](http://localhost:8000/docs). Refresh **Simulations** in the web app. The **FloodLens server** option becomes available on the model step when the health check succeeds. Server runs use SQLAlchemy, SQLite by default, and files under `data/results/`.

- Vite proxies `/api` to `http://127.0.0.1:8000`. Set `API_PROXY_TARGET` when starting Vite to use a different development server.
- For a static deployment, build with `npm run build` inside `frontend`, serve `dist` at the site root and rewrite application routes to `index.html`. Set `VITE_DEMO_MODE=true` at build time to skip API discovery on a browser-only site.
- For a separately hosted API, set `VITE_API_BASE_URL` to its full URL ending in `/api/v1` and allow the frontend origin in `CORS_ORIGINS`. Keep the API on a trusted network or put authentication in front of it.
- To run both services with Docker, run `docker compose up --build` at the repository root and open [localhost](http://localhost/).

### Architecture

```mermaid
flowchart LR
    UI[React workspace] --> Maps[MapLibre / Leaflet / Three.js]
    UI --> Worker[Level 1 web worker]
    Worker --> Local[IndexedDB]
    UI --> API[FastAPI]
    API --> Jobs[Single worker / Level 1 or 2]
    Jobs --> Results[GIS files and timelines]
    API --> DB[SQLite or PostgreSQL with PostGIS]
    Terrain[Elevation grids] --> Worker
    Terrain --> Jobs
    Context[OpenFreeMap tiles] --> Maps
```

Run a single API process. At startup it requeues pending and interrupted jobs from the database. A restarted job recalculates from the beginning. For PostGIS, set a URL-safe `POSTGRES_PASSWORD` in your environment and run `docker compose -f docker-compose.yml -f compose.postgis.yml up --build`. This uses a separate database. The migration indexes study area bounds for `/api/v1/study-areas/at/point?lon=85.3&lat=28.2`. SQLite uses a bounds check.

The production build caches the application, built-in terrain and bundled map detail after the first successful online installation over HTTPS or localhost. Online basemaps, remote tiles, the server and new online terrain downloads require connectivity.

## How to interpret a run

**Example** runs use illustrative timelines, river corridors and exposure records. They help demonstrate the interface. Measured flood boundaries and independently verified validation scores are unavailable.

**Browser** and default **Server** runs use a Level 1 diffusive-wave approximation. Water enters at a single source cell with a volume-limited inflow. A four-neighbour update uses elevation, water depth and a capped Manning velocity estimate. Both implementations use a configurable one-to-five-second step and retain regular snapshots and full-run peaks. The displayed flood extent includes cells at least 0.1 m deep. Arrival uses a 0.05 m threshold. Exposure is sampled around listed settlement points. Road and infrastructure coverage varies by basin and data source.

The server also offers **experimental Level 2** shallow-water modelling with adaptive substeps. Its tests cover still water and an idealized dam break. Neither test establishes real-world accuracy. See the [method and evidence](docs/SIH26161.md).

The catalogue grids have approximate cell widths of 100–300 m. Terrain conditioning, closed grid edges, simplified inflow, coarse cell sizes and sparse settlement coverage can strongly affect results. The solver is uncalibrated. Use FloodLens for scenario exploration only. Follow official forecasts and emergency guidance for safety decisions.

## Terrain and attribution

The basin catalogue in [basins.json](frontend/src/data/basins.json) provides bounds, grid dimensions, cell sizes, sources and illustrative sites for Bhote Koshi, Rishi Ganga, Phuktal, Wapriyang, Kosi and Idukki. Keep this catalogue and [terrain assets](frontend/public/terrain) together when deploying the API.

- Elevation and shaded relief derive from [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) in Terrarium format. See the [source credits and licenses](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) for NASA, USGS and other contributors.
- Each `.bin` file contains resampled elevations with depressions filled for four-neighbour routing. Values are little-endian signed 16-bit metres in row-major order, north to south and west to east, across the catalogue's WGS84 bounds.
- The relief images have their own wider bounds. The drainage overlays are inferred from topography. Surveyed river channels may differ.
- Local [vector tile subset](frontend/public/context) from [OpenFreeMap and OpenMapTiles](https://openfreemap.org/credits/) includes © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL 1.0. The [manifest](frontend/src/data/context.json) records the tile source and filenames. Run `python scripts/prepare_context.py` with curl available to refresh the zoom 14 subset. Additional tiles load on demand. Data may be incomplete or out of date.
- Optional maps use [Esri World Imagery](https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer) and [Esri World Street Map](https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer), including HERE, Garmin, USGS and © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The local relief remains available if those services cannot load.

## Verification

Run backend tests from the repository root with the Python environment active.

```sh
python -m pip install -r requirements-dev.txt
alembic upgrade head
python -m unittest discover -s tests
```

Run the TypeScript production build and Playwright browser tests from the frontend directory.

```sh
cd frontend
npm run build
npx playwright install chromium
PYTHON="$(command -v python)" npm test
node check-offline.mjs
```

Set `CHROMIUM_PATH` to use an existing Chromium executable. The browser tests cover replay controls, map layers, downloads, input validation, local storage, comparison and a phone viewport without WebGL.

See the [rights notice](LICENSE) before reusing code or data.
