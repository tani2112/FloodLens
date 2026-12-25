# Using FloodLens

## Explore an example

Open the dashboard and select the basin name to switch runs. The first view shows an illustrative event on the Bhote Koshi. The four readings above the map reflect the selected frame. The settlement list summarizes risk across the entire run.

1. Press **Play** or drag the scrubber. The clock shows elapsed hours and minutes. Use the step buttons for individual frames. Playback advances one recorded frame at a time, and the spacing between records can vary.
2. Switch between **Depth**, **Velocity** and **Arrival time**. Open **Layers** to see the flood extent, change the base map or hide individual overlays.
3. Select a settlement on the map or in the risk list. The map shows its peak depth and first arrival time. Choose **Clear** to dismiss the readout.
4. Use **Measure or inspect** to select a point, measure distance between two or more points or measure an area using at least three points. The ruler menu also offers **Record replay** on compatible browsers.
5. Open **View results** for the chart and recorded values. Select a reading to inspect that frame.

The terrain, light and dark base maps use bundled data. Satellite imagery and street maps need access to external services. If WebGL is unavailable, FloodLens switches to a 2D Leaflet map. Three-dimensional terrain and WebM canvas recording require a compatible WebGL browser.

## Inspect a neighbourhood

Select a settlement in the dashboard list to zoom in. Under **Layers**, turn roads and buildings on or off. In **3D view**, choose a settlement under **Focus on buildings**. Drag to orbit and use the wheel to zoom. Select **Basin** for the whole valley. The footprint count refers to map polygons within roughly 1.4 km. Buildings can be split into multiple polygons or missing entirely. Roof heights may be estimated. Online areas depend on tile availability.

The velocity scale stays fixed in 2D and 3D.

| Speed in m/s | Colour |
| --- | --- |
| Below 0.5 | Blue |
| 0.5 to below 1 | Cyan |
| 1 to below 2 | Yellow |
| 2 to below 3 | Orange |
| 3 to below 6 | Red |
| 6 and above | Dark red |

These bands describe simulated speed. Settlement risk labels separately use depth and arrival. Example playback uses illustrative strips. For computed runs, the water layer reflects model cells. Individual structures do not obstruct flow in the hydraulic model. Browser arrows derive from net cell transfers. Server arrows estimate local downhill direction.

## Create a simulation

1. Choose **New simulation** and select a study area. Built-in basins fix the source, grid and listed settlements. For a browser run you can also draw a rectangle and place a breach. Choose online elevation or upload a north-up EPSG:4326 GeoTIFF with one pixel-area band in metres, under 24 MB and at most four million cells. Each side of the study area must span 0.5–80 km. The model resamples terrain.
2. Select a failure mechanism. Set the water head, reservoir volume, breach width, formation time, simulation duration and Manning’s roughness. Volume is in millions of cubic metres. The estimated peak precedes the available-volume limit. **Reset values** restores the starting parameters.
3. Select **This browser** or **FloodLens server**. The server offers an experimental Level 2 shallow-water option. Browser results stay on the current device and browser profile. Server storage requires the connected API described in the [setup instructions](../README.md).
4. Review the inputs and choose **Run simulation**, then **Confirm and run**. Keep the tab open while the run finishes.
5. Reopen saved runs from **Simulations**. Search by event, basin or ID. Filter by status or source. If the API started after the app, use **Refresh simulations**.

To compare input choices, create two runs in the same basin and vary one parameter. Open **Compare**, choose a baseline and a second run, then select **Compare**. Use **Play both** or the linked time slider. Each map displays its nearest saved frame. Read the two timestamps before interpreting differences. Two computed runs on matching grids also support **Swipe** and **Difference** for depth. Red indicates increased depth in B and blue indicates reduced depth. Percentage changes use the baseline and show a dash when the baseline is zero.

## Check assumptions

- The inflow preview shows step-average rates after the reservoir limit. A CSV segment shorter than one step can still contribute its full volume. Instantaneous collapse starts at peak discharge and decays exponentially.
- On eligible Level 1 runs, the sensitivity tool reruns a parameter at 80% and 120% of its starting value. The spread reflects just those choices. It is not a statistical confidence interval.
- For gauge context, supply increasing UTC timestamps ending in Z and the CSV header `time_utc,rain_mm,stage_m,discharge_m3s`. The first record defines scenario start. Rainfall and river stage provide context only.
- For infrastructure points, optional `population` counts refer to the people assigned to that point. Avoid duplicate counts. To test candidate routes, import 1–30 WGS84 LineStrings in a GeoJSON FeatureCollection inside the domain. The check samples saved flood frames. It can miss flooding between frames and cannot confirm a safe evacuation route.

## Read exposure and warnings

