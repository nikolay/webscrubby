# Chrome Web Store Submission Checklist

1. Run `npm ci --ignore-scripts`, `npm run check`, `npm run package`, and `npm run test:browser`. See README for Chromium setup.
2. Use the listing copy in `store-assets/listing.md`.
3. Use `https://webscrubby.com/privacy.html` as the privacy policy URL.
4. Fill in the permission justifications from `store-assets/listing.md`.
5. WebScrubby Chrome Web Store item ID: `ebomfpkjnagghkpipgcghjamnpoiekne`.
6. Keep the 1280x800 promotional PNG or JPG. Capture a native Chrome window at 1280x800 showing the actual right-click menu on a sample link without personal data. Headless captures omit native menus. Verify paste, the popup and original recovery manually.
7. Verify the privacy page and permission disclosures are current. Follow the [release steps](../README.md#release). The store workflow compares the published ZIP with a reproducible build of the tag on main before signing it.
8. Verify the artifact, store upload and review state separately. Confirm the published version on the public listing after approval.

## Review monitoring

- After a successful submission, the `watch` job records the version and workflow run in a `chrome-web-store-review` GitHub deployment. It starts a check immediately. **Check for active Chrome reviews** checks for open records at minutes 13 and 43 of each hour and dispatches `store.yml` on main only when needed. Run that scheduled workflow manually to check now.
- The `monitor` job requests only the Chrome Web Store read-only scope and calls `fetchStatus`. It never signs or submits. A matching public version or rejected submission creates a GitHub issue mentioning `@nikolay` and marks the record successful or failed. Cancelled submissions become inactive without a notification. A staged release stays monitored until rollout. `WAITING` means no matching decision is visible yet.
- If registration fails or a version is resubmitted in the dashboard, dispatch **Publish to Chrome Web Store** on main with the existing release version and `watch`. This reuses any active watch for that version. Do not retry publication to repair monitoring. Verify and draft-only runs do not start a watch.

## Store access and recovery

- Restrict the GitHub environment `chrome-web-store` to the **branch** `main`. Its only required secret is `OP_SERVICE_ACCOUNT_TOKEN`. The 1Password service account needs only `read_items` on the dedicated `WebScrubby Releases` vault. Keep only the signing document there; retain the original backup separately in Private.
- To rotate the token, create a replacement account with the same limited scope, set the environment secret, run **Publish to Chrome Web Store** with an existing release version and `verify`, then revoke the old account. Never put a PEM or Google account key in GitHub. A fingerprint mismatch must stop signing; check the enrolled key before changing anything.
- Google Workload Identity Federation trusts the GitHub-hosted `store.yml` dispatch on main in this repository and environment. Keep the repository and owner IDs, ref, workflow and environment restrictions when updating the provider. The linked Google service account has publisher-wide access; the workflow targets only WebScrubby.
- If a store job fails, inspect the dashboard before retrying. For a failure before upload, dispatch **Publish to Chrome Web Store** on main with the same release version and intended action. If the draft already uploaded, review it and submit from the dashboard. Do not overwrite a draft or resubmit a pending version. Resolve store warnings manually.
