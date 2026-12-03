# MyFit — Final QA Audit

**Date:** 2026-12-03
**Scope:** `~/myfit-main` (frontend + backend), local code including the unpushed frontend changes.
**GitHub `main` at audit time:** `b92338f` (backend food scanner pushed; frontend changes still local only)

## How this audit was done

| Method | What it covered |
|---|---|
| Backend unit/integration tests (`npm test`, mongodb-memory-server, mocked Gemini) | 23 / 23 passed |
| Live API sweep: 95 requests against the **isolated test stack** (`.myfit-test`: MongoDB `127.0.0.1:27118/myfit_test`, fake Gemini on 5098, backend on 5099) | Every route group, happy paths + invalid input + bad IDs + malformed JSON. 85 passed. Of the 10 failures, 2 were mistakes in the test itself and were re-run correctly. That leaves 8 real failures, grouped into findings B1–B3 below. |
| Live reproduction on the test stack | Starter-food overwrite on restart (D1) reproduced; server-timezone "today" bug (P1) reproduced with `TZ=UTC` |
| Frontend production build (`vite build`) | Passed |
| Static code review of every feature area (frontend, backend, Android native code/manifest) | All 12 areas; key findings re-verified by reading the code |

**Not done (by instruction):**
- No emulator or device was started or touched.
- The production database was never contacted.
- No code was changed, and nothing was committed, pushed or deployed.
- The C2K project was not accessed.

Anything that needs a real phone is marked **NOT TESTED**.

**Legend:** **PASS** = works as intended · **FAIL** = confirmed defect · **NOT TESTED** = needs a device/runtime check that was out of scope · **BLOCKED** = cannot be tested until something else is done first.
Severity: **High** = data loss / crash / core feature broken · **Medium** = wrong data or broken flow in a realistic case · **Low** = edge case / polish.

---

## Summary

| # | Area | Result |
|---|---|---|
| 1 | Dashboard & daily calorie/protein totals | **PASS** (one Medium day-boundary FAIL, P1, affects Progress) |
| 2 | Food Log – add / edit / delete / meal categories | **FAIL** (Low/Medium) |
| 3 | Diet Library & food search | **FAIL** (High: D1) — food search does not exist |
| 4 | AI Food Scanner | Backend **PASS** · Frontend **PASS** (code) · Camera/gallery on device **NOT TESTED** · Live Gemini **BLOCKED** |
| 5 | Water Tracker | **FAIL** (Medium) |
| 6 | Steps Tracker & Health integration | **FAIL** (Medium) · Health Connect not implemented |
| 7 | Workout tracking | **FAIL** (Medium) |
| 8 | Progress & weight history | **FAIL** (Medium) |
| 9 | Notifications & reminders | **PASS** with **FAIL** (Medium: N1) |
| 10 | Settings & navigation | **FAIL** (High: profile photo loss; Medium: Night Summary crash) |
| 11 | Android responsiveness & stability | **FAIL** (Medium: back button) · layout **NOT TESTED** |
| 12 | Backend APIs, models, error handling | **PASS** with **FAIL** (Low/Medium validation gaps) |

**Totals:** 3 High · 17 Medium · 19 Low.

---

## 1. Dashboard & daily totals — PASS

**What passes:**
- **Same source everywhere.** Dashboard, Food Log, Scanner result, Progress and Challenges all compute totals from the same `DietEntry` rows (`dietController.summarize`, aggregate queries). The numbers therefore agree across screens.
- **Scanner and extras included.** AI-scan items and "Extra Today" food both create `DietEntry` rows, so they are counted. The backend test *"all four nutrition consumers include scanned food"* covers this.
- **Empty days are safe.** Null and empty data are guarded (`totals || {…}`, `|| 0`).

### P1 — FAIL (Medium): server "today" uses the server clock, not India time
- **Files:**
  - `backend/src/utils/nutrition.js:23-28` (`todayDateKey()`), used by:
  - `progressController.js:84`
  - `rewardController.js:131,146`
  - `hundredDaysController.js:22,33,126`
  - `challengeController.js:201,224` (only when no `date` is passed)
