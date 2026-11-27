const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
const transformer = fs.readFileSync(path.join(root, "transform.js"), "utf8");
const dom = new JSDOM("", { runScripts: "outside-only" });
dom.window.eval(transformer);
const transform = dom.window.EmailHtmlModifier.transformHTML;
const inspect = dom.window.EmailHtmlModifier.inspectHTML;
const transformWithReport = dom.window.EmailHtmlModifier.transformWithReport;
const parse = (html) => new dom.window.DOMParser().parseFromString(html, "text/html").body;
const options = { imageUrl: "https://cdn.example.com/campaign/" };
after(() => dom.window.close());

test("output is a fragment with inline email styles and absolute images", () => {
  const output = transform('<html><body><table width="600"><tr><td><img src="images/hero.jpg" width="600" height="300"></td></tr></table></body></html>', options);
  assert.doesNotMatch(output, /<\/?(?:html|head|body)\b/i);
  const body = parse(output);
  assert.equal(body.querySelector("table").getAttribute("role"), "presentation");
  assert.equal(body.querySelector("img").getAttribute("src"), "https://cdn.example.com/campaign/images/hero.jpg");
  assert.equal(body.querySelector("img").style.display, "block");
});

for (const isResponsive of [false, true]) {
  test(`preserves design and Outlook styles (responsive=${isResponsive})`, () => {
    const html = `<table width="600" style="background-color:#123456;color:#fff;padding:12px;mso-padding-alt:8px;border-radius:6px;background-image:url('https://example.com/a;b.png');height:900px;/* sizing */ WIDTH:600px !important"><tr><td>Readable text</td></tr></table>`;
    const body = parse(transform(html, { ...options, isResponsive }));
    const table = body.querySelector("table");
    assert.equal(table.style.backgroundColor, "rgb(18, 52, 86)");
    assert.equal(table.style.color, "rgb(255, 255, 255)");
    assert.equal(table.style.padding, "12px");
    assert.equal(table.style.borderRadius, "6px");
    assert.match(table.getAttribute("style"), /mso-padding-alt:8px/);
    assert.match(table.getAttribute("style"), /mso-table-lspace:0pt/);
    assert.match(table.getAttribute("style"), /a;b\.png/);
    assert.equal(table.style.width, isResponsive ? "100%" : "600px");
    assert.equal(table.style.height, "");
    assert.equal(body.querySelector("td").style.fontSize, "");
  });
}

test("responsive mode replaces conflicting inline dimensions and preserves other image styles", () => {
  const html = '<table width="600" style="min-width:600px;height:900px"><tr><td><img src="hero.jpg" width="600" height="300" style="width:600px !important;height:300px !important;min-width:600px;min-height:300px;max-height:300px;border-radius:8px;mso-padding-alt:0"></td></tr></table>';
  const body = parse(transform(html, { ...options, isResponsive: true }));
  const img = body.querySelector("img");
  assert.equal(img.getAttribute("width"), "100%");
  assert.equal(img.hasAttribute("height"), false);
  assert.equal(img.style.width, "100%");
  assert.equal(img.style.height, "auto");
  assert.equal(img.style.minWidth, "");
  assert.equal(img.style.minHeight, "");
  assert.equal(img.style.maxHeight, "");
  assert.equal(img.style.borderRadius, "8px");
  assert.match(img.getAttribute("style"), /mso-padding-alt:0/);
  assert.equal(body.querySelector("table").style.minWidth, "");
  assert.equal(body.querySelector("table").style.height, "");
});

test("percentage image widths are never converted into pixel-based cell shares", () => {
  const html = '<table width="600"><tr><td width="50%"><img src="hero.jpg" width="100%" style="width:600px;height:300px"></td><td><img src="other.jpg" width="75%"></td></tr></table>';
  const body = parse(transform(html, { ...options, isResponsive: true }));
  const [first, second] = body.querySelectorAll("img");
  assert.equal(first.closest("td").getAttribute("width"), "50%");
  assert.equal(first.style.width, "100%");
  assert.equal(second.closest("td").hasAttribute("width"), false);
  assert.equal(second.style.width, "75%");
});

