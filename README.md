# CSM Case Dashboard — iOS (Safari Web Extension)

A Safari Web Extension for iPhone/iPad that brings the SAP CSM Case Dashboard to
mobile Safari. It is the iOS port of the Chrome extension
[`csm-dashboard-ext`](../../csm-dashboard-ext) and shares the same web code base:
ITSM case triage plus ONE360 contract, consumption, AI360, and downtime views,
rendered in a popup that reuses the signed-in Safari session.

- **Platform:** iOS / iPadOS 15+ (Safari Web Extension, Manifest V3)
- **Bundle:** `com.sap.csm.CSMDashboard` (app) + `com.sap.csm.CSMDashboard.Extension`
- **Version:** 2.6.17 (`CSMDashboard/Extension/Resources/manifest.json`)
- **Internal use only — SAP CSM Team**

## What it does

The extension talks to SAP backends directly using the cookies of the Safari
session that is already logged in (no separate auth), the same way the Chrome
extension does on desktop.

- **ITSM cases** — look up and aggregate customer cases; BDC/BTP solution-area
  bucketing by `u_app_component` prefix.
- **ONE360** — contracts, monthly consumption, AI360 (Active/Consumed ACV,
  usage traffic), and downtime views. Charts via `chart.min.js`; Excel export
  via `xlsx.mini.min.js`.
- **MCC escalation** and **KBA extraction** helpers.
- **AI Insight** summaries over case content.
- SSO reuse through shared Safari cookies; multi-locale and Fiori dark themes.

Host access is scoped in the manifest to `itsm.services.sap`,
`*.hana.ondemand.com`, `one360.for.sap`, and `reporting.ondemand.com`.

## Architecture

A Safari Web Extension is a small native app shell that hosts the web extension
bundle. There is no custom native UI logic — the dashboard is entirely the web
resources under `Extension/Resources/`.

```
CSMDashboard/                         Xcode project root
├── CSMDashboard.xcodeproj
├── CSMDashboard/                     App shell (SwiftUI)
│   ├── CSMDashboardApp.swift         @main WindowGroup → ContentView
│   ├── ContentView.swift
│   └── Assets.xcassets
└── Extension/                        Safari Web Extension target
    ├── Info.plist
    ├── SafariWebExtensionHandler.swift
    └── Resources/                    ← the actual dashboard (shared with Chrome ext)
        ├── manifest.json             MV3, service_worker: background.js
        ├── background.js             service worker (ITSM/ONE360 fetch, session)
        ├── popup.html                full-screen popup UI
        ├── sidepanel.js / .css       main UI logic + styles
        ├── init-session.js           session bootstrap
        ├── one360-request-profiles.js / one360-datablock-compat.js
        ├── ai360-payload.js / downtime-payload.js / royalty-core.js
        ├── mcc-core.js
        ├── korea-accounts.json       CRM/ERP account map
        ├── chart.min.js / xlsx.mini.min.js
        ├── _locales/ images/
        └── __tests__/                node:test suites (15 files)
```

On iOS the dashboard opens as a full-screen **popup** (tap the `aA`/share menu
in Safari → *CSM Case Dashboard*). On iPad it can sit beside Safari in Split
View.

## Build & deploy

Requires Xcode (project deployment target 15.0; built with a modern SDK) and a
connected iPhone. A **free Apple ID works**, but free provisioning signatures
**expire after 7 days**, so the app must be reinstalled roughly weekly.

**From Xcode (manual):**

1. Open `CSMDashboard/CSMDashboard.xcodeproj`.
2. Select the `CSMDashboard` scheme and your connected device.
3. `⌘R` to build and install.
4. On device: *Settings → Safari → Extensions → CSM Case Dashboard → enable*,
   then grant host permissions.

**Automated (repo owner's workflow):** the `/ios-deploy` skill rebuilds and
installs over the air without Xcode UI, using
`xcodebuild -allowProvisioningUpdates build` followed by
`xcrun devicectl device install app`. It re-signs within the 7-day window so the
app keeps opening. See that skill for the device UDID and signing identity.

## Tests

The web logic is covered by pure `node:test` suites (no browser needed):

```bash
cd CSMDashboard/Extension/Resources
node --test __tests__/            # run all
node --test __tests__/one360-pure.test.js   # single file
```

Suites: `one360-pure`, `one360-account-cache-pure`, `one360-session-ttl-pure`,
`ai360-payload`, `downtime-payload`, `consumption-monthly`, `royalty-core`,
`ai-insight`, `kba-extract`, `mcc-popup-source`, `itsm-sso-pure`, `opp-pure`,
`search-unified-account-merge`, `source-entry-pick`,
`empty-cache-cases-reentry`.

## Relation to the Chrome extension

`Extension/Resources/` is kept in sync with `csm-dashboard-ext`'s `sidepanel/`
web code. Component/solution-area filters and ONE360 request profiles are
mirrored between the two; changes to shared logic should be applied to both.

## Further docs

- [`SETUP.md`](./SETUP.md) — detailed Xcode setup
- [`QUICKSTART.md`](./QUICKSTART.md) — quick start
- [`CONVERSION_SUMMARY.md`](./CONVERSION_SUMMARY.md) — Chrome → Safari conversion notes
- [Apple: Safari Web Extensions](https://developer.apple.com/documentation/safariservices/safari_web_extensions)

## Author

WooSuk Jung — SAP CSM Team
