# CP1 + CP2: modular provider and external overlay foundation

Accepted base: 8969fc39189ef03bc29959af625c85914c368a55 (update 4).

## Architecture
- `src/modules/core/providers.ts`: typed request/result, explicit registry, bounded queue and cancellation. Independent of existing weather providers.
- `src/modules/placefiles`: source schema, dedicated versioned storage, worker parser, provider adapters, scene-scoped refresh lifecycle and namespaced map layers. No model/weather engine migration.
- `src/broadcast-host/PlacefileHost.tsx`: manager in Control Center; only enabled overlays assigned to the active program scene are loaded. No default external feeds or background fetches.
- `src-tauri/src/placefiles.rs`: Windows public HTTPS transport via OS curl; TLS verified, DNS checked and pinned to a public IPv4 address, no proxy, config files, redirects, globbing or credentials. 2 MB cap, 20 second transfer timeout, two simultaneous native requests. Other platforms: local imports only. DNS resolution is OS-controlled.
- `ExportMap` captures immutable parsed geometry and sprite bytes, strips external layers from copied baseline style, rebuilds them in the separate export map. Export never refetches external feeds; credits are captured from the frozen sources. Program mirror uses the actual rendered map. No editing controls on output.

## Operator workflow
1. Open **Placefiles** in Control Center. Choose Add URL, New local, Import file, or Load demo (synthetic data).
2. Name the overlay, set its format and source, optionally attach PNG/JPEG icon sheets matching filenames referenced in the file. Assign to one or more scenes.
3. Save and enable; verify source health and inspect map details. Reorder sources or change opacity. Disable/delete sources at any time. Refresh manually if supported.
4. Use existing Export Studio as normal. A live feed or model status is never implied by external overlay credit.

## Compatibility
Core GR-style directives: Title, Refresh/RefreshSeconds, Threshold, Color (RGB/A), Font (size; map font), TimeRange, Text, Place, IconFile, Icon, Object (text and icon offsets), Line, Polygon (closed contours/holes), Triangles. Geographic coordinates use longitude/latitude in the normalized GeoJSON renderer. Local GeoJSON supports point/multipoint/line/multiline/polygon/multipolygon; CSV requires lat/lon and optional label/detail. Not a complete implementation of every GR extension: textured images, per-vertex colors, HSLuv and offset geometry inside Object are reported and skipped. No arbitrary HTML, placefile scripts or KML/shapefile parsing. PNG/JPEG sprite sheets only. Source-specific auth, HTTP-only/redirecting hosts, private networks, IPv6-only and cross-origin remote icon sheets are not supported. Attach images locally instead. Warnings are visible, not silently fabricated as weather.

24 sources, 8 enabled per scene, 3 MB stored library, 12,000 features and 80,000 vertices per file, 128 sprite refs, 4 million decoded sheet/sprite pixels per overlay. Provider polling is bounded 15 seconds to 1 hour; remote results expire, failures remove the stale result. No external data on forecast, analysis, manual forecast setup, historical radar/model animation frames, or non-map graphics. Placefile time ranges use current time; export freezes it. Explicit source assignment and opt-in location query only. External sources are unverified: review for accuracy before broadcast. Existing official alerts are unchanged.

## Verification
`node --test scripts/refinement/placefiles.test.mjs`: parser, input limits, URL/storage, provider queue, runtime lifecycle and isolation, generated MapLibre style validation and export snapshot tests.
`npm run verify`: existing repo integrity, installer, weather audit contracts, rendering/style contracts, all existing unit suites, TS build.
`node scripts/render/placefiles.mjs`: separate Chromium fixture for manager UI, real map & square PNG, source lifecycle and persistence. Browser must be installed (`npx playwright install chromium` or set RBRWX_CHROMIUM).
Windows native verification and real feed test must be performed on the actual Windows installation. No external sources are automatically trusted or populated. Public spec consulted: https://supercell-wx.readthedocs.io/en/latest/user-guide/placefile-specification.html. Implementation is original.
