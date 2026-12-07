# Service Quality — Chat Quality & Coaching V1

A human-led QA system for small support teams. No AI, database subscription, external library, or server required. The site is a static HTML/CSS/JS frontend; Google Apps Script handles access control, writes, scoring, and routing; a private spreadsheet holds the data. GitHub Pages hosts only application code.

## Setup (new, isolated system)

1. Create a **new private Google Sheet**, e.g. Service Quality QA V1. Do not connect or modify existing staff workbooks. Keep Sheet sharing restricted to the owner and trusted administrators. Anyone with edit access to the sheet can bypass the portal and must be trusted.
2. In Extensions → Apps Script, replace Code.gs with `apps-script/Code.gs`. Add an HTML file named **Index** and paste `apps-script/Index.html`. Enable the manifest in Project Settings and use `apps-script/appsscript.json` (or set timezone Asia/Colombo and V8 manually).
3. From Apps Script editor select and run `setupDatabase_` once, grant required Sheets permissions and copy the initial admin key from Execution log. Keep it private; do not paste it in a repository, screenshots, or chats. The function creates eight tabs and an initial rubric. Re-running it does not regenerate the key.
4. Deploy → New deployment → Web app → execute as **Me** → who has access: **Anyone** (for cross-origin Pages mode). This is an anonymously reachable endpoint, NOT an anonymously accessible database: every data operation requires an individual high-entropy access key validated server-side. If your organization disallows this mode, stop; use a restricted deployment and the Apps Script-hosted interface, if permitted. Copy the trusted deployment URL ending in /exec.
5. Test the Apps Script URL directly: paste the admin key, sign in, create a reviewer key, and sign in as the reviewer in a separate browser. Neither key belongs in source control.
6. Create a **new GitHub repository**, e.g. chat-quality-v1, and upload the repository contents. If using free GitHub Pages on a public repository, include only this generic source and synthetic fixtures. Never upload customer data, keys, private transcripts, or actual export files. Enable Settings → Pages → Deploy from a branch → main → /(root). Open the Pages URL and sign in using your trusted Apps Script /exec URL and key. 
7. If the Pages browser request is blocked by CORS, redirects, or organizational settings, open the Apps Script /exec URL directly. It serves the same UI and uses native google.script.run rather than cross-origin fetch. Do not weaken access controls to resolve CORS. Verify both modes before live data.
8. In Settings, create reviewer and manager accounts. Privately distribute each key. Revoke or rotate any lost key. Administrator can approve own work only as an explicit exception for a single-person pilot; otherwise use a separate manager.

## Pilot workflow
- Use the fictional `docs/example-import.csv` to test first. No data from the actual ICX export has been provided.
- Export Conversations, select Session ID, Conversation URL, Assignee, Conversation Status, Team, Bot, Workspace, Tags, Closed by, Close role, Created at, Assigned time, First Response Time, Closed time, CSAT. Leave personal information unchecked. CSV/TSV UTF-8 only; XLSX must be converted. Import up to 500 rows at a time. Only Closed, Resolved, Completed statuses are supported; confirm exact real export values before use. Session IDs must be stable and globally unique across workspaces; if not, adjust composite identity before import. Staff names are taken directly from Assignee, not yet mapped to a canonical employee ID.
- Import preview excludes nonclosed rows; server rejects invalid HTTPS URLs/missing staff and skips duplicates. Raw timing and CSAT retained without unsupported conversions. Confirm all actual URLs belong to your authorized ICX service; source website enforces its own access.
- Assign random reviews balanced across staff buckets or targeted reviews selected by session ID. Reviewers only see their assignments (and own reports).
- Open original chat in a separate tab and assess complete evidence. Score calculated server-side: Pass=100%, Partial=50%, Fail=0%; N/A excluded from denominator and needs a reason. Critical error is separate; no automatic salary/KPI penalties. Only enter redacted excerpts/timestamps and avoid storing any raw customer identifiers or credentials.
- Submit; manager/admin approves or returns with a required note. Returned review remains in history and a fresh assignment is created. Reports separate random from targeted and show approved results only on overview.
- Create coaching from approved review, close using a later approved review for same assignee and an improvement note. Reviewer must manually verify that the underlying chat happened after coaching and is relevant; V1 validates review chronology, not chat timestamp.
- Rubric settings create new versions. Existing evaluations store their original criteria and weights. If rubric changes while a form is open, reload the form before submitting.

## Deployment checks & limitations
- Run `node --test tests/backend.test.cjs`. Tests use a local Google Apps Script mock, not live Google services.
- Optional browser smoke test: install Playwright and Chromium, then `node tests/browser-smoke.cjs` (set CHROMIUM_PATH if using system Chrome). The delivered browser test is not confirmed in this execution environment because no usable Chromium binary was present.
- Live Sheets, Apps Script authorization and CORS not verified. Confirm 2 users, import test, score, approve, coaching, key rotation and mobile layout. Ensure a wrong key cannot load data and one reviewer cannot see another's assignment. Start with fictional data only.
- Suitable for a small pilot. Calls read sheet data and lock writes globally; check Apps Script quotas before expanding. No public user registration, no external CDN scripts, no stored browser keys, no raw transcript ingestion, no AI. Keys are bearer credentials, not MFA; an endpoint can receive unauthenticated traffic and exhaust quotas even with authentication. Keep endpoint private from unnecessary distribution; use organizational security review before real staff or customer metadata.
- No staff self-service/appeals, reviewer calibration workflow, KPI exports or automated scheduling yet. Managers have organization-wide QA access, not per-team scoping. No formal reporting window filters yet; the dashboard reports all loaded data. Use a separate pilot workbook and controlled roster. Evidence text is human-entered and must be redacted; organization is responsible for data retention and permissions.
- No external integrations are changed. No paid plan needed within free-service quotas, but GitHub Pages eligibility and Apps Script deployment settings depend on the account. Keep backups and version changes in Git; Apps Script deployments must be updated separately.

## Files
- index.html — GitHub Pages UI
- apps-script/Code.gs — Google Apps Script API and Sheet setup
- apps-script/Index.html — identical Google-hosted fallback UI
- apps-script/appsscript.json — manifest
- docs/example-import.csv — synthetic data for setup
- tests/backend.test.cjs — mocked end-to-end server checks
- tests/browser-smoke.cjs — mocked browser workflow