test("numeric slice shares are inferred while explicit cell widths and small icons are preserved", () => {
  const html = '<table width="600"><tr><td><img src="slice.jpg" width="300"></td><td width="45%"><img src="other.jpg" width="276"></td><td><img src="icon.jpg" width="24" height="24"></td></tr></table>';
  const body = parse(transform(html, { ...options, isResponsive: true }));
  const [slice, other, icon] = body.querySelectorAll("img");
  assert.equal(slice.closest("td").getAttribute("width"), "50%");
  assert.equal(other.closest("td").getAttribute("width"), "45%");
  assert.equal(icon.closest("td").getAttribute("width"), "4%");
  assert.equal(icon.getAttribute("width"), "24");
  assert.equal(icon.style.width, "24px");
  assert.equal(icon.style.height, "auto");
});

test("CSS pixel widths work when HTML width attributes are missing", () => {
  const html = '<table style="width:600px"><tr><td><img src="hero.jpg" style="width:600px;height:300px"></td></tr></table>';
  const body = parse(transform(html, { ...options, isResponsive: true }));
  assert.equal(body.querySelector("table").style.maxWidth, "600px");
  assert.equal(body.querySelector("img").style.width, "100%");
});

test("fixed mode retains dimensions except when an image exceeds the design width", () => {
  const body = parse(transform('<table width="600"><tr><td><img src="fit.jpg" width="600" height="300"></td></tr><tr><td><img src="large.jpg" width="1200" height="600" style="width:1200px;height:600px"></td></tr></table>', options));
  const [fit, large] = body.querySelectorAll("img");
  assert.equal(fit.getAttribute("width"), "600");
  assert.equal(fit.getAttribute("height"), "300");
  assert.equal(large.getAttribute("width"), "600");
  assert.equal(large.hasAttribute("height"), false);
  assert.equal(large.style.width, "600px");
  assert.equal(large.style.height, "auto");
});

test("absolute and template image URLs remain unchanged", () => {
  const sources = ["https://images.example.com/a.jpg", "//images.example.com/b.jpg", "cid:hero", "data:image/gif;base64,R0lG", "*|IMAGE_URL|*", "{{ module.image.src }}"];
  const html = `<table><tr>${sources.map(src => `<td><img src="${src}"></td>`).join("")}</tr></table>`;
  assert.deepEqual([...parse(transform(html, options)).querySelectorAll("img")].map(img => img.getAttribute("src")), sources);
});

test("tracking preserves non-web links, template placeholders, query parameters, and fragments", () => {
  const unchanged = ["mailto:sales@example.com", "tel:12345", "#details", "relative.html", "*|UNSUB|*", "{{ unsubscribe_link }}", "https://example.com/?name=*|FNAME|*", "https://example.com/{{ contact.slug }}"];
  const tracked = ["https://example.com/page?existing=1#details", "/page?existing=1#details", "//example.com/page?existing=1#details"];
  const html = [...unchanged, ...tracked].map(href => `<a href="${href}">Link</a>`).join("");
  const body = parse(transform(html, { ...options, campaignMedium: "email", campaignName: "Spring & Summer" }));
  const links = [...body.querySelectorAll("a")].map(a => a.getAttribute("href"));
  assert.deepEqual(links.slice(0, unchanged.length), unchanged);
  for (const href of links.slice(unchanged.length)) {
    const url = new URL(href, "https://example.com");
    assert.equal(url.searchParams.get("existing"), "1");
    assert.equal(url.searchParams.get("utm_medium"), "email");
    assert.equal(url.searchParams.get("utm_campaign"), "Spring & Summer");
    assert.equal(url.hash, "#details");
  }
  assert.ok(links.at(-2).startsWith("/page?"));
  assert.ok(links.at(-1).startsWith("//example.com/"));
});

