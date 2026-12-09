# FabCalc — fabrication planner

Quick CAD → exact cut list → optimized buy list → material pricing, for custom wood, metal and lighting work.
Plain HTML/JavaScript. No install, no build step, no server required.

## Open it
- **On this computer:** double-click `index.html` (Chrome, Edge, Firefox or Safari).
- **On your phone / for the team:** upload the whole folder to any static host (Cloudflare Pages, GitHub Pages, Netlify).
  When it's hosted over https it also works offline and can be installed to the home screen ("Add to Home Screen").
- Work **autosaves in the browser** you're using. Each browser/device keeps its own copy, so move projects between them with
  **Export → Project file** and **Projects → Open file**. Use **Settings → Download full backup** now and then.

## Typical flow (e.g. an 8 ft walnut + steel bookshelf)
1. **Design → Template** — bookshelf, wall shelf, table, cabinet, LED halo frame, pipe shelf, or the **mid-century toddler playhouse + fence** (skillion roof, shingles or corrugated metal, PT base, T1-11, color schemes, build/safety notes). Example: **Bookshelf.** Enter W/H/D, shelf count, frame tube, shelf wood. Sizes accept `8'`, `96`, `7' 11-1/2"`, `2440mm`, and math such as `96 - 1-1/2`.
2. Adjust in **3D / Front / Top / Side**. Tap a part to edit it (tap again to select its whole assembly). Drag in 2D views to move it, with snap to grid and to edges.
   Turn on **Room** to place it on a wall with outlets/windows and see clearances.
3. **Cut list:** every cut is marked (A, B, C…) and laid out on stock bars and sheets, with kerf, end trim and grain direction, at the lowest material cost.
4. **Buy list:** stock to buy, hardware/fittings, finish, LED drivers and wire, plus optional tax/location, contingency, labor and markup.
5. **Compare:** what the same build costs in every species or metal (cedar → oak, steel → copper…), and in other regions. Tap **Use** to swap.
6. **Render** (toolbar) produces a client PNG: a 3D view, a dimensioned front elevation and the materials, with an optional price.

## Your suppliers
**Suppliers → + Supplier → "Add this design's materials"** pre-fills the stock sizes you need, so you only type prices (per piece, ft, lb, BF or sq ft).
Supplier stock becomes the default for cut optimization and pricing. Each price is flagged **good deal / fair / high** against the market estimate for the same size.

## Prices & accuracy notes
- Market prices are **small-quantity retail estimates for Maricopa County, AZ (Nov 2026)**. Edit them under **Prices**.
  Other regions are multipliers you can edit under **Settings**.
- Metal weights come from the cross-section and density, with standard corner radii for tube. They're tested against published mill tables (within 2.5%).
- Board feet use nominal size (1x12x8' = 8 BF). Hardwood S4S is assumed: 4/4 → 3/4", 5/4 → 1".
- Sheet-metal bends use a 90° bend deduction (default inside radius = t, K = 0.44). Pipe arms in the pipe-shelf template include approximate NPT thread makeup.
- Sloped and angle-cut parts (rafters, side-wall studs, siding) are modeled exactly; collisions are checked with a true convex-solid test, so contacts are verified to 1/1000".
- Roofing: shingle bundles (+15% for starter/cap/waste), felt (doubled under 4:12), drip edge, nails; or corrugated metal panels (24" coverage) with screws and closures. Minimum slopes follow IRC R905.2.2 (shingles) and R905.10.2 (metal).
- Lighting: LED strips are cut to their cut marks. Drivers are loaded to ≤ 80% and stay Class 2 (≤ 96 W) where possible. Feed wire is sized for ≤ 3% voltage drop.
  Mains wiring must follow NEC/local code.
- Tax rates are defaults (Phoenix 9.1%, etc.). Confirm current rates with AZ DOR before quoting.

## Self-testing (for every change)
| How | What it runs |
|---|---|
| `node tests/run-tests.js` | All math specs: units, weights vs. mill tables, bend math, cut optimizer (incl. 450 randomized fuzz jobs validated for kerf/overlap/bounds/grain), pricing, lighting, template geometry & collisions |
| `node tests/run-tests.js cutopt` | Only specs whose file name matches |
| open `tests/test.html` (or Settings → Run self-tests) | The same specs in the browser, on any device |
| `python tests/ui-smoke.py` | Optional full UI check at desktop, phone and tablet sizes, with screenshots (needs `pip install playwright` + `playwright install chromium`) |
| Settings → **Check this design** | Live check of the open project: overlaps, sizes, every cut/sheet layout re-validated |

## Extending it
- **New material, size or price:** `js/core/catalog.js` (profiles are generated from size × wall tables).
- **New template:** add an object to `js/core/templates.js` (params + `build()`) and push it into `LIST`. The template spec auto-tests every template for collisions and pricing errors.
- **New test file:** create `tests/specs/<name>.spec.js` and add it to `tests/specs.list.js`. Both runners pick it up.

```
index.html            app shell
css/app.css           responsive styles (desktop / tablet / phone)
js/core/*.js          engine — units, catalog, model, cutopt, lighting, roofing, pricing, templates (shared with tests)
js/ui/render.js       2D/3D canvas renderer
js/ui/app.js          UI, persistence, export
tests/                harness, specs, browser runner, UI smoke test
sw.js, manifest       offline/installable when hosted
```
