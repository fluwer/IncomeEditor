# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository. The user-facing overview (setup, deploy, folder map, style rules) is in `README.md`; this file holds the working rules behind it. The UI language is Russian; write UI text, code comments and commit messages in Russian.

## Commands

```bash
npm run dev        # dev server on :5173
npm test           # vitest: core unit tests (src/core/core.test.ts, src/viewer3d/models.test.ts)
npm run typecheck  # vue-tsc --noEmit
npm run build      # typecheck + vite build into dist/
docker compose build && docker compose up -d   # production image (nginx on EDITOR_PORT, see .env-example)
```

Run `npm test` and `npm run typecheck` before committing. **A push to `main` deploys to production** (GitHub Actions runs tests + typecheck, then `deploy.sh`), so commit freely but push only when asked.

## Architecture

### Stack
Vue 3 `<script setup>` + TypeScript (strict) + Vite, Pinia, PrimeVue 4 + Tailwind 4 (design system copied from the CRM `income-smets-crm`), three.js for 3D, zod for the file schema, idb-keyval for local storage. Dark theme only.

### Document and commands (`src/core/`)
- The project is a plain JSON document (`model.ts`): metres, plan Y axis points **down**, angles in degrees clockwise. 2D and 3D are both rendered from it; nothing else is stored.
- `core/` has no Vue imports and is covered by `core.test.ts`. Geometry helpers live in `core/geometry/` (`vec`, `polygon`, `polyline`, `doors`, `walls`, `openings`, `itemClearances`, `snap`), pipe routing in `core/pipes/routing.ts`, lookups in `queries.ts`, the fixture catalog in `catalog.ts`.
- Materials (`materials.ts`, keys only in the doc): `Room.floorMaterial` and `Room.wallMaterials` — a wall has no entity of its own, so its material lives on **room** edges (the wall as seen from that room; the outline never holds materials, `parseProject` moves old outline materials to the rooms along it) keyed by `edgeKey(v1, v2)` (unordered pair, survives `ensureClockwise`; helpers in `roomMaterials.ts`). `geometry/wallSegments.ts` pairs facing edges across a wall (`wallSegments`: thickness, length, exterior — the base for future heat-loss calc). Everything else in the wall polygon (corners, T-joints, walls thicker than `MAX_WALL_THICKNESS`) is `wallMasses`; a mass with edges is painted by its own edges, a joint without edges shows its neighbours' material (`massMaterial`). `cmd.paintWall` paints one side: `wallSideAt` takes the wall piece under the point — an exterior segment gives its room side, a partition the side nearer the point, a mass its nearest room edge; a joint gives `null`. A room edge with no wall piece of its own (the end face of a step where wall thickness changes) inherits its neighbours' material (`edgeMaterials`). The 2D brush paints by strokes (`begin`/`live`/`commit`, one history entry). Commands that add, remove or re-id vertices must carry edge materials along (see `insertVertex`, `removeVertex`, `pasteOutline`, `finalizeGeometry`).
- Every document change is a function in `commands.ts` that mutates the doc it is given. A refusal caused by the user is `fail('…')` → `UserError`; the store shows it as a toast. Add a test for every new command.

### History (`src/stores/project.ts`)
Undo/redo works on snapshots:
- `project.run(fn)` — one change, one history entry, a `UserError` rolls it back;
- `begin()` → `live(fn)` × N → `commit()` — drags: one entry for the whole gesture, a refused `live` step is simply skipped;
- `liveEdit(fn)` (`ui/liveEdit.ts`) — number fields and sliders: a series of edits becomes one entry after a pause.

Never mutate `project.doc` outside these.

### Schema and migrations (`src/core/schema.ts`)
Files and drafts go through `parseProject` / `parseProjectFile`. A new document field must be **optional** in the zod schema and filled in `parseProject` (see item `width`/`depth`/`height`/`elevation`), so projects saved earlier still open.

### Editor state (`src/stores/editor.ts`)
UI state that is not part of the document: view, floor, tool, mode, selection, layers, 2D camera, 3D camera, clipboards, `stageInsets`, the material `brush` (section «Текстуры»; `ERASER` removes; cleared by `resetModes` and on leaving the section). Display settings and the collapsed palette are remembered in `localStorage` (wrap every access in try/catch).

Editor settings shared by all projects (the room-name list the room panel picks from with chips, defaults and cleanup in `core/roomNames.ts`; `showPerf` — the FPS counter `ui/PerfHud.vue`, fed by the current view through `ui/perf.ts`) live in `src/stores/settings.ts`, also in `localStorage`; the dialog is `ui/SettingsDialog.vue`, opened from the gear in `TopBar`. Room names come only from that list: `cmd.nameRoom` numbers repeats on a floor («Спальня 2»).

