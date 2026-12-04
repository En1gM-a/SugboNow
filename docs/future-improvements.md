# Future improvements

None of these is scheduled yet. They were waiting on the frontend stack (#45 to #49), which landed on 2026-11-06. Each item says what was asked for, what the code does today, and what to settle first.

The code references were checked on 2026-11-06 against `main`, after #49 landed. Item 7's were checked on 2026-11-08.

## 1. Password rules at sign-up

**Asked for:** show the password rules at sign-up (length, which characters and so on), with a checkmark beside each rule once it's met.

**Today:** the sign-up form (`frontend/src/pages/HomePage.tsx`) and the new-password screen (`frontend/src/pages/ResetPasswordPage.tsx`, added in #48) only check for 8 or more characters.

**Settle first:**
- The checklist must match what Supabase enforces in its password settings (minimum length and required characters). Otherwise a password can pass the checklist and still be refused.
- Use the same checklist on both screens.

## 2. Map zoom and place search

**Partly done:** every map zooms with the scroll wheel, and the pin picker on Profile and Welcome has a search. The search looks through a built-in list of Cebu areas, landmarks and streets in the browser, so it calls no outside service (see "Place list" in `docs/data-sources.md`). **Still to do:** a search on the Traffic and rain maps, and house numbers, which the list doesn't have. The notes below are kept for that.

**Asked for:**
- Every map zooms with the scroll wheel.
- Users can type an address or a place and the map moves there, so they don't have to pan around the whole map to find it.

**Today:** there are three maps: Traffic, Weather's rain map, and the pin picker on Welcome and Profile. They all use `useMapOptions()` in `frontend/src/components/map/maps.tsx`, which sets `scrollWheelZoom: true`. So that a page can't trap your scrolling, `WheelZoom` in the same file pauses the wheel zoom while the page is scrolling and for 400 ms after. A scroll that carries a map under the pointer keeps scrolling the page. Only the pin picker has a search.

**Settle first:**
- **A first search with no outside service:** `GET /api/areas` already returns each town's name and coordinates, so a search box can jump the map to a town. Streets, barangays and landmarks need a geocoding service.
- **A geocoding service needs a decision:**
  - The docs disagree: `docs/handoffs/signup.md` says the browser must not call one, while `docs/api-contract.md` says the frontend geocodes addresses.
  - CLAUDE.md needs the team's agreement for any new call to an outside service that a user triggers.
  - The provider must be free with no card.
  - Results should stay inside the Cebu box from item 5.

## 3. Side panel labels

**Done:** each button on the desktop rail, Sign out included, shows its name in a dark label beside it on hover and on keyboard focus (`.rail-tip` in `frontend/src/index.css`, used in `frontend/src/components/layout/AppShell.tsx`). It replaces the browser `title`. It slides out in 150 ms, and only fades in still mode. Esc hides the labels, and the pointer can move onto a shown one (WCAG 1.4.13).

**Asked for:** hovering an icon in the side panel shows a label saying what it is, styled to match the theme.

**Today:** the rail's buttons only have a browser `title` (`frontend/src/components/layout/AppShell.tsx`). It shows late and can't follow the theme.

**Notes:**
- Show the label on keyboard focus too, not only on hover.
- Only the desktop rail needs it. The phone tab bar already shows labels.

## 4. Current time

**Done:** the header shows the time in Manila beside the date ("Fri, Dec 4 9:14 AM"), written like the leave times. `HeaderClock` in `frontend/src/components/layout/Header.tsx` turns it over at the start of each minute (`useMinute` in `frontend/src/hooks/useBrowser.ts`), and the date changes with it at midnight. It also catches up as soon as the page is shown again, because a timer can fire late after a phone or laptop sleeps.

**Asked for:** show what time it is now.

**Suggested:** a plain digital time beside the date in the page header, in Manila time, updating once a minute. It reads directly against "Leave by 6:43 AM". A clock face was the other option.

## 5. Keep the maps on Cebu

**Asked for:** if possible, the maps only show Cebu. This covers picking an address and the Traffic map. If it isn't possible, keep the maps as they are.

**It's possible:**
- Leaflet can keep a map inside a box (`maxBounds`, with `maxBoundsViscosity: 1` for a hard edge) and stop it zooming out past that box (`minZoom`).
- All three maps use `useMapOptions()`, so one change covers them.

**Settle first:**
- **Which box:**
  - The app covers Metro Cebu today: the 9 towns in `backend/src/config/areas.ts`, and `METRO_CEBU_BBOX` in `backend/src/integrations/tomtom.ts`, the box the TomTom job uses.
  - Saved places such as work or school can be outside Metro Cebu. The whole province, including Bantayan and Camotes, may be the safer box.
- **Greying out the rest:** shading everything outside Cebu needs Cebu's outline as a shape file, which the repo doesn't have. The box is the simple version.
- **The API:** it accepts a place anywhere in the world (`backend/src/schemas/location.schema.ts`). If places must be in Cebu, the API should reject points outside the box too, because a check in the browser can be skipped. Add the rule to `docs/api-contract.md` first.

## 6. A city to follow, not a home city

**Done (wording only):** sign-up and Profile now ask for a "City to follow", next to "Mayor to follow", and say it doesn't have to be where you live. Sign-up step 2 is now "Your city and mayor" ("Asa ka?"), and the landing page's town section says the same. The address field is now "Home address", and on `/welcome` Home's pin starts at that address when the list of Cebu places knows it, not at the city followed (`PlaceForm`). The list is still the 9 towns, and the saved value, the API and the database don't change. **Still open:** more towns, and following more than one city. The notes below are kept for that.

**Asked for:** sign-up and Profile ask for a "Home city" from a short list. Ask which city to follow instead, or similar wording, so people don't have to live in one of the listed towns.

**Today:**
- **The list:** it's the 9 towns in `backend/src/config/areas.ts`, the only towns the app collects weather for.
  - `PATCH /api/profile` refuses any other city.
  - The sign-up trigger (`supabase/migrations/0006_save_signup_details_on_profile.sql`) leaves any other city empty.
- **What the city does:** it only picks the weather and the sky. Class suspensions come from the separate "Mayor to follow" field.
- **The result:** someone who lives elsewhere, in Danao, Carcar or Toledo for example, has to pick a town they don't live in.

**Settle first:**
- **New wording only, or more towns too:**
  - **Wording only:** this is a frontend change to the label and hint on sign-up step 2 (`frontend/src/pages/HomePage.tsx`) and on Profile (`frontend/src/pages/ProfilePage.tsx`). The saved value stays the same, so the API and the database don't change. "City to follow" would match "Mayor to follow".
  - **More towns:** the app has to collect weather for them too:
    - Add them to `areas.ts` and to the copy in `frontend/src/lib/signupOptions.ts`.
    - Add them to the trigger's city list, in a new migration (`0006` is already applied).
    - Add them to the area list in `docs/api-contract.md`.
    - The quota allows it: each town uses about 720 WeatherAPI calls a month, out of the free 100,000 (`docs/data-sources.md`).
    - This is the same choice as item 5: Metro Cebu or the whole province.
- **The step's title:** step 2 is called "Where you live" ("Asa ka nagpuyo?"), and its address is the home address. With a city to follow, home and that city can be in different towns, so the title and the line under it need new wording.
- **One city or several:** following more than one city would turn the profile's `city` into a list. That's a database and API change.

## 7. The fastest route on land, with traffic only along it

**Partly done (branch `feature/road-routes`):** the fastest land route and the CCLEX switch. The `ingestRoutes` job fetches each trip's and usual commute's route from TomTom Routing (with and without CCLEX), My commute draws it along the roads, a "Use CCLEX" switch appears under the leave time when the route crosses CCLEX (one profile setting, `allowCclex`, default on), and leave times use the route's road distance. **Still to do:** traffic only along the route (the "What 'traffic on the route' means" choice below), and live travel times. The notes below are kept for that.

**Asked for:** the Traffic map's "approximate route" is a straight line, so a trip from Mactan to Cebu City crosses the sea. Instead:
- **The fastest land route:** show only the fastest route a person could actually drive from the trip's start to its end, over whichever crossing is fastest: the Mactan–Mandaue Bridge, the Marcelo Fernan Bridge or CCLEX.
- **Traffic on that route only:** show the traffic on that route, not on every road.
- **A CCLEX switch:** let people choose whether the route may use CCLEX, for example with an "Allow CCLEX" switch.

**Today:**
- **The line:** `AlertsMap` in `frontend/src/components/map/maps.tsx` draws one dashed straight line between the two saved places, labelled "approximate route".
- **The traffic:** the map shows every located alert in Metro Cebu as a dot, filtered only by type and severity (`frontend/src/pages/TrafficPage.tsx`). Alerts reach a trip by distance from the user's saved places (`backend/src/services/matching.service.ts`). The README already calls route-corridor matching "a later upgrade".
- **No routing yet:** the backend has no road routing, so nothing knows where the roads go.

**Settle first:**
- **Which router:** TomTom Routing is the likely pick.
  - It uses the TomTom key we already have.
  - One request returns the fastest route for the current traffic, with its live travel time. `sectionType=traffic` lists its slow stretches.
  - It counts toward the same free 2,500 requests a day as the traffic job, which uses 72. Check TomTom's current terms first.
  - Other free options need a new key: OpenRouteService and GraphHopper. OSRM's public server isn't meant for app traffic.
- **When to ask for routes:** the browser must never call the router (CLAUDE.md's golden rule). The backend could ask:
  - **in a job:** for example, in the hour before each saved trip.
  - **when a trip is saved:** this is a new user-triggered outside call, which needs the team's agreement.
- **What "traffic on the route" means:**
  - **Alerts near the route:** keep only the TomTom incidents and news alerts within about 100 m of the route line. This uses data we already collect, so the route only needs fetching once per trip.
  - **Live slowdowns:** colour each stretch by its speed, from TomTom's traffic sections. This is closer to what was asked for, but it costs one routing request per trip every time it refreshes. Every 15 minutes, the free quota covers only about 30 trips a day, so limit it, for example to the hour before each trip.
- **Storing the route:** one route line per trip needs a new table, or a `jsonb` column on `schedule_entries`, in a new migration. It also needs a contract change to send the line with the trip (`GET /api/schedule` or `leaveTimes` in `GET /api/brief/today`).
- **The map:** draw the route along the roads, with its travel time beside it. Show only the alerts or slow stretches on it.
- **When the fastest route changes:** traffic can make a different crossing the fastest one. If routes are only fetched once per trip, the line can be out of date. Refreshing it costs quota (see above).
- **Allow CCLEX or not:** the fastest route may use CCLEX, the toll expressway between Cordova and Cebu City. It isn't only for drivers: UDOTCO takes riders onto the CCLEX route from near Babag and Cordova. So the choice should be the user's:
  - **On:** the route may use CCLEX, and the map says when it does.
  - **Off:** the backend asks TomTom to skip toll roads (`avoid=tollRoads`), so the route takes one of the bridges.
  - **Where it's saved:** with each trip, or once on the profile, so the backend fetches the route with the right setting. A switch on the map that flips between two ready routes would cost two routing requests per trip.
  - **Default:** settle whether it starts on or off.
  - **Ride time:** TomTom plans driving routes, so for someone taking UDOTCO the time is the time on the road, not counting the wait for the ride.
- **Leave time:** with real routes, the suggested leave time can use the live travel time instead of the fixed base time plus buffers (README, Core Logic 2).
- **Landing page:** its sample map also says "Approximate route · Home → School" (`frontend/src/components/landing/AppTabs.tsx`). It needs new wording once this ships.

## 8. A clear map in dark mode

**Done (the map stays light):** in dark mode the tiles are no longer flipped, only dimmed (`filter: brightness(0.85)` in `frontend/src/index.css`). This covers all three maps. The route is the same blue in both modes (gray under traffic colors), over a firmer white outline (`AlertsMap` in `frontend/src/components/map/maps.tsx`). A real dark map (for example CARTO's "Dark Matter") is still an option later. Its free-use terms need checking first.

**Asked for:** in dark mode, the route on the map is hard to see. Either keep the map light, or make the dark map clearer.

**Today:**
- **The dark map:** there's no real dark map. One CSS rule flips the normal light map tiles in dark mode (`filter: invert(1) hue-rotate(180deg) brightness(0.9)` on `.leaflet-tile-pane`, in `frontend/src/index.css`). It applies to all three maps: Traffic, Weather's rain map, and the pin picker.
- **The route:** in dark mode, the route turns mango (`#FFC233`, in `AlertsMap` in `frontend/src/components/map/maps.tsx`). On the flipped map it competes with the roads around it.

**Options:**
- **Keep the map light (simplest):** delete that CSS rule, so the map stays light while the page around it is dark. To cut the glare at night, it could be dimmed a little (`brightness(0.85)`) instead of flipped.
- **A real dark map:** use tiles drawn dark, such as CARTO's "Dark Matter", instead of flipping light ones. That's a different tile address and credit in dark mode. Check the provider's current free-use terms first: the project has no budget and no card.
- **Either way, a clearer route line:** a solid line with a dark or white outline under it stands out on light and dark maps. This matters more once the route follows the roads (item 7), because it will sit on top of the road it follows.

**Settle first:** whether the map stays light or gets a real dark map, and whether all three maps follow the same choice.

## 9. The bell shows what's new instead of leaving the page

**Done:** tapping the bell lists every alert near the user's places, newest first, in a pop-up under it (a bottom sheet on phones). Each row shows the area and how long ago, and the unread ones are tagged "New". Tapping one opens it on the Traffic map, and "See all on the traffic map" sits at the bottom. The list scrolls instead of stopping at a set number. The alerts count as seen once it closes. See `Bell` in `frontend/src/components/layout/Bell.tsx`; the spec's "The bell" in `docs/handoffs/frontend.md` changed with it.

**Asked for:** tapping the notification bell jumps to the Traffic page. Instead, open a small pop-up that says what each new alert is about.

**Today:**
- **What tapping does:** `Bell` in `frontend/src/components/layout/Bell.tsx` marks every alert as seen and goes to `/traffic`. The frontend spec asks for exactly that ("Tapping it opens /traffic and marks everything as seen", under "The bell" in `docs/handoffs/frontend.md`), so the spec changes with the code.
- **What the badge counts:** unread alerts, meaning alerts near the user's places (`GET /api/alerts?relevant=true`) whose ids aren't in the seen list saved in the browser (`useUnreadAlerts`).

**Suggested:**
- **The pop-up:** tapping the bell opens a pop-up under it (a sheet from the bottom on phones). It lists the unread alerts, newest first: the type's icon, the title, the area and how long ago ("Flooding in Talisay · 20 min ago").
- **Going further:** tapping an alert opens it on the Traffic map. A "See all on Traffic" link at the bottom keeps today's route to the full list.
- **When they count as seen:** the alerts stay in the list while it's open and count as seen once it closes, so the badge doesn't empty before the list has been read.
- **Empty:** "No new alerts near your places."
- **Keyboard and screen readers:** the bell says whether the pop-up is open. Esc or a tap outside closes it, and focus goes back to the bell.
- **No new API:** the bell already fetches these alerts.

**Settle first:** how many alerts the pop-up shows before "See all" (for example the 5 newest), and whether tapping one goes to the Traffic map or shows its details right in the pop-up.