test("preheader is escaped, hidden, and updated rather than duplicated", () => {
  const html = '<table width="600"><tr><td>Content</td></tr></table>';
  const first = transform(html, { description: '<img src=x onerror="bad()">' });
  assert.equal(parse(first).querySelectorAll("img").length, 0);
  const body = parse(transform(first, { description: "Updated preview" }));
  assert.equal(body.querySelectorAll("[data-email-preheader]").length, 1);
  assert.equal(body.querySelector("[data-email-preheader]").textContent, "Updated preview");
  assert.equal(body.querySelector("[data-email-preheader]").style.display, "none");
  assert.match(body.querySelector("[data-email-preheader]").getAttribute("style"), /mso-hide:all/);
});

test("unsupported rowspans fail explicitly", () => {
  assert.throws(() => transform('<table><tr><td rowspan="2">Content</td></tr></table>'), /Rowspans not supported/);
});

test("fragment conversion preserves leading Outlook conditional wrappers and styles", () => {
  const before = '<!--[if mso]><table width="600"><tr><td><![endif]-->';
  const after = '<!--[if mso]></td></tr></table><![endif]-->';
  const html = `${before}<style>.email { color: red; }</style><table width="600"><tr><td>Content</td></tr></table>${after}`;
  const first = transform(html);
  assert.ok(first.startsWith(before));
  assert.ok(first.endsWith(after));
  assert.match(first, /<style>\.email \{ color: red; \}<\/style>/);
  assert.equal(transform(first), first);
});

test("decomposing a row preserves comments between cells", () => {
  const comment = '<!--[if mso]><td width="10"></td><![endif]-->';
  const html = `<table width="600"><tr><td>One</td>${comment}<td>Two</td></tr></table>`;
  const output = transform(html);
  assert.ok(output.includes(comment));
  assert.equal(transform(output), output);
});

for (const filename of ["sample_code/initial.html", "version-2/test/index-input.html"]) {
  for (const isResponsive of [false, true]) {
    test(`real sample preserves content and is stable on repeated conversion: ${filename}, responsive=${isResponsive}`, () => {
      const html = fs.readFileSync(path.join(root, filename), "utf8");
      const settings = { ...options, isResponsive, description: "Campaign preview", campaignMedium: "email", campaignName: "spring" };
      const first = transform(html, settings);
      const second = transform(first, settings);
      assert.equal(second, first);
      const original = parse(html);
      const body = parse(first);
      const contentImages = [...original.querySelectorAll("img")].filter(img => !/spacer/.test(img.getAttribute("src")));
      assert.equal(body.querySelectorAll("img").length, contentImages.length);
      assert.equal(body.querySelectorAll("a").length, original.querySelectorAll("a").length);
      assert.equal(body.querySelectorAll("[colspan]").length, 0);
      for (const row of body.querySelector("table").rows) assert.equal(row.cells.length, 1);
    });
  }
}

test("a 600px responsive design stays 600px and does not gain wrappers or duplicate row IDs", () => {
  const html = '<table width="600"><tr id="band"><td><img src="one.jpg" width="300"></td><td><img src="two.jpg" width="300"></td></tr></table>';
  const settings = { ...options, isResponsive: true };
  const first = transform(html, settings);
  const second = transform(first, settings);
  assert.equal(second, first);
  const body = parse(second);
  assert.equal(body.querySelector("table").style.maxWidth, "600px");
  assert.equal(body.querySelectorAll("table").length, 2);
  assert.equal(body.querySelectorAll("#band").length, 1);
  for (const img of body.querySelectorAll("img")) assert.equal(img.closest("td").getAttribute("width"), "50%");
});

