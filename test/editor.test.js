const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
const sample = '<table width="600"><tr><td><img src="images/hero.jpg" width="600" height="300"></td></tr></table>';

function editor(t, entry = "index.html") {
  const html = fs.readFileSync(path.join(root, entry), "utf8");
  const dom = new JSDOM(html, { runScripts: "outside-only", url: `https://editor.example.com/${entry}` });
  t.after(() => dom.window.close());
  // Execute the actual local entrypoint scripts, without fetching the CDNs.
  for (const script of dom.window.document.querySelectorAll("script[src]")) {
    const src = script.getAttribute("src");
    if (src.startsWith("https:")) continue;
    dom.window.eval(fs.readFileSync(path.resolve(root, path.dirname(entry), src), "utf8"));
  }
  const get = (id) => dom.window.document.getElementById(id);
  get("inputHtml").value = sample;
  get("imageUrl").value = "https://cdn.example.com/";
  return { window: dom.window, get };
}

for (const entry of ["index.html", "version-2/index.html"]) {
  test(`${entry}: generation and exact copying work without Prism; preview is sandboxed`, async (t) => {
    const { window, get } = editor(t, entry);
    const errors = [];
    window.addEventListener("error", (event) => errors.push(event.error));
    get("modifyBtn").click();
    const output = get("outputHtml").value;
    assert.ok(output.includes("https://cdn.example.com/images/hero.jpg"));
    assert.equal(get("outputHtmlDisplay").textContent, output);
    assert.equal(get("previewFrame").srcdoc, output);
    assert.equal(get("previewFrame").getAttribute("sandbox"), "");
    assert.deepEqual(errors, []);
    let copied;
    window.navigator.clipboard = { writeText: async (value) => { copied = value; } };
    get("copyBtn").click();
    await Promise.resolve();
    assert.equal(copied, output);
  });
}

test("a throwing highlighter cannot leave stale preview or corrupt displayed code", (t) => {
  const { window, get } = editor(t);
  window.console.warn = () => {};
  window.Prism = { highlightElement(element) { element.textContent = "Partial highlighting"; throw new Error("CDN failure"); } };
  get("previewFrame").srcdoc = "Old preview";
  get("modifyBtn").click();
  assert.equal(get("previewFrame").srcdoc, get("outputHtml").value);
  assert.equal(get("outputHtmlDisplay").textContent, get("outputHtml").value);
});

test("invalid input clears previously generated output and preview", (t) => {
  const { get } = editor(t);
  get("modifyBtn").click();
  get("inputHtml").value = '<table><tr><td rowspan="2">Invalid layout</td></tr></table>';
  get("modifyBtn").click();
  assert.equal(get("outputHtml").value, "");
  assert.equal(get("outputHtmlDisplay").textContent, "");
  assert.equal(get("previewFrame").srcdoc, "");
  assert.match(get("inputHtmlError").textContent, /Rowspans not supported/);
  assert.equal(get("inputHtml").getAttribute("aria-invalid"), "true");
  assert.equal(get("copyBtn").disabled, true);
  assert.equal(get("reportHeading").textContent, "Conversion checks");
});

test("unavailable clipboard API produces feedback without an unhandled error", async (t) => {
  const { get } = editor(t);
  get("modifyBtn").click();
  get("copyBtn").click();
  await Promise.resolve();
  assert.match(get("outputStatus").textContent, /copy it manually/);
});

for (const field of ["inputHtml", "imageUrl", "description", "campaignMedium", "campaignName", "responsiveToggle"]) {
  test(`changing ${field} immediately prevents copying old output`, (t) => {
    const { window, get } = editor(t);
    get("modifyBtn").click();
    assert.equal(get("copyBtn").disabled, false);
    if (field === "responsiveToggle") get(field).checked = true;
    else get(field).value += field === "imageUrl" ? "new/" : " changed";
    get(field).dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(get("copyBtn").disabled, true);
    assert.equal(get("conversionReport").hidden, true);
    assert.match(get("outputStatus").textContent, /Needs regeneration/);
  });
}

test("regenerating after a change restores copying with the updated output", async (t) => {
  const { window, get } = editor(t);
  get("inputHtml").value += '<a href="https://example.com/offer">Offer</a>';
  get("modifyBtn").click();
  get("campaignName").value = "Updated campaign";
  get("campaignName").dispatchEvent(new window.Event("change"));
  get("modifyBtn").click();
  assert.equal(get("copyBtn").disabled, false);
  assert.equal(get("conversionReport").hidden, false);
  let copied;
  window.navigator.clipboard = { writeText: async value => { copied = value; } };
  get("copyBtn").click();
  await new Promise(setImmediate);
  assert.equal(copied, get("outputHtml").value);
  assert.match(copied, /utm_campaign=Updated\+campaign/);
  assert.match(get("outputStatus").textContent, /^Copied/);
});

