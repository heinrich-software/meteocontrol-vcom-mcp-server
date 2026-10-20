# Audit remediation ledger — 2026-10-20

Source: `/tmp/vcom-audit-complete-2026-10-20.md`, audit of `f5527a3`.
Status: fixes are implemented in this branch. Independent review is pending.

| ID | Priority | Finding | Remediation and evidence | Status |
|---|---|---|---|---|
| SEC-1 | P1 | A cancelled write could continue after waiting for authentication. | Dispatch checks cancellation again after authentication and before sending. The adapter preserves `_dispatchSignal` on Axios error config and replay while omitting native `signal` for writes. Local HTTP regression proves one hit and `AbortError` for POST/PATCH. | R1 implementation resolved; parent verification pending |
| SEC-2 | P2 | Requests that waited for login could start too close together. | API throttle now reserves the dispatch slot after authentication. Hardening commit: `43fd15a`. | Fixed; independent review pending |
| SEC-3 | P2 | A 401 replay could lose rate-limit headers from the first response. | Response handling records quota and minute headers before the authentication replay. Hardening commit: `43fd15a`. | Fixed; independent review pending |
| SEC-4 | P2 | Redirects could forward API or OAuth credentials. | API and login Axios requests disable redirects with `maxRedirects: 0`. | Fixed; docs now state the limit |
| SEC-5 | P2 | OAuth responses were not subject to the configured size limit. | Login now uses the configured response and request body limits, timeout, and redirect setting. | Fixed; docs now state the limit |
| SEC-6 | P3 | Expired cache entries accumulated without a bound. | `TtlCache` removes expired entries on successful stores and retains at most 500 entries. Tests cover eviction at the default bound, expiry reloads, single-flight and failure eviction behavior. | Fixed; tests pass |
| API-1 | P2 | System bulk rejected the supported `minute` resolution. | Schema and tool description accept `minute`; prompt instructions and API docs state the blue'Log XM/XC firmware requirement and 24-hour bulk cap. | Fixed; independent review pending |
| DEP-1 | P2 | Jest development dependencies had known advisories. | Resolved Jest is 30.5.2 and `@types/jest` is 30.0.0. Both `npm audit` and `npm audit --omit=dev` report zero findings. The NYC YAML loader consumer resolves js-yaml 4.3.2 with argparse 2.0.1. | Fixed; no upstream compatibility claim |
| DOC-1 | P3 | README understated smoke calls and quota cost. | README lists expanded calls, returned-ID discovery, variable request cost, environment requirements, and clarifies that skipped checks are unverified. Security and architecture docs now cover cache bounds, dispatch, OAuth limits, redirects, and size caps. | Fixed; independent review pending |
| TEST-1 | P3 | Offline tests did not exercise smoke runner policy. | Seven offline tests exercise mandatory failures, optional 403/404 skips, unexpected errors, invocation count, credential-free injection, missing environment, and exit-code mapping. No live client or credentials are used. | Fixed; 7 tests pass |
| RA-1 | P2 | A write could pass the final async interceptor check, then be cancelled before adapter entry and still send. | A synchronous adapter wrapper checks the local write signal at transport entry. It calls the selected Axios adapter without a write cancellation signal. Local HTTP tests cover blocked POST/PATCH and successful completion after the server receives a write. | Fixed; independent validation pending |
| RA-2 | P2 | OAuth Axios errors could set API quota state and use API retries, including during 401 replay. | OAuth request failures use a dedicated error with a fixed safe message and retained cause. OAuth quota tracking stays separate. API retries bypass OAuth failures. Tests cover OAuth 429/503 and failed reauthentication. | Fixed; independent validation pending |
| RA-3 | P3 | The API redirect test could pass on the OAuth login redirect before reaching the API. | The API segment now uses a successful token fixture and asserts `/api-redirect` reached the local server with zero redirect-target hits. | Fixed; independent validation pending |
| RA-4 | P3 | The system bulk API argument list omitted `minute`. | Added `minute` to the documented resolution enum. The firmware requirement and 24-hour limit remain documented. | Fixed; independent validation pending |
| RA-5 | P3 | The argparse 2 override suppressed js-yaml 3 CLI version output. | Scoped js-yaml 4 to NYC's YAML loader consumer. Resolved js-yaml 4.3.2 keeps argparse 2.0.1. NYC YAML loading and CLI version/help/conversion checks pass. | Fixed; npm audit and independent validation pending |

## Verification

- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build`, `npm run test:smoke-script`: pass. Logs: `/tmp/vcom-integrated-typecheck.log`, `/tmp/vcom-integrated-lint.log`, `/tmp/vcom-integrated-format-check.log`, `/tmp/vcom-integrated-build.log`, `/tmp/vcom-integrated-smoke-script.log`.
- `npm run test:ci`: pass with Watchman disabled in Jest configuration. Jest confirms 19 suites and 576 tests passed. Log: `/tmp/vcom-integrated-test-ci.log`.
- `npm audit` and `npm audit --omit=dev`: 0 vulnerabilities. JSON logs: `/tmp/vcom-integrated-audit-full.log`, `/tmp/vcom-integrated-audit-prod.log`.
- `npm pack --dry-run`: 74 files, 49.2 kB package, 210.5 kB unpacked.
- Performance and VcomClient tests now use offline fake OAuth credentials and responses. Request assertions retain endpoint, parameter, dispatch readiness, and write metadata checks. No assertion was removed.
- No live VCOM call was made. Release and independent audit remain pending.

## Re-audit remediation verification

- Status: implementation complete for RA-1 through RA-5. Independent re-audit is pending. This ledger does not claim approval.
- Focused transport and session tests: 2 suites, 98 tests passed. Log: `/tmp/vcom-reaudit-fixed-focused.log`.
- Full `test:ci`: 19 suites, 583 tests passed. Log: `/tmp/vcom-reaudit-fixed-test-ci.log`.
- `typecheck`, `lint`, `format:check`, `build`, and `test:smoke-script` passed. Logs: `/tmp/vcom-reaudit-fixed-typecheck.log`, `/tmp/vcom-reaudit-fixed-lint.log`, `/tmp/vcom-reaudit-fixed-format.log`, `/tmp/vcom-reaudit-fixed-build.log`, `/tmp/vcom-reaudit-fixed-smoke-script.log`.
- `npm audit` and `npm audit --omit=dev`: zero findings. Logs: `/tmp/vcom-reaudit-fixed-audit-full.log`, `/tmp/vcom-reaudit-fixed-audit-prod.log`.
- Functional offline check: `minute` reaches the API client and a 25-hour span is rejected. js-yaml 4.3.2 CLI `--version`, `--help`, YAML/JSON conversions, legacy `-j`, invalid YAML and invalid arguments pass. The NYC loader reads a YAML fixture. Log: `/tmp/vcom-reaudit-fixed-functional.log`; loader check: `/tmp/vcom-reaudit-fixed-dependency-check.log`.
- The original audit helper assumed a nested js-yaml path. npm deduplicated the compatible 4.3.2 package to the project root. The helper passed after updating its temporary path assumption; no repository test was weakened.

## R1 replay cancellation fix

- Preserved `_dispatchSignal` in the adapter config so Axios errors and 401 replay retain the caller's abort signal. The write adapter still removes only native Axios `signal` and checks the local signal synchronously before dispatch.
- Added real local HTTP POST/PATCH regressions with the production wrapper active. Both assert one API hit and `AbortError` when abort occurs during delayed 401 reauthentication.
- The supplied desired-assertions helper and final boundary helper pass. Red baseline: `/tmp/vcom-replay-fixed-red-http.log`; green HTTP: `/tmp/vcom-replay-fixed-http.log`; boundary: `/tmp/vcom-replay-fixed-boundaries.log`.
- Full gates pass: typecheck, lint, format check, 19 suites / 585 tests, build, and seven smoke-script tests. Logs: `/tmp/vcom-replay-fixed-typecheck.log`, `/tmp/vcom-replay-fixed-lint.log`, `/tmp/vcom-replay-fixed-format.log`, `/tmp/vcom-replay-fixed-test-ci.log`, `/tmp/vcom-replay-fixed-build.log`, `/tmp/vcom-replay-fixed-smoke-script.log`.
- Status: R1 implementation resolved; parent verification pending.

## Final acceptance — 2026-10-20

- Reviewed product commit: `0ed98e7`. All ten original findings and subsequent RA/R1 findings are closed in the offline audit scope. Earlier pending/with-fixes entries above are historical.
- Independent reviewer accepted the other fixes; the parent inspected the final signal-preservation diff and reran the reviewer's unchanged desired-assertion HTTP and boundary scripts. Both exited 0.
- POST and PATCH each hit the local HTTP server exactly once and return AbortError when cancelled during 401 reauthentication. No replay occurs. After-send writes still complete. Microtask cancellation, OAuth isolation, credential cooldown and refresh fallback checks pass.
- Evidence: `/tmp/vcom-parent-final-http.log`, `/tmp/vcom-parent-final-boundaries.log`; reviewer findings: `/tmp/vcom-reaudit-final-2026-10-20.md`.
- Full verification: 19 suites / 585 tests; seven offline smoke tests; typecheck, lint, formatting and build pass. Full and production dependency audits report zero findings on the checked dependency tree.
- This is offline acceptance, not live VCOM production verification. Live smoke, merge and publication remain separate outstanding steps.
