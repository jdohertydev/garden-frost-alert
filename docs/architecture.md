# Architecture and design decisions

## Components

| Component | Responsibility |
|---|---|
| Apps Script time trigger | Approximate hourly execution |
| Open-Meteo API | Current and hourly air-temperature forecast |
| Forecast parser | Rejects incomplete, stale or non-numeric inputs; summarises next 24 hours |
| Decision function | Determines whether to warn, escalate, clear or do nothing |
| Script properties | Private configuration, persistent alert state and report/failure markers |
| MailApp | Plain-text and HTML email |
| Google Sheets | Timestamped activity and administrator report inputs |
| Script lock | Limits overlapping executions |

## Alert rules

A warning is possible when the current/next-24-hour minimum is at or below 3°C. A new warning is deferred until midday unless that threshold is expected within six hours. While a warning is active, escalation occurs on crossing 0°C or −5°C from above, or a drop of at least 2°C from the last alerted minimum. An all-clear requires both the current and minimum forecast temperature to exceed 4°C for two consecutive successful checks. A failure resets the warm-check count.

These are configurable-in-code heuristic thresholds chosen for a garden reminder, not a validated frost prediction model.

## Reliability

Forecast retrieval retries up to three times. Forecast validation rejects missing hourly points and stale current data. The trigger checks that the log is available before sending a notification. State and log entries persist between executions. An administrator error email is throttled to roughly once per day while failures continue; a subsequent successful run attempts a recovery message. A weekly report is attempted on the first successful Monday check from 09:00 local time.

## Privacy

Configuration is held in Apps Script script properties, not committed source. Only trusted project editors should have access: editors can access script properties. The spreadsheet is private by default. The forecast provider receives the configured coordinates. The email service receives the configured addresses. Never publish the generated spreadsheet, live logs, email headers or real configuration.

## Trade-offs

A managed scheduler and spreadsheet were selected over a separately hosted server or database to minimise maintenance and avoid paid infrastructure for this small personal use case. A single script keeps setup approachable but couples orchestration and messaging. Google and weather-provider availability, quotas and terms remain external dependencies. There is no separate uptime monitor, durable message queue or transactional outbox.
