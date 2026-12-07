# Service Quality V1.1

Service Quality is a human-led Quality Assurance & Coaching workspace for small support teams. GitHub Pages hosts the interface, Google Apps Script authenticates requests and owns the workflow, and a private Google Sheet stores records. The Apps Script-hosted interface uses the same UI through its native bridge.

## Sign in

Open [Service Quality](https://newcityvip.github.io/chat-quality-v1/) after the owner publishes V1.1. Enter your case-insensitive username and your existing personal access key. The original administrator gets `admin` and the account named Hossain gets `hossain` on an unmigrated V1 workbook. Ask the administrator for your username if unsure.

Administrators issue usernames and newly generated keys privately. Copy a newly issued key when it is shown. The app keeps sign-in credentials in tab memory. Deactivation blocks requests immediately. Rotating a key revokes its predecessor and preserves the account’s active status. Administrators manage another account’s access from Settings.

## Daily workflow

1. Export ICX metadata as UTF-8 CSV or TSV, including Session ID, Conversation URL, Assignee and Conversation Status. Include Team and Created at for reporting and follow-up. Omit customer identifiers, contact fields and transcripts. Check tags and other metadata for personal information. Keep session IDs stable and globally unique. Use links from your authorized ICX workspace.
2. Drop the file into **Import chats** and check excluded statuses, invalid rows and duplicates. Imports send up to 500 rows per request and the server checks duplicates while writing. Completed batches remain committed if a later batch fails.
3. In **Assign reviews**, pick an active reviewer, narrow the eligible pool and confirm random or targeted assignments. Random sampling draws across staff buckets. Reviewers open the original chat from their queue.
4. Evaluate manually. The default rubric has nine criteria and totals 100 points. Pass earns full weight, Partial earns half and Fail earns zero. N/A removes that weight from the denominator. Partial, Fail and N/A need evidence or a reason. Critical failures require separate evidence. Record redacted excerpts or timestamps. Recognize effective Bangla or Banglish communication and assess the agent’s actions in context.
5. Submit for approval. A manager can decide another person’s review. An administrator can also decide their own under the existing pilot rule. Returning a review keeps the original decision and places a new pending assignment in the queue. Approved random reviews feed routine QA metrics. Approved targeted reviews have a separate average. A dash indicates a missing score. The dashboard filters by chat import date and QA Reports filters by submission date.
6. Assign coaching from an approved review. **Due soon** covers today through seven days ahead in Asia/Colombo. Closing requires a human-entered outcome and a later approved review for the same staff member. The conversation must have started after coaching was assigned. The imported start time needs a timezone or UTC offset, for example `2026-12-07T15:00:00+05:30`. Keep coaching open and obtain an eligible follow-up if the source timestamp cannot establish chronology.

## V1.1 changes

- Username and key sign-in, additive migration and user management.
- Responsive navigation, Service Quality branding, dashboards, staff coverage and QA reporting.
- Batched import and preview, assignment confirmation, evaluation progress, approval details and authorized CSV export.
- Coaching expectations, comparisons, supervisor comments and follow-up chronology checks.

## Owner deployment

See [V1.1 migration, release and rollback](docs/v1.1-release.md) for backups, backend-first rollout, role checklists and limitations.

## Local checks

Run `node --test tests/backend.test.cjs` from the repository root. Run `node --test tests/browser-smoke.cjs` with Playwright and Chromium available. Set `CHROMIUM_PATH` to use a system Chrome executable. Set `QA_SCREENSHOTS` to an output directory and `QA_BASELINE_REF` to the V1 Git reference to capture comparison images. The suites use synthetic data and mocked services.

Keep the two frontends byte-identical by copying `index.html` to `apps-script/Index.html` after interface changes. The favicon resolves relative to the GitHub Pages subpath. The interface embeds artwork from `logo.svg` for compatibility with Apps Script.
