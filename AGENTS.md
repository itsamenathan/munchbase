# Munchbase Shared Vocabulary

Use this repository's terminology consistently in code, UI text, comments, and discussion.

## Core Terms

- `Munchbase`: the app name.
- `Explore`: the restaurant browsing page.
- `Map`: the map view.
- `Lists`: the list management page.
- `Add`: the restaurant creation flow.
- `Restaurant`: a place saved in the app.
- `List`: a grouping of restaurants.
- `List settings`: custom fields and list-level configuration for one list.
- `Global attributes`: custom fields that apply across all restaurants.
- `Check-in`: a visit record for a restaurant.
- `Place`: an OSM geocoding result (stored in the `places` table). A `Restaurant` wraps a `Place` with app-specific data (notes, ratings, etc.).

## Route Names

- `/explore`
- `/map`
- `/lists`
- `/add`
- `/restaurants/[id]`
- `/lists/settings`
- `/lists/[id]/settings`

## Preferred Wording

- Use `restaurant` instead of `entry`.
- Use `list` instead of `group` or `collection`.
- Use `settings` for configuration screens, not `prefs` or `options`.
- Use `user menu` for the top-right account menu.
- Use `back to Explore` when returning from restaurant detail on mobile.

## UI Labels

- `Explore`
- `Map`
- `Lists`
- `Add`
- `Admin`
- `Sign out`
- `Global attributes`
- `List settings`
- `Add restaurant`

## Writing Rules

- Keep mobile-first terminology stable.
- Do not rename core navigation concepts without updating the route structure.
- If a term appears in the UI, prefer reusing that exact term in code and comments.

---

## Tech Stack

- **Framework**: Next.js 16 App Router, React 19, TypeScript 6
- **Database**: SQLite via `better-sqlite3`. Drizzle ORM is initialized but most queries are raw SQL. Schema in `src/db/schema.ts`. DB auto-migrates on startup via `drizzle/` folder.
- **PWA**: Serwist (`@serwist/next`, `@serwist/sw`) — service worker at `src/sw.ts`. RSC navigation fetches are bypassed to avoid caching issues.
- **Maps**: Leaflet + react-leaflet (loaded dynamically to avoid SSR). Tile URL configurable via `NEXT_PUBLIC_TILE_URL`.
- **Place search**: Photon (komoot.io) geocoding API, proxied at `/api/search`. Nearby search uses reverse geocode with a 1 km radius.
- **Icons**: `lucide-react`
- **CSS**: Custom CSS, no Tailwind. Design tokens in `src/app/styles/tokens.css`. Component classes in `src/app/styles/components.css`. Mobile-first.
- **Testing**: Vitest (unit tests for lib utilities only — no component tests). Run with `npm test`.
- **Golden master**: `src/lib/database/golden-master.test.ts` seeds the real test corpus into a throwaway database, snapshots every read path, and compares byte-for-byte against `src/lib/database/golden/baseline.json`. Regenerate deliberately with `npm run test:golden:update` and review the diff — an unexplained change there means a query changed what it returns. The baseline reflects a freshly migrated database, so regenerating it against a database with different history will produce a legitimate-looking diff that is not a regression.
- **Observability**: OpenTelemetry Node SDK started from `src/instrumentation.ts`, exporting traces over OTLP/HTTP only when an OTLP endpoint is set (see Environment Variables). Server logs go through pino (`src/lib/logger.ts`) as JSON on stdout; log export through the SDK is off by default because the host collector already reads stdout. Keep `src/proxy.ts` narrow: Next.js traces every request the proxy handles as an extra root span in its own trace, so static response headers belong in `next.config.ts` `headers()`, and the proxy matcher only runs it when the CSRF cookie is missing or for stale Server Action POSTs.
- **Deployment**: Docker (multi-stage, node:26.3.1-alpine). Standalone Next.js output. DB at `/data/munchbase.db` inside container.

## Architecture

### Mutation pattern (important — no Server Actions)
All writes go through a single POST endpoint at `/mutate`. There are **no Next.js Server Actions**. Every form uses:
```html
<form action="/mutate" method="post">
  <input type="hidden" name="__action" value="mutationName" />
  ...
</form>
```
The handler (`src/app/mutate/route.ts`) dispatches to named functions in `src/lib/mutations.ts`. After success it redirects to `redirectTo` or back to the referer. Errors redirect with `?mutationError=code&message=text` query params, displayed by `MutationErrorMessage`.