- **APIs:** `GET /api/progress/history`, `GET /api/rewards`, `GET /api/hundred-days`.
- **Proof:** with `TZ=UTC`, at 02:00 IST on 4 Dec `todayDateKey()` returns `2026-12-03`. With `TZ=Asia/Kolkata` it returns `2026-12-04`.
- **Repro:**
  1. On Render (UTC unless `TZ` is set), log food at 01:00 IST.
  2. Open **Progress** or **Coins**.
- **Expected:** the range and "today" end on today's IST date.
- **Actual:** they end on yesterday, so today is missing from charts, `todayCoins` reads 0, and the 100-days "today" is off by one, until 05:30 IST.
- **Note:** the scanner already uses an explicit `Asia/Kolkata` helper. Either reuse it everywhere, or set `TZ=Asia/Kolkata` on Render.

### Needs device check (Low)
- **Resume after midnight:** `Dashboard.jsx:34` sets `selectedDate` only when the page mounts. If the app is resumed after midnight without remounting, the header shows the new day but the totals are yesterday's. The same pattern appears in DailyRoutine (W2).

---

## 2. Food Log — FAIL (Low/Medium)

**What passes:**
- **Add and delete** work. Meal validation is correct: an invalid meal, empty `foodIds` and a bad food ID all return 400.
- **Edit** is limited to quantity (the +/- stepper, `PUT /api/foodlogs/:id`). Nutrition is recalculated correctly, and 0 or text quantities are rejected.
- **Meal categories:** the frontend lists are subsets of the backend enum (7 meals), so there is no mismatch.
- **Delete of a scanned item** also marks that item removed on the scan record. This is covered by a test.

| ID | Sev | Finding | File / API | Reproduction | Expected → Actual |
|---|---|---|---|---|---|
| L1 | Low | Adding a food already in that meal silently does nothing | `backend/src/controllers/dietController.js:65-70`, `frontend/src/pages/DietFood.jsx:124-132` · `POST /api/foodlogs` | Add Chapathi to Lunch; add Chapathi to Lunch again | A "already added" message → 201 with `createdCount: 0`; UI closes with no message |
| L2 | Low/Med | Deleting an "Extra Today" row from the food log leaves Daily Routine out of sync | `dietController.js:125-140` (updates only `ScannedFoodEntry`, not `ExtraLogEntry`) · `DELETE /api/foodlogs/:id` | Add an Extra food in Daily Routine → delete its row in Food Log → edit the extra in Routine | Consistent → the extra still shows in Routine, and editing it later re-creates the log row with its original calories |
| L3 | Low | Only quantity can be edited; meal/name/nutrition of a logged entry (including saved scan items) cannot be changed | `frontend/src/components/diet/TodaysDiet.jsx` | Try to move a logged item from Lunch to Dinner | Feature gap — must delete and re-add |

---

## 3. Diet Library & food search — FAIL (High)

**What passes:**
- **Library:** the catalog lists 32 seeded foods.
- **Create / update / delete:** all work, and validation rejects a missing name or negative calories.
- **Unknown IDs:** return 404.

| ID | Sev | Finding | File / API | Reproduction | Expected → Actual |
|---|---|---|---|---|---|
| **D1** | **High** | **User edits to starter foods are overwritten, and deleted starter foods come back, on every backend restart** (every Render wake-up / redeploy) | `backend/src/seed/regularFoods.js:45-60` (overwrites any food whose notes are `'Editable starter value.'` or empty; FoodForm keeps the notes unchanged), `seed/proteinFoods.js`, called from `backend/src/server.js:170-172` | **Reproduced on the test stack:** `PUT /api/fooditems/<Chapathi>` calories 200→250 → restart backend → `GET /api/fooditems` shows **200** | User edits persist → silently reset |
| D2 | Medium | **Food search does not exist** in Diet Library or Protein pages — the full list is shown with no search/filter | `frontend/src/pages/DietFood.jsx`, `ProteinFood.jsx` | Open Diet Library, look for a search box | Requirement → missing |
| D3 | Low | Deleting a catalog food has no confirmation | `frontend/src/components/diet/FoodCard.jsx` | Tap delete on a food | Confirm dialog → deleted in one tap (logged history is safe — entries keep a snapshot) |
| D4 | Low | Changing the date quickly can show the wrong day (no stale-request guard) | `DietFood.jsx`, `ProteinFood.jsx` `loadPage` | Change the date twice quickly on a slow network | Last-selected day → whichever request finishes last |

