// Editor controls; both entry pages use the same email transformer.

const inputHtmlEl = document.getElementById("inputHtml");
const imageUrlEl = document.getElementById("imageUrl");
const descriptionEl = document.getElementById("description");
const campaignMediumEl = document.getElementById("campaignMedium");
const campaignNameEl = document.getElementById("campaignName");
const responsiveToggleEl = document.getElementById("responsiveToggle");
const modifyBtn = document.getElementById("modifyBtn");
const copyBtn = document.getElementById("copyBtn");
const outputHtmlEl = document.getElementById("outputHtml");
const outputDisplayEl = document.getElementById("outputHtmlDisplay");
const previewFrameEl = document.getElementById("previewFrame");
const outputStatusEl = document.getElementById("outputStatus");
const reportEl = document.getElementById("conversionReport");
const inputs = [inputHtmlEl, imageUrlEl, descriptionEl, campaignMediumEl, campaignNameEl, responsiveToggleEl];
let generatedInputs = null;
let latestReport = null;
let inspectionTimer;
let attemptedGeneration = false;
let copying = false;

function inputSnapshot() {
  return JSON.stringify(inputs.map(input => input.type === "checkbox" ? input.checked : input.value));
}

function outputIsCurrent() {
  return generatedInputs !== null && generatedInputs === inputSnapshot() && Boolean(outputHtmlEl.value.trim());
}

function setStatus(message, state) {
  outputStatusEl.textContent = message;
  outputStatusEl.dataset.state = state;
}

function refreshOutputState() {
  const current = outputIsCurrent();
  copyBtn.disabled = !current || copying;
  reportEl.hidden = !current;
  if (current) {
    const count = latestReport.warnings.length;
    setStatus(count ? `Generated with ${count} warning(s). Review the conversion report before copying.` : "Generated. Ready to copy.", "ready");
  } else if (generatedInputs !== null) {
    setStatus("Needs regeneration. The inputs have changed; generate clean HTML again before copying.", "stale");
  } else {
    setStatus("Generate HTML to enable copying.", "empty");
  }
}

function setFieldError(field, message) {
  const input = document.getElementById(field);
  const error = document.getElementById(`${field}Error`);
  error.textContent = message;
  error.hidden = !message;
  input.setAttribute("aria-invalid", String(Boolean(message)));
}

function renderInspection(inspection) {
  const relativeCount = inspection.relativeImageCount;
  imageUrlEl.required = relativeCount > 0;
  document.getElementById("imageUrlRequirement").textContent = relativeCount ? "(required)" : "(optional)";
  document.getElementById("imageUrlHelp").textContent = relativeCount
    ? `${relativeCount} image(s) use relative paths. Enter the directory above those paths.`
    : "No base URL is needed for the current HTML. Full URLs and template image URLs stay unchanged.";

  for (const field of ["inputHtml", "imageUrl"]) {
    const show = attemptedGeneration || (field === "imageUrl" && imageUrlEl.value.trim());
    const messages = inspection.errors.filter(error => error.field === field).map(error => error.message);
    setFieldError(field, show ? messages.join(" ") : "");
  }
  const exampleEl = document.getElementById("imageUrlExample");
  exampleEl.hidden = !inspection.imageExample;
  exampleEl.textContent = inspection.imageExample
    ? `Example: ${inspection.imageExample.source} → ${inspection.imageExample.resolved}` : "";
  const warning = inspection.warnings.find(item => item.code === "duplicate-image-directory");
  const warningEl = document.getElementById("imageUrlWarning");
  warningEl.hidden = !warning;
  warningEl.textContent = warning ? warning.message : "";
}

function inspectInputs() {
  const inspection = EmailHtmlModifier.inspectHTML(inputHtmlEl.value, { imageUrl: imageUrlEl.value });
  renderInspection(inspection);
}

function renderReport(report, blocked = false) {
  reportEl.hidden = false;
  document.getElementById("reportHeading").textContent = blocked ? "Conversion checks" : "Conversion report";
  document.getElementById("reportMessage").textContent = blocked
    ? "No HTML generated. Resolve the errors above and generate again."
    : "Counts reflect this conversion. Review the email in Mailchimp or HubSpot before sending.";
  document.getElementById("reportSummary").hidden = blocked;
  if (!blocked) {
    document.getElementById("reportWidth").textContent = `${report.designWidth}px (${report.usedDefaultWidth ? "default" : "detected"})`;
    document.getElementById("reportImages").textContent = report.imageUrlsUpdated;
    document.getElementById("reportLinks").textContent = report.linksTagged;
    document.getElementById("reportSpacers").textContent = report.spacerRowsRemoved;
  }
  const warningList = document.getElementById("reportWarningList");
  warningList.replaceChildren();
  for (const warning of report.warnings) {
    const item = document.createElement("li");
    item.textContent = warning.message;
    warningList.appendChild(item);
  }
  document.getElementById("reportWarnings").hidden = report.warnings.length === 0;
}