test("inspection requires a base only for relative images that survive conversion", () => {
  const relative = '<table><tr><td><img src="images/hero.jpg"></td></tr></table>';
  assert.equal(inspect(relative).relativeImageCount, 1);
  assert.throws(() => transform(relative), /Add a base image URL/);
  const ready = '<table><tr><td><img src="https://cdn.example.com/hero.jpg"><img src="{{ module.image.src }}"></td></tr><tr><td><img src="images/spacer.gif" height="1"></td></tr></table>';
  assert.equal(inspect(ready).relativeImageCount, 0);
  assert.equal(inspect(ready).errors.length, 0);
  assert.doesNotThrow(() => transform(ready));
  assert.equal(inspect("<p>No images</p>").errors.length, 0);
});

test("base validation rejects ambiguous and non-web bases", () => {
  for (const imageUrl of ["example.com", "//example.com", "file:///tmp/images", "ftp://example.com", "javascript:alert(1)", "https://", "https://user:secret@example.com", "https://example.com/?token=x", "https://example.com/#images"]) {
    const result = inspect('<img src="images/hero.jpg">', { imageUrl });
    assert.equal(result.errors[0].field, "imageUrl", imageUrl);
    assert.throws(() => transform('<img src="images/hero.jpg">', { imageUrl }), /full http:\/\/ or https:\/\//);
  }
});

test("the resolved example uses the exact URL written into the generated output", () => {
  const html = '<table width="600"><tr><td><img src="./images/hero image.jpg"></td></tr></table>';
  const result = transformWithReport(html, { imageUrl: " https://cdn.example.com/campaign " });
  assert.equal(result.inspection.imageExample.resolved, "https://cdn.example.com/campaign/images/hero%20image.jpg");
  assert.equal(parse(result.html).querySelector("img").getAttribute("src"), result.inspection.imageExample.resolved);
});

test("duplicate directory warnings are advisory and do not guess a replacement path", () => {
  const result = transformWithReport('<img src="images/hero.jpg">', { imageUrl: "https://cdn.example.com/images/" });
  assert.ok(result.report.warnings.some(warning => warning.code === "duplicate-image-directory"));
  assert.equal(parse(result.html).querySelector("img").getAttribute("src"), "https://cdn.example.com/images/images/hero.jpg");
});

test("reports count actual changes and keep template links separate from relative links", () => {
  const html = '<html><head><style>td { color:red }</style><link rel="stylesheet" href="email.css"></head><body><table width="600"><tr><td><a href="https://example.com/offer"><img src="images/hero.jpg" width="600"></a><a href="/relative">Relative</a><a href="*|UNSUB|*">Unsubscribe</a><a href="{{ unsubscribe_link }}">Unsubscribe</a><a href="tel:123">Call</a><img src="https://cdn.example.com/other.jpg"></td></tr><tr><td><img src="images/spacer.gif" height="1"></td></tr></table></body></html>';
  const result = transformWithReport(html, { ...options, campaignMedium: "email" });
  assert.equal(result.report.designWidth, 600);
  assert.equal(result.report.usedDefaultWidth, false);
  assert.equal(result.report.imageUrlsUpdated, 1);
  assert.equal(result.report.linksTagged, 2);
  assert.equal(result.report.spacerRowsRemoved, 1);
  assert.match(result.report.warnings.find(w => w.code === "relative-links").message, /^1 destination/);
  assert.match(result.report.warnings.find(w => w.code === "head-styles").message, /^2 style source/);
  const second = transformWithReport(result.html, { ...options, campaignMedium: "email" });
  assert.equal(second.report.imageUrlsUpdated, 0);
  assert.equal(second.report.linksTagged, 0);
  assert.equal(second.report.spacerRowsRemoved, 0);
  assert.equal(second.html, result.html);
});

test("reports distinguish a default width from a detected 700px width", () => {
  assert.equal(transformWithReport('<table><tr><td>Content</td></tr></table>').report.usedDefaultWidth, true);
  assert.equal(transformWithReport('<table width="700"><tr><td>Content</td></tr></table>').report.usedDefaultWidth, false);
});
