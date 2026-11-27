# Photoshop Export → Mailchimp/HubSpot Checklist

Use this checklist for the app's slice-based email workflow. Copy the generated
HTML fragment into the destination template's HTML/code area.

## Before conversion

- [ ] Host the image files at public URLs.
- [ ] If the HTML uses relative image paths, set the base URL to their parent directory:
      `https://example.com/campaign/` plus `images/hero.jpg`.
- [ ] Check the resolved URL example for repeated directories. Leave the base
      blank when all image URLs are already absolute or supplied by template expressions.
- [ ] Use inline styles for essential design properties. The app extracts body
      content from complete HTML documents; it does not inline head styles.
- [ ] Use absolute web URLs for destination links. Keep platform merge tags and
      unsubscribe placeholders where required by your destination template.

## Generated tables and images

- [ ] Verify the original design width is detected correctly (700px fallback).
- [ ] In fixed mode, check the table's fixed width and image dimensions.
- [ ] In responsive mode, check the fluid table, maximum design width, proportional
      columns, and image heights. Small icons retain their pixel width.
- [ ] Confirm backgrounds, colors, padding, and other non-layout styling remain.
- [ ] Confirm absolute image URLs are correct and all intended images remain.
- [ ] Review multi-column rows: the app converts each into an independent inner
      table and removes the old shared-grid colspans and spacer rows. Do not add
      the spacer row back into this generated structure.
- [ ] Resolve any unsupported `rowspan` layout before conversion.

## Before sending

- [ ] Review the conversion report and resolve its warnings. If you change an
      input, regenerate before copying; Copy is disabled while output is outdated.
- [ ] Copy the generated HTML, not the editor page or preview iframe.
- [ ] Check the hidden preview text and campaign-level preview text together.
- [ ] Check links and UTM values in the destination platform. URLs containing
      merge tags/template expressions are preserved without adding UTM values.
- [ ] Keep the destination template's footer and unsubscribe content intact.
- [ ] Preview and send a test through Mailchimp or HubSpot, checking the target
      desktop and mobile email clients. The app's browser preview is only a local check.

See [Mailchimp's inline CSS guidance](https://mailchimp.com/help/css-in-html-email/)
and [HubSpot's preview and test instructions](https://knowledge.hubspot.com/marketing-email/create-and-send-marketing-emails).
