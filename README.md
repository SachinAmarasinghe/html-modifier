# HTML Email Modifier

Prepare Photoshop slice exports and table-based email HTML for copying into
Mailchimp or HubSpot. This is a static browser app; no build step is required.

## Workflow

1. Open `index.html` in a browser, or serve this directory with a local web server.
2. Paste the original HTML. Enter a public base URL if it contains relative image paths.
   For `src="images/hero.jpg"`, a base of `https://example.com/campaign/` produces
   `https://example.com/campaign/images/hero.jpg`.
3. Optionally enter preview text and UTM values, and enable responsive conversion.
4. Generate, review the conversion report, and copy the HTML fragment into the
   HTML/code area of your email template.
5. Check the destination platform's preview and send a test email before the campaign.

The output contains inline email styles and table markup. It does not include
the editor's JavaScript, preview iframe, or page wrapper. A complete input HTML
document contributes its body content only; styles in its head are not inlined.
Start with an email fragment whose essential styles are already inline.

Changing any input marks the output as needing regeneration and disables Copy
until it matches the inputs again. Errors remain beside the relevant field.
The base URL is optional for HTML with only absolute or template image URLs.
When supplied, it must be a full HTTP(S) directory URL without credentials,
query parameters, or fragments. A live example shows the resolved image URL,
and a warning identifies possibly repeated directories such as `/images/images/`.
URL checks validate formatting; they do not verify that the hosted files exist.

The conversion report shows the detected/default design width, image URLs
updated, links tagged, and spacer rows removed. Relative destination links and
head styles omitted from the fragment appear as warnings. Unsupported rowspans
block generation. Report counts describe the latest conversion only.

The editor preview uses a restrictive sandbox. That sandbox applies only to this
app's iframe, not to the copied HTML. The preview is a browser rendering, not an
Outlook/Gmail rendering test. Keep the destination template's unsubscribe/footer
content and configure campaign settings in Mailchimp or HubSpot.

## Transformation behavior

- Preserve design styles such as backgrounds, colors, padding, and Outlook `mso-*`
  declarations while updating the specific layout properties needed for conversion.
- Retain the detected design width in fixed mode. Responsive mode uses a fluid
  table with that maximum width, proportional image cells, and automatic image heights.
- Decompose multi-column slice rows into independent inner tables, remove colspans
  and spacer rows, and reject rowspans rather than silently breaking the layout.
- Keep absolute image URLs intact; prepend the base URL to relative image paths.
- Add supplied UTM values to ordinary absolute and root-relative web links.
  Preserve existing query parameters and fragments. Leave telephone, email,
  anchor-only, and other relative links unchanged; use absolute destination links
  in the email you send.
- Leave URLs containing Mailchimp merge tags (`*|...|*`) or HubSpot template
  expressions (`{{ ... }}`, `{% ... %}`) untouched. Template expressions are not
  evaluated by this tool, and UTM values are not appended to those URLs.
- Reprocessing generated output with the same options preserves its dimensions
  and table structure, and updates the tool's preheader instead of duplicating it.

The tool targets slice-based layouts, not arbitrary email templates or data tables.
It is not an HTML sanitizer or a template-language compiler.

## Code and tests

Both `index.html` and `version-2/index.html` load the same two files:

- `transform.js`: `EmailHtmlModifier.transformHTML(html, options)` returns the
  fragment. `inspectHTML(html, options)` provides validation and URL examples;
  `transformWithReport(html, options)` returns `{ html, report, inspection }`.
  Validation failures throw an error containing its `inspection` details.
- `app.js`: form controls, copying, optional Prism highlighting, and preview updates.
- `editor.css`: shared validation and output states, used only by the editor.

Tests require Node.js 20+; jsdom is a development dependency only.

```sh
npm ci
npm test
npm run check
```

Regression tests cover both entry pages, the repository's sample emails, styling
preservation, responsive dimensions, repeat conversions, template URLs, copying,
highlighter failures, stale-output protection, URL validation, and conversion
reports. DOM tests do not validate rendering inside email clients.

For platform guidance, see [Mailchimp's CSS recommendations](https://mailchimp.com/help/css-in-html-email/)
and [HubSpot's email preview and test workflow](https://knowledge.hubspot.com/marketing-email/create-and-send-marketing-emails).