After every mutation, call `revalidatePath("/", "layout")`.

### Concurrent edits (notes and ratings)
Two people can edit the same Restaurant, so saving the edit form (`updateEntryAndRatings`) never overwrites a field someone else changed first:

- Every `note:<id>` and `rating:<id>` field in the edit form travels with a `base:<same key>` field holding the value it had when editing began. `pruneUnchangedFields` (`src/lib/entry-edit.ts`) drops unchanged fields before submitting, so a save only carries what the person edited.
- The server (`updateEntryAndRatings` in `src/lib/mutations.ts`) runs in one transaction. If a posted field's stored value differs from its base *and* from the submitted value, it writes nothing and throws `MutationConflictError`; `/mutate` answers JSON with `code: "conflict"`, HTTP 409, and `conflicts` (key, current value, label, display text). Fields posted without a base are applied unchecked.
- The edit form stays on screen and offers "Keep my changes" (move the base forward, then save) or "Use their version". A queued offline edit that conflicts during sync raises the same choice in the offline banner (`syncBlocker` in `use-network-status.tsx`); the queued payload carries its bases, so no extra storage is needed.
- Pressing Edit fetches `/api/restaurants/[id]/edit-state` so editing starts from what is stored now. The Restaurant detail remounts when edit mode opens, so those values travel through `EditSessionProvider` (`use-edit-session.tsx`). The app also refreshes server data when it returns to the foreground (`use-refresh-on-return.ts`), unless changes are waiting to sync.
- Global ratings live in `globalRatingDefinitions`, not `allRatingDefinitions` (list-level only); anything comparing rating values needs both. Use `editableRatings(state)` from `src/lib/entry-edit.ts`, which also owns the form's field names.

### Leaving an edit
`use-edit-session.tsx` owns an open edit: its history entries, starting values, a refused save, and the question before a draft is lost.

- AppShell's `navigate` and link clicks go through `useGuardedNavigation`, so a tab, List, panel or another Restaurant all ask "Discard your changes?" first. Navigate with `navigate`, not `router`, or the draft is dropped without asking.
- Back is caught by `interceptPopstate` (`src/lib/popstate-interceptor.ts`), installed from `src/instrumentation-client.ts`. A `popstate` listener added by a component runs after Next's router has already changed the page, even with `capture`.
- A save the server refuses keeps the form on screen with the reason. Never navigate on that path: it asks the server again and drops the draft.

### Saving from code
Changes sent from code rather than a plain form use `useSaveChange()` (`use-app-mutation.tsx`). It resolves to null once saved, or to the message to show. Don't call `fetch("/mutate")` directly: a refused save would look like it worked.

### Toasts and Undo
`ToastProvider` (`src/hooks/use-toast.tsx`, mounted in AppShell) shows one toast at a time. A toast with an action holds a change back: `onExpire` runs when it times out, is replaced by another toast, or the page is hidden; pressing the action runs `onAction` and skips `onExpire`. Photo delete uses this (the photo hides at once and is deleted when the toast lapses, with a `keepalive` request). Check in creates the visit right away, and Undo deletes it using the `checkInId` that `createCheckIn` returns.

