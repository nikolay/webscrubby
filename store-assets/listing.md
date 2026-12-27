# WebScrubby Chrome Web Store Listing Draft

## Store Presence

- Name: WebScrubby
- Chrome Web Store item ID: ebomfpkjnagghkpipgcghjamnpoiekne
- Website: https://webscrubby.com/
- Support email: support@webscrubby.com
- Privacy policy: https://webscrubby.com/privacy.html
- Category: Productivity
- Language: English

## Short Description

Remove tracking parameters from links as you browse and copy cleaner URLs from the context menu.

## Detailed Description

WebScrubby is a small Chrome extension for cleaner links.

WebScrubby cleans common tracking tags from links as you browse or copy them. It recognizes supported redirect links from Facebook, Google, YouTube, LinkedIn, Reddit, and Slack. It also removes referral tags from Amazon product links while keeping language and variant selections.

Features:

- Scrubs common tracking parameters such as UTM tags, click IDs, and newsletter identifiers.
- Adds a right-click menu item: Copy scrubbed link.
- Removes known click IDs and common UTM tags on main-frame GET requests. Some additional tags are removed only from the displayed address after a direct visit.
- Pause automatic cleanup globally or for a site. Copy the current URL from the toolbar.
- Reopen the original link in a paused tab when available.
- Unwraps supported redirect services before removing tracking parameters.
- Runs locally in the browser with bundled rules.

WebScrubby does not include analytics, ads, or a remote WebScrubby server.

## Single Purpose

WebScrubby removes tracking information from navigated and copied URLs.

## Permission Justifications

- `host_permissions` for `http://*/*` and `https://*/*`: inspect and clean link URLs on pages and main-frame navigations.
- `declarativeNetRequest`: remove known unrestricted tracking parameters during browser navigation.
- `webNavigation`: identify direct visits and match cleaned destinations with the original navigation for recovery.
- `storage`: persist preferences locally and keep temporary recovery data and tab pauses in session memory.
- `contextMenus`: add the `Copy scrubbed link` command to link context menus.
- `clipboardWrite`: copy a URL after the user chooses the toolbar or context-menu command.
- `offscreen`: provide the Manifest V3 clipboard helper used by the background service worker.

## Privacy Disclosure

WebScrubby processes URLs, link destinations, and referrer hostnames locally in Chrome. Preferences stay on the device. URLs for recovery stay temporarily in browser session memory per tab. WebScrubby does not transmit this data to a WebScrubby server. Clipboard writes happen only after an explicit copy command. Reporting a problem opens GitHub without attaching the URL.

## Assets

- Extension icon: `assets/icons/icon-128.png`
- Store screenshot source: `store-assets/webscrubby-screenshot-1280x800.svg`
- Store screenshot PNG: `store-assets/webscrubby-screenshot-1280x800.png`
- Store screenshot JPG: `store-assets/webscrubby-screenshot-1280x800.jpg`
- Actual toolbar capture (reference, not store dimensions): `store-assets/webscrubby-popup.png`
- Store package ZIP: generated with `bash scripts/package-extension.sh`
- Privacy policy: `site/privacy.html`
- Terms: `site/terms.html`
