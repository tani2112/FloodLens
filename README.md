# FloodLens

Explore how a flood moves through a river basin. Play back five example events, run a new scenario on one of six elevation grids, and compare water depth, flow velocity, inundation and settlement exposure.

![FloodLens dashboard showing the Bhote Koshi example](docs/dashboard.png)

Choose **Light**, [**Dark**](docs/dashboard-dark.png) or **System** from the appearance icon in the top bar. Open [**3D view**](docs/terrain-3d.png) on a map to inspect the terrain and play the same timeline.

The [SIH26161 matrix](docs/SIH26161.md) tracks implemented features, test evidence and limitations. The [user guide](docs/USER_GUIDE.md) walks through the dashboard, model inputs, comparison and downloads.

## Start the web app

Use Node.js 18 or newer. From the repository root, run these commands.

```sh
cd frontend
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173). The examples and browser simulations work without a Python server. A Web Worker computes new runs, then IndexedDB stores them for this browser profile and site. Clearing site data removes these runs. Download any results you need to keep.

## Connect the optional API

In a second terminal at the repository root, start the Python 3.10+ service.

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

## How to interpret a run

**Example** runs use illustrative timelines, river corridors and exposure records. They help demonstrate the interface. Measured flood boundaries and independently verified validation scores are unavailable.

**Browser** and **Server** runs use a Level 1 diffusive-wave approximation. Water enters at a single source cell with a volume-limited inflow. A four-neighbour update uses elevation, water depth and a capped Manning velocity estimate. Both implementations use a configurable one-to-five-second step and retain regular snapshots and full-run peaks. The displayed flood extent includes cells at least 0.1 m deep. Arrival uses a 0.05 m threshold. Exposure is sampled around listed settlement points. Road and infrastructure coverage varies by basin and data source.

The grids have approximate cell widths of 100–300 m. Terrain conditioning, closed grid edges, simplified inflow, coarse cell sizes and sparse settlement coverage can strongly affect results. The solver is uncalibrated. Use FloodLens for scenario exploration only. Follow official forecasts and emergency guidance for safety decisions.

## Terrain and attribution

The basin catalogue in [basins.json](frontend/src/data/basins.json) provides bounds, grid dimensions, cell sizes, sources and illustrative sites for Bhote Koshi, Rishi Ganga, Phuktal, Wapriyang, Kosi and Idukki. Keep this catalogue and [terrain assets](frontend/public/terrain) together when deploying the API.

- Elevation and shaded relief derive from [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) in Terrarium format. See the [source credits and licenses](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) for NASA, USGS and other contributors.
- Each `.bin` file contains resampled elevations with depressions filled for four-neighbour routing. Values are little-endian signed 16-bit metres in row-major order, north to south and west to east, across the catalogue's WGS84 bounds.
- The relief images have their own wider bounds. The drainage overlays are inferred from topography. Surveyed river channels may differ.
- Optional maps use [Esri World Imagery](https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer) and [Esri World Street Map](https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer), including HERE, Garmin, USGS and © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The local relief remains available if those services cannot load.

## Verification

Run backend tests from the repository root with the Python environment active.

```sh
python -m pip install httpx
python -m unittest discover -s tests
```

Run the TypeScript production build and Playwright browser tests from the frontend directory.

```sh
cd frontend
npm run build
npx playwright install chromium
npm test
```

Set `CHROMIUM_PATH` to use an existing Chromium executable. The browser tests cover replay controls, map layers, downloads, input validation, local storage, comparison and a phone viewport without WebGL.