### In-app camera
Take photo (in `restaurant-photos.tsx`) opens a full-screen camera (`src/components/restaurant/photo-camera.tsx`, getUserMedia), so several photos can be taken in a row without the page going to the background, where the phone may close it. Done passes them to the same upload path as the file inputs (`addFiles`), so failed uploads get the usual retry tiles. Photo uploads are not queued offline. The live camera needs `navigator.mediaDevices` on https or localhost, plus `camera=(self)` in the `Permissions-Policy` header (`next.config.ts`). Without these, or once the camera has been refused, Take photo uses the `capture="environment"` file input (the phone's camera app). The overlay's Camera app and Gallery buttons call `input.click()` inside the tap; browsers block it otherwise.

- `src/lib/camera-pick.ts` has no React and is unit-tested with fake devices. It picks the camera: when the back camera that opens can't focus (often the ultra-wide), it tries the others one at a time, and remembers the choice in localStorage. It also handles tap to focus and `warmCamera`: the tap starts `getUserMedia` (about 1 s on a phone) while the overlay appears, and stops it if nobody takes it within 8 s. Don't warm on touchstart, and don't lazy-load the overlay, because Suspense holds it back about 300 ms.
- A photo is the current video frame (`createImageBitmap(video)`, then a JPEG at 0.9 quality), not `ImageCapture.takePhoto()`, which refocuses and takes 2–4 s per shot on Android. Photos are kept only as JPEG `File`s.
- All camera tracks stop on unmount and when the page is hidden, so the camera light goes off.
- The photos taken and the open state live in `cameraSession` (`src/hooks/use-camera-session.ts`), not in component state. Turning a phone sideways crosses the 760px breakpoint and remounts the Restaurant detail; the camera reopens there with its photos kept.
- Back closes only the overlay. `useBackCloses` (`src/hooks/use-back-closes.ts`) calls `pushState` from the tap, keeping Next's history state and adding a `munchbaseCamera` marker; closing from the UI calls `history.back()`. Escape closes it too, in a capture listener.

### One layout at a time
The Restaurant detail and List settings appear in place of the list on phones and beside it from 760px up. AppShell renders only the one that is showing (`useMediaQuery("(min-width: 760px)")`), since mounting every layout and hiding the rest with CSS duplicated state and caused bugs. Keep that media query in step with the breakpoint in `layout.css`.

### AppState / data loading
`getAppState(user, listId)` in `src/lib/db.ts` loads all app data in one server-side call. It returns an `AppState` object (typed in `src/lib/types.ts`) that is passed into `NetworkProvider`. AppShell reads it back with `useNetworkStatus().state`, which adds the changes still waiting on this device. The client re-derives filtered state (active list, visible restaurants, rating definitions) from this object without further fetches.

### AppShell
`src/components/app-shell.tsx` is the main `"use client"` component. It is composition and wiring — the state itself lives in dedicated modules:

| Concern | Module |
|---|---|
| URL → UI state (active tab, open overlays, selected Restaurant) | `src/lib/app-route-state.ts` (pure, unit-tested) |
| Overlay open/close via history | `src/hooks/use-overlay-route.ts` |
| Explore search, rating filter, Nearby/More split | `src/hooks/use-restaurant-filter.ts` |
| Place search, geolocation, nearby lookup | `src/hooks/use-place-search.ts` |
| Per-tab scroll positions | `src/hooks/use-scroll-restoration.ts` |
| `/mutate` response routing | `src/hooks/use-mutation-submit.ts` |

Restaurant detail and settings panels render inline inside AppShell — `/restaurants/[id]` and `/lists/[id]/settings` are Next.js routes but their content is rendered by AppShell, not a separate page component. `RestaurantDetailPane` wraps that binding because it appears in three layouts (mobile, Check-ins split, Explore split).

**Overlay close is two-pathed.** Every overlay must handle both "opened from inside the app" (pop history with `router.back()`) and "deep-linked into" (`router.replace()` to a fallback, because `back()` would leave Munchbase). `useOverlayRoute` encapsulates this. The Add list wizard is deliberately *not* using it: it pushes one entry per step and rewinds with `history.go(-addListHistoryDepth(step))`.

### Offline / IndexedDB
`src/lib/offline-db.ts` manages an IndexedDB store (`munchbase-offline`) with object stores for restaurants, lists, app-state, and a sync-queue for deferred mutations. Raising its version makes a rollback to an older build impossible without losing queued changes.

`PendingChanges` (`src/lib/pending-changes.ts`, created by `NetworkProvider`) owns every change that has not reached the server:

- What the screen shows is derived: the server's state with the queue applied on top. Never store a copy with changes mixed in. The saved snapshot is the server's state too.
- While an older change to the same Restaurant is waiting, an online save joins the queue behind it, so the older one cannot overwrite it.
- A sync stops at the first change that does not go through (`Blocker` in `src/lib/offline-replay.ts`). The banner offers a choice for a conflict, and Try again or Discard change for one the server refused. Being signed out is not blamed on the change.
- After a reconnect AppShell reloads the page (`reloadDue`), but only once syncing has finished and no edit is open. Serwist's own `reloadOnOnline` is off because it dropped drafts.
- `/offline` is precached with the build's commit as its revision (`src/sw.ts`), so each deploy fetches the page that matches its scripts.

### Auth
Cookie-based sessions. `currentUser()` in `src/lib/auth.ts` reads the session cookie and returns the user or null. Sessions expire automatically; the DB cleans them on every startup.

## Database Schema (key tables)

| Table | Purpose |
|---|---|
| `users` | Accounts; roles: `admin` / `user` |
| `sessions` | Auth sessions with expiry |
| `app_settings` | Singleton row (id=1); `selfSignupEnabled` |
| `places` | OSM geocoding results (`osm_type`, `osm_id`, lat/lon) |
| `restaurants` | App-specific data per place (notes, links). 1:1 with `places`. |
| `list_restaurants` | M:N join between lists and restaurants |
| `rating_definitions` | Rating schema: type (`choice`/`multi`/`scale`/`boolean`), scope (`global`/`list`) |
| `rating_values` | Stored rating per (restaurant, definition). One label per row, except `multi`, which stores a JSON array of labels. |
| `checkins` | Visit records with `visited_at` and optional notes |
| `restaurant_photos` | Photos stored on filesystem; served at `/media/[...key]` |

**Rating presets** (`presetKey`): `go_back`, `price`, `stars`. Global presets are seeded/synced at startup in `seedGlobalRatingPresets`. Preset-keyed definitions cannot be deleted, only toggled.

## Key Files

| File | Role |
|---|---|
| `src/lib/types.ts` | All shared TypeScript types (`AppState`, `Restaurant`, `RatingDefinition`, …) |
| `src/lib/mutations.ts` | All write operations (one exported function per action) |
| `src/app/mutate/route.ts` | Mutation dispatcher — maps `__action` name → function |
| `src/lib/db.ts` | DB connection, `getAppState()`, `getRestaurants()`, migration hooks |
| `src/db/schema.ts` | Drizzle schema (source of truth for table structure) |
| `src/lib/routes.ts` | URL helpers: `tabHref`, `restaurantHref`, `listSettingsHref` |
| `src/lib/version.ts` | Build version stamp (`APP_VERSION`), inlined by `next.config.ts` |
| `src/components/app-shell.tsx` | Main client component; layout and wiring |
| `src/lib/app-route-state.ts` | Derives UI state from pathname + search params |
| `src/components/explore/explore-view.tsx` | Explore toolbar, filters, results list, Map branch |
| `src/hooks/use-overlay-route.ts` | Shared overlay open/close history handling |
| `src/lib/ratings.ts` | Rating logic, preset definitions, value validation |
| `src/lib/rating-text.ts` | What a rating says in words (title, value); used by badges, Map popups, filters and conflict messages |
| `src/lib/restaurant-lifecycle.ts` | Adds and removes a Restaurant with its Place, List membership and photo files |
| `src/lib/pending-changes.ts` | Changes waiting to sync, and the state shown because of them |
| `src/lib/photon.ts` | Every Photon request: Place search, nearby places, reverse geocoding |
| `src/lib/auth.ts` | Session creation/reading, password hashing |
| `src/app/styles/tokens.css` | CSS custom properties (colors, spacing, etc.) |
| `src/instrumentation.ts` | Next.js hooks: `register()` starts the OpenTelemetry SDK, `onRequestError` logs failed requests |
| `src/instrumentation.node.ts` | Starts the OpenTelemetry Node SDK when an OTLP endpoint is configured |
| `src/lib/logger.ts` | pino logger: one JSON line per message on stdout, with trace context inside a span |

## Environment Variables

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_PATH` | `./data/munchbase.db` | Absolute path in production |
| `APP_ORIGIN` | `http://localhost:3000` | Full public URL including scheme |
| `PHOTO_MAX_SIZE_MB` | `10` | Upload size limit |
| `NEXT_PUBLIC_TILE_URL` | OSM tile URL | Map tile template |
| `OSM_USER_AGENT` | `munchbase/0.1` | Required by OSM ToS |
| `MUNCHBASE_COMMIT` | git `HEAD` | Build-time only. Override for build contexts without `.git` |
| `MUNCHBASE_COMMIT_DATE` | git commit date | Build-time only. `YYYY-MM-DD`; becomes the `v2026-03-01` label |
| `MUNCHBASE_LOG_LEVEL` | `info` | Minimum level written to stdout: `debug`, `info`, `warn`, `error` |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | unset | Turns on trace export when set (OTLP/HTTP, e.g. `http://clickstack-collector.example:4318`). Also `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` |
| `OTEL_EXPORTER_OTLP_HEADERS` | unset | Headers for the collector, e.g. `authorization=<ingestion key>`. Never commit the key |
| `OTEL_SERVICE_NAME` | `munchbase` | `service.name` on exported spans |
| `OTEL_SDK_DISABLED` | unset | `true` turns the SDK off even when an endpoint is set |
| `OTEL_LOGS_EXPORTER` | `none` (when export is on) | Leave unset so stdout is the only log path. `otlp` also exports log records through the SDK, which duplicates stdout |

Other standard `OTEL_*` variables (`OTEL_EXPORTER_OTLP_PROTOCOL`, `OTEL_BSP_SCHEDULE_DELAY`, ...) are honored by the SDK. Server code logs through `src/lib/logger.ts`, not `console.*`. Browser code and the CLI scripts under `scripts/` still use `console`.

## Dev Commands

```bash
mise install                  # Install the pinned Node.js and SQLite versions
mise run setup                # Install packages, migrate, and load local test data
mise run dev                  # Start dev server on 0.0.0.0:3001
mise run build                # Production build
mise run start                # Serve the production build
mise exec -- npm run db:generate # Regenerate Drizzle migration files
mise exec -- npm run db:migrate  # Apply migrations
mise exec -- npm run db:seed:test # Refresh repeatable local test data
mise run test                 # Run Vitest unit tests (and the logger tests)
mise exec -- npm run test:log # Logger tests only (JSON output, trace context)
mise exec -- npm run test:golden # Golden-master database check only
mise exec -- npx tsc --noEmit # TypeScript check (run before declaring done)
mise run check                # Run TypeScript, ESLint, and unit tests together
mise exec -- npm run lint     # ESLint only
```

Run project commands through `mise` so every agent and developer uses the
versions pinned in `mise.toml`. For a fresh checkout, `mise run setup` is the
preferred one-command local setup.

## Testing with agent-browser

- Skip the login screen: `GET /api/dev-login` (dev-only, 404s in production) mints a real session — auto-provisions a `dev@localhost` admin if the DB has no users yet, otherwise logs in as the first existing user.
- Headless Chrome denies the geolocation permission by default, so `navigator.geolocation.getCurrentPosition` silently fails and `locationCoords` in `src/hooks/use-place-search.ts` stays `null` — this breaks any test of location-dependent behavior (e.g. the search `bbox` in `src/app/api/search/route.ts`). Mock it with an init script instead of relying on `agent-browser set geo`, which only overrides coordinates and does not grant permission:
  ```js
  // geo-init.js
  navigator.geolocation.getCurrentPosition = (success) => {
    success({ coords: { latitude: 40.7306, longitude: -73.9866 } });
  };
  ```
  ```bash
  agent-browser --init-script /path/to/geo-init.js open http://localhost:3001/api/dev-login
  ```

## Before Declaring a Task Complete

Always run the following checks after making code changes, before reporting done:

1. **TypeScript** — `mise exec -- npx tsc --noEmit`
   Catches type errors that would fail the Docker build. This is the most important check — the build pipeline runs TypeScript and will reject the image if it fails.

2. **ESLint** — `mise exec -- npm run lint`
   Must stay at zero errors. The `react-hooks/*` rules catch real defects (a missing dependency array once caused a `keydown` listener to be re-registered on every render). Where a rule is a false positive — an effect genuinely synchronizing with an external system such as `localStorage`, `document.cookie`, or IndexedDB — use a targeted `eslint-disable-next-line` with a one-line justification rather than restructuring working code.

   Both of the above are covered by `mise run check`.

3. **Check for multiple usages** — when adding a required prop to a component, grep for all usages before finishing:
   `rg -n "ComponentName" src -g "*.tsx"`
   Missing a second usage site is a common build failure cause.

4. **Check imports** — if creating a new file that is imported elsewhere, confirm the file is actually saved and the import path is correct.

These are run locally and are fast. The goal is to catch issues before they surface as Docker build failures in CI.
