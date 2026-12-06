# World cities data

`world-cities.json` is derived from [SimpleMaps World Cities Basic v1.91.4](https://simplemaps.com/data/world-cities)
(refreshed 2026-08-30). Each row includes `lat`, `lng`, and SimpleMaps `id`.

License: [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).

To refresh:

1. Download the Basic database zip from https://simplemaps.com/data/world-cities
2. Extract `worldcities.csv`
3. Run `node scripts/generate-world-cities.mjs path/to/worldcities.csv`
