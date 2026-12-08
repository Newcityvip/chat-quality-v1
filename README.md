# Service Quality V1.2.2

Service Quality is a human-led Quality Assurance & Coaching workspace for small support teams. GitHub Pages hosts the interface, Google Apps Script authenticates requests and owns the workflow, and a private Google Sheet stores records. The Apps Script-hosted interface uses the same UI through its native bridge.

## Sign in

Open [Service Quality](https://newcityvip.github.io/chat-quality-v1/) to sign in. Enter your case-insensitive username and your existing personal access key. The original administrator gets `admin` and the account named Hossain gets `hossain` on an unmigrated V1 workbook. Ask the administrator for your username if unsure.

Administrators issue usernames and newly generated keys privately. Copy a newly issued key when it is shown. The app uses the access key only to create a session. It keeps the short-lived session token in this tab’s session storage. Deactivation blocks requests immediately. Rotating a key revokes its predecessor and preserves the account’s active status. Administrators manage another account’s access from Settings.

## Daily workflow

1. Export ICX metadata as UTF-8 CSV or TSV, including Session ID, Conversation URL, Assignee and Conversation Status. Include Team and Created at for reporting and follow-up. Omit customer identifiers, contact fields and transcripts. Check tags and other metadata for personal information. Keep session IDs stable and globally unique. Use links from your authorized ICX workspace.
2. Drop the file into **Import chats**. Check the total, eligible chats, unassigned chats, status exclusions, duplicates, invalid rows, and eligible chat counts by staff. Imports accept files up to 25 MB and send up to 500 chats per request. The server checks duplicates again while writing. Completed batches remain committed if a later batch fails.
3. In **Assign reviews**, pick an active reviewer, narrow the eligible pool and confirm random or targeted assignments. Random sampling draws across staff buckets. Reviewers open the original chat from their queue.
4. Evaluate manually. The default rubric has nine criteria and totals 100 points. Pass earns full weight, Partial earns half and Fail earns zero. N/A removes that weight from the denominator. Partial, Fail and N/A need evidence or a reason. Critical failures require separate evidence. Record redacted excerpts or timestamps. Recognize effective Bangla or Banglish communication and assess the agent’s actions in context.
5. Submit for approval. A manager can decide another person’s review. An administrator can also decide their own under the existing pilot rule. Returning a review keeps the original decision and places a new pending assignment in the queue. Approved random reviews feed routine QA metrics. Approved targeted reviews have a separate average. A dash indicates a missing score. The dashboard filters by chat import date and QA Reports filters by submission date.
6. Assign coaching from an approved review. **Due soon** covers today through seven days ahead in Asia/Colombo. Closing requires a human-entered outcome and a later approved review for the same staff member. The conversation must have started after coaching was assigned. The imported start time needs a timezone or UTC offset, for example `2026-12-07T15:00:00+05:30`. Keep coaching open and obtain an eligible follow-up if the source timestamp cannot establish chronology.

## V1.2.2 ICX export compatibility

Upload the original UTF-8 ICX export or use the existing [CSV template](docs/example-import.csv). Native ICX requires `session_id`, `conversation_link`, `assignee_name`, and `conversation_status`. The importer also maps `workspace_name`, `bot_name`, `team_name`, `tag_names`, `created_at`, `assigned_at`, `first_response_time`, `closed_at`, and supported close and CSAT fields. Only allowlisted columns are sent to Apps Script. Keep personal information out of supported metadata fields as well.

Preview categories are mutually exclusive. Unassigned records and records outside Closed, Resolved, and Completed are skipped. Duplicate counts include previously imported IDs and repeats within the file. Staff coverage counts unique eligible chats by assignee.

Time values are kept as exported. Calendar timestamps and durations with explicit units are identified separately. Bare numbers and clock-only values are shown as supplied because the export may provide neither a unit nor a timezone. For coaching follow-ups, the existing requirement for a verifiable start timestamp with an offset still applies.

For an existing V1.2.1 deployment, the V1.2.2 importer is a frontend-only update. Publish the approved GitHub Pages revision, or update the deployed **Index** HTML to match when using the Apps Script-hosted frontend.

## V1.2.1 session recovery

Refreshing the same tab rechecks the current session and restores the authorized page, filters, open evaluation or report, Settings section, and scroll position where practical. Sessions expire after eight hours without an authenticated request or 24 hours from sign-in, whichever comes first. Signing out revokes the current token. Deactivation and key rotation revoke all sessions for that account.

In an open evaluation, ratings and structured choices save in the tab automatically. To recover free-text evidence, reasons, and feedback, check **Save redacted notes in this tab**. Keep transcripts, personal information, and credentials out of notes. The app omits text with recognizable sensitive patterns. This check cannot identify every name, identifier, or pasted excerpt, so review the text before enabling recovery. Drafts are kept in browser tab storage and are restored only for the same account, eligible pending assignment, and rubric version. A confirmed sign-out, discard, or submission clears the applicable drafts. A browser that blocks session storage, clears it, or opens a separate tab may require sign-in again. Browser duplication or a same-origin opener can copy tab storage, and copies of the same token share revocation.

A temporary connection failure keeps the workspace open or shows a retry screen during startup. The app retries workspace reads with bounded backoff. It does not automatically repeat submissions or other writes. If submission confirmation was interrupted, refresh to check whether the server received it. Successful sign-out requires server confirmation; retry when connected if sign-out fails.

## V1.2 changes

- Grouped navigation, dashboard drill-downs, reviewer completion and returned-work shortcuts.
- Evaluation cards with weighted points, inline evidence validation, a live score summary and unsaved-change protection.
- Searchable queue and reports, guided import and assignment, and separate coaching, rubric and audit workspaces.

## V1.1 changes

- Username and key sign-in, additive migration and user management.
- Responsive navigation, Service Quality branding, dashboards, staff coverage and QA reporting.
- Batched import and preview, assignment confirmation, evaluation progress, approval details and authorized CSV export.
- Coaching expectations, comparisons, supervisor comments and follow-up chronology checks.

## Owner deployment

### V1.2.1 rollout for an existing V1.2 installation

1. Review the PR and test in an isolated Apps Script project with a synthetic Sheet using the existing schema and `DB_ID` setup. Record the existing production Apps Script deployment version and Pages commit for rollback.
2. In the production Apps Script project, copy `apps-script/Code.gs` into **Code.gs**. Copy `apps-script/Index.html` into the existing **Index** HTML file if updating the hosted UI as part of this release. Keep the manifest, `DB_ID`, existing `V11_LEGACY_KEY_ONLY` setting, and web app access and execution settings. The release needs no Sheet migration and no new manually configured Script Properties. It manages only its own `SQ_SESSION_` property records.
3. In **Deploy → Manage deployments**, edit the existing web app, select **New version**, and deploy using the existing `/exec` URL. Verify that the old Pages V1.2 login still works. If the hosted HTML was updated, use an administrator and reviewer to verify sign-in, normal reload, hard reload, and manual sign-out there. Test key rotation, deactivation and note recovery in staging.
4. Once the backend is verified and the owner approves release, merge the hotfix PR into `main` and wait for GitHub Pages to publish it. From Pages, verify administrator and reviewer sign-in, refresh on a filtered page, recovery of a redacted draft, and sign-out. Test without changing live QA records.
5. To roll back, revert the Pages frontend to V1.2 first, then point the same Apps Script deployment at the recorded prior version. In a rollback maintenance window, remove only session records whose property names start with `SQ_SESSION_` before any later re-upgrade so pre-rollback tokens cannot be accepted. Preserve `DB_ID` and all other properties.

For an installation still running V1, follow the [V1.1 migration, release and rollback](docs/v1.1-release.md) first.

## Local checks

Run `node --test tests/backend.test.cjs` from the repository root. Run `node --test tests/browser-smoke.cjs` with Playwright and Chromium available. Set `CHROMIUM_PATH` to use a system Chrome executable. Set `QA_SCREENSHOTS` to an output directory and `QA_BASELINE_REF` to the V1 Git reference to capture legacy V1 comparison images. Set `QA_V12_VISUALS` to save populated and empty V1.2 desktop and mobile screenshots. The suites use synthetic data and mocked services.

Keep the two frontends byte-identical by copying `index.html` to `apps-script/Index.html` after interface changes. The favicon resolves relative to the GitHub Pages subpath. The interface embeds artwork from `logo.svg` for compatibility with Apps Script.
