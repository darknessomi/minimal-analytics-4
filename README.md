# Minimal Analytics 4

Host [gtag.js](gtag.js) on your own site and use it as the default entry point for this fork. By default, the script sends events to `https://www.google-analytics.com/g/collect`, matching the upstream collector. Pass a different `server_container_url` to send a measurement ID's events to another collector. The script runs in the browser without fetching code from Google.

## React setup

Use `react-ga4` 3.0.1 and set `gtagUrl` to the URL where you host this fork's `gtag.js`. Each application can use the same file with its own GA4 Measurement ID.

```js
import ReactGA from 'react-ga4';

ReactGA.initialize('G-XXXXXXXXXX', {
  gtagUrl: '/gtag.js',
});

ReactGA.event('demo_click', { value: 1 });
```

`react-ga4` appends the `?id=` parameter to `gtagUrl`. Use `gtagOptions` to set the collector address or options for that ID.

```js
ReactGA.initialize('G-XXXXXXXXXX', {
  gtagUrl: '/gtag.js',
  gtagOptions: {
    server_container_url: 'https://stats.example.com/metrics',
    send_page_view: false,
    track_history: false,
  },
});

ReactGA.send({ hitType: 'pageview', page: '/search' });
```

Set both `send_page_view` and `track_history` to `false` when the application already sends its own page views. The default settings record the initial page view and history changes. The script can also record site searches, 90% scroll depth, outbound clicks, file downloads, and engagement when the page is hidden.

## Collector endpoint

| `gtagOptions.server_container_url` | Event destination |
| --- | --- |
| Omitted | `https://www.google-analytics.com/g/collect` |
| `window.location.origin` | `/g/collect` on the page's origin |
| `https://stats.example.com` | `https://stats.example.com/g/collect` |
| `https://stats.example.com/metrics/` | `https://stats.example.com/metrics/g/collect` |
| `https://stats.example.com/g/collect` | `https://stats.example.com/g/collect` |

To send events through a same-origin proxy, set `server_container_url: window.location.origin` in your browser initialization. Route that site's `/g/collect` to your collector on the server.

The collector receives one event per POST. Read the GA4 Web fields from the URL query string and expect an empty request body. The script sends through Beacon and falls back to an XHR POST when needed.

## Original idarek script

The sections below describe the original `minimal-analytics-4.js` script.

A high-performance, reverse-engineered, privacy-conscious Google Analytics 4 implementation using GA4 web transport directly (rather than the Measurement Protocol). Designed for static websites where speed and transparency are paramount.

