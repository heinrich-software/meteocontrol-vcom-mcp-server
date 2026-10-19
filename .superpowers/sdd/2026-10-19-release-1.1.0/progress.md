# SDD ledger — plan: docs/superpowers/plans/2026-10-19-release-1.1.0.md
Spec: docs/superpowers/specs/vcom-api-reference-v1.5.md + vcom-api-reference.md; decisions in plan header. Branch feat/release-1.1.0 from 1f63a37.

## Preflight scan
| Pair / Task | Shared | Finding |
|---|---|---|
| T1 → all | RequestOptions/ApiResponse/signal plumbing | later tasks adopt pattern; T1 first — ok |
| T2 → T3-T8 | schemas, CACHE_TTL_MS | produced before use — ok |
| T4/T5 | AnalyticsClient, tools/analytics.ts | T5 may split to insights.ts — ok |
| T3/T4 | inverter PR uses deviceIds from get_devices | consistent naming deviceIds — ok |
| T8 | numericIdSchema from T2 replaces T7(1.0) ticketId rule | ok |
| T9 | descriptions across all tool files | runs after all tools exist — ok |
| T10 | docs, version | last — ok |
Ruling: models — implementers sonnet; T1 review opus (cancellation/cache/quota concurrency); other reviews sonnet; final opus — Eugen opusplan rule — cost if wrong: weaker per-task review.
Ruling: portfolio and device measurements capped at API per-call maxima (5 abbreviations, 10 deviceIds) instead of chunking — response shapes not fully specified, merge would be guesswork — cost if wrong: LLM needs several calls for >5 abbreviations.
Task 1: minor (deferred, fix in final wave): cached GET with pre-aborted signal still starts load (throwIfAborted before getOrLoad, HttpSession.ts:147)
Task 1: minor (deferred): login/refresh await not raced with caller signal (raceAbort in interceptor + before replay)
Task 1: minor (deferred): aborted queued request keeps throttle slot; fully-aborted cached load fills cache (accepted)
Task 1: minor (deferred): cancel logged as API_ERROR/error level and text repeats tool name; isAuthRejection comment says password grant only; quota test calls private method
Task 1: complete (commits 1f63a37..864a0bc, review clean)
Task 2: minor (deferred): enum tests not .options-equality for resolution enums; dateOnly own regex uncommented
Task 2: note → T3+: deviceIdsSchema / abbreviationsPerCallSchema need .describe() with limits at tool level
Task 2: complete (commits 864a0bc..ab743e4, review clean)
Ruling: T3 — appending fix hints to brief-mandated error texts is allowed (LLM usability goal outranks verbatim brief text) — cost if wrong: texts differ from plan.
Task 3: fix round 1/5 (6 addressed, 0 open — shared helpers; deviceType meanings; bulk/status texts; systemKey hints; check helper; commits 41709de..c735659)
Task 3: minor (deferred): trackers/PPC abbreviations list endpoint not visible in extract (tool allows all 8 types)
Task 3: complete (commits ab743e4..c735659, review clean)
Task 4: fix round 1/5 (4 addressed, 0 open — vacuous source test; abbreviation source text; inverter PR response hint; boundary tests; commits ad26add..6e9c1f3)
Task 4: minor (deferred): simulation response hint partial; handler boilerplate repeated (repo-wide pattern)
Task 4: complete (commits c735659..6e9c1f3, review clean)
Task 5: minor (deferred → T9 description review): KPI description "PR targets with PR, availability targets with VFG"; yield projection = long-term monthly, not get_forecast, whole months; savings tree integers / null values
Task 5: complete (commits 6e9c1f3..209b5c9, review clean)
Task 6: minor (deferred → T9): shared span error text lacks fix hint ("split the range or use a coarser resolution") — apply in shared helper; portfolio boundary tests missing
Task 6: complete (commits 209b5c9..ea5a657, review clean)
Task 7: minor (deferred → T10): SECURITY.md:38 input-validation bullet must add alarm datetime filters and alarmId digits rule
Task 7: minor (deferred → T9): severity field lacks .describe; status/severity no max/dedupe
Task 7: complete (commits ea5a657..70ded90, review clean)
Task 8: minor (deferred): no explicit abort-during-include test; 404→null tested only for outage
Task 8: complete (commits 70ded90..2c1c196, review clean)
Task 9: fix round 1/5 (7 addressed, 0 open — get_tickets fields; prompt resolution day; investigate step 5; instructions minute/bulk; span hints canCoarsen; quota hint; name-existence test; commits 99e79e8..9066848)
Task 9: complete (commits 2c1c196..9066848, review clean)
Task 10: minor (deferred): unsourced units kWh/kWp (yield projection) and % (inverter PR) in docs/descriptions; truncated forecast error quotes in API.md/GETTING_STARTED; get_abbreviations bulk note only for basics; ARCHITECTURE "every handler" signal; .env.example/types.ts "system metadata"; package.json/server.json descriptions omit new domains; satellite resolution note lost in GETTING_STARTED
Task 10: complete (commits 9066848..4fa1c61, review clean)
Final review (opus, 1f63a37..4fa1c61): With fixes — 0 Critical, 4 Important (unexecutable unit/aggregation prompt step; docs claim cancelled call returns text; no prompt-injection line in instructions; smoke lacks new endpoints).
Ruling: prompts drop the unit/aggregation check; add get_technical_data nominalPower step for kWp normalization; health check compares the previous full day — tools expose no unit metadata — cost if wrong: less precise guidance.
Ruling: POST/PATCH pass the signal only to local waits (throttle/backoff), not to axios once sent — avoids "ticket created but reported cancelled" — cost if wrong: a cancelled write may still complete after a slow send.
Ruling: include minors: throwIfAborted before getOrLoad; package.json/server.json descriptions; "system metadata" wording; get_forecast title "Get power forecast"; get_ticket_causes text; alarm status/severity max; device bulk filter hint; monthly report systemKey explicit; ARCHITECTURE "every handler".

