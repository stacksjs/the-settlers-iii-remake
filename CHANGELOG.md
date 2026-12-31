# The Settlers III Remake Changelog

[Compare changes](https://github.com/stacksjs/the-settlers-iii-remake/compare/v0.2.2...v0.2.3)

## 🐛 Bug Fixes

- **assets**: revalidate packed overlay indices and dimension-version WebP URLs to prevent post-deploy cache mismatch ([c06dc69](https://github.com/stacksjs/the-settlers-iii-remake/commit/c06dc69)) _(by Chris)_
- **ci**: keep optional Pantry binary registry upload non-blocking in release workflow ([6a717f6](https://github.com/stacksjs/the-settlers-iii-remake/commit/6a717f6)) _(by Chris)_

## ✅ Tests

- **browser**: accept authentic 1998 building WebPs in amazons.ts and CD-Audio music playback in audio.ts ([1d935e1](https://github.com/stacksjs/the-settlers-iii-remake/commit/1d935e1)) _(by Chris)_

## 🔧 Chores

- **deps**: upgrade Stacks to 0.76.50 via buddy upgrade ([50e7490](https://github.com/stacksjs/the-settlers-iii-remake/commit/50e7490)) _(by Chris)_

## Contributors

- _Chris_

[Compare changes](https://github.com/stacksjs/the-settlers-iii-remake/compare/v0.2.1...v0.2.2)

## ✨ Features

- **art,renderer**: ship 18 Egypt/Asian unit portraits, 4-civ braziers/gates/docks, spell vortex & state.trails footpath sync ([c6d4b0f](https://github.com/stacksjs/the-settlers-iii-remake/commit/c6d4b0f)) _(by Chris)_
- **auth,audio**: fix production /login & /register forms and ship all 48 original 1998/1999 voice-acted campaign briefings ([6b2ef9f](https://github.com/stacksjs/the-settlers-iii-remake/commit/6b2ef9f)) _(by Chris)_

## 🐛 Bug Fixes

- **views**: fix campaignSlot lookup in play.stx and error narrowing in register.stx ([54669aa](https://github.com/stacksjs/the-settlers-iii-remake/commit/54669aa)) _(by Chris)_
- **types**: use imported Sprite type and remove invalid stepAI call in Wave 29 test ([7ac4353](https://github.com/stacksjs/the-settlers-iii-remake/commit/7ac4353)) _(by Chris)_
- **mobile,desktop**: set mobile site URL, guard optional optimizers, and add Windows unzip fallback ([7af0e35](https://github.com/stacksjs/the-settlers-iii-remake/commit/7af0e35)) _(by Chris)_

## ⚡ Performance Improvements

- **atlas,desktop,web**: deduplicate faction atlas carry frames, prune orphan desktop _stx chunks & prefetch official maps/briefings ([db0fe36](https://github.com/stacksjs/the-settlers-iii-remake/commit/db0fe36)) _(by Chris)_
- **engine,scene**: cache static tile/border layers across interp frames, cache mission definition digest & dedup minimap raster ([450e952](https://github.com/stacksjs/the-settlers-iii-remake/commit/450e952)) _(by Chris)_

## ✅ Tests

- **wave29**: add Wave 29 realism/perf unit suite and bump SW cache to v31 with briefings/maps offline caching ([f50a419](https://github.com/stacksjs/the-settlers-iii-remake/commit/f50a419)) _(by Chris)_

## Contributors

- _Chris_

[Compare changes](https://github.com/stacksjs/the-settlers-iii-remake/compare/v0.2.0...v0.2.1)

## ✨ Features

- **maps,campaign**: ship all 73 authentic 1998 campaign maps & 12 classic skirmish maps with 1-click launch ([f08833a](https://github.com/stacksjs/the-settlers-iii-remake/commit/f08833a)) _(by Chris)_
- **art,renderer**: ship 1998 Roman ships, 4-civ mills/deaths/flames, missing stacks, 32 spell medallions & XML flag anchors ([14e7595](https://github.com/stacksjs/the-settlers-iii-remake/commit/14e7595)) _(by Chris)_
- **audio**: stream all 13 original 1998 CD-Audio soundtrack tracks and wire reject/collapse cues ([6a27275](https://github.com/stacksjs/the-settlers-iii-remake/commit/6a27275)) _(by Chris)_
- **seo,ops,test**: complete OG/canonical metadata, add VAPID keygen & launch-check CLIs, and harden deploy smoke ([8d0850a](https://github.com/stacksjs/the-settlers-iii-remake/commit/8d0850a)) _(by Chris)_
- **workshop,security,well-known**: auto-seed Day-1 starter maps & spotlight, enable page CSP, and serve dynamic Android assetlinks.json ([c948edd](https://github.com/stacksjs/the-settlers-iii-remake/commit/c948edd)) _(by Chris)_
- **marketing,nav**: fix 1440px navbar overflow, upgrade homepage live demo with 4-civ 1998 building icons and zoom controls, and bump SW v29 ([629cba7](https://github.com/stacksjs/the-settlers-iii-remake/commit/629cba7)) _(by Chris)_
- **assets,renderer**: add 100% original 1998 Egyptian and Asian lossless WebP faction atlases and 73 building portraits ([d78dc9f](https://github.com/stacksjs/the-settlers-iii-remake/commit/d78dc9f)) _(by Chris)_
- **marketing**: polish homepage authenticity showcase, above-the-fold macOS link, and CTA hierarchy ([da9914b](https://github.com/stacksjs/the-settlers-iii-remake/commit/da9914b)) _(by Chris)_
- **audio**: wire Amazon beekeeper bee-buzz, ocean sea surf vs river, and woodland birds/wildlife ([4f740d0](https://github.com/stacksjs/the-settlers-iii-remake/commit/4f740d0)) _(by Chris)_
- **renderer,scene**: unlock 1998 building motions, door flags, workarea stakes, and crop/quarry details ([1d1c3b7](https://github.com/stacksjs/the-settlers-iii-remake/commit/1d1c3b7)) _(by Chris)_

## 🐛 Bug Fixes

- **native,desktop**: configure Android, Windows, and Linux builds ([ff0f0a8](https://github.com/stacksjs/the-settlers-iii-remake/commit/ff0f0a8)) _(by Chris)_
- **cli**: declare value placeholders on ops:launch-check and push:vapid string options ([7c29aa5](https://github.com/stacksjs/the-settlers-iii-remake/commit/7c29aa5)) _(by Chris)_
- **replay**: always repaint replay canvas after lazy faction overlay loads and mark overlayReady post-draw ([25ec34d](https://github.com/stacksjs/the-settlers-iii-remake/commit/25ec34d)) _(by Chris)_
- **test**: type public view SEO tuple explicitly for tsconfig.tools ([5d7be69](https://github.com/stacksjs/the-settlers-iii-remake/commit/5d7be69)) _(by Chris)_
- **engine**: use pooled enlistArmyCounts inside military enlist loop ([26e84ca](https://github.com/stacksjs/the-settlers-iii-remake/commit/26e84ca)) _(by Chris)_
- **marketing,assets**: fix homepage canvas topbar overlap, keep demo toolbar single-row, and track Asian distillery portrait ([40415cf](https://github.com/stacksjs/the-settlers-iii-remake/commit/40415cf)) _(by Chris)_
- **renderer,perf**: fix green-meadow cacti and pond wave clumping, add Egyptian/Asian fort bowman slots, pool military enlist, and cache minimap terrain ([f4dcfd8](https://github.com/stacksjs/the-settlers-iii-remake/commit/f4dcfd8)) _(by Chris)_
- **play,multiplayer,replay**: drop mismatched sprites image preload, dispatch disconnect on beforeunload with JSON body, and resize replay canvas synchronously on mount ([ac5297b](https://github.com/stacksjs/the-settlers-iii-remake/commit/ac5297b)) _(by Chris)_
- **engagement,pwa,replay**: await SQLite write queue in concurrent deed/season sync, propagate SW offline errors, and sync replay overlay readiness ([9b8f9f3](https://github.com/stacksjs/the-settlers-iii-remake/commit/9b8f9f3)) _(by Chris)_
- **assets,multiplayer,test**: surface atlas network errors immediately, dispatch pagehide keepalive synchronously, and intercept packed WebP atlas in recovery checks ([7d66eca](https://github.com/stacksjs/the-settlers-iii-remake/commit/7d66eca)) _(by Chris)_
- **replay,hud,test**: preload Amazon overlay on replay mount, anchor milestone toast above advisor, and guard fresh-DB cleanup ([9f46ded](https://github.com/stacksjs/the-settlers-iii-remake/commit/9f46ded)) _(by Chris)_
- **multiplayer,engagement,hud**: allow 3 disconnect pauses before cooldown, ensure daily board tables, and keep milestone toast clear of minimap corner ([08c5b29](https://github.com/stacksjs/the-settlers-iii-remake/commit/08c5b29)) _(by Chris)_
- **kingdom,renderer**: guard users join in search, unify tint cache limit, and fix frame-0 fidget, atlas cache, and reduceMotion overlays ([355ebe0](https://github.com/stacksjs/the-settlers-iii-remake/commit/355ebe0)) _(by Chris)_
- **engagement,engine,renderer**: fix SSE token re-auth, self-demolish territory preservation, and terrain seams ([13f8131](https://github.com/stacksjs/the-settlers-iii-remake/commit/13f8131)) _(by Chris)_
- **marketing,assets**: normalize Egyptian and Asian faction helmet scale to match Roman and Amazon crests ([8b03af4](https://github.com/stacksjs/the-settlers-iii-remake/commit/8b03af4)) _(by Chris)_
- **renderer**: declare optional amount on PaintItem ([df70f9f](https://github.com/stacksjs/the-settlers-iii-remake/commit/df70f9f)) _(by Chris)_

## ⚡ Performance Improvements

- **engine,scene,assets**: add 8x8 spatial combat grid, per-tick strength cache, single-pass scene & civ hover-prefetch ([4ddc0dd](https://github.com/stacksjs/the-settlers-iii-remake/commit/4ddc0dd)) _(by Chris)_
- **desktop,sw**: exclude web-only cosmetic banners, optimize hud-hd units/spells, add grand-codex banner, and bump SW v27 ([d1fc508](https://github.com/stacksjs/the-settlers-iii-remake/commit/d1fc508)) _(by Chris)_
- **renderer,terrain**: union dirty fog rects, fast-skip dark chunks, and pre-composite flags/donkeys ([e3e52e5](https://github.com/stacksjs/the-settlers-iii-remake/commit/e3e52e5)) _(by Chris)_
- **engine**: SIMD base64 save layers, word-level fog decode, and scene/view pooling ([d82a7a8](https://github.com/stacksjs/the-settlers-iii-remake/commit/d82a7a8)) _(by Chris)_

## ✅ Tests

- **ci**: align audio MP3 bank, startup packed atlas, and fresh-DB unit fixtures ([96d2202](https://github.com/stacksjs/the-settlers-iii-remake/commit/96d2202)) _(by Chris)_
- **ci**: fix offline-render atlas routes, HUD WebP assertions, replay rAF sync, High Meadow checksum, and unit mocks ([88a62c5](https://github.com/stacksjs/the-settlers-iii-remake/commit/88a62c5)) _(by Chris)_
- **ci**: align welcome-email listeners, Retina WebP HUD checks, High Meadow checksum, and terrain atlas server ([82c1b62](https://github.com/stacksjs/the-settlers-iii-remake/commit/82c1b62)) _(by Chris)_

## 🔧 Chores

- **deps**: upgrade Stacks, stx, and Craft via buddy upgrade ([caf1aac](https://github.com/stacksjs/the-settlers-iii-remake/commit/caf1aac)) _(by Chris)_
- **ci,release**: build all 5 platforms and attach changelog via Pantry ([1668c1c](https://github.com/stacksjs/the-settlers-iii-remake/commit/1668c1c)) _(by Chris)_
- **seo,security**: add /menu to sitemap.xml and publish RFC 9116 security.txt ([0484eb8](https://github.com/stacksjs/the-settlers-iii-remake/commit/0484eb8)) _(by Chris)_

## 🎉 Miscellaneous

- test,pwa(wave28): add Wave 28 authenticity/perf tests and bump SW cache to v30 ([65f7406](https://github.com/stacksjs/the-settlers-iii-remake/commit/65f7406)) _(by Chris)_

## Contributors

- _Chris_

[Compare changes](https://github.com/stacksjs/the-settlers-iii-remake/compare/v0.0.2...v0.1.0)

## ✨ Features

- **config**: wire native tabs, Apple team metadata, and release config ([553ce59](https://github.com/stacksjs/the-settlers-iii-remake/commit/553ce59)) _(by Chris)_
- **native**: add multi-screen STX app for all four civilizations ([6434076](https://github.com/stacksjs/the-settlers-iii-remake/commit/6434076)) _(by Chris)_
- **native**: configure standalone macOS, iOS, and Android native game targets ([31ed114](https://github.com/stacksjs/the-settlers-iii-remake/commit/31ed114)) _(by Chris)_
- **native**: add shared STX native settlement screen with RenderSurface and offline tests ([42d4f0f](https://github.com/stacksjs/the-settlers-iii-remake/commit/42d4f0f)) _(by Chris)_
- **replays**: add keyboard order-jump shortcuts, cut per-frame camera churn, and sanitize save filenames ([3a14273](https://github.com/stacksjs/the-settlers-iii-remake/commit/3a14273)) _(by Chris)_
- **desktop**: bundle all site pages and redirect web-only routes so no link 404s offline ([d191ef3](https://github.com/stacksjs/the-settlers-iii-remake/commit/d191ef3)) _(by Chris)_
- **editor**: add drag-painting, undo/redo shortcuts, and Settlers III triad workbench styling ([405ef06](https://github.com/stacksjs/the-settlers-iii-remake/commit/405ef06)) _(by Chris)_
- **desktop**: remember recent multiplayer servers, harden IPv6 probe filter, and complete app metadata ([6b34cc5](https://github.com/stacksjs/the-settlers-iii-remake/commit/6b34cc5)) _(by Chris)_
- **ui**: unify auth, blog, legal, multiplayer, editor, and spectator pages with triad branding ([60b135f](https://github.com/stacksjs/the-settlers-iii-remake/commit/60b135f)) _(by Chris)_
- **marketing**: align homepage, shared chrome, and desktop lobby with Settlers III triad logo aesthetic ([b7be6c0](https://github.com/stacksjs/the-settlers-iii-remake/commit/b7be6c0)) _(by Chris)_
- **desktop**: add pre-flight server probe and latency feedback for online multiplayer ([19b5e17](https://github.com/stacksjs/the-settlers-iii-remake/commit/19b5e17)) _(by Chris)_
- **brand**: add custom triad app icon, brand logo, and favicons ([41c4866](https://github.com/stacksjs/the-settlers-iii-remake/commit/41c4866)) _(by Chris)_
- **desktop**: add native macOS webview desktop app with embedded offline views ([34c34d7](https://github.com/stacksjs/the-settlers-iii-remake/commit/34c34d7)) _(by Chris)_
- **ai**: grow a colony until it makes its own planks ([9fdcc2e](https://github.com/stacksjs/the-settlers-iii-remake/commit/9fdcc2e)) _(by Chris)_
- **ai**: found and supply a colony across water ([af14c17](https://github.com/stacksjs/the-settlers-iii-remake/commit/af14c17)) _(by Chris)_
- **ai**: ferry a landing party across water ([9f4b19c](https://github.com/stacksjs/the-settlers-iii-remake/commit/9f4b19c)) _(by Chris)_
- **multiplayer**: save an online match on the device and restore it from the lobby ([afabfbd](https://github.com/stacksjs/the-settlers-iii-remake/commit/afabfbd)) _(by Chris)_
- **multiplayer**: tell the server when a player leaves the page and returns ([5fb0d5c](https://github.com/stacksjs/the-settlers-iii-remake/commit/5fb0d5c)) _(by Chris)_
- **play**: land cargo on your own shore from a landing dock ([e519ca6](https://github.com/stacksjs/the-settlers-iii-remake/commit/e519ca6)) _(by Chris)_
- **audio**: add procedural modal faction music and filtered meadow ambience ([3edbe5a](https://github.com/stacksjs/the-settlers-iii-remake/commit/3edbe5a)) _(by Chris)_
- **play**: add victory/defeat overlay, persistent campaign progress, F1-F3 hotkeys, and vehicle click-to-command ([5a017fe](https://github.com/stacksjs/the-settlers-iii-remake/commit/5a017fe)) _(by Chris)_
- **play**: add browser original Settlers III .map/.s3m file importer with 4-faction Gold support ([503792d](https://github.com/stacksjs/the-settlers-iii-remake/commit/503792d)) _(by Chris)_
- **renderer**: add siege projectile arcs, chimney smoke, building damage bars, and Magic Eye aura FX ([364ea35](https://github.com/stacksjs/the-settlers-iii-remake/commit/364ea35)) _(by Chris)_
- **gold**: add unified GOLD_ENGINEERING multi-civilization rules profile for simultaneous 4-faction play ([ea6a095](https://github.com/stacksjs/the-settlers-iii-remake/commit/ea6a095)) _(by Chris)_
- **multiplayer**: expose 2-4 player, civilization and landscape options in /multiplayer lobby ([96c5e25](https://github.com/stacksjs/the-settlers-iii-remake/commit/96c5e25)) _(by Chris)_
- **play**: make all 4 civilizations, 73 campaigns, skirmishes, siege, ships, trade, diplomacy and Web Audio playable in /play ([f62bed6](https://github.com/stacksjs/the-settlers-iii-remake/commit/f62bed6)) _(by Chris)_
- **security**: add release secret scanner and published rules provenance audit ([0a1ff98](https://github.com/stacksjs/the-settlers-iii-remake/commit/0a1ff98)) _(by Chris)_
- **editor**: build browser /editor stx page and canvas scenario editor controller ([6789ca7](https://github.com/stacksjs/the-settlers-iii-remake/commit/6789ca7)) _(by Chris)_
- **controller,inspection**: wire siege, naval, trade, diplomacy, campaigns, audio, accessibility and full building descriptions ([bc923d0](https://github.com/stacksjs/the-settlers-iii-remake/commit/bc923d0)) _(by Chris)_
- **multiplayer**: wire rules negotiation, multi-faction lobbies, reconnect and network save HTTP APIs ([1df58c1](https://github.com/stacksjs/the-settlers-iii-remake/commit/1df58c1)) _(by Chris)_
- **assets**: extract original Roman and Amazon sprites for donkey farm, shipyard, harbor and marketplace ([6753d49](https://github.com/stacksjs/the-settlers-iii-remake/commit/6753d49)) _(by Chris)_
- **multiplayer,security**: add reconnect catch-up, network saves, perf budgets, and input fuzzing ([d724c18](https://github.com/stacksjs/the-settlers-iii-remake/commit/d724c18)) _(by Chris)_
- **presentation,audio,i18n**: render siege/ships/donkeys, add event audio scheduler and trilingual localization ([bf02e40](https://github.com/stacksjs/the-settlers-iii-remake/commit/bf02e40)) _(by Chris)_
- **campaigns,editor**: add 73-mission Gold campaign catalog, progression, and map/scenario editor ([d5761e8](https://github.com/stacksjs/the-settlers-iii-remake/commit/d5761e8)) _(by Chris)_
- **ai,skirmish**: implement military, religious, siege and naval AI plus seeded skirmish generator ([0960c17](https://github.com/stacksjs/the-settlers-iii-remake/commit/0960c17)) _(by Chris)_
- **naval,trade,diplomacy**: implement shipyards, ferries, colonies, donkeys, marketplaces, docks and diplomacy ([eab7076](https://github.com/stacksjs/the-settlers-iii-remake/commit/eab7076)) _(by Chris)_
- **siege**: implement faction siege production, terrain routing, ammo, and warfare proofs ([24da5ad](https://github.com/stacksjs/the-settlers-iii-remake/commit/24da5ad)) _(by Chris)_
- **factions**: add Egyptian, Asian and Amazon interventions plus Asian gunpowder and swamp rice ([82c526f](https://github.com/stacksjs/the-settlers-iii-remake/commit/82c526f)) _(by Chris)_
- **maps**: draw the wrecks, graves and plants an original map places ([a2e954e](https://github.com/stacksjs/the-settlers-iii-remake/commit/a2e954e)) _(by Chris)_ ([#105](https://github.com/stacksjs/the-settlers-iii-remake/issues/105))
- **engine**: give a small tower the round land the original maps store ([8a9cdce](https://github.com/stacksjs/the-settlers-iii-remake/commit/8a9cdce)) _(by Chris)_ ([#40](https://github.com/stacksjs/the-settlers-iii-remake/issues/40))
- **maps**: record the ground each placed building stores in an original map ([bcff4b2](https://github.com/stacksjs/the-settlers-iii-remake/commit/bcff4b2)) _(by Chris)_ ([#28](https://github.com/stacksjs/the-settlers-iii-remake/issues/28))
- **maps**: start an original map with the land the map gives each player ([adc42a4](https://github.com/stacksjs/the-settlers-iii-remake/commit/adc42a4)) _(by Chris)_ ([#40](https://github.com/stacksjs/the-settlers-iii-remake/issues/40), [#28](https://github.com/stacksjs/the-settlers-iii-remake/issues/28))
- **maps**: name every original map object and record what the maps say of it ([1f23180](https://github.com/stacksjs/the-settlers-iii-remake/commit/1f23180)) _(by Chris)_ ([#105](https://github.com/stacksjs/the-settlers-iii-remake/issues/105))
- **world**: draw a stone block with the original frame for each stone left ([2ae659e](https://github.com/stacksjs/the-settlers-iii-remake/commit/2ae659e)) _(by Chris)_ ([#43](https://github.com/stacksjs/the-settlers-iii-remake/issues/43))
- **maps**: place every original building, settler and good a profile has ([83366da](https://github.com/stacksjs/the-settlers-iii-remake/commit/83366da)) _(by Chris)_ ([#28](https://github.com/stacksjs/the-settlers-iii-remake/issues/28), [#22](https://github.com/stacksjs/the-settlers-iii-remake/issues/22))
- **content**: retain bounded original acquisition failure receipts ([bd4aa6e](https://github.com/stacksjs/the-settlers-iii-remake/commit/bd4aa6e)) _(by Chris)_ ([#249](https://github.com/stacksjs/the-settlers-iii-remake/issues/249))
- verify replays across bounded host callbacks ([c4f0f3a](https://github.com/stacksjs/the-settlers-iii-remake/commit/c4f0f3a)) _(by Chris)_ ([#244](https://github.com/stacksjs/the-settlers-iii-remake/issues/244), [#94](https://github.com/stacksjs/the-settlers-iii-remake/issues/94), [#26](https://github.com/stacksjs/the-settlers-iii-remake/issues/26))
- **game**: play the Amazons, with the demo's original Amazon artwork ([ebcb866](https://github.com/stacksjs/the-settlers-iii-remake/commit/ebcb866)) _(by Chris)_
- **engine**: add the Asian and Amazon engineering rules profiles ([c641697](https://github.com/stacksjs/the-settlers-iii-remake/commit/c641697)) _(by Chris)_
- **engine**: add the Egyptian engineering rules profile ([cc9b592](https://github.com/stacksjs/the-settlers-iii-remake/commit/cc9b592)) _(by Chris)_

## 🐛 Bug Fixes

- **assets**: prefer local pinned git blobs and harden HTTP retries ([68a3362](https://github.com/stacksjs/the-settlers-iii-remake/commit/68a3362)) _(by Chris)_
- **engine**: let a defender brought out by an assault act the same tick ([ec49f8a](https://github.com/stacksjs/the-settlers-iii-remake/commit/ec49f8a)) _(by Chris Breuer)_
- **assets**: allow slow demo downloads and retry reference server errors ([24f3344](https://github.com/stacksjs/the-settlers-iii-remake/commit/24f3344)) _(by Chris Breuer)_
- **views**: remove em-dashes from homepage copy to satisfy public page style test ([0e76201](https://github.com/stacksjs/the-settlers-iii-remake/commit/0e76201)) _(by Chris)_
- **blog**: add getStaticPaths so blog articles pre-generate cleanly in SSG builds ([f41c9ca](https://github.com/stacksjs/the-settlers-iii-remake/commit/f41c9ca)) _(by Chris)_
- **tests**: align native engine pile-ownership probe with geologist territory rule ([01cade2](https://github.com/stacksjs/the-settlers-iii-remake/commit/01cade2)) _(by Chris)_
- **multiplayer**: drain sequential queued turns when animation frames are throttled ([2578a85](https://github.com/stacksjs/the-settlers-iii-remake/commit/2578a85)) _(by Chris)_
- **multiplayer**: serialize order delivery, auto-refresh stale CSRF, and guard restored pause/tick clocks ([df5f6fe](https://github.com/stacksjs/the-settlers-iii-remake/commit/df5f6fe)) _(by Chris)_
- **audio**: keep headless loop handles controllable while retiring pre-unlock one-shots and clearing on prepare ([7c1b3bf](https://github.com/stacksjs/the-settlers-iii-remake/commit/7c1b3bf)) _(by Chris)_
- **engine**: bind local entity array references in updateVisibility ([402ad9d](https://github.com/stacksjs/the-settlers-iii-remake/commit/402ad9d)) _(by Chris)_
- **multiplayer**: harden spectator atlas/reconnect and matchLink close lifecycle, and optimize goldTip/send ([0e8622b](https://github.com/stacksjs/the-settlers-iii-remake/commit/0e8622b)) _(by Chris)_
- **editor**: guard shortcut modifiers, dispose preview canvas, and cache editor lookups ([182e377](https://github.com/stacksjs/the-settlers-iii-remake/commit/182e377)) _(by Chris)_
- **audio**: prevent silent dead handles before unlock and disconnect per-note gain nodes ([16e579b](https://github.com/stacksjs/the-settlers-iii-remake/commit/16e579b)) _(by Chris)_
- **ui**: order setup dialog first and keep cancel last for modal focus wrapping ([8ea76be](https://github.com/stacksjs/the-settlers-iii-remake/commit/8ea76be)) _(by Chris)_
- **ui**: wrap open-places button inside narrow HUD panels to prevent horizontal overflow ([8a43fd2](https://github.com/stacksjs/the-settlers-iii-remake/commit/8a43fd2)) _(by Chris)_
- **ui**: ignore modifier combos in replay keys, guard pinch/pointer capture, and handle IndexedDB blocked/error ([bcce89e](https://github.com/stacksjs/the-settlers-iii-remake/commit/bcce89e)) _(by Chris)_
- **skirmish**: refresh ally shared visibility immediately on Turn 0 for teamed matches ([a979901](https://github.com/stacksjs/the-settlers-iii-remake/commit/a979901)) _(by Chris)_
- **multiplayer**: harden resync/pagehide lifecycle, stop idle reaper, and clear lobby disconnect on start ([11a48d2](https://github.com/stacksjs/the-settlers-iii-remake/commit/11a48d2)) _(by Chris)_
- **ui**: block play shortcuts behind open dialogs, gate hidden deriveds, and fast-path i18n lookup ([5a291e8](https://github.com/stacksjs/the-settlers-iii-remake/commit/5a291e8)) _(by Chris)_
- **multiplayer**: settle room on tick error, isolate spectator fog cache, and guard stream/timer leaks ([b561f26](https://github.com/stacksjs/the-settlers-iii-remake/commit/b561f26)) _(by Chris)_
- **controller**: ignore modifier-combo/unhandled keys, use session tickRate, and streamline snapshot ([c4cc4e3](https://github.com/stacksjs/the-settlers-iii-remake/commit/c4cc4e3)) _(by Chris)_
- **engine**: keep restored chunk digest dirty and honor Observation.explored ([a97e1cb](https://github.com/stacksjs/the-settlers-iii-remake/commit/a97e1cb)) _(by Chris)_
- **ai**: march ready attack force to re-sight remembered enemy forts under fog ([72d0849](https://github.com/stacksjs/the-settlers-iii-remake/commit/72d0849)) _(by Chris)_
- **ai**: let a colony settle small land, reach its shore and get its supplies ([450b314](https://github.com/stacksjs/the-settlers-iii-remake/commit/450b314)) _(by Chris)_
- **engine**: clear a survey sign over ore the player's own mine has dug out ([bd5e874](https://github.com/stacksjs/the-settlers-iii-remake/commit/bd5e874)) _(by Chris)_
- **ai**: send a colony's pioneers on into unexplored land ([0b30a98](https://github.com/stacksjs/the-settlers-iii-remake/commit/0b30a98)) _(by Chris)_
- **ai**: have a colony claim more ground when its next building has no site ([795dedc](https://github.com/stacksjs/the-settlers-iii-remake/commit/795dedc)) _(by Chris)_
- **statistics**: count goods aboard cargo ships and on donkeys ([da4b486](https://github.com/stacksjs/the-settlers-iii-remake/commit/da4b486)) _(by Chris)_
- **ai**: restart a paused charcoal maker when planks go unused ([d657fdc](https://github.com/stacksjs/the-settlers-iii-remake/commit/d657fdc)) _(by Chris)_
- **ai**: stand a charcoal maker down while planks are short ([69818a9](https://github.com/stacksjs/the-settlers-iii-remake/commit/69818a9)) _(by Chris)_
- **ai**: settle a conquered island and keep home after a conquest ([42bc687](https://github.com/stacksjs/the-settlers-iii-remake/commit/42bc687)) _(by Chris)_
- **ai**: keep buildings and specialists on land joined to the castle ([fcdce9a](https://github.com/stacksjs/the-settlers-iii-remake/commit/fcdce9a)) _(by Chris)_
- **engine**: bring a landing dock what its cargo ships have on order ([6fc39e2](https://github.com/stacksjs/the-settlers-iii-remake/commit/6fc39e2)) _(by Chris)_
- **play**: take aboard the settlers beside the ferry ([542412e](https://github.com/stacksjs/the-settlers-iii-remake/commit/542412e)) _(by Chris)_
- **maps**: run the archipelago's channel from edge to edge ([470205e](https://github.com/stacksjs/the-settlers-iii-remake/commit/470205e)) _(by Chris)_
- **ai**: keep a scouting party marching until it finds the rival ([72e9bbe](https://github.com/stacksjs/the-settlers-iii-remake/commit/72e9bbe)) _(by Chris)_
- **ai**: turn a woodcutter toward trees its forester grew out of reach ([a71faf3](https://github.com/stacksjs/the-settlers-iii-remake/commit/a71faf3)) _(by Chris)_
- **maps**: give every homeland room for a coal mine and an iron mine ([95e2641](https://github.com/stacksjs/the-settlers-iii-remake/commit/95e2641)) _(by Chris)_
- **campaigns**: check mission media against the media that exist ([0d2798a](https://github.com/stacksjs/the-settlers-iii-remake/commit/0d2798a)) _(by Chris)_
- **campaigns**: set mission goals beyond the start and give gold missions gold ore ([5860b75](https://github.com/stacksjs/the-settlers-iii-remake/commit/5860b75)) _(by Chris)_
- **play**: tell the player what to click after choosing a marketplace order ([69ad396](https://github.com/stacksjs/the-settlers-iii-remake/commit/69ad396)) _(by Chris)_
- **play**: make the siege, ship, trade and landing buttons run in the browser ([63a5248](https://github.com/stacksjs/the-settlers-iii-remake/commit/63a5248)) _(by Chris)_
- **play**: send a marketplace's trade route in the shape the engine reads ([5e4877f](https://github.com/stacksjs/the-settlers-iii-remake/commit/5e4877f)) _(by Chris)_
- **play**: say how a rival match is won, and follow the tabs in the dialog check ([a61bac5](https://github.com/stacksjs/the-settlers-iii-remake/commit/a61bac5)) _(by Chris)_
- **engine**: restore undelivered trade orders, supply new islands, and send soldiers and computer players after what they ignored ([97fc348](https://github.com/stacksjs/the-settlers-iii-remake/commit/97fc348)) _(by Chris)_
- **play**: move Editor and Online links into Guide panel to prevent 320px masthead overflow ([eebf48f](https://github.com/stacksjs/the-settlers-iii-remake/commit/eebf48f)) _(by Chris)_
- **engine**: require consent for alliances, keep passengers out of work, and let soldiers destroy vehicles ([4b1cdb2](https://github.com/stacksjs/the-settlers-iii-remake/commit/4b1cdb2)) _(by Chris)_
- **editor**: bound scenario start counts and order scenario buildings as real sites ([2afe616](https://github.com/stacksjs/the-settlers-iii-remake/commit/2afe616)) _(by Chris)_
- **multiplayer**: seal network saves and bound pauses ([f3f8798](https://github.com/stacksjs/the-settlers-iii-remake/commit/f3f8798)) _(by Chris)_
- **catalog**: list a building without imported artwork by name alone ([f4535e7](https://github.com/stacksjs/the-settlers-iii-remake/commit/f4535e7)) _(by Chris)_

## ⚡ Performance Improvements

- **engine**: inline routing passability checks and remove siege facing object allocations ([dd49dcf](https://github.com/stacksjs/the-settlers-iii-remake/commit/dd49dcf)) _(by Chris)_
- **hud**: cache ferry capacity and cut troops and minimap per-snapshot allocations ([f701e76](https://github.com/stacksjs/the-settlers-iii-remake/commit/f701e76)) _(by Chris)_
- **engine**: specialize settler program/soldier checksum streaming and cache context rule maps ([aa74373](https://github.com/stacksjs/the-settlers-iii-remake/commit/aa74373)) _(by Chris)_
- **diplomacy**: cache player pair keys and short-circuit absent diplomacy lookups ([42c06eb](https://github.com/stacksjs/the-settlers-iii-remake/commit/42c06eb)) _(by Chris)_
- **engine**: skip unchanged fog-memory passes and cut mission, intervention, and religion allocations ([662555e](https://github.com/stacksjs/the-settlers-iii-remake/commit/662555e)) _(by Chris)_
- **renderer**: index atlas frames in O(1), cache font state, and avoid per-tile LRU and tuple churn ([ab43a5e](https://github.com/stacksjs/the-settlers-iii-remake/commit/ab43a5e)) _(by Chris)_
- **multiplayer**: reuse SeatReader settlerAt and ping-pong objSince buffers across turns ([5071dba](https://github.com/stacksjs/the-settlers-iii-remake/commit/5071dba)) _(by Chris)_
- **hud**: hoist workplace lookups and cache shipyard capacity across snapshot ticks ([fbaab39](https://github.com/stacksjs/the-settlers-iii-remake/commit/fbaab39)) _(by Chris)_
- **spectator**: reuse decoded terrain buffers and keep chunk revision stable across unchanged frames ([157571f](https://github.com/stacksjs/the-settlers-iii-remake/commit/157571f)) _(by Chris)_
- **engine**: eliminate settler op allocations and scan thieves against field soldiers in one pass ([8b8553d](https://github.com/stacksjs/the-settlers-iii-remake/commit/8b8553d)) _(by Chris)_
- **multiplayer**: avoid slice and empty effect allocations in server SeatView projection ([f9525e3](https://github.com/stacksjs/the-settlers-iii-remake/commit/f9525e3)) _(by Chris)_
- **multiplayer**: cache decoded SeatReader layers and keep terrain revision stable across unchanged turns ([5671bf8](https://github.com/stacksjs/the-settlers-iii-remake/commit/5671bf8)) _(by Chris)_
- **session**: count garrisons in single settler pass inside session.view ([b809399](https://github.com/stacksjs/the-settlers-iii-remake/commit/b809399)) _(by Chris)_
- **logistics**: cache transport priority ranks and hoist per-request offer sorting ([1bee2d0](https://github.com/stacksjs/the-settlers-iii-remake/commit/1bee2d0)) _(by Chris)_
- **terrain**: use cached 256-byte flat-light lookup tables in triangle rasterizer ([80371da](https://github.com/stacksjs/the-settlers-iii-remake/commit/80371da)) _(by Chris)_
- **scene**: index interpolated vehicle lookups, cache placement workflows, and remove createBuilding allocations ([3e32e33](https://github.com/stacksjs/the-settlers-iii-remake/commit/3e32e33)) _(by Chris)_
- **renderer**: eliminate per-frame footprint/cursor allocations and cache spell rule lookups ([942b0eb](https://github.com/stacksjs/the-settlers-iii-remake/commit/942b0eb)) _(by Chris)_
- **ai**: cache terrain/rule lookups and remove per-decision filter/reduce allocations ([e49953c](https://github.com/stacksjs/the-settlers-iii-remake/commit/e49953c)) _(by Chris)_
- **engine**: remove Set/array allocations from adjacent A* routing and snapshot decoding ([aa4def7](https://github.com/stacksjs/the-settlers-iii-remake/commit/aa4def7)) _(by Chris)_
- **engine**: bucket harvest scans in O(N), cache rule lookups, and remove per-tick allocations ([cb3dba1](https://github.com/stacksjs/the-settlers-iii-remake/commit/cb3dba1)) _(by Chris)_
- **hud**: eliminate pan-frame layout reflows, cache panel rules, and close lobby stream on entry ([9adda2e](https://github.com/stacksjs/the-settlers-iii-remake/commit/9adda2e)) _(by Chris)_
- **controller**: cut per-frame troop/set allocations, harden online selection, and optimize Room ticks ([e302038](https://github.com/stacksjs/the-settlers-iii-remake/commit/e302038)) _(by Chris)_
- **engine**: cache siege and intervention rules, index spell stacks, and fast-path tick scans ([66da395](https://github.com/stacksjs/the-settlers-iii-remake/commit/66da395)) _(by Chris)_
- **engine**: deduplicate visibility origins and compact fog memory in place ([9502787](https://github.com/stacksjs/the-settlers-iii-remake/commit/9502787)) _(by Chris)_
- **game**: bound editor undo history, bucket workplace offers, and cache procedural art icons ([95e70ae](https://github.com/stacksjs/the-settlers-iii-remake/commit/95e70ae)) _(by Chris)_
- **render**: eliminate per-entity view/screen allocations and cache player colors and atlas frames ([2eb6b49](https://github.com/stacksjs/the-settlers-iii-remake/commit/2eb6b49)) _(by Chris)_
- **engine**: cache AI rule lookups, inline BFS neighbors, and cut audio-scheduler allocations ([c34b95b](https://github.com/stacksjs/the-settlers-iii-remake/commit/c34b95b)) _(by Chris)_
- **minimap**: use packed Uint32 color LUTs and O(1) history entity lookup ([005b68d](https://github.com/stacksjs/the-settlers-iii-remake/commit/005b68d)) _(by Chris)_
- **multiplayer**: cache parsed seat layers, share read-only land/zero buffers, and streamline SeatView ([c273db0](https://github.com/stacksjs/the-settlers-iii-remake/commit/c273db0)) _(by Chris)_
- **saves**: use native Uint8Array.toBase64 fast path and LUT-accelerate original map decoding ([c260226](https://github.com/stacksjs/the-settlers-iii-remake/commit/c260226)) _(by Chris)_
- **engine**: optimize AI tile search, donkey step check, and single-pass cargo/thief/trade scans ([065fe9f](https://github.com/stacksjs/the-settlers-iii-remake/commit/065fe9f)) _(by Chris)_
- **engine**: add O(1) adjacent rest fast path, stamped freeTileNear, and AABB placement/single-pass view ([0f6c397](https://github.com/stacksjs/the-settlers-iii-remake/commit/0f6c397)) _(by Chris)_
- **logistics**: reuse buildingStacks index, stamp dropToGround BFS, and inline distance checks ([3d8d46e](https://github.com/stacksjs/the-settlers-iii-remake/commit/3d8d46e)) _(by Chris)_
- **render**: specialize terrain-materials scanline loops, cache material lookup, and speed up save decompression ([19cabe2](https://github.com/stacksjs/the-settlers-iii-remake/commit/19cabe2)) _(by Chris)_
- **logistics**: index stacks per building for O(1) slot and materials lookup ([1195ed1](https://github.com/stacksjs/the-settlers-iii-remake/commit/1195ed1)) _(by Chris)_
- **engine**: remove per-tick allocations in production, workforce, and workplace ([b177514](https://github.com/stacksjs/the-settlers-iii-remake/commit/b177514)) _(by Chris)_
- **military**: eliminate per-tick allocations in treat, enlist, walls, vehicles, and garrisonCount ([e98bfe8](https://github.com/stacksjs/the-settlers-iii-remake/commit/e98bfe8)) _(by Chris)_
- **engine**: optimize map generation, tile picking, start search, and world audit ([434f580](https://github.com/stacksjs/the-settlers-iii-remake/commit/434f580)) _(by Chris)_
- **multiplayer**: cache unchanged decoded seat layers and hoist fog lookups in SeatView/Watch ([620ba9b](https://github.com/stacksjs/the-settlers-iii-remake/commit/620ba9b)) _(by Chris)_
- **render**: cache terrain transitions, precompute chunk vertices, and hoist fog lookups ([81da454](https://github.com/stacksjs/the-settlers-iii-remake/commit/81da454)) _(by Chris)_
- **ui**: avoid snapshot panel allocations, cache audio breeze buffer, and batch demo updates ([d5c43a7](https://github.com/stacksjs/the-settlers-iii-remake/commit/d5c43a7)) _(by Chris)_
- **editor**: skip deep-cloning on validate and cache preview terrain layer ([2d2f514](https://github.com/stacksjs/the-settlers-iii-remake/commit/2d2f514)) _(by Chris)_
- **saves**: stream entity checksums directly and skip cloning replay start ([55e1ef2](https://github.com/stacksjs/the-settlers-iii-remake/commit/55e1ef2)) _(by Chris)_
- **engine**: inline territory/placement scans and skip unchanged fog memory sweeps ([19c4c44](https://github.com/stacksjs/the-settlers-iii-remake/commit/19c4c44)) _(by Chris)_
- **ui**: avoid spread allocations in snapshot helpers, clinic, and statistics ([d8b85c2](https://github.com/stacksjs/the-settlers-iii-remake/commit/d8b85c2)) _(by Chris)_
- **ui**: batch snapshot signals, gate closed-dialog deriveds, and cache drag rect ([d691711](https://github.com/stacksjs/the-settlers-iii-remake/commit/d691711)) _(by Chris)_
- **render**: batch outline and ring paths, skip default alpha and unused screen transforms ([8f39564](https://github.com/stacksjs/the-settlers-iii-remake/commit/8f39564)) _(by Chris)_
- **siege**: use flat typed-array A* and inline siegePassable neighbor checks ([ebf750e](https://github.com/stacksjs/the-settlers-iii-remake/commit/ebf750e)) _(by Chris)_
- **settlers**: inline tile stepping, arrival check, and BFS neighbors ([c3da4f7](https://github.com/stacksjs/the-settlers-iii-remake/commit/c3da4f7)) _(by Chris)_
- **engine**: skip per-tick full-world sorts in thieves, religion, trade, siege, and missions ([6a878dc](https://github.com/stacksjs/the-settlers-iii-remake/commit/6a878dc)) _(by Chris)_

## 📝 Documentation

- **receipts**: record Craft 0.0.605, Bun 1.4.4, and browser shared engine parity receipt ([292b702](https://github.com/stacksjs/the-settlers-iii-remake/commit/292b702)) _(by Chris)_
- **roadmap**: record the verified Stacks 0.75.852 adoption ([cd4687a](https://github.com/stacksjs/the-settlers-iii-remake/commit/cd4687a)) _(by Chris)_
- **roadmap**: record the verified adoption of stacks 0.75.850 ([c10bf23](https://github.com/stacksjs/the-settlers-iii-remake/commit/c10bf23)) _(by Chris)_ ([#25](https://github.com/stacksjs/the-settlers-iii-remake/issues/25))
- **roadmap**: retain the verified Stacks 0.75.840 adoption receipt ([b3ab241](https://github.com/stacksjs/the-settlers-iii-remake/commit/b3ab241)) _(by Chris)_ ([#25](https://github.com/stacksjs/the-settlers-iii-remake/issues/25))
- **content**: align publication summary with recorded channels ([3072edc](https://github.com/stacksjs/the-settlers-iii-remake/commit/3072edc)) _(by Chris)_
- retain Craft 0.0.490 hosted acceptance ([976c1b4](https://github.com/stacksjs/the-settlers-iii-remake/commit/976c1b4)) _(by Chris)_
- require current Craft through Pantry ([09a13ad](https://github.com/stacksjs/the-settlers-iii-remake/commit/09a13ad)) _(by Chris)_
- retain incremental replay checks and native load failure ([257abe5](https://github.com/stacksjs/the-settlers-iii-remake/commit/257abe5)) _(by Chris)_
- **blog**: the Amazons are playable, and what that took ([0dcabfb](https://github.com/stacksjs/the-settlers-iii-remake/commit/0dcabfb)) _(by Chris)_
- retain native replay budget failure evidence ([5f9b612](https://github.com/stacksjs/the-settlers-iii-remake/commit/5f9b612)) _(by Chris)_ ([#26](https://github.com/stacksjs/the-settlers-iii-remake/issues/26), [#94](https://github.com/stacksjs/the-settlers-iii-remake/issues/94))

## 💄 Styles

- **native**: sort ts-css utility classes in native Game screen ([8959394](https://github.com/stacksjs/the-settlers-iii-remake/commit/8959394)) _(by Chris)_

## ✅ Tests

- **engine**: align ground-pile and full-island setup with current rules ([1ad168d](https://github.com/stacksjs/the-settlers-iii-remake/commit/1ad168d)) _(by Chris)_
- **browser**: cross the water by ferry with the mouse ([a2183c2](https://github.com/stacksjs/the-settlers-iii-remake/commit/a2183c2)) _(by Chris)_
- **browser**: click the shipyard, catapult hall and marketplace orders ([b7732ca](https://github.com/stacksjs/the-settlers-iii-remake/commit/b7732ca)) _(by Chris)_
- **browser**: click a landing dock's buttons and the far shore ([8b6423a](https://github.com/stacksjs/the-settlers-iii-remake/commit/8b6423a)) _(by Chris)_
- **browser**: check the guide's close button, not its first button ([e224536](https://github.com/stacksjs/the-settlers-iii-remake/commit/e224536)) _(by Chris)_
- **engine**: give the staffing replay test room on slow runners ([6ce1fc2](https://github.com/stacksjs/the-settlers-iii-remake/commit/6ce1fc2)) _(by Chris)_
- **economy**: prove sustainable Roman food-to-metal economy and shortage recovery ([79acb4d](https://github.com/stacksjs/the-settlers-iii-remake/commit/79acb4d)) _(by Chris)_
- **maps**: pin what the demo maps say about tower garrisons ([5baff90](https://github.com/stacksjs/the-settlers-iii-remake/commit/5baff90)) _(by Chris)_ ([#190](https://github.com/stacksjs/the-settlers-iii-remake/issues/190))
- **engine**: cover rival pioneers and towers contesting neutral land ([315cefa](https://github.com/stacksjs/the-settlers-iii-remake/commit/315cefa)) _(by Chris)_ ([#40](https://github.com/stacksjs/the-settlers-iii-remake/issues/40))
- **browser**: keep the acceptance signup open as long as a person would ([a554e09](https://github.com/stacksjs/the-settlers-iii-remake/commit/a554e09)) _(by Chris)_
- **browser**: count visitor fields beside the register spam trap ([0559fd4](https://github.com/stacksjs/the-settlers-iii-remake/commit/0559fd4)) _(by Chris)_
- retain authoritative multiplayer failure evidence ([584f159](https://github.com/stacksjs/the-settlers-iii-remake/commit/584f159)) _(by Chris)_ ([#246](https://github.com/stacksjs/the-settlers-iii-remake/issues/246))
- model homepage touch pans without an unintended fling ([380fcd2](https://github.com/stacksjs/the-settlers-iii-remake/commit/380fcd2)) _(by Chris)_
- trace the homepage drag-to-tap input transition ([90eb7fc](https://github.com/stacksjs/the-settlers-iii-remake/commit/90eb7fc)) _(by Chris)_
- settle rendered touch targets and record capture transitions ([b4cac83](https://github.com/stacksjs/the-settlers-iii-remake/commit/b4cac83)) _(by Chris)_
- use verified direct touch input for the homepage journey ([265dc11](https://github.com/stacksjs/the-settlers-iii-remake/commit/265dc11)) _(by Chris)_
- isolate native touch protocol comparisons in fresh browsers ([effd97c](https://github.com/stacksjs/the-settlers-iii-remake/commit/effd97c)) _(by Chris)_
- preserve hosted touch cancellation and focus evidence ([eebed35](https://github.com/stacksjs/the-settlers-iii-remake/commit/eebed35)) _(by Chris)_
- complete touch gestures before asserting homepage controls ([855eba7](https://github.com/stacksjs/the-settlers-iii-remake/commit/855eba7)) _(by Chris)_
- **browser**: await committed campaign checkpoints ([fb77ab1](https://github.com/stacksjs/the-settlers-iii-remake/commit/fb77ab1)) _(by Chris)_ ([#233](https://github.com/stacksjs/the-settlers-iii-remake/issues/233))
- have the restart dialog check wait for the save acknowledgement before it reloads ([4a89e44](https://github.com/stacksjs/the-settlers-iii-remake/commit/4a89e44)) _(by Chris)_

## 💚 Continuous Integration

- **release**: adopt Pantry action for macOS, iOS TestFlight, and GH releases ([5124f32](https://github.com/stacksjs/the-settlers-iii-remake/commit/5124f32)) _(by Chris)_
- **deploy**: deploy each push to main once CI passes ([5709e23](https://github.com/stacksjs/the-settlers-iii-remake/commit/5709e23)) _(by Chris Breuer)_

## 🔧 Chores

- **deps**: adopt stacks 0.76.11, craft-native 0.0.610, and align lint rules ([e77f641](https://github.com/stacksjs/the-settlers-iii-remake/commit/e77f641)) _(by Chris)_
- **deps**: adopt @stacksjs/stx 0.2.1088 and @stacksjs/ts-css 0.3.35 ([73068e4](https://github.com/stacksjs/the-settlers-iii-remake/commit/73068e4)) _(by Chris)_
- **deps**: upgrade stx to 0.2.1087 ([29cad56](https://github.com/stacksjs/the-settlers-iii-remake/commit/29cad56)) _(by Chris)_
- wip ([1fd5097](https://github.com/stacksjs/the-settlers-iii-remake/commit/1fd5097)) _(by Chris)_
- **deps**: adopt verified @stacksjs/stx 0.2.1039 ([d5bef95](https://github.com/stacksjs/the-settlers-iii-remake/commit/d5bef95)) _(by Chris)_
- **deps**: stacks 0.75.852 ([51a8c64](https://github.com/stacksjs/the-settlers-iii-remake/commit/51a8c64)) _(by Chris)_
- **deps**: stacks 0.75.850 ([f46778a](https://github.com/stacksjs/the-settlers-iii-remake/commit/f46778a)) _(by Chris)_ ([stacksjs/stacks#3691](https://github.com/stacksjs/stacks/issues/3691))
- **deps**: stx 0.2.1038 ([9d78e51](https://github.com/stacksjs/the-settlers-iii-remake/commit/9d78e51)) _(by Chris)_
- **deps**: stacks 0.75.840 ([34f9cf6](https://github.com/stacksjs/the-settlers-iii-remake/commit/34f9cf6)) _(by Chris)_
- **deps**: stacks 0.75.628 ([4dca11d](https://github.com/stacksjs/the-settlers-iii-remake/commit/4dca11d)) _(by Chris Breuer)_
- upgrade framework to verified 0.75.558 ([cd0644f](https://github.com/stacksjs/the-settlers-iii-remake/commit/cd0644f)) _(by Chris)_
- **deps**: adopt verified Stacks 0.75.555 and Pantry 0.11.198 ([cf209cc](https://github.com/stacksjs/the-settlers-iii-remake/commit/cf209cc)) _(by Chris)_
- **deps**: adopt verified Stacks 0.75.552 packages ([4fa2faa](https://github.com/stacksjs/the-settlers-iii-remake/commit/4fa2faa)) _(by Chris)_
- **deps**: adopt Craft 0.0.490 through Pantry ([fccaf8e](https://github.com/stacksjs/the-settlers-iii-remake/commit/fccaf8e)) _(by Chris)_
- **ci**: run every workflow on the same Pantry action pin ([13ccba9](https://github.com/stacksjs/the-settlers-iii-remake/commit/13ccba9)) _(by Chris)_
- **deps**: update github actions ([ca3116f](https://github.com/stacksjs/the-settlers-iii-remake/commit/ca3116f)) _(by [github-actions[bot]](https://github.com/github-actions[bot]))_
- **deps**: adopt stacks 0.75.445 and stx 0.2.789, start the home demo from onMount ([91a1be7](https://github.com/stacksjs/the-settlers-iii-remake/commit/91a1be7)) _(by Chris)_
- **deps**: adopt stx 0.2.774 ([71de9ab](https://github.com/stacksjs/the-settlers-iii-remake/commit/71de9ab)) _(by Chris)_
- **deps**: adopt stacks 0.75.390 and stx 0.2.762 ([ae6917e](https://github.com/stacksjs/the-settlers-iii-remake/commit/ae6917e)) _(by Chris)_

## Contributors

- _Chris_
- _Chris Breuer_

[Compare changes](https://github.com/stacksjs/the-settlers-iii-remake/compare/v0.0.1...v0.0.2)

## ✨ Features

- leave a lobby, end an online match in victory or defeat, and say clearly when the game rules differ ([a7dbef5](https://github.com/stacksjs/the-settlers-iii-remake/commit/a7dbef5)) _(by Chris <chris@stacksjs.com>)_
- stop inviting a signed-in player to sign in again ([5e70110](https://github.com/stacksjs/the-settlers-iii-remake/commit/5e70110)) _(by Chris <chris@stacksjs.com>)_
- online duels over Stacks realtime, a branded sign-in, the live demo as the home hero and icons for every good ([78f1762](https://github.com/stacksjs/the-settlers-iii-remake/commit/78f1762)) _(by Chris <chris@stacksjs.com>)_

## 🐛 Bug Fixes

- close the match badge so the single-player clock is not nested inside it ([169fb6a](https://github.com/stacksjs/the-settlers-iii-remake/commit/169fb6a)) _(by Chris <chris@stacksjs.com>)_
- lay the online match badge out cleanly and name the player's seat ([6418bc5](https://github.com/stacksjs/the-settlers-iii-remake/commit/6418bc5)) _(by Chris <chris@stacksjs.com>)_

## ✅ Tests

- type the owner-decision channels so the tools typecheck passes ([099341f](https://github.com/stacksjs/the-settlers-iii-remake/commit/099341f)) _(by Chris <chris@stacksjs.com>)_

## 🔧 Chores

- register the multiplayer actions in the auto-import manifest ([52ef85d](https://github.com/stacksjs/the-settlers-iii-remake/commit/52ef85d)) _(by Chris <chris@stacksjs.com>)_

## Contributors

- _Chris <chris@stacksjs.com>_

## v0.0.1

## ✨ Features

- record the owner decision to include credited demo media in GitHub releases ([0dab9b9](https://github.com/stacksjs/the-settlers-iii-remake/commit/0dab9b9)) _(by Chris <chris@stacksjs.com>)_
- a guest-playable demo settlement on the home page, tested through sign-up and the game gate ([25d0c1b](https://github.com/stacksjs/the-settlers-iii-remake/commit/25d0c1b)) _(by Chris <chris@stacksjs.com>)_
- a credited marketing site with Stacks sign-in and the game behind login ([f128056](https://github.com/stacksjs/the-settlers-iii-remake/commit/f128056)) _(by Chris <chris@stacksjs.com>)_ ([#229](https://github.com/stacksjs/the-settlers-iii-remake/issues/229))
- record the owner decision to publish credited demo media on the web channel ([74e831a](https://github.com/stacksjs/the-settlers-iii-remake/commit/74e831a)) _(by Chris <chris@stacksjs.com>)_ ([#229](https://github.com/stacksjs/the-settlers-iii-remake/issues/229))
- prove a web deployment ships only project-authored sources ([3fff371](https://github.com/stacksjs/the-settlers-iii-remake/commit/3fff371)) _(by Chris <chris@stacksjs.com>)_ ([#229](https://github.com/stacksjs/the-settlers-iii-remake/issues/229))
- render the marketing page with stx and ts-css ([3735702](https://github.com/stacksjs/the-settlers-iii-remake/commit/3735702)) _(by Chris <chris@stacksjs.com>)_ ([#229](https://github.com/stacksjs/the-settlers-iii-remake/issues/229))
- add a static marketing site and keep server attachment out of Git ([6218193](https://github.com/stacksjs/the-settlers-iii-remake/commit/6218193)) _(by Chris <chris@stacksjs.com>)_ ([#229](https://github.com/stacksjs/the-settlers-iii-remake/issues/229))
- confirm demolition and reveal the selected building heading ([0c2f535](https://github.com/stacksjs/the-settlers-iii-remake/commit/0c2f535)) _(by Chris <chris@stacksjs.com>)_ ([#226](https://github.com/stacksjs/the-settlers-iii-remake/issues/226), [#228](https://github.com/stacksjs/the-settlers-iii-remake/issues/228))
- render original arrow flight sprites and anchored launch height ([2fcff1a](https://github.com/stacksjs/the-settlers-iii-remake/commit/2fcff1a)) _(by Chris <chris@stacksjs.com>)_ ([#227](https://github.com/stacksjs/the-settlers-iii-remake/issues/227))
- render original territory border posts ([9d2c6f5](https://github.com/stacksjs/the-settlers-iii-remake/commit/9d2c6f5)) _(by Chris <chris@stacksjs.com>)_
- retain last-seen world under fog ([07ea4d1](https://github.com/stacksjs/the-settlers-iii-remake/commit/07ea4d1)) _(by Chris <chris@stacksjs.com>)_ ([#222](https://github.com/stacksjs/the-settlers-iii-remake/issues/222))
- expand rival mineral economy through ordinary pioneers ([bfa7cb4](https://github.com/stacksjs/the-settlers-iii-remake/commit/bfa7cb4)) _(by Chris Breuer <chris@stacksjs.com>)_ ([#74](https://github.com/stacksjs/the-settlers-iii-remake/issues/74), [#76](https://github.com/stacksjs/the-settlers-iii-remake/issues/76), [#191](https://github.com/stacksjs/the-settlers-iii-remake/issues/191), [stacksjs/stacks#2992](https://github.com/stacksjs/stacks/issues/2992))
- finish rival matches through military elimination ([0c8b8d3](https://github.com/stacksjs/the-settlers-iii-remake/commit/0c8b8d3)) _(by Chris <chris@stacksjs.com>)_
- show physical barracks weapon stocks for recruitment ([54e2642](https://github.com/stacksjs/the-settlers-iii-remake/commit/54e2642)) _(by Chris <chris@stacksjs.com>)_
- let players reduce waiting recruitment orders ([2313aef](https://github.com/stacksjs/the-settlers-iii-remake/commit/2313aef)) _(by Chris <chris@stacksjs.com>)_
- expose working areas in the browser building controls ([bc94c55](https://github.com/stacksjs/the-settlers-iii-remake/commit/bc94c55)) _(by Chris <chris@stacksjs.com>)_
- show production figures with verified framework adoption ([c657e9f](https://github.com/stacksjs/the-settlers-iii-remake/commit/c657e9f)) _(by Chris <chris@stacksjs.com>)_
- render original control-panel frames and geometry ([8cb2352](https://github.com/stacksjs/the-settlers-iii-remake/commit/8cb2352)) _(by Chris <chris@stacksjs.com>)_
- use original control-center menu artwork ([e873fac](https://github.com/stacksjs/the-settlers-iii-remake/commit/e873fac)) _(by Chris <chris@stacksjs.com>)_
- import original interface panels and controls ([ccc17ac](https://github.com/stacksjs/the-settlers-iii-remake/commit/ccc17ac)) _(by Chris <chris@stacksjs.com>)_
- decode original DAT interface images with complete headers ([289ef98](https://github.com/stacksjs/the-settlers-iii-remake/commit/289ef98)) _(by Chris <chris@stacksjs.com>)_
- **workforce**: turn idle specialists back into carriers ([07b7746](https://github.com/stacksjs/the-settlers-iii-remake/commit/07b7746)) _(by Chris <chris@stacksjs.com>)_
- **logistics**: distribute goods between the buildings that use them ([d4317a8](https://github.com/stacksjs/the-settlers-iii-remake/commit/d4317a8)) _(by Chris <chris@stacksjs.com>)_
- **ui**: organise the sidebar as the original control center ([91d0a7b](https://github.com/stacksjs/the-settlers-iii-remake/commit/91d0a7b)) _(by Chris <chris@stacksjs.com>)_
- **ui**: give marked soldiers and thieves orders from the overview map ([1cadd3f](https://github.com/stacksjs/the-settlers-iii-remake/commit/1cadd3f)) _(by Chris <chris@stacksjs.com>)_
- **ui**: add the overview map and alerts that lead to their place ([7de3cb9](https://github.com/stacksjs/the-settlers-iii-remake/commit/7de3cb9)) _(by Chris <chris@stacksjs.com>)_
- **buildings**: add the large tower, lookout tower and large residence ([6dfe659](https://github.com/stacksjs/the-settlers-iii-remake/commit/6dfe659)) _(by Chris <chris@stacksjs.com>)_
- **military**: add thieves and the healer's hut ([22d6ee1](https://github.com/stacksjs/the-settlers-iii-remake/commit/22d6ee1)) _(by Chris <chris@stacksjs.com>)_
- **religion**: let priests cast Jupiter's eight interventions ([601e4d7](https://github.com/stacksjs/the-settlers-iii-remake/commit/601e4d7)) _(by Chris <chris@stacksjs.com>)_
- **religion**: grow wine, burn charcoal, offer at temples and promote with manna ([d9a6bb0](https://github.com/stacksjs/the-settlers-iii-remake/commit/d9a6bb0)) _(by Chris <chris@stacksjs.com>)_
- **ai**: let the computer player scout, defend, recruit and capture ([7e0c690](https://github.com/stacksjs/the-settlers-iii-remake/commit/7e0c690)) _(by Chris <chris@stacksjs.com>)_
- **military**: face the enemy and play original strike and shot sequences ([73e7abe](https://github.com/stacksjs/the-settlers-iii-remake/commit/73e7abe)) _(by Chris <chris@stacksjs.com>)_
- **military**: scale soldier strength with available gold ([3f07ce0](https://github.com/stacksjs/the-settlers-iii-remake/commit/3f07ce0)) _(by Chris <chris@stacksjs.com>)_
- **military**: mark and command troops with the original controls ([29c432f](https://github.com/stacksjs/the-settlers-iii-remake/commit/29c432f)) _(by Chris <chris@stacksjs.com>)_
- **military**: recruit, garrison, fight and capture with real soldiers ([36af2f0](https://github.com/stacksjs/the-settlers-iii-remake/commit/36af2f0)) _(by Chris <chris@stacksjs.com>)_
- **saves**: restore games with the rules version they were made with ([24fa6b5](https://github.com/stacksjs/the-settlers-iii-remake/commit/24fa6b5)) _(by Chris <chris@stacksjs.com>)_
- **engine**: add an economic computer player that uses player commands ([c34b7a6](https://github.com/stacksjs/the-settlers-iii-remake/commit/c34b7a6)) _(by Chris <chris@stacksjs.com>)_
- **engine**: audit world accounting and derive economy statistics ([ed1dc8f](https://github.com/stacksjs/the-settlers-iii-remake/commit/ed1dc8f)) _(by Chris <chris@stacksjs.com>)_
- **game**: write checkpoints that survive failed and interrupted saves ([f3b71ce](https://github.com/stacksjs/the-settlers-iii-remake/commit/f3b71ce)) _(by Chris <chris@stacksjs.com>)_
- **engine**: run declarative missions saved with the world ([0a3ff46](https://github.com/stacksjs/the-settlers-iii-remake/commit/0a3ff46)) _(by Chris <chris@stacksjs.com>)_
- **maps**: build playable worlds from original maps ([7b1cc36](https://github.com/stacksjs/the-settlers-iii-remake/commit/7b1cc36)) _(by Chris <chris@stacksjs.com>)_
- **game**: play the physical Roman economy in the browser ([b2efc1f](https://github.com/stacksjs/the-settlers-iii-remake/commit/b2efc1f)) _(by Chris <chris@stacksjs.com>)_
- **engine**: adopt reference building geometry and stop delivery livelocks ([da2a104](https://github.com/stacksjs/the-settlers-iii-remake/commit/da2a104)) _(by Chris <chris@stacksjs.com>)_
- **engine**: add the deterministic session with physical Roman logistics ([3ca4847](https://github.com/stacksjs/the-settlers-iii-remake/commit/3ca4847)) _(by Chris <chris@stacksjs.com>)_
- **maps**: decode original map geometry, entities and mission records ([beac0d3](https://github.com/stacksjs/the-settlers-iii-remake/commit/beac0d3)) _(by Chris <chris@stacksjs.com>)_
- **fidelity**: verify candidate original observation evidence ([0c72622](https://github.com/stacksjs/the-settlers-iii-remake/commit/0c72622)) _(by Chris <chris@stacksjs.com>)_
- **content**: require reviewed original-media provenance for publication ([06c1492](https://github.com/stacksjs/the-settlers-iii-remake/commit/06c1492)) _(by Chris <chris@stacksjs.com>)_
- **fidelity**: define validated Gold Edition evidence profiles ([55cea53](https://github.com/stacksjs/the-settlers-iii-remake/commit/55cea53)) _(by Chris <chris@stacksjs.com>)_
- build the Settlers III browser campaign ([301aff5](https://github.com/stacksjs/the-settlers-iii-remake/commit/301aff5)) _(by Chris <chris@stacksjs.com>)_

## 🐛 Bug Fixes

- pass the hero priority flag as a boolean binding so the view typecheck passes ([4c72d33](https://github.com/stacksjs/the-settlers-iii-remake/commit/4c72d33)) _(by Chris <chris@stacksjs.com>)_
- contain settlement confirmation focus and pointer input ([b8a5d18](https://github.com/stacksjs/the-settlers-iii-remake/commit/b8a5d18)) _(by Chris <chris@stacksjs.com>)_
- render original landscape transitions ([3cbc7d7](https://github.com/stacksjs/the-settlers-iii-remake/commit/3cbc7d7)) _(by Chris <chris@stacksjs.com>)_ ([#220](https://github.com/stacksjs/the-settlers-iii-remake/issues/220))
- recover stalled original asset downloads ([c3f75dc](https://github.com/stacksjs/the-settlers-iii-remake/commit/c3f75dc)) _(by Chris <chris@stacksjs.com>)_ ([#221](https://github.com/stacksjs/the-settlers-iii-remake/issues/221))
- fit browser game to short viewports ([bba15d2](https://github.com/stacksjs/the-settlers-iii-remake/commit/bba15d2)) _(by Chris <chris@stacksjs.com>)_ ([#90](https://github.com/stacksjs/the-settlers-iii-remake/issues/90))
- preserve original landscape identities ([0b389bd](https://github.com/stacksjs/the-settlers-iii-remake/commit/0b389bd)) _(by Chris <chris@stacksjs.com>)_ ([#219](https://github.com/stacksjs/the-settlers-iii-remake/issues/219))
- render reference terrain vertex lighting ([7063ab6](https://github.com/stacksjs/the-settlers-iii-remake/commit/7063ab6)) _(by Chris Breuer <chris@stacksjs.com>)_ ([#218](https://github.com/stacksjs/the-settlers-iii-remake/issues/218))
- anchor terrain textures to the reference land grid ([ed71952](https://github.com/stacksjs/the-settlers-iii-remake/commit/ed71952)) _(by Chris Breuer <chris@stacksjs.com>)_ ([#217](https://github.com/stacksjs/the-settlers-iii-remake/issues/217))
- eliminate shared-edge terrain seams in the browser ([945a0b5](https://github.com/stacksjs/the-settlers-iii-remake/commit/945a0b5)) _(by Chris Breuer <chris@stacksjs.com>)_
- bound terrain raster retention and release retired canvases ([6d1bff2](https://github.com/stacksjs/the-settlers-iii-remake/commit/6d1bff2)) _(by Chris Breuer <chris@stacksjs.com>)_
- render original movable shadows with source depth ordering ([3e7c1f4](https://github.com/stacksjs/the-settlers-iii-remake/commit/3e7c1f4)) _(by Chris Breuer <chris@stacksjs.com>)_
- render original player colors from separate torso masks ([6f42192](https://github.com/stacksjs/the-settlers-iii-remake/commit/6f42192)) _(by Chris Breuer <chris@stacksjs.com>)_
- retry transient original asset host failures ([ac2923d](https://github.com/stacksjs/the-settlers-iii-remake/commit/ac2923d)) _(by Chris Breuer <chris@stacksjs.com>)_
- match reference DAT RGB channel expansion ([ddbc2de](https://github.com/stacksjs/the-settlers-iii-remake/commit/ddbc2de)) _(by Chris Breuer <chris@stacksjs.com>)_
- prefer surveyed deposits when suggesting mine sites ([b4901de](https://github.com/stacksjs/the-settlers-iii-remake/commit/b4901de)) _(by Chris Breuer <chris@stacksjs.com>)_
- preserve original DAT fixture filename casing ([9f07c02](https://github.com/stacksjs/the-settlers-iii-remake/commit/9f07c02)) _(by Chris Breuer <chris@stacksjs.com>)_
- restore original geologist movement and survey images ([42485e5](https://github.com/stacksjs/the-settlers-iii-remake/commit/42485e5)) _(by Chris Breuer <chris@stacksjs.com>)_
- align original DAT torso tables with body sequences ([c62189b](https://github.com/stacksjs/the-settlers-iii-remake/commit/c62189b)) _(by Chris Breuer <chris@stacksjs.com>)_
- select passable storage ground independently of movement ([fc70d01](https://github.com/stacksjs/the-settlers-iii-remake/commit/fc70d01)) _(by Chris Breuer <chris@stacksjs.com>)_
- render original survey signs with coherent atlas updates ([a61986b](https://github.com/stacksjs/the-settlers-iii-remake/commit/a61986b)) _(by Chris Breuer <chris@stacksjs.com>)_
- select reachable workers and physical tool supplies ([d5b3c26](https://github.com/stacksjs/the-settlers-iii-remake/commit/d5b3c26)) _(by Chris Breuer <chris@stacksjs.com>)_ ([#206](https://github.com/stacksjs/the-settlers-iii-remake/issues/206))
- recover idle construction crew and retain tool ownership ([cff0f52](https://github.com/stacksjs/the-settlers-iii-remake/commit/cff0f52)) _(by Chris Breuer <chris@stacksjs.com>)_ ([#204](https://github.com/stacksjs/the-settlers-iii-remake/issues/204), [#205](https://github.com/stacksjs/the-settlers-iii-remake/issues/205))
- suggest productive keyboard harvest sites ([cc702ac](https://github.com/stacksjs/the-settlers-iii-remake/commit/cc702ac)) _(by Chris Breuer <chris@stacksjs.com>)_ ([#203](https://github.com/stacksjs/the-settlers-iii-remake/issues/203), [#202](https://github.com/stacksjs/the-settlers-iii-remake/issues/202))
- plan Roman charcoal when coal production is needed ([b0d1df3](https://github.com/stacksjs/the-settlers-iii-remake/commit/b0d1df3)) _(by Chris Breuer <chris@stacksjs.com>)_ ([#202](https://github.com/stacksjs/the-settlers-iii-remake/issues/202))
- finish frontier scouting and legal resting movement ([8d8a2b7](https://github.com/stacksjs/the-settlers-iii-remake/commit/8d8a2b7)) _(by Chris Breuer <chris@stacksjs.com>)_ ([#200](https://github.com/stacksjs/the-settlers-iii-remake/issues/200), [#201](https://github.com/stacksjs/the-settlers-iii-remake/issues/201))
- reserve stone before optional AI construction ([340ddc2](https://github.com/stacksjs/the-settlers-iii-remake/commit/340ddc2)) _(by Chris Breuer <chris@stacksjs.com>)_ ([#198](https://github.com/stacksjs/the-settlers-iii-remake/issues/198))
- search owned land beyond crowded city sites ([ccaf431](https://github.com/stacksjs/the-settlers-iii-remake/commit/ccaf431)) _(by Chris Breuer <chris@stacksjs.com>)_ ([#197](https://github.com/stacksjs/the-settlers-iii-remake/issues/197))
- coalesce shared demolition recovery actions ([d834053](https://github.com/stacksjs/the-settlers-iii-remake/commit/d834053)) _(by Chris Breuer <chris@stacksjs.com>)_ ([#196](https://github.com/stacksjs/the-settlers-iii-remake/issues/196))
- choose movable troops for military AI orders ([f4624f2](https://github.com/stacksjs/the-settlers-iii-remake/commit/f4624f2)) _(by Chris Breuer <chris@stacksjs.com>)_ ([#195](https://github.com/stacksjs/the-settlers-iii-remake/issues/195), [#196](https://github.com/stacksjs/the-settlers-iii-remake/issues/196))
- prevent construction traps and neutral resource stalls ([08d4eff](https://github.com/stacksjs/the-settlers-iii-remake/commit/08d4eff)) _(by Chris Breuer <chris@stacksjs.com>)_ ([#193](https://github.com/stacksjs/the-settlers-iii-remake/issues/193), [#194](https://github.com/stacksjs/the-settlers-iii-remake/issues/194))
- preserve authored progress when rendering roadmap drafts ([808e064](https://github.com/stacksjs/the-settlers-iii-remake/commit/808e064)) _(by Chris Breuer <chris@stacksjs.com>)_ ([#4](https://github.com/stacksjs/the-settlers-iii-remake/issues/4))
- restore stone production before adding more AI sites ([c5b0f55](https://github.com/stacksjs/the-settlers-iii-remake/commit/c5b0f55)) _(by Chris Breuer <chris@stacksjs.com>)_ ([#191](https://github.com/stacksjs/the-settlers-iii-remake/issues/191))
- route specialist duties around blocked targets ([6583568](https://github.com/stacksjs/the-settlers-iii-remake/commit/6583568)) _(by Chris <chris@stacksjs.com>)_
- preserve timber recovery while foresters finish ([e33c9bf](https://github.com/stacksjs/the-settlers-iii-remake/commit/e33c9bf)) _(by Chris <chris@stacksjs.com>)_
- keep map commands and keyboard placement accurate ([ed19489](https://github.com/stacksjs/the-settlers-iii-remake/commit/ed19489)) _(by Chris <chris@stacksjs.com>)_
- inspect buildings using their saved rules profile ([64dd8b0](https://github.com/stacksjs/the-settlers-iii-remake/commit/64dd8b0)) _(by Chris <chris@stacksjs.com>)_
- keep gameplay guide controls visible and keyboard accessible ([4a625e2](https://github.com/stacksjs/the-settlers-iii-remake/commit/4a625e2)) _(by Chris Breuer <chris@stacksjs.com>)_
- record actual JPEG dimensions in browser army receipt ([e73277f](https://github.com/stacksjs/the-settlers-iii-remake/commit/e73277f)) _(by Chris Breuer <chris@stacksjs.com>)_
- clear stale thief selections when controls replace them ([ac7b8b9](https://github.com/stacksjs/the-settlers-iii-remake/commit/ac7b8b9)) _(by Chris <chris@stacksjs.com>)_
- resolve stx to the installed compiler ([18aa81f](https://github.com/stacksjs/the-settlers-iii-remake/commit/18aa81f)) _(by Chris <chris@stacksjs.com>)_
- preserve the browser view through layout changes ([1033cfa](https://github.com/stacksjs/the-settlers-iii-remake/commit/1033cfa)) _(by Chris <chris@stacksjs.com>)_
- serialize checkpoint loads with saves ([1c87871](https://github.com/stacksjs/the-settlers-iii-remake/commit/1c87871)) _(by Chris <chris@stacksjs.com>)_
- stop checkpoint migration reads when the session closes ([10c5681](https://github.com/stacksjs/the-settlers-iii-remake/commit/10c5681)) _(by Chris <chris@stacksjs.com>)_
- batch roadmap readback and retain an isolated API fixture ([d7c3c09](https://github.com/stacksjs/the-settlers-iii-remake/commit/d7c3c09)) _(by Chris <chris@stacksjs.com>)_
- commit checkpoints atomically against loaded session state ([d27e53f](https://github.com/stacksjs/the-settlers-iii-remake/commit/d27e53f)) _(by Chris <chris@stacksjs.com>)_
- preserve original browser sprite scale ([a12c0f8](https://github.com/stacksjs/the-settlers-iii-remake/commit/a12c0f8)) _(by Chris <chris@stacksjs.com>)_
- preserve full original clothing layer bounds in the atlas ([db60271](https://github.com/stacksjs/the-settlers-iii-remake/commit/db60271)) _(by Chris <chris@stacksjs.com>)_
- preserve original grayscale torso shades before tinting ([7ce25b5](https://github.com/stacksjs/the-settlers-iii-remake/commit/7ce25b5)) _(by Chris <chris@stacksjs.com>)_
- stop checkpoint operations after game disposal ([e882ae3](https://github.com/stacksjs/the-settlers-iii-remake/commit/e882ae3)) _(by Chris <chris@stacksjs.com>)_
- **replay**: retain command arrival times and final snapshots ([e2ca96e](https://github.com/stacksjs/the-settlers-iii-remake/commit/e2ca96e)) _(by Chris <chris@stacksjs.com>)_

## ⚡ Performance Improvements

- combine zero high-byte checksum rounds ([fcac3b1](https://github.com/stacksjs/the-settlers-iii-remake/commit/fcac3b1)) _(by Chris <chris@stacksjs.com>)_ ([#100](https://github.com/stacksjs/the-settlers-iii-remake/issues/100))
- **saves**: keep state checksums incrementally per map chunk ([275dc1a](https://github.com/stacksjs/the-settlers-iii-remake/commit/275dc1a)) _(by Chris <chris@stacksjs.com>)_

## ♻️ Code Refactoring

- **game**: derive the render scene from simulation state ([0e7889e](https://github.com/stacksjs/the-settlers-iii-remake/commit/0e7889e)) _(by Chris <chris@stacksjs.com>)_

## 📝 Documentation

- record verified atomic browser checkpoint evidence ([32a8cc8](https://github.com/stacksjs/the-settlers-iii-remake/commit/32a8cc8)) _(by Chris <chris@stacksjs.com>)_
- retain hosted Metal adoption and completed roadmap state ([f3f504d](https://github.com/stacksjs/the-settlers-iii-remake/commit/f3f504d)) _(by Chris <chris@stacksjs.com>)_
- record current browser fidelity and native evidence ([c342a0b](https://github.com/stacksjs/the-settlers-iii-remake/commit/c342a0b)) _(by Chris <chris@stacksjs.com>)_
- distinguish current native engine evidence from the baseline audit ([2cf3ea6](https://github.com/stacksjs/the-settlers-iii-remake/commit/2cf3ea6)) _(by Chris <chris@stacksjs.com>)_
- record verified AI deadlock recovery closure ([ee82e73](https://github.com/stacksjs/the-settlers-iii-remake/commit/ee82e73)) _(by Chris <chris@stacksjs.com>)_
- retain hosted framework upgrade acceptance ([ec3f897](https://github.com/stacksjs/the-settlers-iii-remake/commit/ec3f897)) _(by Chris <chris@stacksjs.com>)_
- retain economic AI recovery evidence ([14da3a4](https://github.com/stacksjs/the-settlers-iii-remake/commit/14da3a4)) _(by Chris <chris@stacksjs.com>)_
- retain hosted original map acceptance ([e0e81bd](https://github.com/stacksjs/the-settlers-iii-remake/commit/e0e81bd)) _(by Chris <chris@stacksjs.com>)_
- retain hosted acceptance for Stacks 0.75.274 ([6423113](https://github.com/stacksjs/the-settlers-iii-remake/commit/6423113)) _(by Chris <chris@stacksjs.com>)_
- retain hosted framework upgrade acceptance ([39b61cc](https://github.com/stacksjs/the-settlers-iii-remake/commit/39b61cc)) _(by Chris <chris@stacksjs.com>)_
- retain successful hosted framework adoption checks ([f566410](https://github.com/stacksjs/the-settlers-iii-remake/commit/f566410)) _(by Chris <chris@stacksjs.com>)_
- retain framework publication and Craft consumer evidence ([eba7644](https://github.com/stacksjs/the-settlers-iii-remake/commit/eba7644)) _(by Chris <chris@stacksjs.com>)_
- retain hosted UIKit Metal screen acceptance ([2a60c3e](https://github.com/stacksjs/the-settlers-iii-remake/commit/2a60c3e)) _(by Chris <chris@stacksjs.com>)_
- retain verified Craft publication and partial Metal execution ([957959b](https://github.com/stacksjs/the-settlers-iii-remake/commit/957959b)) _(by Chris <chris@stacksjs.com>)_
- retain current browser and software provisioning evidence ([0e2363d](https://github.com/stacksjs/the-settlers-iii-remake/commit/0e2363d)) _(by Chris <chris@stacksjs.com>)_
- record verified engine CI and Craft artifacts ([4961a0e](https://github.com/stacksjs/the-settlers-iii-remake/commit/4961a0e)) _(by Chris <chris@stacksjs.com>)_
- record Craft acceptance and native hosting evidence ([7ce4472](https://github.com/stacksjs/the-settlers-iii-remake/commit/7ce4472)) _(by Chris <chris@stacksjs.com>)_
- **roadmap**: retain published toolchain and Windows evidence ([7a3fd94](https://github.com/stacksjs/the-settlers-iii-remake/commit/7a3fd94)) _(by Chris <chris@stacksjs.com>)_
- **roadmap**: record verified dtsx adoption and native gate failure ([6d589dc](https://github.com/stacksjs/the-settlers-iii-remake/commit/6d589dc)) _(by Chris <chris@stacksjs.com>)_
- **roadmap**: retain current source and adoption evidence ([6eb56c3](https://github.com/stacksjs/the-settlers-iii-remake/commit/6eb56c3)) _(by Chris <chris@stacksjs.com>)_
- **fidelity**: retain combined observation adoption checks ([d7c0edc](https://github.com/stacksjs/the-settlers-iii-remake/commit/d7c0edc)) _(by Chris <chris@stacksjs.com>)_
- define evidence gates for Gold Edition fidelity ([e1a883a](https://github.com/stacksjs/the-settlers-iii-remake/commit/e1a883a)) _(by Chris <chris@stacksjs.com>)_
- publish Gold Edition implementation roadmap ([7cea8b6](https://github.com/stacksjs/the-settlers-iii-remake/commit/7cea8b6)) _(by Chris <chris@stacksjs.com>)_
- distinguish the browser prototype from original game parity ([884406e](https://github.com/stacksjs/the-settlers-iii-remake/commit/884406e)) _(by Chris <chris@stacksjs.com>)_

## ✅ Tests

- let the capture receipt stand-in server accept the sign-in the checks now perform ([f9d52ad](https://github.com/stacksjs/the-settlers-iii-remake/commit/f9d52ad)) _(by Chris <chris@stacksjs.com>)_
- sign in for the production browser checks and run the API beside the views server ([63e0a1c](https://github.com/stacksjs/the-settlers-iii-remake/commit/63e0a1c)) _(by Chris <chris@stacksjs.com>)_
- use native compositor for exact shadow expectations ([e7fc9ea](https://github.com/stacksjs/the-settlers-iii-remake/commit/e7fc9ea)) _(by Chris Breuer <chris@stacksjs.com>)_
- resolve original DAT filenames on case-sensitive hosts ([a62ae09](https://github.com/stacksjs/the-settlers-iii-remake/commit/a62ae09)) _(by Chris Breuer <chris@stacksjs.com>)_
- preserve map seed bounds through checkpoints ([14bd482](https://github.com/stacksjs/the-settlers-iii-remake/commit/14bd482)) _(by Chris Breuer <chris@stacksjs.com>)_
- record native browser army controls and checkpoint acceptance ([1030612](https://github.com/stacksjs/the-settlers-iii-remake/commit/1030612)) _(by Chris Breuer <chris@stacksjs.com>)_
- verify browser production through save and reload ([a12d51e](https://github.com/stacksjs/the-settlers-iii-remake/commit/a12d51e)) _(by Chris <chris@stacksjs.com>)_
- make the shared browser and native engine check repeatable ([e39fa52](https://github.com/stacksjs/the-settlers-iii-remake/commit/e39fa52)) _(by Chris <chris@stacksjs.com>)_
- retain browser and native shared engine comparison ([470ccda](https://github.com/stacksjs/the-settlers-iii-remake/commit/470ccda)) _(by Chris <chris@stacksjs.com>)_
- verify the shared engine through the published native Craft CLI ([2ee9ceb](https://github.com/stacksjs/the-settlers-iii-remake/commit/2ee9ceb)) _(by Chris <chris@stacksjs.com>)_
- require complete menu and troop fixtures ([893cb76](https://github.com/stacksjs/the-settlers-iii-remake/commit/893cb76)) _(by Chris <chris@stacksjs.com>)_
- **logistics**: check that the transport chain orders a carrier's trips ([17656df](https://github.com/stacksjs/the-settlers-iii-remake/commit/17656df)) _(by Chris <chris@stacksjs.com>)_
- **military**: require complete soldier IDs in capture fixture ([0d0361a](https://github.com/stacksjs/the-settlers-iii-remake/commit/0d0361a)) _(by Chris <chris@stacksjs.com>)_
- budget the content policy CLI check for three application boots ([19b8d61](https://github.com/stacksjs/the-settlers-iii-remake/commit/19b8d61)) _(by Chris <chris@stacksjs.com>)_

## 💚 Continuous Integration

- give the browser gate the time its acceptance suite needs ([50e99be](https://github.com/stacksjs/the-settlers-iii-remake/commit/50e99be)) _(by Chris <chris@stacksjs.com>)_
- import original demo before running map fixtures ([5bfeba3](https://github.com/stacksjs/the-settlers-iii-remake/commit/5bfeba3)) _(by Chris <chris@stacksjs.com>)_

## 🔧 Chores

- use ts-pantry 0.11.147 so the release tooling matches the installed Pantry ([39b282a](https://github.com/stacksjs/the-settlers-iii-remake/commit/39b282a)) _(by Chris <chris@stacksjs.com>)_
- commit encrypted production configuration and verify it before deploy ([3c821a8](https://github.com/stacksjs/the-settlers-iii-remake/commit/3c821a8)) _(by Chris <chris@stacksjs.com>)_ ([#229](https://github.com/stacksjs/the-settlers-iii-remake/issues/229))
- verify encrypted production configuration in memory ([00fe447](https://github.com/stacksjs/the-settlers-iii-remake/commit/00fe447)) _(by Chris <chris@stacksjs.com>)_
- adopt fixed Buddy dependency scanner ([cb84818](https://github.com/stacksjs/the-settlers-iii-remake/commit/cb84818)) _(by Chris <chris@stacksjs.com>)_
- finish download tracing and retain qualification ([416bfa8](https://github.com/stacksjs/the-settlers-iii-remake/commit/416bfa8)) _(by Chris <chris@stacksjs.com>)_ ([#221](https://github.com/stacksjs/the-settlers-iii-remake/issues/221))
- trace original download cancellation ([44ddb24](https://github.com/stacksjs/the-settlers-iii-remake/commit/44ddb24)) _(by Chris <chris@stacksjs.com>)_ ([#221](https://github.com/stacksjs/the-settlers-iii-remake/issues/221))
- adopt qualified Stacks 0.75.310 ([85ac0f1](https://github.com/stacksjs/the-settlers-iii-remake/commit/85ac0f1)) _(by Chris Breuer <chris@stacksjs.com>)_ ([#25](https://github.com/stacksjs/the-settlers-iii-remake/issues/25), [#74](https://github.com/stacksjs/the-settlers-iii-remake/issues/74), [#76](https://github.com/stacksjs/the-settlers-iii-remake/issues/76), [#191](https://github.com/stacksjs/the-settlers-iii-remake/issues/191), [#192](https://github.com/stacksjs/the-settlers-iii-remake/issues/192), [stacksjs/stacks#2992](https://github.com/stacksjs/stacks/issues/2992))
- adopt verified framework 0.75.308 and record recruitment playthrough ([f4a3507](https://github.com/stacksjs/the-settlers-iii-remake/commit/f4a3507)) _(by Chris <chris@stacksjs.com>)_
- adopt verified framework and native foundation releases ([8a1daa3](https://github.com/stacksjs/the-settlers-iii-remake/commit/8a1daa3)) _(by Chris <chris@stacksjs.com>)_
- adopt verified native Metal foundation releases ([5a161f2](https://github.com/stacksjs/the-settlers-iii-remake/commit/5a161f2)) _(by Chris <chris@stacksjs.com>)_
- adopt verified framework release and graphics evidence ([5a14ee9](https://github.com/stacksjs/the-settlers-iii-remake/commit/5a14ee9)) _(by Chris <chris@stacksjs.com>)_
- adopt verified Stacks 0.75.288 and upstream tooling ([750f621](https://github.com/stacksjs/the-settlers-iii-remake/commit/750f621)) _(by Chris <chris@stacksjs.com>)_
- adopt verified framework and Craft publications ([0722228](https://github.com/stacksjs/the-settlers-iii-remake/commit/0722228)) _(by Chris <chris@stacksjs.com>)_
- adopt independently verified Stacks 0.75.274 ([bf3f5c4](https://github.com/stacksjs/the-settlers-iii-remake/commit/bf3f5c4)) _(by Chris <chris@stacksjs.com>)_
- adopt verified Stacks 0.75.273 and STX 0.2.669 ([d18ecc6](https://github.com/stacksjs/the-settlers-iii-remake/commit/d18ecc6)) _(by Chris <chris@stacksjs.com>)_
- retain the regenerated auto-import source fingerprint ([529827b](https://github.com/stacksjs/the-settlers-iii-remake/commit/529827b)) _(by Chris <chris@stacksjs.com>)_
- adopt verified Stacks 271 and STX 668 releases ([42d99af](https://github.com/stacksjs/the-settlers-iii-remake/commit/42d99af)) _(by Chris <chris@stacksjs.com>)_
- adopt the verified Craft 0.0.296 SDK ([09aa25a](https://github.com/stacksjs/the-settlers-iii-remake/commit/09aa25a)) _(by Chris <chris@stacksjs.com>)_
- **roadmap**: record completed distribution and overview issues and the advanced frontier ([9d52da3](https://github.com/stacksjs/the-settlers-iii-remake/commit/9d52da3)) _(by Chris <chris@stacksjs.com>)_
- **roadmap**: record completed healer, thief and religion issues and the advanced frontier ([c318cc0](https://github.com/stacksjs/the-settlers-iii-remake/commit/c318cc0)) _(by Chris <chris@stacksjs.com>)_
- **roadmap**: record completed troop commands and the advanced frontier ([c2124c9](https://github.com/stacksjs/the-settlers-iii-remake/commit/c2124c9)) _(by Chris <chris@stacksjs.com>)_
- **roadmap**: record completed military issues and the advanced frontier ([e3e2aa7](https://github.com/stacksjs/the-settlers-iii-remake/commit/e3e2aa7)) _(by Chris <chris@stacksjs.com>)_
- **roadmap**: record completed issues and the advanced frontier ([96d6841](https://github.com/stacksjs/the-settlers-iii-remake/commit/96d6841)) _(by Chris <chris@stacksjs.com>)_
- align CI toolchain and generated framework exports ([41174d7](https://github.com/stacksjs/the-settlers-iii-remake/commit/41174d7)) _(by Chris <chris@stacksjs.com>)_
- adopt verified Stacks and STX releases ([c208d8f](https://github.com/stacksjs/the-settlers-iii-remake/commit/c208d8f)) _(by Chris <chris@stacksjs.com>)_
- integrate reviewed content provenance checks ([dfc4e48](https://github.com/stacksjs/the-settlers-iii-remake/commit/dfc4e48)) _(by Chris <chris@stacksjs.com>)_
- **roadmap**: unlock original evidence and content provenance ([7093093](https://github.com/stacksjs/the-settlers-iii-remake/commit/7093093)) _(by Chris <chris@stacksjs.com>)_
- install verified framework and Craft browser releases ([9c96395](https://github.com/stacksjs/the-settlers-iii-remake/commit/9c96395)) _(by Chris <chris@stacksjs.com>)_
- install the published Stacks upgrade fixes ([55de609](https://github.com/stacksjs/the-settlers-iii-remake/commit/55de609)) _(by Chris <chris@stacksjs.com>)_
- upgrade Stacks and verify the production campaign ([a580e67](https://github.com/stacksjs/the-settlers-iii-remake/commit/a580e67)) _(by Chris <chris@stacksjs.com>)_
- install released stx live bindings ([42dc378](https://github.com/stacksjs/the-settlers-iii-remake/commit/42dc378)) _(by Chris <chris@stacksjs.com>)_

## Contributors

- _Chris <chris@stacksjs.com>_
- _Chris Breuer <chris@stacksjs.com>_
