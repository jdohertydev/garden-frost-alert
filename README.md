# Garden Frost Alert

A small AI-assisted software project that turns a weather forecast into a practical action: **protect vulnerable garden plants before frost becomes a risk.**

Built in a single interactive session on 12 December 2026 using JavaScript, Google Apps Script, WeatherAPI.com, Open-Meteo and Google Sheets.

## v1.2 — resilience update

The first observed unattended check failed with HTTP 429 from the original provider. A new primary provider, automatic fallback and location/freshness validation were introduced. Recovery was verified by a manual live check and an administrator email, **16 minutes 44 seconds after the failure notification**. See the [incident report](docs/incident-2026-12-12.md) for the evidence, cause uncertainty and remaining limitations.

## What it does

- Checks the next 24 hours of forecast air temperatures approximately once an hour.
- Tries WeatherAPI first and Open-Meteo as a backup; rejects incomplete, stale or geographically mismatched data.
- Warns when temperatures are predicted to reach 3°C or below, with a midday notification policy and an urgent exception.
- Avoids sending the same warning repeatedly; issues an update if the forecast gets materially colder.
- Sends an all-clear after two consecutive warmer checks.
- Records checks in a private spreadsheet and sends the administrator a weekly health report, plus failure and recovery messages.

### Example alert

> **Frost expected**
>
> Please cover vulnerable outdoor plants before Saturday at 6 pm.
>
> **Lowest expected temperature: −1.4°C**
>
> Sunday at 2 am.
>
> Another email will let you know when the frost risk has eased.

Illustrative values only, not a current forecast. See [example messages](docs/demo.md).

## How it was built

The initial need was personal: a family member wanted a simple reminder, not another weather dashboard. I defined the requirements, reviewed the proposed behaviour, ran the Google Apps Script functions, configured the accounts and checked the actual emails. ChatGPT helped generate and revise the JavaScript, design the alert rules, troubleshoot email authentication, and prepare the test suite and documentation.

This was **AI-assisted development, not a claim that I wrote every line independently**. The project demonstrates requirements gathering, iterative testing, deployment and troubleshooting.

The recorded interval from initial spreadsheet setup (12:30:45) to the first verified live check (12:58:04) was **27 minutes 19 seconds**. Initial discussion and design occurred before that interval; the precise total duration was not recorded. Preparing this public version was additional work.

One important change: the original email contained a graph and detailed hourly readings. After reviewing it, I decided the recipient would benefit from a shorter message that prioritised what to do and when. Another real setback was junk-mail filtering; moving to a native Gmail sending account and adding it to trusted senders resolved delivery in the tested inbox.

See the [development log](docs/development-log.md) and [testing record](docs/testing.md) for evidence and limitations.

## Architecture

```mermaid
flowchart LR
    T[Hourly Apps Script trigger] --> F[WeatherAPI primary]
    F -->|Valid data| D[Evaluate frost risk]
    F -->|Failure or invalid data| B[Open-Meteo backup]
    B -->|Valid data| D
    B -->|Both fail| A[Administrator email]
    S[(Script properties: alert state)] <--> D
    D -->|State change| E[Email recipients]
    D --> L[(Private Google Sheet)]
    D -->|Health or failure| A[Administrator email]
```

[Architecture and design decisions](docs/architecture.md)

## Run the offline tests

Requires Node.js 18 or newer. No external packages, Google account, API calls or real email delivery are needed.

```sh
node --test tests/logic.test.cjs
```

The sanitised v1.2 version passed **40 offline test cases** locally (23 original plus 17 new). The built-in ten-assertion alert suite and six-assertion provider suite each run within one test case; these counts overlap. The test suite mocks transport and email and does not prove live fallback.

## Set up your own instance

1. Create a new project at [Google Apps Script](https://script.google.com/).
2. Copy [src/Code.gs](src/Code.gs) into its script editor.
3. Under Project Settings → Script properties, set these values privately:

| Property | Value |
| --- | --- |
| WEATHER_RECIPIENTS | Your own comma-separated recipient addresses |
| ADMIN_EMAIL | Your own administrator address |
| LATITUDE | Your chosen location's latitude |
| LONGITUDE | Your chosen location's longitude |
| TIME_ZONE | An IANA time zone, e.g. Europe/London (default); must match the primary provider's location timezone |
| WEATHERAPI_KEY | Your private API key from [WeatherAPI.com](https://www.weatherapi.com/); never commit or share it |

4. Run `setupProject` to create the private activity spreadsheet and grant the required Google permissions. Live sending remains disabled on a new instance.
5. Run `testWeatherAPIConnection` (primary only), `testWeatherConnection`, `testAlertLogic` and `testProviderSwitching`. Do not publish the private connectivity logs.
6. Run `sendSampleEmail`, `sendSampleEscalation`, `sendSampleAllClear` and `sendSampleHealthReport` to preview messages in the administrator's inbox.
7. With recipients' consent, run `testDeliveryToRecipients`. Confirm that the clearly labelled test arrives in their inbox.
8. Run `activateSystem`, verify the hourly trigger, and run `hourlyCheck` once. This last step can send a real warning.
9. Check the spreadsheet and later verify an unattended scheduled execution.

Run `deactivateSystem` under the trigger owner's account to stop the schedule. Do not install multiple copies of the trigger from different accounts.

## What is and is not proven

The original private installation completed a real forecast request, recorded a successful manual live check and sent example emails to real intended recipients. The first observed unattended execution failed with HTTP 429; the failure email and subsequent v1.2 manual recovery were verified. A genuinely cold-weather event, unattended v1.2 execution, real-provider fallback and post-trial API access remain unverified. The sanitised public version has been tested offline but has not itself been deployed to a fresh Google account.

This is a personal prototype, not a guaranteed frost-warning service. Forecasts can be wrong, ground temperatures can differ from air temperatures, and Google services and email delivery have limits. The original installation had no paid infrastructure; free-tier eligibility and quotas may change.

## Privacy and scope

This repository is a sanitised derivative of the working private script, not a dump of the live deployment. Real addresses, exact coordinates, personal names, private URLs, message headers and activity records are omitted. Configuration is supplied through private script properties. The public code adds input validation and generalises the email wording; it is not byte-for-byte identical to the deployed script.

Resources: [WeatherAPI documentation](https://www.weatherapi.com/docs/), [WeatherAPI pricing](https://www.weatherapi.com/pricing.aspx), [Open-Meteo](https://open-meteo.com/), [Apps Script](https://developers.google.com/apps-script), [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas).

Released under the [MIT License](LICENSE). External services remain subject to their own terms.
