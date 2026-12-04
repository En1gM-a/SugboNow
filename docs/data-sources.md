# Data Sources

Every source is fetched by a scheduled backend job (see `backend/src/jobs/`)
and written to Supabase. Browsers never call these sources; the only
user-triggered fetches are the throttled LGU Facebook check and the one-time
first-trip TomTom route fetch described in `docs/api-contract.md`. Quotas were checked in October 2026; re-check each
provider's dashboard before relying on them.

| Source | What | Key | Job and schedule (Asia/Manila) | Quota use |
| --- | --- | --- | --- | --- |
| [TomTom Traffic](https://developer.tomtom.com) Incident Details v5 | Traffic incidents across Cebu (three boxes, rotated) | `TOMTOM_API_KEY` | `ingestTraffic`, every 15 min 05:00–22:45 | 1 request a run: about 2,200 of 2,500 requests/month |
| [TomTom Traffic Flow](https://developer.tomtom.com) Vector Flow Tiles v4 | Speed on Metro Cebu's roads and the rest of Cebu's main roads, against free-flow speed | `TOMTOM_API_KEY` | `ingestTraffic`, Metro Cebu every run and the rest of Cebu hourly | 41 zoom-13 tiles/run + 81 zoom-12 tiles/hour: about 137,000 of 200,000 tiles/month |
| [TomTom Routing](https://developer.tomtom.com) Calculate Route v1 | Road routes between saved places, with and without CCLEX | `TOMTOM_API_KEY` | `ingestRoutes`, every 30 min (:20, :50) | Shares the 2,500/day above. 1–2 per new or moved pair of places, then 1–2 per pair a week; at most 40 a run |
| [WeatherAPI.com](https://www.weatherapi.com) forecast | Conditions, 24-hour forecast, official warnings per area | `WEATHER_API_KEY` | `ingestWeather`, hourly at :05 | 53 cities and towns × 24 × 31 ≈ 39,000 of 100,000 calls/month |
| [GNews](https://gnews.io) search | Cebu articles about suspensions, floods, closures, utilities, storms | `GNEWS_API_KEY` | `ingestNews`, every 3 hours at :20 | 3 queries × 8 = 24 of 100 requests/day |
| SunStar RSS | Cebu stories | none | `ingestSunstar`, every 30 min | — |
| Cebu Daily News (CDN Digital) RSS | Cebu stories from "Latest News" | none | `ingestCebuDailyNews`, every 30 min (offset 15 min) | — |
| Official LGU Facebook pages | Mayors' and the governor's posts | none | On sign-in (`POST /api/lgu-posts/refresh`), at most every 10 min per page | — |
| [PAGASA Visayas regional page](https://www.pagasa.dost.gov.ph/regional-forecast/visprsd) | Night and day forecast, extended outlook, heavy-rainfall warning, thunderstorm advisories and watches | none | `ingestPagasa`, every 30 min at :10 and :40 | 1 page request per run |

## TomTom

- Bounding boxes: TomTom caps a box at 10,000 km², so Cebu is split into three boxes rotated one per 15-minute run (`[CENTRAL, NORTH, CENTRAL, SOUTH]`), fetching only incidents valid now:
  - Central Cebu (`123.30,9.95,124.10,10.60`, Metro Cebu, Toledo to Danao, Carcar to Moalboal): every 30 min (`:00`, `:30`).
  - Northern Cebu (`123.65,10.56,124.61,11.35`, Asturias and Carmen to Daanbantayan, with Bantayan, Malapascua and Camotes): hourly (`:15`).
  - Southern Cebu (`123.25,9.38,123.75,10.00`, Argao and Badian to Santander): hourly (`:45`).
- Every incident inside Cebu becomes an alert, `tomtom:<incident id>`, refreshed each run (incidents outside Cebu in neighbouring Leyte, Bohol or Negros are dropped before saving):
  - road closed → `closure`/`high`; flooding → `flood`/`high`
  - accident → `traffic`, `medium` or `high`
  - lane closure and road works → `closure`, by delay
  - congestion → `traffic` by delay: minor `low`, moderate `medium`, major `high`
- When TomTom gives no end time, the alert lasts at least an hour (or until the box's next turn plus 15 minutes: 45 min central, 75 min north and south), extended while TomTom still reports it.

### Traffic flow (`ingestTraffic`)

- Each run saves vector flow tiles (`/traffic/map/4/tile/flow/relative/…pbf`, `margin=0` so neighbouring tiles don't repeat a road) as two rows in `public.traffic_flow`:
  - `metro_cebu`: 41 zoom-13 tiles (Metro Cebu's `123.75,10.20,124.02,10.45` 49-tile box minus 8 open-sea tiles), fetched every 15-minute run.
  - `rest_of_cebu`: 81 non-overlapping zoom-12 land tiles (mainland Cebu, Bantayan and Malapascua; Camotes has no zoom-12 TomTom flow data and is covered by northern Cebu incidents), fetched hourly (once ≥ 55 min old); lower zoom returns mostly main roads, and Negros lines caught in Santander's edge tile are filtered out.
- Saves every road line with a level: heavy under 40% of the road's free-flow speed or closed, medium under 75%, free otherwise. Roads TomTom has no speed for are left out.
- Duplicate-run guard runs before incidents: if `metro_cebu` flow was saved within 10 minutes, the entire run skips so duplicate timers (GitHub Actions and Supabase `pg_cron`) spend neither incident requests nor tiles twice. Incident and flow errors are isolated: if either fails, the other still saves and the run is marked `failed`.
- **Quota:** TomTom's pricing page (checked 2026-11-28, free monthly with no card) lists 200,000 flow tiles (~137,000/month used: `(41 × 72 + 81 × 18) × 31`), 2,500 incident requests (~2,232/month), and 20,000 routing requests (separate from the incident cap).

### Routing (`ingestRoutes`)

- For every origin → destination pair a trip or a usual commute uses, it asks for the fastest car route
  (`travelMode=car`, `routeType=fastest`, `traffic=false`, `computeTravelTimeFor=all`,
  `sectionType=tollRoad`), and saves it to `public.place_routes`.
- The travel time is TomTom's historic-traffic time for the route, not live traffic.
- CCLEX is Metro Cebu's only toll road, so a `TOLL_ROAD` section marks a route that crosses it.
  Only then does it ask again with `avoid=tollRoads` for the route over a bridge; otherwise it saves
  the same route for both choices, with no second request.
  **Check with the real key:** that TomTom marks CCLEX as a toll road. If it doesn't, routes still work,
  but the CCLEX switch never appears.
- Lines are simplified to at most 300 points before saving.
- A route is fetched immediately once on a first-time user's first `POST /api/schedule` (1–2 requests, guarded by `profiles.initial_route_fetched_at`), and otherwise by `ingestRoutes` within 30 minutes, then again when a place moves or after 7 days. At most 40 requests a run; the rest wait.

## WeatherAPI.com

- Polls the centre of each of Cebu province's 53 cities and towns (`backend/src/config/areas.ts`) with
  `days=2&alerts=yes`, and replaces that area's `weather_snapshots` row.
- Raises a `weather` alert only for rain that can disrupt trips in the next 12 hours (hours with ≥ 70% chance):
  - heavy rain (≥ 7.5 mm in an hour, or ≥ 20 mm total) → `high`
  - thunderstorms, or ≥ 6 mm total → `medium`
  - light rain → no alert
- Official warnings passed through by WeatherAPI become `weather` alerts, one per area that reports the warning,
  pinned to that area so it matches the places near it.
- PAGASA's API (TenDay) still needs the formal request letter. Its Visayas page is
  read instead (below); typhoon signals still come in through the news sources.

## News: SunStar, Cebu Daily News, GNews

- **SunStar:** `https://www.sunstar.com.ph/api/v1/collections/local-news.rss`.
  The Cebu-only collection (`cebu.rss`) is empty, so the all-editions local feed
  is filtered to Cebu stories by URL (`/cebu/`) or category.
- **Cebu Daily News:** `https://cebudailynews.inquirer.net/category/latest-news/feed`.
  - The WordPress REST API needs a login, and HTML scraping isn't needed.
  - `robots.txt` allows this feed.
  - Use the URL exactly: variants such as `/feed/` with a trailing slash get a bot-protection challenge (HTTP 403).
  - The feed labels Manila time as UTC; the integration corrects this.
  - "Latest News" also has world and entertainment stories, so only items mentioning Cebu or a Metro Cebu area are kept.
- **GNews:** three searches (`backend/src/integrations/gnews.ts`) for Cebu plus
  alert keywords, articles from the last 24 hours, about 1 request per second
  (the free plan's rate limit).
- Articles older than 24 hours are skipped. Each article is classified by keyword
  (`backend/src/services/alertClassifier.ts`, English, Cebuano and Tagalog):
  - class suspensions and advisories, major weather, floods, road blockages,
    traffic, and power or water interruptions become alerts
  - everything else is stored as plain news (`type = 'news'`)
- Fingerprint `news:<hash of the URL>`, so an article is stored once even if
  GNews and a feed both carry it.

## LGU Facebook pages

See `docs/data-model.md` (`lgu_sources`, `lgu_posts`). Pages are read logged
out with headless Chromium. Captions that announce a disruption also become
alerts (`facebook:<lgu>:<post id>`), placed at the city's centre; the province
page's alerts have no single point.

## PAGASA Visayas regional page

- One request per run to `https://www.pagasa.dost.gov.ph/regional-forecast/visprsd`, PAGASA's public
  Visayas page (`backend/src/integrations/pagasa.ts`). There is no key and no official API, so it reads the page.
- The night and day forecast, the extended outlook and the heavy-rainfall warning replace the `regional_forecasts`
  row for `visayas` (`GET /api/weather/pagasa`).
- Thunderstorm advisories that name Cebu become `weather` alerts (`medium`), one per Cebu town named and placed
  at its centre, ending 2 hours after issue. Watches that name Cebu become one `low` alert for the province, for the
  hours the watch states. Fingerprint `pagasa:<sha1 of heading, issue time and area>`.
- Page times are Manila time. Content is DOST-PAGASA public information; the app credits PAGASA and links the page.
- A page redesign shows up as a `failed` run ("No forecast or outlook found"); the last saved forecast stays.
  `backend/tests/fixtures/pagasa-visprsd.html` is a trimmed copy from 2026-11-07 for the parser tests.

## Etiquette

- Requests identify themselves as `SugboNowBot/0.1 (+https://github.com/En1gM-a/SugboNow)`.
- Feeds are read at most every 30 minutes.
- Only the headline, a short snippet (≤ 300 characters), the image URL and the
  link are stored; the app always links back to the source.
- Comments and commenters' data from Facebook are never stored.

## Place list (OpenStreetMap)

- The pin picker's search uses `frontend/src/data/cebuPlaces.json`: the names and coordinates of Cebu's
  areas, landmarks and streets. It's a static file of the frontend. The browser downloads it from our
  own site the first time someone uses the search, and typing calls nothing.
- It isn't a job. A developer refreshes it by hand with `node scripts/build-places.mjs` from `frontend/`,
  which asks the [Overpass API](https://overpass-api.de) six questions (no key). It's often busy; the
  script waits and retries, and a cache folder (`node scripts/build-places.mjs <folder>`) keeps what it
  already has.
- The data is © OpenStreetMap contributors under the ODbL. The map under the search credits it.
- OpenStreetMap has boundaries for Cebu City, Mandaue, Lapu-Lapu and a few towns. Elsewhere the town is
  the nearest town's point, and the barangay is shown as "near …" and left out of the saved address.
- It has no house numbers.
