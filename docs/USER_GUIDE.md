# Using FloodLens

## Explore an example

Open the dashboard and select the basin name to switch runs. The first view shows an illustrative event on the Bhote Koshi. The four readings above the map reflect the selected frame. The settlement list summarizes risk across the entire run.

1. Press **Play** or drag the scrubber. The clock shows elapsed hours and minutes. Use the step buttons for individual frames. Playback advances one recorded frame at a time, and the spacing between records can vary.
2. Switch between **Depth**, **Velocity** and **Arrival time**. Open **Layers** to see the flood extent, change the base map or hide individual overlays.
3. Select a settlement on the map or in the risk list. The map shows its peak depth and first arrival time. Choose **Clear** to dismiss the readout.
4. Use **Measure or inspect** to select a point, measure distance between two or more points or measure an area using at least three points. The ruler menu also offers **Record replay** on compatible browsers.
5. Open **View results** for the chart and recorded values. Select a reading to inspect that frame.

The terrain, light and dark base maps use bundled data. Satellite imagery and street maps need access to external services. If WebGL is unavailable, FloodLens switches to a 2D Leaflet map. Three-dimensional terrain and WebM canvas recording require a compatible WebGL browser.

## Create a simulation

1. Choose **New simulation** and select a study area. The basin fixes the source location, terrain grid and listed settlements.
2. Select a failure mechanism. Set the water head, reservoir volume, breach width, formation time, simulation duration and Manning’s roughness. Volume is in millions of cubic metres. The estimated peak precedes the available-volume limit. **Reset values** restores the starting parameters.
3. Select **This browser** or **FloodLens server**. Browser results stay on the current device and browser profile. Server storage requires the connected API described in the [setup instructions](../README.md).
4. Review the inputs and choose **Run simulation**, then **Confirm and run**. Keep the tab open while the run finishes.
5. Reopen saved runs from **Simulations**. Search by event, basin or ID. Filter by status or source. If the API started after the app, use **Refresh simulations**.

To compare input choices, create two runs in the same basin and vary one parameter. Open **Compare**, choose a baseline and a second run, then select **Compare**. The maps use each run's frame with the largest flooded area. Percentage changes use the baseline and show a dash when the baseline is zero.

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
| Print current view | Open the browser print dialog, including Save as PDF where supported |

**Record replay** saves the animated map canvas as a WebM video. HTML controls, settlement labels and surrounding panels are outside the recording.
