# Contributing to FloodLens

Follow the [setup and verification instructions](README.md). Work on a branch from the latest main. Describe the user-visible change, the tests you ran and the limitations that remain. Include a screenshot for map changes, with the basin, layer and playback time.

For numerical changes, include a small reproducible input, units, the reference solution or comparison method and the error tolerance. Check water balance and update both Level 1 implementations when changing a shared assumption. Record changes to the method version and preserve the meaning of older saved results.

For new terrain or observations, include provenance, redistribution terms, coordinate system, units, timestamps, coverage and missing-value handling. Keep illustrative data labelled. Avoid committing private observations, credentials, local databases, generated simulation folders or browser state.

Run the Python suite, production frontend build, Playwright workflows and offline check before submitting. For changes to spatial queries, test both SQLite and a disposable PostGIS instance. Keep database migrations reversible and explain any data conversion.
