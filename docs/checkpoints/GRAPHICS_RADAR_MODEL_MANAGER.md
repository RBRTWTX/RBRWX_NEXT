# RBRWX NEXT — CP5, CP3, CP4 cumulative checkpoint

Accepted base: `71c246d637d0f8a5f2ac3396a47268a14b8bc4f5` (Placefile Engine).
The installer uses the accepted repository's existing staging, validation, rollback
and promotion framework. It does not automatically commit or push.

## CP5: integrated graphics studio

- Scene-specific manual graphic stacks (up to 12); add, replace, reorder, hide,
  edit and remove components. Legacy single-template selections migrate on read.
  Existing automatic alert templates retain their priority, and automatic scene
  templates keep the original single-selection behavior.
- Bounded draft undo/redo, group alignment and distribution, snapping, safe-area
  guides, named layers, shapes, stroke width and image fitting. Edit guides and
  selection outlines are not composited into the program or saved PNG.
- Portable JSON graphic templates with bounded schema validation. Local artwork
  is referenced by approved asset paths; import does not automatically activate
  anything. Import the referenced artwork separately when moving between systems.
- Additional bindings: product, source, model run, forecast lead, alert severity.
  Values are derived from eligible displayed data rather than fabricated defaults.
- Export Studio freezes each visible graphic as an editable composition object.
  Layers within a template are edited in Asset Studio. Existing title keys,
  legends, layouts, maps, file formats and image export workflow are preserved.

## CP3: Radar Workbench

Control Center > Radar workbench. Site radar displays existing selected WSR-88D
sites (up to three), loaded and published times, frame counts, source layer,
individual errors, palette fallback, existing product/opacity/sweep/backup controls.
No extra background radar polling. Radar site imagery continues to use the current
NWS WMS and MRMS renderer. This checkpoint does **not** add a native NEXRAD Level II
decoder, new radar products, storm-cell algorithms or automatic debris/smoke
identification.

For native-grid point queries, take an MRMS scene, wait for a verified grid and
pause playback. Enter lat/lon, use map center or choose Pick on map. Click the map
then Query displayed frame. Pick mode is disabled during other inspection/drawing
modes and while site radar is active. A one-shot map listener is cleaned up when
the operator cancels, changes scene or completes the pick. No query marks are
placed on the broadcast map. The query is read-only and operator-only.

The query uses the exact NOAA MRMS GRIB2 object key of the displayed raster, verifies
the discipline/category/number and file timestamp, then samples a nearest native
regular-grid cell. It reports original source time, missing/outside-coverage values,
and units; it never uses rendered pixel colors. Combined rotation/hail queries
verify both source objects and report their individual times. Raw shear zero is
ambiguous in the NOAA product and is not reported as a measured value. These are
radar-derived estimates, not confirmation of hail, tornadoes or flooding.
NOAA product tables: https://www.nssl.noaa.gov/projects/mrms/operational/tables.php

Only one point query runs at a time. Requests and worker decodes are cancellable;
compressed downloads are capped at 32 MiB, decompressed messages at 96 MiB and grid
count at 30 million. Workers terminate after each result. A query outside the
captured map raster is rejected. The existing radar renderer is unchanged; this is
an additional numerical diagnostic path. Unsupported packing/grid formats are
reported as unavailable rather than guessed.

## CP4: Model Manager

Control Center > Weather model manager. Browse supported existing grid products.
HRRR/GFS are forecast providers, RTMA/URMA are analyses. MRMS is in Radar Workbench.
Check published frames on demand, choose a listed frame, and check its associated
NOAA GRIB index for required fields. Catalogs require exact provider origins,
verified complete same-cycle forecast timelines and fresh analysis files. A
published listing or field index is not proof of decoded numerical data. Actual
on-air model/valid time is displayed separately and comes from the existing
verified raster recipe. A model choice only changes an existing scene when the
operator explicitly selects Use model; taking a scene retains its saved selection.

Shared provider contracts and validation are independent of the React host and
weather engines. Only named adapter files import the shared provider APIs from
within synoptic; the repository's boundary validator explicitly allows those
specific imports. Existing grid-download field selection was extracted verbatim
into a common function used by model diagnostics and the original renderer.
No new weather data source or unsupported model is advertised.

## Windows acceptance

1. Launch unchanged default map; verify current observations, radar, surface
   fronts, placefiles and existing scene lineup.
2. In Assets > graphic templates, create and add two graphics; reorder/hide,
   inspect clean preview, export square/wide; verify no selection marks, same
   overlay ordering, and title/key/legend intact. Save/restart; test existing
   single-template settings, import exported JSON with its local artwork.
3. In Radar workbench compare each selected site's actual displayed scan; test
   primary, add/remove sites, product switch, sweep, opacity, MRMS backup.
   Take an MRMS reflectivity or QPE scene, inspect a valid point, outside coverage,
   cancel a query, change frame, and verify the original map remains unchanged.
   Try paired swath only when both fields are available.
4. In Model Manager select HRRR, inspect a published frame's index, then take a
   Futurecast scene. Explicitly switch to GFS; verify actual decoded time and
   source. Verify RTMA/URMA inventory separately; unavailable files remain
   unavailable, never substitute forecasts or stale data.
5. Test export studio, alert cards, advanced title-key editor, asset library,
   and refresh/animation in all weather categories before committing.