---

## 4. AI Food Scanner — PASS (code) · NOT TESTED (device) · BLOCKED (live Gemini)

**What passes (tests + live sweep against the fake Gemini):**
- **Analyze:** returns validated items. A non-image file gets 415, a missing file 400, an oversize file 4xx (unit test), and per-IP burst limiting works (429 observed live).
- **Daily cap:** the 5-scans-per-day cap resets at Asia/Kolkata midnight (unit test).
- **Confirm (save):**
  - Saves the user-edited items and creates linked food-log rows.
  - Never stores the image or the raw AI response.
  - Duplicate or concurrent confirms save exactly once.
- **Quota refund:** a scan is refunded on timeout, 429 and Gemini 4xx errors.
- **Frontend:**
  - Editing items before save, with client limits that match the server's.
  - Offline error message.
  - Images resized to under 2 MB on the device.
  - Double-save protection via a single `clientId`.

| ID | Sev | Finding | File / API | Reproduction | Expected → Actual |
|---|---|---|---|---|---|
| S-1 | Low | A save that fails half-way can leave a scan stuck in `saving`; every retry then returns 409 `SAVE_IN_PROGRESS`, and "Scan another" + save would log the food twice | `backend/src/controllers/foodScanController.js:206-224, 270-274` · `POST /api/foodscan/confirm` | Mongo error / process crash after `insertMany`, before `scanned.save()` | Recoverable → stuck 409 |
| S-2 | Low | "Scans left" shows one too many after an `AI_INVALID_RESPONSE` (scan is consumed but the counter isn't refreshed) | `frontend/src/pages/FoodScanner.jsx:189-195` | Fake Gemini scenario `invalid` → analyze | Remaining − 1 → unchanged until reload |
| S-3 | Low | Two simultaneous first-scans of the day: one can be wrongly refused with `DAILY_LIMIT_REACHED` | `foodScanController.js:29-43` (`reserveScan` duplicate-key path) | Two analyze requests at the same instant on a new day | Both allowed → one refused |

**NOT TESTED (device):**
- **Camera:** camera capture via `capture="environment"`. CAMERA isn't declared, which is intended so the external camera app is launched instead.
- **Gallery:** gallery picking.
- **HEIC photos:** they don't appear in the gallery picker, and a HEIC camera photo would probably show "could not be read as an image".

**BLOCKED:** a live test against real Gemini needs `GEMINI_API_KEY` on Render. Until then, production scans return `AI_NOT_CONFIGURED`. The model `gemini-3.5-flash-lite` has never been called with a real key.

---

## 5. Water Tracker — FAIL (Medium)

**What passes:**
- **No double counting:** `clientId` makes create idempotent (a duplicate POST returns 200 and no double count, verified live).
- **Validation:** negative, huge and bad-date values return 400.
- **Edit and delete** work. Delete is a soft delete, so a late retry cannot bring an entry back.
- **Floor:** the total never goes below 0.
- **Offline:** offline entries are stored and retried.

| ID | Sev | Finding | File / API | Reproduction | Expected → Actual |
|---|---|---|---|---|---|
| W1 | Medium | Deleting an entry while its first sync is still in flight brings it back | `frontend/src/lib/waterLog.js:98-99, 248-250`, `components/routine/WaterTracker.jsx:104-107` · `POST /api/waterlogs` | Slow network → tap +250 → immediately delete the new row | Gone → server keeps it; total stays +250 and the row reappears on the next load |
| W2 | Medium | Routine page never rolls over to the new day | `frontend/src/pages/DailyRoutine.jsx:37` | Open Routine at 23:50 → background → resume at 00:10 → tap +250 | Logged to today → logged to yesterday; steps card also stuck on yesterday |
| W3 | Low/Med | Lost update: routine water toggle does read-then-`$set` instead of an atomic `$inc` | `backend/src/controllers/routineController.js:33-45` · `PATCH /api/routine`, `/api/routine/extra` | Toggle "Water ~1 L" while a water-log sync is in flight | Both counted → one overwritten |
| W4 | Low | "Correct today's total" ignores unsynced entries | `WaterTracker.jsx:24, 35, 136` | Offline → +250 (shows 1250) → set total to 1250 → go online | 1250 → 1500 |
| W5 | Low | Water-log create and the daily-total update are two separate writes | `backend/src/controllers/waterLogController.js:101-118` | Second write fails → client retries → `duplicate:true` | Total updated → total never updated |

---

## 6. Steps Tracker & Health integration — FAIL (Medium)

**What passes (code):**
- **Reboot:** counter resets after a reboot are detected (boot count + `StepStore.computeDelta`).
- **Permissions:** the ACTIVITY_RECOGNITION permission flow is handled.
- **No sensor:** a missing sensor reports `stepSource: none`.
- **Service start:** `startForeground` failures are caught.

| ID | Sev | Finding | File | Reproduction | Expected → Actual |
|---|---|---|---|---|---|
| S1 | Medium | Steps counted twice on phones without a hardware step counter | `frontend/android/app/src/main/java/**/MyFitNativePlugin.kt:54-56, 74-78`, `StepTrackerService.kt:54` | Device without step counter, background tracking on → cold-start app → walk 100 steps | 100 → ~200 while the app is open |
| S2 | Medium | 23:59 step snapshot uses an inexact alarm and can fire after midnight, moving the evening's steps to the next day | `ReminderScheduler.kt:134-135` | Background tracking off; phone dozing near midnight | Steps on correct day → shifted to next day (device test needed for how late) |
| S3 | Low | Steps can never be corrected downward (display and sync use the higher value) | `components/routine/StepsTracker.jsx:166`, `lib/stepTracking.js:74` | Over-count (e.g. S1) → try to fix it | Correctable → stuck high |
| H1 | — | **Health Connect is not implemented** (no permissions, no code). Not a defect, but the "Health integration" requirement is unmet | `AndroidManifest.xml`, `lib/healthSync.js` (syncs only the app's own data to the backend) | — | Gap |

**NOT TESTED:** real step counting on a device. The emulator has no hardware step counter.

---

## 7. Workout tracking — FAIL (Medium)

**What passes:**
- **Plan and APIs:** the plan, today's workout, completion and progress APIs all work (live sweep).
- **Validation:** bad dates and an empty progress body return 400, and an unknown day returns 404.
- **Images and rest day:** every exercise has an image, and the Sunday rest day is handled.
- **Duplicates:** duplicate completions are handled.

| ID | Sev | Finding | File / API | Reproduction | Expected → Actual |
|---|---|---|---|---|---|
| WK1 | Medium | Day tab and date can disagree; the backend ignores the selected day and uses the date's weekday | `frontend/src/pages/Workout.jsx:19, 164`, `backend/src/controllers/workoutController.js:77-79` · `POST /api/workouts/complete`, `PATCH /api/workouts/progress` | On a Monday → tap the **Tuesday** tab → "Complete Workout" | Tuesday saved (or button blocked) → **Monday "Legs"** saved; Tuesday ticks silently dropped; on a Sunday → 400 "rest day" |
| WK2 | Low | Failed progress save isn't rolled back; the checkbox stays ticked | `frontend/src/components/workout/WorkoutDayPanel.jsx:170, 176` | Go offline → tick an exercise | Box reverts + error → stays ticked, not saved |
| WK3 | Low | Impossible/future dates accepted (`2026-02-31` rolls over to a real weekday) | `workoutController.js:5-13` | `POST /api/workouts/complete {dateKey:"2026-02-31"}` | 400 → accepted |

---

## 8. Progress & weight history — FAIL (Medium)

**What passes:**
- **Weight APIs:** add, latest, history (including a garbage `limit`) and goal get/put all work. Zero, negative and bad-date weights return 400.
- **Progress ranges:** 7d, 30d and 90d work, and an unknown range falls back to 7d.
- **Charts and maths:** the weight chart and empty states work, and division by zero is guarded.

| ID | Sev | Finding | File / API | Reproduction | Expected → Actual |
|---|---|---|---|---|---|
| P1 | Medium | Server-timezone "today" (see §1) | `progressController.js:84` · `GET /api/progress/history` | Open Progress 00:00–05:30 IST | Today included → missing |
| P2 | Medium | Overall score/averages divide by every day in the range, including days before tracking began and today (unfinished) | `frontend/src/lib/progressStats.js:19-57`, `components/progress/MonthlyProgressSection.jsx:27-29`, `WeeklySummarySection.jsx:35` | Track 20 days → choose "All" (365 days) | Score over tracked days → divided by 365; today's workout shows "Missed" |
| P3 | Low/Med | Weight page and Progress page show different "progress to goal" | `frontend/src/pages/Weight.jsx:118` (start = oldest of last 30), `Progress.jsx:46` / `WeightProgressSection.jsx:13` (oldest of last 100) | Log > 30 weights | Same % → different %; Weight page's start keeps moving |
| P4 | Low | No upper limit on weight | `backend/src/controllers/weightController.js` · `POST /api/weights` | **Verified live:** `{weightKg: 5000}` | 400 → **200, saved** |
| P5 | Low | History shows the previous day's numbers under the new date header when a load fails | `frontend/src/pages/History.jsx:62-65` | Go offline → change History date | Error/empty → stale data |
| P6 | Low | Clearing the Weight date field requests `/weights/` (404) and saving with empty date says "Saved X kg for ." | `Weight.jsx:41`, `components/weight/WeightEntryForm.jsx` | Clear the date input → Save | Prevented → odd message, saved to server-today |
| P7 | Low | History shows "No activity recorded" for days with ticked exercises/cardio but no full completion | `History.jsx:90` | Tick 2 exercises, don't complete → open History | Shows partial workout → "No activity" |

---

## 9. Notifications & reminders — PASS (with defects)

**What passes:**
- **App closed:** native reminders fire with the app closed (AlarmManager + receiver).
- **Rescheduling:** they are rescheduled after a reboot, an app update, and a time or time-zone change.
- **No duplicates:** one fixed PendingIntent per reminder type.
- **Permission denied:** handled; the next alarm is still scheduled.

| ID | Sev | Finding | File | Reproduction | Expected → Actual |
|---|---|---|---|---|---|
| N1 | Medium | "I Drank" can be silently ignored after changing reminder interval/start time (slot index reused as dedupe key) | `frontend/android/app/src/main/java/**/WaterStore.kt:257`, `ReminderReceiver.kt:194-199` | Start 08:00 every 30 min → "I Drank" at 09:00 (slot 2) → switch to every 60 min → "I Drank" at 10:00 (slot 2 again) | 250 ml logged → dropped as duplicate |
| N2 | Low | `HealthBridge` effect re-runs on **every page navigation** (depends on `navigate`), rescheduling all alarms, restarting the step service and re-syncing each time | `frontend/src/components/health/HealthBridge.jsx:20, 81` | Navigate between pages | Runs once → runs per navigation (battery/network) |
| N3 | Low | Revoking "Alarms & reminders" permission stops reminders until the app is reopened | `ReminderReceiver.kt:198` | Revoke exact-alarm permission in Android settings | Falls back gracefully → reminders stop (device test needed) |

**NOT TESTED:** actual delivery on a device. The web notification bell is probably hidden in the Android WebView.

---

## 10. Settings & navigation — FAIL (High)

**What passes:**
- **Menu and routes:** every menu item has a route and every route is in the menu. `/dashboard` is an alias and `/food-scanner` is present. `ComingSoon.jsx` is unused dead code.
- **Profile API:** profile get/put and the image upload without a file (400) work live.

| ID | Sev | Finding | File / API | Reproduction | Expected → Actual |
|---|---|---|---|---|---|
| **G1** | **High** | **Profile photo is lost on Render.** Uploads are written to local disk, which Render's free tier wipes on every restart/sleep; the profile then points at a 404 image and there's no fallback | `backend/src/utils/uploadStorage.js:7, 14`, `profileController.js:48`, `frontend/src/components/profile/ProfileAvatar.jsx:37` · `POST /api/profile/image` | Upload a photo → wait for the backend to sleep / redeploy → reload | Photo kept → broken image |
| **G2** | **Medium** | **Night Summary crashes the whole app when the date field is cleared** (`toISOString()` on an invalid Date throws `RangeError`; there is no ErrorBoundary) | `frontend/src/pages/NightSummary.jsx:10-15, 91`, `main.jsx` | Night Summary → clear the date (date picker "Clear") | Error/ignore → **blank white app** |
| G3 | Low | Profile: upload errors are never shown; Header and Sidebar don't share profile state; two parallel first `GET /profile` on an empty DB can create duplicate profiles | `ProfileAvatar.jsx`, `lib/useProfile.js`, `profileController.js:6-11` | Upload a too-large image | Error shown → nothing |
| G4 | Low/Med | 100 Days: current streak shows 0 until today is marked; future days can be toggled | `backend/src/controllers/hundredDaysController.js:63-73` · `PATCH /api/hundred-days/day/:n` | 5-day run ending yesterday → open page | Streak 5 → 0 |
| G5 | Low | Daily Checklist keeps an old error message after changing date | `frontend/src/pages/DailyChecklist.jsx:21-23` | Cause one load error → change date | Cleared → stays |
| G6 | Low | `POST /api/hundred-days/reset` deletes all data **before** validating `startDateKey` (frontend doesn't call it today) | `hundredDaysController.js:124-126` | `POST /reset {startDateKey:"bad"}` | 400, nothing deleted → everything deleted, then 400 |

---

## 11. Android responsiveness & stability — FAIL (Medium)

**What passes (static):**
- **SDK levels:** `minSdk` 26, `targetSdk`/`compileSdk` 37.
- **Permissions:** POST_NOTIFICATIONS, ACTIVITY_RECOGNITION, FOREGROUND_SERVICE_HEALTH, BOOT_COMPLETED and SCHEDULE_EXACT_ALARM are all declared.
- **Camera:** the camera-intent `<queries>` entry is present.
- **Release minification:** R8 keep rules are fine.
- **Build:** the debug APK builds successfully (built twice today).

| ID | Sev | Finding | File | Reproduction | Expected → Actual |
|---|---|---|---|---|---|
| A1 | Medium | **No Android back-button handling** — `@capacitor/app` isn't installed and no code handles back | `frontend/package.json`, `MainActivity` | Dashboard → Daily Routine → press Back | Returns to Dashboard → app exits/backgrounds (confirm on device) |
| A2 | Low | No release signing config; `versionCode` fixed at 1 | `frontend/android/app/build.gradle:25-30` | `assembleRelease` | Signed, versioned → unsigned |
| A3 | Low | No React ErrorBoundary anywhere — any render error blanks the whole app (see G2) | `frontend/src/main.jsx` | Any thrown render error | Error screen → white screen |

**NOT TESTED (device):**
- Layout on small and large screens, safe-area and notch handling, keyboard overlap, rotation.
- WebView performance.
- Behaviour when the app is cold-started while the Render backend is still waking (the backend side was fixed in `f0a2ea3`).
- A test APK calling `http://localhost:5099`. This worked on the emulator on 2026-12-02.

---

## 12. Backend APIs, models & error handling — PASS (with gaps)

**What passes:**
- **Coverage:** 23/23 automated tests pass.
- **Live sweep:** 85/95 requests matched expectations. Of the 10 that didn't, 2 were mistakes in the test, which passed when re-run correctly; the other 8 are the findings below.
- **Error mapping:**
  - Unknown `/api/*` → 404.
  - CastError → 400.
  - Mongoose ValidationError → 400.
  - Duplicate key → 409.
  - Multer errors → 400.
- **CORS:** unknown origins get no allow header; `https://localhost` is allowed.
- **Mongo-down handling:** the `requireMongoConnection` wait logic is in place since `f0a2ea3`. It was not stress-tested here.

| ID | Sev | Finding | File / API | Reproduction (verified live unless noted) | Expected → Actual |
|---|---|---|---|---|---|
| B1 | Medium | **Invalid dates are accepted and stored** on most endpoints; only weight, water and scanner validate the format, and none check real calendar dates | `backend/src/utils/nutrition.js:19-21` (`dateKeyFromRequest`), `dietController.js:53`, `dailyStatsController.js`, `checklistController.js`, `rewardController.js`, `workoutController.js` | `POST /api/diet {meal:"Lunch", foodIds:[…], dateKey:"2026-13-45"}` → **201, saved**. `GET /api/diet/not-a-date`, `/dailystats/garbage`, `/weights/bad`, `/rewards/bad`, `/checklist/bad` → **200** with empty data | 400 → accepted |
| B2 | Low | Malformed JSON body returns **500** "Something went wrong" (body-parser errors fall through to the generic handler) | `backend/src/server.js:147-162` | `POST /api/diet` with body `{bad` | 400 → 500 |
| B3 | Low | Any bad number in a body (e.g. `calories:"abc"`) is reported as **"Invalid ID"** because every CastError maps to that message | `server.js:156-157` · e.g. `PUT /api/fooditems/:id` | `PUT /api/fooditems/<id> {nutrition:{calories:"abc"}}` | "Calories must be a number" → "Invalid ID" |
| B4 | Low | Non-atomic read-modify-write on `afreshCountDelta` and routine water (lost updates under concurrency) | `dailyStatsController.js:133-135`, `routineController.js:33-45` | Two concurrent updates (code review; not load-tested) | Both applied → one lost |
| B5 | — | **No authentication** on any API (known, by design for single-user). Anyone with the Render URL can read/modify all data and burn the scan quota | all routes | — | Must be decided before wider release |

---

## Prioritized remaining work to finish MyFit

### P0 — Do before the next release (data loss / crash / feature can't work)
1. **D1: stop the seed from overwriting user foods.** Only insert foods that are missing, and never update or recreate existing ones. This currently resets real food edits on every Render wake-up.
2. **G1: profile photo storage.** Store the image somewhere persistent: inside MongoDB (small resized JPEG), Cloudinary, or similar. Also add an `onError` fallback in `ProfileAvatar`.
3. **G2 + A3: Night Summary crash and an ErrorBoundary.** Guard against an empty date, and add a top-level ErrorBoundary so a single error can't blank the app.
4. **Configure the food scanner on Render** (BLOCKED item):
   - Set `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`).
   - Confirm Render runs Node ≥ 22.
   - Run one live scan to check the model name works.
5. **P1: India time on the server.** Set `TZ=Asia/Kolkata` on Render, or pass the client date to `/progress/history`, `/rewards` and `/hundred-days`.

### P1 — Core-flow correctness (Medium)
6. **WK1:** lock the workout tab to the selected date's weekday, or make the backend accept and validate the chosen `day`.
7. **A1:** install `@capacitor/app` and map Android Back to router history, exiting only from the Dashboard.
8. **W1, W2:** water delete during sync, and the Routine/Dashboard day rollover on resume (listen for `visibilitychange`/`resume` and refresh `getTodayKey()`).
9. **S1, S2:** step double-counting on phones without a step counter, and the 23:59 snapshot timing (use an exact alarm, or attribute steps by timestamp).
10. **N1:** make the "I Drank" dedupe key independent of the slot index (e.g. the slot's actual time).
11. **B1:** add one shared, strict `dateKey` validator (format and real calendar date) to every route that takes a date.
12. **P2:** compute averages over tracked days only, and exclude today from "Missed".
13. **D2:** add a food search/filter box to Diet Library and Protein.
14. **L2:** keep Extra Today and the Food Log in sync on delete.

### P2 — Polish & robustness (Low)
15. Water W3–W5, steps S3, scanner S-1 to S-3, workout WK2–WK3, progress P3–P7, profile G3–G6, food log L1/L3, D3/D4.
16. Backend B2/B3 error messages, B4 atomic updates, and a weight upper bound (P4).
17. N2: run the HealthBridge setup once rather than on every navigation.

### P3 — Release readiness
18. **Device QA pass:** on the isolated MyFit emulator (`MyFit_Test_API_37`) or a phone, run through all NOT TESTED items:
    - Camera and gallery, including HEIC photos.
    - Real step counting.
    - Notification delivery with the app closed.
    - Back button.
    - Small-screen layout.
19. **Push the frontend changes.** Health, water, notifications and the Food Scanner page are still local only, so they need a deliberately scoped commit and a Vercel deploy. Never include `.myfit-test/` or `frontend/.env.test`.
20. **Release APK:** add a signing config, bump `versionCode`/`versionName`, and build with `.env.production`.
21. **Decide on authentication (B5)** before sharing the app or URL with anyone else.
22. **Optional: Health Connect (H1)**, if "Health integration" is meant to include Google Fit / Health Connect data.
23. **Clean-up:** remove the unused `ComingSoon.jsx`.

---

*Audit artifacts:*
- The isolated test stack is stopped.
- The test data created by the sweep was removed (the bad-date diet row and the scan-usage counter). Some harmless test rows remain in the **local test DB only**: one weight entry, the edited Chapathi (since reset by D1), and a workout completion.
- Production was never contacted.
