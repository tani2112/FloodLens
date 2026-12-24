# FloodLens spatial data

The active catalogue is [basins.json](../frontend/src/data/basins.json). Its SHA-256 values identify the six signed 16-bit little-endian elevation grids in [terrain](../frontend/public/terrain). Grid rows run north to south. Columns run west to east. Bounds are WGS 84 cell edges. The source is Mapzen Terrain Tiles with resampling and terrain conditioning. Acquisition dates are unknown. The solver uses nominal square cell widths in metres, an approximation over geographic bounds. Relief images use wider Web Mercator extents.

Run `python scripts/prepare_data.py --basin IN` from the repository root to create a WGS 84 GeoTIFF, manifest, sample point layer and road layer in data/prepared/IN. The other keys are NP, UK, LD, WP and KS. Generated geographic rasters are for GIS interchange. The standalone projected DEM reader requires a north-up, square, metre-based grid with finite values and no unfilled NoData. Test-only synthetic raster generation stays separate.

The old data/processed folder mixes basins and includes a legacy synthetic elevation file. Do not treat this folder as one study area. Only roads.geojson is selected for the Idukki road example. The listed settlement points, breach locations and road corridor are illustrative. Reservoir outlines, population and surveyed building data are unavailable. External basemaps give geographic context only.

Run artifacts are written to data/results. Never expose this directory with a static file server. Some historic metadata files are incomplete. Missing frames stay unavailable. Keep uploads, result files and database backups out of Git.
