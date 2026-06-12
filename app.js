// All transforms run on a document parsed with DOMParser (inert: no image
// fetches or event handlers fire), then serialize once at the end.

const DEFAULT_TABLE_WIDTH = 700;
const MSO_TABLE_STYLE = "mso-table-lspace:0pt;mso-table-rspace:0pt;border-collapse:collapse;";
const TD_RESET_STYLE = "font-size:0;line-height:0;padding:0;mso-line-height-rule:exactly;";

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

function flashButton(btn, text) {
  const original = btn.textContent;
  btn.textContent = text;
  setTimeout(() => { btn.textContent = original; }, 2000);
}

function isNestedTable(table) {
  return table.parentElement !== null && table.parentElement.closest("table") !== null;
}

// row.cells only includes the row's own cells, never those of nested tables.
function ownCells(row) {
  return Array.from(row.cells);
}

function hasScheme(src) {
  return /^[a-z][a-z0-9+.-]*:|^\/\//i.test(src);
}

function mergeStyle(baseStyle, existingStyle) {
  return existingStyle ? `${baseStyle} ${existingStyle}` : baseStyle;
}

// Respect the pasted design's width (e.g. 600px Photoshop slices) rather
// than forcing every email to the default.
function detectDesignWidth(root) {
  for (const table of root.querySelectorAll("table")) {
    if (isNestedTable(table)) continue;
    const width = (table.getAttribute("width") || "").trim();
    if (/^\d+$/.test(width)) return parseInt(width, 10);
  }
  return DEFAULT_TABLE_WIDTH;
}

function isSpacerRow(row) {
  const imgs = row.querySelectorAll("img");
  return (
    imgs.length > 0 &&
    !row.textContent.trim() &&
    Array.from(imgs).every(
      (img) => img.getAttribute("height") === "1" || /spacer/i.test(img.getAttribute("src") || "")
    )
  );
}

// Rebuild each table as a stack of self-contained bands: spacer rows are
// dropped, colspans stripped, and each multi-cell row moves into its own
// inner table so no row depends on a shared column grid. Processes deepest
// tables first so nested tables are decomposed before their row is cloned.
function decomposeTables(root, isResponsive, designWidth) {
  Array.from(root.querySelectorAll("table")).reverse().forEach((table) => {
    const nested = isNestedTable(table);
    Array.from(table.rows).forEach((row) => {
      if (isSpacerRow(row)) {
        row.remove();
        return;
      }
      const cells = ownCells(row);
      cells.forEach((td) => td.removeAttribute("colspan"));
      if (cells.length <= 1) return;
      const doc = root.ownerDocument;
      const bandTable = doc.createElement("table");
      bandTable.setAttribute("align", "center");
      bandTable.setAttribute("width", isResponsive || nested ? "100%" : String(designWidth));
      bandTable.appendChild(row.cloneNode(true));
      const wrapperTd = doc.createElement("td");
      wrapperTd.setAttribute("valign", "top");
      wrapperTd.appendChild(bandTable);
      row.innerHTML = "";
      row.appendChild(wrapperTd);
    });
  });
}

function processTables(root, isResponsive, designWidth) {
  root.querySelectorAll("table").forEach((table) => {
    table.removeAttribute("height");
    table.setAttribute("role", "presentation");
    table.setAttribute("border", "0");
    table.setAttribute("cellpadding", "0");
    table.setAttribute("cellspacing", "0");
    if (isNestedTable(table)) {
      // Inner layout tables keep their own width and alignment.
      table.setAttribute("style", mergeStyle(MSO_TABLE_STYLE, table.getAttribute("style")));
      return;
    }
    table.setAttribute("align", "center");
    if (isResponsive) {
      table.setAttribute("width", "100%");
      table.setAttribute("style", `${MSO_TABLE_STYLE}max-width:${designWidth}px;`);
    } else {
      table.setAttribute("width", String(designWidth));
      table.setAttribute("style", MSO_TABLE_STYLE);
    }
  });
}

function processTds(root) {
  root.querySelectorAll("td").forEach((td) => {
    // Zeroed font-size/line-height closes slice gaps but would hide text,
    // so only cells without visible text get the reset.
    if (!td.textContent.trim()) {
      td.setAttribute("style", mergeStyle(TD_RESET_STYLE, td.getAttribute("style")));
    }
    if (!td.hasAttribute("valign")) td.setAttribute("valign", "top");
  });
}

