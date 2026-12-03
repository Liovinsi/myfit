# MyFit Regression Verification

Date: 2026-12-03
Scope: read-only regression verification in `~/myfit-main` only. No C2K files, emulator, running service, production database, Render setting, key, or environment configuration was accessed or changed. No source files were edited. The frontend production build refreshed generated files under `frontend/dist`.

## PASS

- **Frontend tests:** `npm test` in `frontend` passed: 9 test files, 59 tests.
- **Frontend production build:** `npm run build` in `frontend` passed (Vite 5.4.21; 1,670 modules transformed).
- **APK configuration:** Capacitor app ID is `com.inkyank.myfit`, app name is `MyFit`, and web assets are read from `dist`. Android `applicationId` matches; minimum/version configuration is min SDK inherited from the Android project, `versionCode 1`, `versionName "1.0"`. Manifest contains internet permission and Android camera intent visibility query. No APK was built or installed.
- **API URL configuration:** `frontend/.env.production` points to `https://myfit-1-18ke.onrender.com`; the successful production build embeds that URL. `frontend/.env.test` points to `http://localhost:5099`, scoped to the isolated test setup.
- **Scanner integration (static review):** frontend routes use the food scanner API and image resize utility; backend exposes usage, analyze, and confirm routes. Upload handling allows JPEG/PNG/WebP, uses in-memory storage, and caps images at 2 MiB. Gemini configuration is server-side and lazy, with no key embedded in frontend code. Scanner backend regression coverage exists in `backend/test/foodscan.test.js`; the existing QA audit documents passes against its isolated fake Gemini setup.
- **Existing scanner fixes evidenced by code/tests and prior audit:** input validation, daily India-time scan cap, idempotent confirm, quota refund behavior, scanned-food nutrition integration, and removal synchronization have regression test coverage. Execution of those backend tests was skipped (see BLOCKED).

## FAIL

These are unresolved findings documented in `MYFIT_FINAL_QA_AUDIT.md`, not failures observed by running this verification:

- **Scanner:** S-1 can leave a scan stuck in `saving` after a partial save failure; S-2 leaves the displayed remaining count stale after `AI_INVALID_RESPONSE`; S-3 can reject one simultaneous first scan of the day.
- **Android:** A1 back-button navigation is unimplemented; A2 release signing is absent and versionCode remains 1; A3 no top-level React ErrorBoundary is present.
- **Backend/API:** B1 strict real-date validation was reported missing for several APIs; B2 malformed JSON maps to 500; B3 some numeric cast errors are mislabeled “Invalid ID”; B4 concurrent read-modify-write can lose updates; B5 APIs have no authentication by design.
- **Other previously known issues:** audit also lists unresolved profile photo persistence/error fallback, Night Summary crash conditions, timezone/date-default concerns, water tracking and reminder issues, progress/reporting issues, and food log editing/synchronization gaps. See the source audit for full IDs and reproductions.

## BLOCKED

- **Git status and comparison to `origin/main`:** unavailable. The supplied `.git` path is an empty directory, so Git reports “not a git repository”; no status, HEAD, remote ref, or diff can be determined. The earlier QA audit mentions a prior `main` commit, but it is not evidence of the current workspace state.
- **Backend test suite:** deliberately not run. Tests create an in-memory MongoDB process and a local HTTP listener. The isolated `.myfit-test` harness likewise starts MongoDB and backend/fake-Gemini services. Both conflict with the instruction not to start services.
- **Live Gemini verification:** requires external credentials/service configuration and was not accessed. Prior audit says production scanning is blocked until Gemini is configured.

## NOT TESTED

- Android APK assembly, device behavior, camera/gallery/HEIC scanner flow, notifications, step counting, navigation/back behavior, and cold-start/backend wake behavior. No emulator was used, as required.
- Live API/backend integration and database behavior. No backend or MongoDB service was started or contacted.
- Full end-to-end scanner runtime. Static integration and existing tests/audit were reviewed; backend scanner tests were not executed due to their service startup behavior.
- Exact current tracked/untracked file changes and diff against upstream, due to missing Git metadata.
