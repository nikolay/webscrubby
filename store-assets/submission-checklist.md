# Chrome Web Store Submission Checklist

1. Run `npm ci --ignore-scripts`, `npm run check`, `npm run package`, and `npm run test:browser`. See README for Chromium setup.
2. Use the listing copy in `store-assets/listing.md`.
3. Use `https://webscrubby.com/privacy.html` as the privacy policy URL.
4. Fill in the permission justifications from `store-assets/listing.md`.
5. WebScrubby Chrome Web Store item ID: `ebomfpkjnagghkpipgcghjamnpoiekne`.
6. Keep the 1280x800 promotional PNG or JPG. Capture a native Chrome window at 1280x800 showing the actual right-click menu on a sample link without personal data. Headless captures omit native menus. Verify paste, the popup and original recovery manually.
7. After the first item exists, add these repository secrets:
   - `CWS_EXTENSION_ID=ebomfpkjnagghkpipgcghjamnpoiekne`
   - `CWS_PUBLISHER_ID`
   - `CWS_SERVICE_ACCOUNT_JSON`
   - `CWS_CRX_PRIVATE_KEY` only if Verified CRX uploads are enabled
8. Verify the privacy page and permission disclosures are current. Run **Check and Release Extension** from main with `confirm_release` checked and choose the store action. Use `skip` for GitHub only, `upload` for a store draft, or a publish mode to submit. Do not also push a tag manually.
9. Verify the artifact, store upload and review state separately. Confirm the published version on the public listing after approval.