test("copy checks for changed values even when no input event fired", (t) => {
  const { window, get } = editor(t);
  let calls = 0;
  window.navigator.clipboard = { writeText: async () => { calls++; } };
  get("modifyBtn").click();
  get("description").value = "Changed without an event";
  get("copyBtn").click();
  assert.equal(calls, 0);
  assert.equal(get("copyBtn").disabled, true);
  assert.match(get("outputStatus").textContent, /Needs regeneration/);
});

test("a pending copy cannot replace the stale-output message after inputs change", async (t) => {
  const { window, get } = editor(t);
  let complete;
  window.navigator.clipboard = { writeText: () => new Promise(resolve => { complete = resolve; }) };
  get("modifyBtn").click();
  get("copyBtn").click();
  get("description").value = "Changed during copy";
  get("description").dispatchEvent(new window.Event("input"));
  complete();
  await new Promise(setImmediate);
  assert.equal(get("copyBtn").disabled, true);
  assert.match(get("outputStatus").textContent, /Needs regeneration/);
});

for (const entry of ["index.html", "version-2/index.html"]) {
  test(`${entry}: a base URL is optional when all images already have full URLs`, (t) => {
    const { get } = editor(t, entry);
    get("inputHtml").value = sample.replace('src="images/hero.jpg"', 'src="https://images.example.com/hero.jpg"');
    get("imageUrl").value = "";
    get("modifyBtn").click();
    assert.equal(get("imageUrl").required, false);
    assert.equal(get("imageUrlError").hidden, true);
    assert.equal(get("copyBtn").disabled, false);
    assert.equal(get("reportImages").textContent, "0");
  });
}

test("missing and invalid image bases have persistent inline feedback and recover after correction", (t) => {
  const { get } = editor(t);
  get("imageUrl").value = "";
  get("modifyBtn").click();
  assert.equal(get("imageUrl").required, true);
  assert.match(get("imageUrlError").textContent, /Add a base image URL/);
  assert.equal(get("copyBtn").disabled, true);
  get("imageUrl").value = "example.com/images/";
  get("modifyBtn").click();
  assert.match(get("imageUrlError").textContent, /full http:\/\/ or https:\/\//);
  get("imageUrl").value = "https://cdn.example.com/campaign/";
  get("modifyBtn").click();
  assert.equal(get("imageUrlError").hidden, true);
  assert.equal(get("imageUrl").getAttribute("aria-invalid"), "false");
  assert.equal(get("copyBtn").disabled, false);
  assert.match(get("imageUrlExample").textContent, /https:\/\/cdn.example.com\/campaign\/images\/hero.jpg/);
});

test("resolved URL example and duplicate-directory warning update before generation", async (t) => {
  const { window, get } = editor(t);
  get("imageUrl").value = "https://cdn.example.com/images/";
  get("imageUrl").dispatchEvent(new window.Event("input"));
  await new Promise(resolve => setTimeout(resolve, 220));
  assert.equal(get("imageUrlExample").hidden, false);
  assert.match(get("imageUrlExample").textContent, /\/images\/images\/hero.jpg/);
  assert.equal(get("imageUrlWarning").hidden, false);
  assert.match(get("imageUrlWarning").textContent, /repeated directory/);
  assert.equal(get("outputHtml").value, "");
});

test("the report shows real counts and warns about omitted styles and relative links", (t) => {
  const { get } = editor(t);
  get("inputHtml").value = '<html><head><style>td { color: red }</style></head><body><table width="600"><tr><td><a href="/offer"><img src="images/hero.jpg" width="600" height="300"></a></td></tr><tr><td><img src="images/spacer.gif" height="1"></td></tr></table></body></html>';
  get("campaignMedium").value = "email";
  get("modifyBtn").click();
  assert.equal(get("reportWidth").textContent, "600px (detected)");
  assert.equal(get("reportImages").textContent, "1");
  assert.equal(get("reportLinks").textContent, "1");
  assert.equal(get("reportSpacers").textContent, "1");
  assert.match(get("reportWarningList").textContent, /relative URLs/);
  assert.match(get("reportWarningList").textContent, /<head> will be omitted/);
  assert.equal(get("reportWarningList").querySelector("head"), null);
  assert.equal(get("copyBtn").disabled, false);
  assert.match(get("outputStatus").textContent, /2 warning/);
  assert.doesNotMatch(get("outputHtml").value, /Conversion report|reportWarningList/);
});

test("empty input clears old output and leaves Copy disabled", (t) => {
  const { get } = editor(t);
  get("modifyBtn").click();
  get("inputHtml").value = "";
  get("modifyBtn").click();
  assert.equal(get("outputHtml").value, "");
  assert.equal(get("copyBtn").disabled, true);
  assert.match(get("inputHtmlError").textContent, /Paste your email HTML/);
});

test("a document with no body content cannot produce an apparently valid empty result", (t) => {
  const { get } = editor(t);
  get("inputHtml").value = '<html><head><style>td { color:red }</style></head><body></body></html>';
  get("imageUrl").value = "";
  get("modifyBtn").click();
  assert.equal(get("copyBtn").disabled, true);
  assert.match(get("inputHtmlError").textContent, /no body content/);
  assert.equal(get("outputStatus").dataset.state, "error");
});
