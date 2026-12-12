# Development log — 12 December 2026

The chronology below is reconstructed from the original session's execution logs and received-message timestamps. Times are UK local time (GMT). This is a retrospective account, not a contemporaneous git history.

| Time | Milestone | Evidence |
|---|---|---|
| Before 12:30 | Discussed requirements, cost, alert threshold, schedule and email design | Conversation; exact start time unavailable |
| 12:30:45 | Initial spreadsheet setup completed | Apps Script execution log |
| 12:31:29 | Weather API connectivity test | Forecast retrieved; no alert sent |
| 12:32:13 | Ten built-in logic assertions passed | Execution log |
| 12:32:37 | Example frost warning received | Inbox receipt |
| 12:36:52–12:38:15 | Example escalation, all-clear and administrator report received | Inbox receipts |
| 12:38–12:50 | Investigated authentication and junk filtering; switched to native Gmail sender | Email headers and test receipts |
| 12:50:46 | Trusted-sender test reached inbox | Header evidence |
| 12:54:05 | Revised short warning received | Inbox receipt |
| Before 12:56 | Intended recipient confirmed test delivery and trusted-sender setup | Manual confirmation |
| 12:56:44 | Live activation logged | Apps Script execution log |
| 12:58:04 | First manual live check recorded as OK, no alert needed | Spreadsheet row |
| After 12:58 | Added administrator to weather distribution list | Reviewed configuration; repeat delivery test not recorded |

**Verified setup-to-live interval: 27 minutes 19 seconds.** The total interactive development time is longer, because the first design discussion predates the setup log. Public documentation and sanitisation were subsequent work.

## What changed and why

### Email delivery
The first sending identity was a non-Gmail address used with a Google account. Received headers showed that authentication for the visible sender domain was not aligned; DMARC and composite authentication failed. Switching to a native Gmail identity produced SPF, DKIM and DMARC passes, but the first message still landed in junk. Adding the sender to the recipients' trusted lists improved delivery; the next tested administrator message was received in the inbox. The intended reader separately confirmed receipt.

This was a tested mitigation for these mailboxes, not a general guarantee of deliverability.

### User experience
The first HTML email showed an embedded chart, hourly temperature table and risk categories. It was technically functional but too detailed for the intended reader. The revised version prioritised a direct instruction, a deadline, and a forecast minimum with its expected time. The activity spreadsheet retained technical information for the administrator.

### Public version
The private deployment remains separate. Personal identifiers and live configuration were removed, and script properties and input validation added. A dependency-free Node.js test harness was created for repeatable offline checks. The public version is a derivative, not the exact deployed file.

## Post-deployment incident and v1.2

The first observed scheduled check failed with HTTP 429 at 13:36:22. A failure email arrived at 13:36:25. The owner registered a replacement provider, configured its key privately, installed the resilience update and ran the live tests. A successful manual live check was recorded at 13:53:07, with recovery email at 13:53:09. The observed failure-to-recovery email interval was 16 minutes 44 seconds. The original 27-minute setup-to-live measurement is unchanged; it does not include this later incident or publication work.

The public test suite grew from 23 to 40 offline cases. See the [incident report](incident-2026-12-12.md) for detailed evidence, unresolved root cause and verification limits.

## Who did what
The project owner supplied the problem, chose the requirements, reviewed the emails, operated Apps Script, configured mailboxes and verified actual results. ChatGPT generated much of the code and suggested testing, troubleshooting and documentation. The owner made the deployment decisions. No claim of independent manual implementation or a formal professional security audit is made.