function processImages(root, baseImageUrl, isResponsive, designWidth) {
  root.querySelectorAll("img").forEach((img) => {
    const src = img.getAttribute("src");
    if (!src) return;
    if (baseImageUrl && !hasScheme(src)) {
      img.setAttribute("src", `${baseImageUrl.replace(/\/+$/, "")}/${src.replace(/^\/+/, "")}`);
    }
    const baseStyle = isResponsive
      ? "display:block;line-height:0;font-size:0;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;"
      : "display:block;line-height:0;font-size:0;max-width:100%;border:0;outline:none;text-decoration:none;";
    img.setAttribute("style", mergeStyle(baseStyle, img.getAttribute("style")));
    img.setAttribute("border", "0");
    const width = parseInt(img.getAttribute("width"), 10);
    if (isResponsive) {
      img.removeAttribute("height");
      if (Number.isNaN(width)) return;
      // Pin the cell to the slice's share of the design width so
      // multi-column grids keep their proportions as the table scales.
      const td = img.closest("td");
      if (td && td.querySelectorAll("img").length === 1 && !td.textContent.trim() && width <= designWidth) {
        const pct = Math.round((width / designWidth) * 10000) / 100;
        td.setAttribute("width", `${pct}%`);
      }
      // Small images (icons) keep their fixed width.
      if (width >= 150) img.setAttribute("width", "100%");
    } else if (!Number.isNaN(width) && width > designWidth) {
      img.setAttribute("width", String(designWidth));
      img.removeAttribute("height");
    }
  });
}

function injectPreheader(root, description) {
  const firstTable = root.querySelector("table");
  if (!firstTable) return;
  const div = root.ownerDocument.createElement("div");
  div.setAttribute("style", "display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;");
  div.textContent = description;
  const td = root.ownerDocument.createElement("td");
  td.setAttribute("style", "padding:0;font-size:0;line-height:0;mso-line-height-rule:exactly;");
  td.appendChild(div);
  const tr = root.ownerDocument.createElement("tr");
  tr.appendChild(td);
  const firstRow = firstTable.rows[0];
  if (firstRow) {
    firstRow.parentNode.insertBefore(tr, firstRow);
  } else {
    firstTable.appendChild(tr);
  }
}

function processAnchors(root, campaignMedium, campaignName) {
  root.querySelectorAll("a").forEach((a) => {
    if (!a.getAttribute("style")) {
      a.setAttribute("style", "border:0;text-decoration:none;");
    }
    if (!campaignMedium && !campaignName) return;
    const href = a.getAttribute("href");
    if (!href || /^(mailto:|tel:|#|javascript:)/i.test(href)) return;
    // Only rewrite absolute and root-relative URLs; other relative hrefs
    // would change meaning if resolved against a placeholder origin.
    const isAbsolute = /^https?:\/\//i.test(href) || href.startsWith("//");
    const isRootRelative = href.startsWith("/") && !href.startsWith("//");
    if (!isAbsolute && !isRootRelative) return;
    try {
      const url = new URL(href, "https://utm-base.invalid");
      if (campaignMedium) url.searchParams.set("utm_medium", campaignMedium);
      if (campaignName) url.searchParams.set("utm_campaign", campaignName);
      a.setAttribute("href", url.toString().replace(/^https:\/\/utm-base\.invalid/, ""));
    } catch {
      // Unparseable href — leave it unchanged.
    }
  });
}

modifyBtn.addEventListener("click", () => {
  if (!inputHtmlEl.value.trim()) {
    flashButton(modifyBtn, "⚠️ Paste HTML first");
    return;
  }
  const baseImageUrl = imageUrlEl.value.trim();
  if (!baseImageUrl) {
    flashButton(modifyBtn, "⚠️ Base Image URL required");
    return;
  }
  const description = descriptionEl.value.trim();
  const campaignMedium = campaignMediumEl.value.trim();
  const campaignName = campaignNameEl.value.trim();
  const isResponsive = responsiveToggleEl.checked;

  const body = new DOMParser().parseFromString(inputHtmlEl.value, "text/html").body;
  if (body.querySelector("[rowspan]")) {
    flashButton(modifyBtn, "⚠️ Rowspans not supported");
    return;
  }
  const designWidth = detectDesignWidth(body);

  decomposeTables(body, isResponsive, designWidth);
  processTables(body, isResponsive, designWidth);
  processTds(body);
  processImages(body, baseImageUrl, isResponsive, designWidth);
  if (description) injectPreheader(body, description);
  processAnchors(body, campaignMedium, campaignName);

  const html = body.innerHTML.trim();
  outputHtmlEl.value = html;
  outputDisplayEl.textContent = html;
  Prism.highlightElement(outputDisplayEl);
  previewFrameEl.srcdoc = html;
});

copyBtn.addEventListener("click", () => {
  navigator.clipboard
    .writeText(outputHtmlEl.value)
    .then(() => flashButton(copyBtn, "✅ Copied!"))
    .catch(() => flashButton(copyBtn, "❌ Failed"));
});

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
