# Audit remediation ledger — 2026-10-20

Source: `/tmp/vcom-audit-complete-2026-10-20.md`, audit of `f5527a3`.
Status: fixes are implemented in this branch. Independent review is pending.

| ID | Priority | Finding | Remediation and evidence | Status |
|---|---|---|---|---|
| SEC-1 | P1 | A cancelled write could continue after waiting for authentication. | Dispatch checks cancellation again after authentication and before sending. Hardening commits: `2975787`, `43fd15a`. | Fixed; independent review pending |
| SEC-2 | P2 | Requests that waited for login could start too close together. | API throttle now reserves the dispatch slot after authentication. Hardening commit: `43fd15a`. | Fixed; independent review pending |
| SEC-3 | P2 | A 401 replay could lose rate-limit headers from the first response. | Response handling records quota and minute headers before the authentication replay. Hardening commit: `43fd15a`. | Fixed; independent review pending |
| SEC-4 | P2 | Redirects could forward API or OAuth credentials. | API and login Axios requests disable redirects with `maxRedirects: 0`. | Fixed; docs now state the limit |
| SEC-5 | P2 | OAuth responses were not subject to the configured size limit. | Login now uses the configured response and request body limits, timeout, and redirect setting. | Fixed; docs now state the limit |
| SEC-6 | P3 | Expired cache entries accumulated without a bound. | `TtlCache` removes expired entries on successful stores and retains at most 500 entries. Tests cover eviction at the default bound, expiry reloads, single-flight and failure eviction behavior. | Fixed; tests pass |
| API-1 | P2 | System bulk rejected the supported `minute` resolution. | Schema and tool description accept `minute`; prompt instructions and API docs state the blue'Log XM/XC firmware requirement and 24-hour bulk cap. | Fixed; independent review pending |
| DEP-1 | P2 | Jest development dependencies had known advisories. | Resolved Jest is 30.5.2 and `@types/jest` is 30.0.0. Both `npm audit` and `npm audit --omit=dev` report zero findings. Resolved `argparse` is 2.0.1 under js-yaml 3.15.2 and 4.3.2; both js-yaml CLI `--help` commands exit 0. | Fixed; no upstream compatibility claim |
| DOC-1 | P3 | README understated smoke calls and quota cost. | README lists expanded calls, returned-ID discovery, variable request cost, environment requirements, and clarifies that skipped checks are unverified. Security and architecture docs now cover cache bounds, dispatch, OAuth limits, redirects, and size caps. | Fixed; independent review pending |
| TEST-1 | P3 | Offline tests did not exercise smoke runner policy. | Seven offline tests exercise mandatory failures, optional 403/404 skips, unexpected errors, invocation count, credential-free injection, missing environment, and exit-code mapping. No live client or credentials are used. | Fixed; 7 tests pass |

## Verification

- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build`, `npm run test:smoke-script`: pass.
- `npm audit`, `npm audit --omit=dev`: 0 vulnerabilities.
- `npm pack --dry-run`: 74 files, 49.2 kB package, 210.5 kB unpacked.
- `npm run test:ci` exits 0 but the local Watchman executable aborts because `libfmt.11.dylib` is missing; Jest prints no suite summary. Log: `/tmp/vcom-postfix-test-ci.log`.
- With Watchman disabled, Jest runs 19 suites: 565 tests pass and 11 fail. Two failures are in `tests/performance.test.ts` and require unset VCOM username/password. Nine are in `src/api/vcomClient.test.ts`: the existing mock/fake-timer expectations do not match the current session dispatch config and login response. These files and the HTTP transport are outside this remediation's ownership. No tests were weakened. Log: `/tmp/vcom-postfix-test-ci-watchman-disabled.log`.
- No live VCOM call was made. Release and independent audit remain pending.
