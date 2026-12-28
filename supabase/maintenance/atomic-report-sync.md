# Desktop report sync: migration 006

Migration 006 is a database release prerequisite, **not** an application
startup action. Have a database administrator review it and test on an
isolated copy after migrations 001–005. Check any local policies, grants,
triggers and older profile RPCs against the checked-in schema before rollout.
The migration does not backfill reports, employee numbers or previous runs.
The desktop refuses unsafe snapshot writes and shared reservations when the
RPCs are missing; reporting reads and HRS access remain independent.

* The authenticated profile supplies the employee number. Assign or correct
  numbers as a database administrator, not through a desktop manager login.
  Older self-service employee-number changes are blocked. This does not
  create a unique employee-number constraint or merge existing duplicates.
* A one-use desktop ticket pins the Supabase owner, HRS session, date range
  and inventory before retrieving HRS. Only dates actually returned by HRS
  can be reconciled. A stale inventory, ambiguous attribution or unverified
  ownership prevents replacement. No Jira assignment is inferred from a task.
* The database reconciles covered days and records the result in one request.
  A failed write rolls back before the error audit, and an unavailable audit
  rolls back the whole request. A lost response can leave the outcome unknown:
  refresh the snapshot, **do not log the hours a second time**.
* Capacity leases coordinate desktop clients that request them. Release after
  confirmed rejection or verified sync; uncertain saves retain their lease for
  up to 15 minutes. A long outage, historical import, old desktop or external
  HRS edit can still cause an overage. This is not a distributed transaction
  with HRS. Recheck total usage after sync.
* Project totals count each visible report once. Direct rows retain report
  visibility rules; linked shared-task usage follows migration 004. The
  reservation RPC checks all relevant usage without exposing hidden rows.

## Offline validation

Run `node tests/atomic-report-sync.mjs` from the repository root with PGlite
available (or set `PGLITE_MODULE` to its local module path). The test uses a
fresh in-memory database, simulated authenticated roles and synthetic data.
It is not a concurrency test. Before deployment also exercise two real
PostgreSQL connections in a disposable staging database, including a competing
reservation for the last hour and concurrent edits to one person's day.
Check PostgREST schema availability and RLS using test identities. Ensure
the desktop prompts to verify an unknown HRS pairing and refuses an explicit
email mismatch. Keep historical production reports out of the test.