function clearOutput() {
  generatedInputs = null;
  latestReport = null;
  outputHtmlEl.value = "";
  outputDisplayEl.textContent = "";
  previewFrameEl.srcdoc = "";
  copyBtn.disabled = true;
  reportEl.hidden = true;
}

for (const input of inputs) {
  const changed = () => {
    // Invalidate immediately, even while the HTML inspection is debounced.
    refreshOutputState();
    if (input === inputHtmlEl || input === imageUrlEl) {
      clearTimeout(inspectionTimer);
      inspectionTimer = setTimeout(inspectInputs, 180);
    }
  };
  input.addEventListener("input", changed);
  input.addEventListener("change", changed);
}

modifyBtn.addEventListener("click", () => {
  clearTimeout(inspectionTimer);
  attemptedGeneration = true;
  let result;
  try {
    result = EmailHtmlModifier.transformWithReport(inputHtmlEl.value, {
      imageUrl: imageUrlEl.value,
      description: descriptionEl.value,
      campaignMedium: campaignMediumEl.value,
      campaignName: campaignNameEl.value,
      isResponsive: responsiveToggleEl.checked,
    });
  } catch (error) {
    clearOutput();
    if (error.inspection) {
      renderInspection(error.inspection);
      renderReport(error.inspection, true);
      setStatus("Cannot generate yet. Resolve the highlighted errors.", "error");
      document.getElementById(error.inspection.errors[0].field).focus();
    } else {
      setStatus("Could not generate HTML. Check the input and try again.", "error");
      console.error("HTML conversion failed:", error);
    }
    return;
  }

  renderInspection(result.inspection);
  outputHtmlEl.value = result.html;
  outputDisplayEl.textContent = result.html;
  previewFrameEl.srcdoc = result.html;
  generatedInputs = inputSnapshot();
  latestReport = result.report;
  renderReport(result.report);
  refreshOutputState();
  // Highlighting is decorative: CDN failures must not affect the email output.
  try {
    if (typeof Prism !== "undefined") Prism.highlightElement(outputDisplayEl);
  } catch (error) {
    outputDisplayEl.textContent = result.html;
    console.warn("Syntax highlighting unavailable:", error);
  }
});

copyBtn.addEventListener("click", async () => {
  // Check values again in case autofill or another script changed them without
  // an input event. The disabled state alone is not the source of truth.
  if (!outputIsCurrent()) {
    refreshOutputState();
    return;
  }
  if (copying) return;
  const snapshot = generatedInputs;
  const html = outputHtmlEl.value;
  copying = true;
  copyBtn.disabled = true;
  try {
    await navigator.clipboard.writeText(html);
    if (outputIsCurrent() && generatedInputs === snapshot) setStatus("Copied. Paste the HTML into your email template.", "ready");
  } catch {
    if (outputIsCurrent() && generatedInputs === snapshot) setStatus("Copy failed. Select the generated code and copy it manually.", "error");
  } finally {
    copying = false;
    copyBtn.disabled = !outputIsCurrent();
  }
});

inspectInputs();
refreshOutputState();

// Tab toggle logic
function setActiveTab(activeTabId, inactiveTabId, showViewId, hideViewId) {
  document.getElementById(showViewId).classList.remove("hidden");
  document.getElementById(hideViewId).classList.add("hidden");
  document.getElementById(activeTabId).classList.add("text-accent", "border-accent", "border-b-2");
  document.getElementById(activeTabId).classList.remove("text-graymail");
  document.getElementById(inactiveTabId).classList.remove("text-accent", "border-accent", "border-b-2");
  document.getElementById(inactiveTabId).classList.add("text-graymail");
}

document.getElementById("tabCode").addEventListener("click", () =>
  setActiveTab("tabCode", "tabPreview", "codeView", "previewView")
);

document.getElementById("tabPreview").addEventListener("click", () =>
  setActiveTab("tabPreview", "tabCode", "previewView", "codeView")
);