## Final correction pass (2026-10-19)
- Important 1 resolved: removed unsupported unit/aggregation verification from prompts; prompts use get_technical_data nominalPower for specific-yield normalization; health check compares previous full day; monthly calls pass systemKey to both KPI-target calls.
- Important 2 resolved: docs distinguish GET transport aborts from POST/PATCH local wait cancellation. A sent write can still complete; MCP cancellation may prevent error delivery. POST/PATCH no longer pass AbortSignal to Axios. Existing request-cancellation behavior remains before send and during local waits.
- Important 3 resolved: SERVER_INSTRUCTIONS explicitly treat API content as untrusted data and disallow embedded write authorization.
- Important 4 resolved: smoke script covers representative analytics, portfolio, alarms, tickets, devices and details. IDs come only from returned records; requests use a discovered system, device, abbreviation or ticket; ranges are one day; output contains counts/status only; optional 403/404 are skipped. Live smoke was not run. Added offline ID/skip regression tests.
- Bounded minors resolved: pre-aborted cached GET check; metadata wording; package/server descriptions; forecast title; ticket-cause description; status/severity bounds and deduplication; bulk filter limits; architecture cancellation wording; unit claims removed where unsourced; forecast errors documented fully; satellite minute limitation restored.
- Verification: typecheck, lint, format:check, test:ci (18 suites, 558 tests), build, test:smoke-script (2 tests), npm audit --omit=dev (0 vulnerabilities), npm pack --dry-run (74 files) all pass.
- Remaining limits: write outcome remains unknown to a cancelled caller after the request is sent; live API behavior and smoke results are unverified by design; prompts rely on the model to confirm that measurement values and nominal power are compatible before calculating.
- Commit: `7af73cf fix(release): address final 1.1.0 review findings` (local only; working tree clean).
- Post-commit gates: typecheck, lint, format:check, test:ci (18 suites / 558 tests), build, smoke offline (2 tests), audit (0 vulnerabilities) and pack dry-run (74 files) all pass.

## Independent Astra review follow-up (2026-10-19)
- Important: cancellation could occur during the final `throttle` await and still start POST/PATCH. Added `throwIfAborted(signal)` immediately before the operation; regression tests prove both methods are not called.
- Write behavior retained: POST/PATCH do not pass the signal to Axios. Regression tests prove abort after send does not cancel the in-flight write.
- Important: health and monthly prompts normalized energy using `nominalPower` without checking its value or compatible units. Both now require a positive finite value and independently established compatible units. Otherwise the comparison is explicitly not determinable; no health/underperformance status may derive from it. The prior-full-day simulation comparison has the same compatible-unit guard.
- Regression evidence: targeted suites pass (2 suites, 98 tests); before implementation, both write-send tests and both prompt checks failed (4 failures).
- Release gates: typecheck, lint, format:check, test:ci (18 suites / 564 tests), build, test:smoke-script (2 tests) all pass. Logs: `/tmp/vcom-review2-typecheck.log`, `/tmp/vcom-review2-lint.log`, `/tmp/vcom-review2-format-check.log`, `/tmp/vcom-review2-test-ci.log`, `/tmp/vcom-review2-build.log`, `/tmp/vcom-review2-test-smoke-script.log`.
- ProjectAtlas incremental watcher completed. Live API smoke and release were not performed.
- Follow-up commit pending; branch `feat/release-1.1.0`, plan `docs/superpowers/plans/2026-10-19-release-1.1.0.md`.