**Impact** lists settlements by arrival, depth or name. A recorded depth of at least 0.1 m counts as exposure. The risk bands change at 0.3 m, 1 m and 2.5 m. A depth of at least 1 m combined with arrival in under 15 minutes also counts as critical. An unlisted settlement has no assessment. Roads and infrastructure appear where data exists.

**Warnings** summarizes estimated exposure for the scenario. FloodLens sends no alerts. **Validation** explains the availability of independent observations. The examples use illustrative values. The Level 1 model is uncalibrated. Always use official sources for emergency decisions.

## Save results

Open **Export** after selecting the desired frame.

| Format | Contents |
| --- | --- |
| GeoJSON | Flood polygons and map values for the selected frame in WGS84 |
| KML | Polygon geometry for the selected frame, suitable for Google Earth |
| Timeline JSON | Time, depth, velocity, flooded area and discharge across all frames |
| Impact JSON | Settlement risk and available road information |
| CSV | Settlement coordinates, peak depth, arrival time and risk classification |
| PDF | Scenario summary, inputs and results |
| Print current view | Open the browser print dialog, including Save as PDF where supported |

**Record replay** saves the animated map canvas as a WebM video. HTML controls, settlement labels and surrounding panels are outside the recording.

## Appearance and 3D

Use the monitor, sun or moon icon beside **New simulation**. **Light** and **Dark** override your device setting. **System** tracks it. The preference is saved in the current browser. Change the map base independently in **Layers**. The desktop sidebar collapses with the panel icon. On a phone open **Menu**.

Select **3D view** on the map. Drag to orbit, right-drag to pan, and pinch or scroll to zoom. **Source** moves close to the release. **Basin** restores the full view. Click the terrain or flood for coordinates and values. **2D** returns to the same frame. You can also select the time of a peak in **Results**. Hours, minutes and optional seconds are shown on the clock.

## Working with your inputs

- On the scenario step, set the time step to 1–5 seconds. Optionally import a CSV with the header `time_s,discharge_m3s`. Use increasing seconds from zero to at least the simulation end, with nonnegative discharge. The maximum length is 5,000 rows. The reservoir volume still limits the total release.
- Import up to 250 WGS 84 point features in a GeoJSON FeatureCollection. Each needs a name and category property. Coordinates must fall inside the selected basin. **Impact → Infrastructure** links each point to the map. Use authorised files only. Browser drafts use session storage. Choosing the server sends those inputs to the connected API.
- **Data & exports** shows the run identifier, method, coverage and terrain digest. **Export** saves the current extent in GeoJSON, KML or a zipped shapefile with attributes. CSV contains the settlement report. JSON includes timeline or impact details. The print command uses your browser's PDF option.
- On a connected API, use **Projects** to register. Store the recovery key securely. Choose **New project run** for private server storage. The owner can grant one faculty reviewer access and revoke it by clearing the username. Guest runs in development are public. Signed-in project data requires the connected server. Device-only runs stay in that browser profile.

## Independent mask comparison

Use **Validation** on a computed run. Choose a recorded frame, download the blank grid and supply the source, observation UTC and scenario start UTC. Only use a defensible real-world scenario start. The elapsed time must match the frame. The example replays cannot be scored. Cells with no coverage are excluded. Scores are ratios on comparable cells. A zero denominator yields a dash. The saved JSON contains the difference grid and its class legend.

For a reviewed single-band categorical GeoTIFF, run the following with your own timestamps and paths. Water is 1, dry is 0, and NoData must be distinct.

```sh
python scripts/observation.py --basin IN --mask reviewed.tif \
  --scenario-start "$SCENARIO_START_UTC" --observed-at "$OBSERVATION_UTC" --output mask.json
```

The optional Earth Engine branch requires the earthengine-api package and an authenticated project. Replace the mask and observation-time options with `--project "$PROJECT" --scene "$SENTINEL1_SCENE" --vv-db "$REVIEWED_THRESHOLD"`. It reads one specified Sentinel-1 GRD VV acquisition. Review acquisition latency, coverage, shadow, layover, vegetation, wind and permanent water. A radar threshold is a candidate water mask. It cannot establish flood causation or independently validate a prediction without review. This connection has not been verified against a live account.

For a local Sentinel-1 comparison, use two co-registered VV backscatter rasters in dB with matching acquisition geometry. Supply reviewed thresholds. For example, the following command uses a 3 dB minimum drop and a −16 dB threshold.

```sh
python scripts/observation.py --basin IN --vv-pair before.tif after.tif \
  --vv-db -16 --drop-db 3 --scenario-start "$SCENARIO_START_UTC" \
  --observed-at "$OBSERVATION_UTC" --output candidate.json
```

Check the candidate mask against independent observations. The thresholds in this example are illustrative.