### 2D (`src/editor2d/`)
- `PlanCanvas.vue` renders the SVG plan; sizes in screen pixels are world units × `k` (metres per pixel). `controller.ts` handles pointer and keyboard input; hit-testing is by `data-hit` attributes on SVG elements, the topmost element wins, so layer order in the template matters (edited pipes are drawn above items on purpose).
- Dimension lines go through `DimLine.vue`; pipe drawing offsets through `pipeOffset.ts`.
- Child SVG components don't get `PlanCanvas` scoped styles — give them their own.

### 3D (`src/viewer3d/`)
- `Scene3D` (`scene.ts`) rebuilds from the document; `Viewer3D.vue` is the Vue wrapper (lazy-loaded chunk with three.js). It gets `toRaw(project.doc)`: wall geometry over Vue proxies is ~10× slower. Camera-independent work (wall pieces, materials, outline normals) is done once per build in `FloorWalls`; turning the camera in cutaway mode only re-cuts and re-extrudes.
- Fixture models (`models.ts`) are fitted to the item's own width × depth × height on three axes and placed at its `elevation`.
- Materials: `textures.ts` caches textures (`tileSize` = metres per image). A wall side face on a room edge gets that edge's material (or none); other faces (facade outside, jambs, masses) get the material of the wall piece they lie in (`wallSkin` / `skinSides` in `scene.ts`). Wall rings are split at segment corners (`densifyRings`) so the facade has a face per room. Wall UVs are in metres with v = height above the floor, so masonry over openings lines up.
- Wall outlines are not `EdgesGeometry` of the prisms (openings are cut full height and refilled with lintel/sill prisms, so prism edges show fake seams): `geometry/wallLines.ts` draws only real corners, the top/bottom contour and opening edges. The cutaway (`geometry/cutaway.ts`) works on wall pieces: exterior segments on far outline edges and masses lying mostly on far outline edges are tall, everything else is low.
- Picking uses `userData.itemId` on item groups and pipe meshes; the outline is an `OutlinePass` in the composer. It calls `renderer.render` twice more per frame, so `shadowMap.autoUpdate` is off: call `invalidateShadows()` whenever scene geometry changes (build, wall rebuild, a model finishing loading).
- Route editing exists only in 2D.

### Layout
Side panels float over the stage. The free area between them is `editor.stageInsets` (`App.vue` measures it):
- 2D `fitFloor` and 3D `setViewOffset` centre there;
- hints use the CSS vars `--free-left` / `--free-right`;
- empty space in panel columns passes clicks to the stage (`pointer-events`).

The left rail and palette are 2D-only.

### Hotkeys
- Labels live only in `ui/hotkeys.ts` (`HOTKEYS`, `withKey`). Buttons with a key use `KeyButton` / `Kbd`.
- Handlers:
  - 2D keys — `controller.ts` `onKeyDown`;
  - 3D WASD — `Scene3D`;
  - Tab (2D ↔ 3D) — `App.vue`.
- All of them ignore typing in fields and open dialogs. W A S D and arrows pan; don't reuse them.

### Storage
`api/localRepository.ts` (IndexedDB) is the current store; `api/httpRepository.ts` is the prepared FastAPI client. `api/draftBuffer.ts` stashes the doc synchronously on page hide.

## Rules and gotchas
- **Colors:** only `var(--token)` from `src/style.css` (editor tokens at the end: `--plan-*`, `--scene-*`, `--water-*`, `--item-*`, `--glass-*`); three.js reads them with `readToken()` (`ui/tokens.ts`). HEX only in document data (room colors).
- **Confirmations:** `askConfirm` from `composables/useAsk.ts`. Prompts and context menus go through `ui/services.ts`. Never `window.confirm`.
- **Files from `public/`:** the build uses `base: './'`. A relative URL inside a CSS custom property resolves against `assets/`, not the page, so build such URLs with `publicUrl()` (`ui/itemIcons.ts`). `<img src>` and `fetch` are fine with `BASE_URL`.
- **Secure-context APIs:** production may be opened over plain http. Don't rely on secure-context-only APIs (`crypto.randomUUID` broke project creation); `core/ids.ts` uses `crypto.getRandomValues`.
- **Tailwind class names:** don't name classes like Tailwind utilities (`outline`, `hidden`, `grid`, …). Tailwind generates rules for them.
- **Checking prod-only behaviour:** the dev server serves `/` as base and localhost as a secure context. To check base-path or secure-context issues, build the Docker image and run it (`docker run -p 3011:3011 -e EDITOR_PORT=3011 -e EDITOR_LISTEN=0.0.0.0 income_editor-editor`).
- **Line endings:** files read on the Linux server (`*.sh`, `Dockerfile`, `nginx.conf`, `*.yml`) are LF via `.gitattributes`; keep it that way.
