# Testing and evidence

## Original private installation

| Check | Outcome |
|---|---|
| Spreadsheet creation | Confirmed |
| Live Open-Meteo connectivity | Successful; forecast returned |
| Built-in decision logic | 10 assertions passed |
| Example warning, escalation, all-clear | Messages received in administrator mailbox |
| Example weekly report | Received; disabled state and zero live checks were expected |
| Original sender authentication | Failed alignment checks; junk delivery |
| Native Gmail sender authentication | SPF, DKIM and DMARC passed; first message still went to junk |
| Trusted-sender mitigation | Subsequent administrator test received in inbox |
| Simplified HTML warning | Received and reviewed |
| Intended reader delivery | Confirmed by project owner |
| Activation and trigger | One time-based trigger shown in Apps Script |
| Manual live check | OK recorded in spreadsheet; no warning warranted |

The sample alerts used synthetic cold temperatures, not real frost events. No private messages, raw headers or location-specific forecast records are included here.

## v1.2 private incident and recovery

The first observed unattended v1.1 execution failed with HTTP 429; the ERROR log and failure email were verified. A live WeatherAPI connectivity test and the later location/freshness test succeeded. The upgraded manual live check was recorded as OK and the recovery email arrived. See the [incident report](incident-2026-12-12.md).

## Public sanitised code

Run from the repository root:

```sh
node --test tests/logic.test.cjs
```

Local v1.2 result: **40 passed, 0 failed, 0 skipped.** The original 23 cases were retained and 17 were added. The original ten-assertion suite and new six-assertion provider suite each execute within one test case; counts overlap.

Coverage includes threshold boundaries, repeated-warning suppression, escalation, warm-check confirmation, morning deferral and imminent-risk override, configuration validation, test versus live routing, message wording, and complete, stale or missing forecast inputs. New tests cover primary success, HTTP 429 fallback, dual failure and secret-safe errors, geographic distance, invalid coordinates, primary response normalisation, timezone mismatch, stale/future current timestamps, missing key, mocked transport rate limits, invalid JSON and correct source attribution. Google mail, properties and transport are mocked. No real email or HTTP request is made by this suite.

## Not yet established after v1.2

- First unattended v1.2 hourly execution and scheduled Monday report.
- Real-provider automatic fallback and continued free-plan access after the WeatherAPI trial.
- Real frost warning, escalation and subsequent all-clear under live cold-weather conditions.
- Repeat delivery to both recipients after expanding the distribution list.
- Full end-to-end deployment of the sanitised public variant.
- Live dual-provider failure and recovery, concurrent trigger behaviour, quota exhaustion and delivery failure. The original single-provider failure and subsequent manual recovery were verified.
- Long-term reliability, daylight-saving boundaries and independent verification of the forecast's accuracy.

No coverage percentage is claimed. The offline suite does not exercise every orchestration or integration path.

## Known risks

A successful MailApp call is not proof of inbox delivery. A system-wide Google outage or exhausted quota can also prevent the failure notification. Email sending and state/log writes are not transactional; partial failures may produce inconsistent records or duplicate notifications. Trigger timing is approximate. The forecast uses air temperature rather than actual leaf or soil temperature. Providers can disagree or both fail. Location and timestamp validation do not prove accuracy at the garden. Use this as a supplementary reminder only.