For a detailed breakdown of the logic behind this script, read the full article:
👉 **[A very Minimal Google Analytics 4 Snippet](https://dariusz.wieckiewicz.org/en/minimal-google-analytics-4-snippet/)**

---

### ✨ Key Features
* **Full Session Support:** 30-minute inactivity timeouts and cross-tab session persistence using `localStorage`.
* **Accurate Engagement:** Tracks "Average Engagement Time" using incremental lap timers and the Visibility API (Exit Pings).
* **Campaign Attribution:** Captures and persists UTM parameters throughout the session, fixing "Direct" attribution bugs.
* **Outbound Link Tracking:** Automatically records when users leave your site, including the destination URL and link text.
* **Event Delegation:** Uses a single high-performance global click listener instead of looping through DOM elements.
* **Safe Storage:** Built-in `try/catch` safety for `localStorage` to support private/incognito browsing without errors.
* **Zero-Jank Scroll Tracking:** Uses `requestAnimationFrame` to decouple scroll events from layout queries, completely eliminating "forced reflow" layout thrashing penalties in PageSpeed Insights on mobile devices.

### 🚀 Installation
1. Copy the raw code from `minimal-analytics-4.js`.
2. Paste it into the `<head>` or at the end of the `<body>` of your website between `<script>` and `</script>` tags.
3. For the production-ready minified version, check the [Latest Release](https://github.com/idarek/minimal-analytics-4/releases).

### ⚙️ Configuration
The script is designed to be configured at the very top of the file. You do not need to touch the internal logic unless you know what you are doing.

```javascript
const config = {
    tid: "G-XXXXXXXXXX", // Your GA4 Measurement ID
    timeout: 1800000,    // Session timeout (default 30 mins)
    ext: ["pdf", "zip", "docx", ...], // File extensions to track as downloads
    searchKeys: ["q", "s", "search", "query", "keyword"] // URL parameters that identify a site search
};

const debug = false; // Change to true to see hits in GA4 DebugView
```

### 📊 What it Tracks

#### Events

| Event | Trigger | Parameters Captured |
| --- | --- | --- |
| `page_view` | Initial page load | `dl` (URL), `dt` (Title), `dr` (Referrer), `_p` (Page ID) |
| `session_start` | First hit of a new session | `_ss: 1`, `sid` (Session ID), `sct` (Session Count) |
| `first_visit` | First time a user is seen | `_fv: 1` |
| `user_engagement` | Tab closed or hidden (Exit Ping) | `_et` (Engagement time in ms), `seg: 1` |
| `scroll` | User reaches 90% depth | `epn.percent_scrolled: 90` |
| `file_download` | Click on configured extensions | `ep.file_name`, `ep.file_extension`, `ep.link_url` |
| `click` | Outbound link clicked | `ep.link_url`, `ep.link_text`, `ep.outbound: true` |
| `view_search_results` | URL contains search queries | `ep.search_term` |

#### Global Parameters (Sent with every hit)

These parameters ensure your data is accurately categorised in GA4 reports.

| Parameter | Name | Description |
| --- | --- | --- |
| `cid` | Client ID | Unique ID stored in `localStorage` to identify returning users. |
| `sid` | Session ID | Identifies the current 30-minute session window. |
| `sct` | Session Count | Number of sessions the user has started on your site. |
| `seg` | Session Engaged | Set to `1` if the user stays >10s or performs an interaction. |
| `sr` | Screen Resolution | The user's screen size in logical pixels. |
| `ul` | Language | The browser's primary language setting. |
| `cs`, `cm`, `cn` | UTM Attribution | Source, Medium, and Campaign name (persisted for the whole session). |

### 🛡️ Privacy & Ad-Blockers

#### GDPR & Cookie Consent

While this script does not use traditional HTTP `cookies`, it does utilise `localStorage` to persist the Client ID (`cid`) and Session ID (`sid`). Under the ePrivacy Directive (UK/EU), this is classified similarly to a cookie. Ensure you integrate this script with your consent banner to only load **after** a user has granted analytics consent.

#### Bypassing Ad-Blockers (Masking)

By default, privacy extensions may block requests to `google-analytics.com`. If you want to prevent data loss, you can use a "200 Rewrite" on hosts like Netlify or Cloudflare to proxy the request through your own domain. Full instructions for this masking technique are available in the [main article](https://dariusz.wieckiewicz.org/en/minimal-google-analytics-4-snippet/).

### 🛠️ Developer Notes

* **Variable Leakage:** The entire script is wrapped in an IIFE to prevent global scope pollution.
* **Page ID (`_p`):** Unique per page load, ensuring event consistency within a single session.
* **Screen Resolution:** Reports resolution in logical pixels for accurate cross-device data.
* **Capture Phase Listening:** The global click listener operates on the capture phase (`true`) rather than the bubble phase. This ensures outbound and download clicks are reliably recorded even if the website uses heavy UI frameworks that aggressively utilise `event.stopPropagation()`.
* **Scroll Performance:** Scroll calculations are throttled using `requestAnimationFrame`. This prevents synchronous layout recalculations when the mobile address bar resizes the viewport, keeping the script highly performant without altering tracking semantics.

### 📦 Production Deployment

To keep your site's performance at its peak, it is recommended to use a minified version of the script.

I use the [Taco de Wolff Minifier](https://go.tacodewolff.nl/minify) to compress the raw code. This removes comments and whitespace while preserving the logic, ensuring the smallest possible footprint for your production environment.

### 📜 Gist Repository

This project was started on Gist before moving to a dedicated GitHub repository. Historical versions are available on the [original Gist](https://gist.github.com/idarek/9ade69ac2a2ef00d98ab950426af5791).

### ⚖️ License

This project is licensed under the **MIT License** - see the [LICENSE](LICENSE) file for details.
