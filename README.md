# WebScrubby

[Add to Chrome](https://chromewebstore.google.com/detail/webscrubby/ebomfpkjnagghkpipgcghjamnpoiekne)
| [Website](https://webscrubby.com/) | [Privacy](https://webscrubby.com/privacy.html)

WebScrubby cleans common tracking tags from links without a remote service.
Requires Chrome 116+. Load the repository root from chrome://extensions in developer
mode, or extract a release ZIP and load its directory. No build is required.

## Controls

- Right-click a link and choose **Copy scrubbed link**, or copy the current URL
  from the toolbar. An exclamation badge indicates a context-menu copy failure.
- Pause automatic cleanup globally or on a site (including subdomains). Explicit
  copying still works. Pausing does not undo requests already made.
- When the original is available for the current destination, open it in a new
  paused tab. Resume from the popup or close that tab. Recovery is best effort:
  browser redirects, very long URLs and previously opened pages may have no
  matching original. The original URL can contain tracking or private data.
- Report problems via the popup. No URL is attached automatically.

## Behavior and limits

- Chrome dynamic rules handle a high-confidence list of exact keys on main-frame
  GET requests only. Common UTM names are expanded from the prefix database.
  Known signature markers and paused sites take precedence.
- The content script cleans eligible anchor clicks and restores the href afterward.
  The browser owns navigation, modifiers, targets and referrer policy. Outbound
  links on YouTube suppress its page handler without canceling the native action.
  Downloads and Alt-click skip the click handler. A click before configuration
  loads falls back to Chrome's own navigation and network rules.
- Navigation events support temporary recovery and same-origin address-bar
  cleanup on direct visits. This last step does not prevent the initial request.
  WebScrubby never navigates a tab automatically in response to a network event.
- Rules are local and conservative, not a guarantee against all tracking.
  No browsing history service, analytics, external rule downloads or clipboard reads.

## Rules

Edit `rules/query-params.json` and run the checks below. The shared engine in
`src/scrubber.js` indexes exact names and compiles patterns once per rules object.
Rules can use exact, prefix, suffix or regex matches. Reserve unrestricted names
for unambiguous trackers. Scope others with `removeWhen` (group, hostnames,
values, referrerHostnames or noReferrer). A group combines hosts and a path
pattern; Amazon product rules must not affect searches. Redirect rules require a
known host and target parameter. The engine follows at most four wrappers.
Manual-only rules never unwrap links automatically. Retained query fields are
not decoded and reserialized. Test both the positive case and an unrelated URL.

## Development

Node 22+, npm, bash, zip and unzip. Development dependencies are not shipped.

```sh
npm ci --ignore-scripts
npm run check
npm run package
npx --no-install playwright install chromium --no-shell
npm run test:browser
```

The browser check loads the ZIP into an isolated, temporary Chromium profile
and exercises a loopback fixture and responsive site. Set `CAPTURE_POPUP=1` to
capture the toolbar at its actual size and save site previews under dist/.
For manual checks, test right-click copy and paste, keyboard activation, modified
clicks, a YouTube outbound link, and pause/resume before each release.

## Release

1. Bump the extension version, merge to main and run **Check and Release
   Extension** on main with `confirm_release` checked. Alternatively, push
   `extension-v<manifest version>` on a commit in main. Use only one trigger.
   Ordinary main pushes and pull requests run checks without publishing.
2. The workflow publishes the browser-tested ZIP to GitHub, then dispatches
   **Publish to Chrome Web Store** on main. By default it signs the release,
   submits it for review and requests automatic rollout after approval.
   A successful GitHub release does not mean the store accepted it.
3. Check the separate store run and the Chrome dashboard. For manual releases,
   `skip` stops at GitHub, `upload` leaves a draft, and `STAGED_PUBLISH` requires
   manual rollout after review. Tags always use `DEFAULT_PUBLISH`.
4. Both publish modes automatically register the submitted version for a
   store status check immediately and about every 30 minutes. Publication or
   rejection opens a public GitHub issue mentioning `@nikolay` with the version,
   decision and a link. Review details stay in the publisher dashboard.
   Pending, staged and testers-only releases are not public releases.

For a read-only store check, run **Publish to Chrome Web Store** on main with
an existing release version (e.g. `0.3.0`) and the default `verify` action.
It signs the ZIP and checks store access without uploading or publishing.
To follow a submission made in the dashboard, use `watch` instead. It checks
the existing GitHub release without signing, uploading or submitting it.
See the [submission checklist](store-assets/submission-checklist.md) for
access, recovery and retries, and the [listing](store-assets/listing.md) for
store copy. GitHub Pages deploys site/ on main.

## License

[MIT](LICENSE) for original code. [Artwork credits and Apache 2.0 terms](NOTICE.txt)
for Google Noto Emoji's sponge via SVG Repo.
