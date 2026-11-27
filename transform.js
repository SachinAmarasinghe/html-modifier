// Shared email-fragment transformations. No editor or preview dependencies.
(() => {
  "use strict";

  const DEFAULT_TABLE_WIDTH = 700;
  const MSO_TABLE_STYLE = {
    "mso-table-lspace": "0pt", "mso-table-rspace": "0pt", "border-collapse": "collapse",
  };
  const TD_RESET_STYLE = {
    "font-size": "0", "line-height": "0", padding: "0", "mso-line-height-rule": "exactly",
  };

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

  function hasTemplateToken(value) {
    return /\*\|[\s\S]*?\|\*|\{\{|\{%/.test(value);
  }

  function needsImageBase(src) {
    return Boolean(src.trim()) && !hasScheme(src.trim()) && !hasTemplateToken(src);
  }

  function normalizeImageBase(value) {
    if (!value.trim()) return "";
    try {
      const url = new URL(value.trim());
      if (!/^https?:\/\//i.test(value.trim()) || !url.hostname ||
          url.username || url.password || url.search || url.hash) throw new Error();
      return url.href.replace(/\/+$/, "") + "/";
    } catch {
      throw new Error("Enter a full http:// or https:// directory URL without a username, password, query, or fragment.");
    }
  }

  function resolveImageSource(src, baseUrl) {
    // Photoshop's /images/... paths are treated as relative to the chosen
    // campaign directory, consistently with images/... in existing exports.
    return new URL(src.trim().replace(/^\/+/, ""), baseUrl).href;
  }

  // CSSOM serialization can drop Outlook's mso-* declarations. Keep the raw
  // declarations and split only at top-level semicolons (not inside URLs,
  // quoted strings, comments, or template expressions).
  function styleDeclarations(style) {
    const declarations = [];
    let start = 0, quote = "", depth = 0, comment = false;
    let templateEnd = "";
    for (let i = 0; i < style.length; i++) {
      const char = style[i];
      const pair = style.slice(i, i + 2);
      if (comment) {
        if (pair === "*/") { comment = false; i++; }
      } else if (templateEnd) {
        if (pair === templateEnd) { templateEnd = ""; i++; }
      } else if (quote) {
        if (char === "\\") i++;
        else if (char === quote) quote = "";
      } else if (pair === "/*") {
        comment = true; i++;
      } else if (pair === "{{" || pair === "{%" || pair === "*|") {
        templateEnd = { "{{": "}}", "{%": "%}", "*|": "|*" }[pair]; i++;
      } else if (char === '"' || char === "'") {
        quote = char;
      } else if (char === "(" || char === "[") {
        depth++;
      } else if (char === ")" || char === "]") {
        depth = Math.max(0, depth - 1);
      } else if (char === ";" && depth === 0) {
        declarations.push(style.slice(start, i).trim()); start = i + 1;
      }
    }
    declarations.push(style.slice(start).trim());
    return declarations.filter(Boolean);
  }

  function styleProperty(declaration) {
    return declaration.replace(/\/\*[\s\S]*?\*\//g, "").split(":", 1)[0].trim().toLowerCase();
  }

  // null removes a property; defaultsOnly preserves explicit design choices.
  function updateStyles(element, properties, defaultsOnly = false) {
    const declarations = styleDeclarations(element.getAttribute("style") || "");
    const existing = new Set(declarations.map(styleProperty));
    const retained = declarations.filter((declaration) =>
      defaultsOnly || !Object.hasOwn(properties, styleProperty(declaration))
    );
    for (const [name, value] of Object.entries(properties)) {
      if (value !== null && !(defaultsOnly && existing.has(name))) retained.push(`${name}:${value}`);
    }
    element.setAttribute("style", retained.join(";") + (retained.length ? ";" : ""));
  }

  function pixelWidth(value) {
    const match = /^(\d+(?:\.\d+)?)(?:px)?$/i.exec((value || "").trim());
    const width = match ? Number(match[1]) : 0;
    return Number.isFinite(width) && width > 0 ? width : null;
  }

  // Respect the pasted design's width (e.g. 600px Photoshop slices) rather
  // than forcing every email to the default.
  function detectDesignWidth(root, fallback = DEFAULT_TABLE_WIDTH) {
    for (const table of root.querySelectorAll("table")) {
      if (isNestedTable(table)) continue;
      const width = pixelWidth(table.getAttribute("width")) ||
        pixelWidth(table.style.width) || pixelWidth(table.style.maxWidth);
      if (width) return width;
    }
    return fallback;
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
  // tables first so nested tables are decomposed before their cells are moved.
  function decomposeTables(root, isResponsive, designWidth, report) {
    Array.from(root.querySelectorAll("table")).reverse().forEach((table) => {
      const nested = isNestedTable(table);
      Array.from(table.rows).forEach((row) => {
        if (isSpacerRow(row)) {
          row.remove();
          report.spacerRowsRemoved++;
          return;
        }
        const cells = ownCells(row);
        cells.forEach((td) => td.removeAttribute("colspan"));
        // A single-row inner table is already a self-contained band. This
        // also keeps generated HTML from gaining wrappers on each conversion.
        if (cells.length <= 1 || (nested && table.rows.length === 1)) return;
        const doc = root.ownerDocument;
        const bandTable = doc.createElement("table");
        bandTable.setAttribute("align", "center");
        bandTable.setAttribute("width", isResponsive || nested ? "100%" : String(designWidth));
        const bandBody = doc.createElement("tbody");
        const bandRow = doc.createElement("tr");
        // Keep comments between cells too; they may contain Outlook markup.
        while (row.firstChild) bandRow.appendChild(row.firstChild);
        bandBody.appendChild(bandRow);
        bandTable.appendChild(bandBody);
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
        updateStyles(table, MSO_TABLE_STYLE);
        return;
      }
      table.setAttribute("align", "center");
      if (isResponsive) {
        table.setAttribute("width", "100%");
        updateStyles(table, {
          ...MSO_TABLE_STYLE, width: "100%", "max-width": `${designWidth}px`,
          "min-width": null, height: null,
        });
      } else {
        table.setAttribute("width", String(designWidth));
        updateStyles(table, { ...MSO_TABLE_STYLE, width: `${designWidth}px`, height: null });
      }
    });
  }

  function processTds(root) {
    root.querySelectorAll("td").forEach((td) => {
      // Zeroed font-size/line-height closes slice gaps but would hide text,
      // so only cells without visible text get the reset.
      if (!td.textContent.trim()) {
        updateStyles(td, TD_RESET_STYLE, true);
      }
      if (!td.hasAttribute("valign")) td.setAttribute("valign", "top");
    });
  }

  function processImages(root, baseImageUrl, isResponsive, designWidth, report) {
    root.querySelectorAll("img").forEach((img) => {
      const src = img.getAttribute("src");
      if (!src) return;
      if (baseImageUrl && needsImageBase(src)) {
        img.setAttribute("src", resolveImageSource(src, baseImageUrl));
        report.imageUrlsUpdated++;
      }
      const widthAttribute = img.getAttribute("width");
      // A percentage is already relative to its cell; never treat it as pixels.
      const width = pixelWidth(widthAttribute) || (!widthAttribute ? pixelWidth(img.style.width) : null);
      updateStyles(img, {
        display: "block", "line-height": "0", "font-size": "0", "max-width": "100%",
        border: "0", outline: "none", "text-decoration": "none",
      }, true);
      img.setAttribute("border", "0");
      if (isResponsive) {
        img.removeAttribute("height");
        updateStyles(img, { height: "auto", "min-height": null, "max-height": null, "min-width": null, "max-width": "100%" });
        // Synchronize inline CSS with width attributes; remove fixed pixel
        // dimensions that would override the responsive width in email clients.
        if (width !== null) {
          updateStyles(img, { width: width >= 150 ? "100%" : `${width}px` });
        } else if (/^\d+(?:\.\d+)?%$/.test((widthAttribute || "").trim())) {
          updateStyles(img, { width: widthAttribute.trim() });
        }
        if (width === null) return;
        // Pin the cell to the slice's share of the design width so
        // multi-column grids keep their proportions as the table scales.
        const td = img.closest("td");
        if (td && !td.hasAttribute("width") && !td.style.width &&
            td.querySelectorAll("img").length === 1 && !td.textContent.trim() && width <= designWidth) {
          const pct = Math.round((width / designWidth) * 10000) / 100;
          td.setAttribute("width", `${pct}%`);
        }
        // Small images (icons) keep their fixed width.
        if (width >= 150) img.setAttribute("width", "100%");
      } else if (width !== null && width > designWidth) {
        img.setAttribute("width", String(designWidth));
        img.removeAttribute("height");
        updateStyles(img, { width: `${designWidth}px`, height: "auto" });
      }
    });
  }

  function injectPreheader(root, description) {
    const existing = root.querySelector("[data-email-preheader]");
    if (existing) {
      existing.textContent = description;
      return;
    }
    const firstTable = root.querySelector("table");
    if (!firstTable) return;
    const div = root.ownerDocument.createElement("div");
    div.setAttribute("data-email-preheader", "");
    div.setAttribute("style", "display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;");
    div.textContent = description;
    const td = root.ownerDocument.createElement("td");
    td.setAttribute("style", "padding:0;font-size:0;line-height:0;mso-line-height-rule:exactly;");
    td.setAttribute("valign", "top");
    td.appendChild(div);
    const tr = root.ownerDocument.createElement("tr");
    tr.appendChild(td);
    const firstRow = firstTable.rows[0];
    if (firstRow) {
      firstRow.parentNode.insertBefore(tr, firstRow);
    } else {
      (firstTable.tBodies[0] || firstTable.createTBody()).appendChild(tr);
    }
  }

  function processAnchors(root, campaignMedium, campaignName, report) {
    root.querySelectorAll("a").forEach((a) => {
      if (!a.getAttribute("style")) {
        a.setAttribute("style", "border:0;text-decoration:none;");
      }
      if (!campaignMedium && !campaignName) return;
      const href = a.getAttribute("href");
      if (!href || hasTemplateToken(href) || /^(mailto:|tel:|#|javascript:)/i.test(href)) return;
      // Only rewrite absolute and root-relative URLs; other relative hrefs
      // would change meaning if resolved against a placeholder origin.
      const isAbsolute = /^https?:\/\//i.test(href) || href.startsWith("//");
      const isRootRelative = href.startsWith("/") && !href.startsWith("//");
      if (!isAbsolute && !isRootRelative) return;
      try {
        const url = new URL(href, "https://utm-base.invalid");
        if (campaignMedium) url.searchParams.set("utm_medium", campaignMedium);
        if (campaignName) url.searchParams.set("utm_campaign", campaignName);
        const updatedHref = isRootRelative ? `${url.pathname}${url.search}${url.hash}` :
          href.startsWith("//") ? url.toString().replace(/^https:/, "") : url.toString();
        if (updatedHref !== href) report.linksTagged++;
        a.setAttribute("href", updatedHref);
      } catch {
        // Unparseable href — leave it unchanged.
      }
    });
  }

  function parseInput(html) {
    // Parse fragments in a body context so leading comments (including Outlook
    // conditional wrappers) and inline style blocks are not moved outside it.
    // A complete Photoshop export still contributes only its body content.
    const isDocument = /<(?:html|head|body)(?:\s|>)/i.test(html.replace(/<!--[\s\S]*?-->/g, ""));
    return new DOMParser().parseFromString(isDocument ? html : `<body>${html}`, "text/html");
  }

  function inspectDocument(doc, html, imageUrl) {
    const body = doc.body;
    const errors = [];
    const warnings = [];
    if (!html.trim()) {
      errors.push({ field: "inputHtml", message: "Paste your email HTML to begin." });
    } else if (!body.innerHTML.trim()) {
      errors.push({ field: "inputHtml", message: "The HTML has no body content to copy. Paste the email's table or body content." });
    }
    const rowspans = body.querySelectorAll("[rowspan]").length;
    if (rowspans) {
      errors.push({ field: "inputHtml", message: `Rowspans not supported: ${rowspans} element(s) span multiple rows. Rework these into separate rows before generating.` });
    }

    // Images in spacer rows will be removed, so they do not need hosting URLs.
    const spacerImages = new Set();
    body.querySelectorAll("table tr").forEach((row) => {
      if (isSpacerRow(row)) row.querySelectorAll("img").forEach(img => spacerImages.add(img));
    });
    const relativeSources = Array.from(body.querySelectorAll("img"))
      .filter(img => !spacerImages.has(img))
      .map(img => img.getAttribute("src") || "")
      .filter(needsImageBase);
    let normalizedImageUrl = "";
    try {
      normalizedImageUrl = normalizeImageBase(imageUrl);
      if (relativeSources.length && !normalizedImageUrl) {
        errors.push({ field: "imageUrl", message: `Add a base image URL for ${relativeSources.length} relative image path(s).` });
      }
    } catch (error) {
      errors.push({ field: "imageUrl", message: error.message });
    }

    let imageExample = null;
    if (relativeSources.length && normalizedImageUrl) {
      imageExample = { source: relativeSources[0], resolved: resolveImageSource(relativeSources[0], normalizedImageUrl) };
      const lastDirectory = new URL(normalizedImageUrl).pathname.split("/").filter(Boolean).at(-1);
      if (lastDirectory && relativeSources.some(src => src.trim().replace(/^(?:\/|\.\/)+/, "").split("/")[0] === lastDirectory)) {
        warnings.push({ code: "duplicate-image-directory", message: `The base URL and an image path both include “${lastDirectory}”. Check for a repeated directory such as /${lastDirectory}/${lastDirectory}/.` });
      }
    }

    const relativeLinks = Array.from(body.querySelectorAll("a[href]")).filter(a => {
      const href = a.getAttribute("href").trim();
      return href && !href.startsWith("#") && !hasScheme(href) && !hasTemplateToken(href);
    }).length;
    if (relativeLinks) {
      warnings.push({ code: "relative-links", message: `${relativeLinks} destination link(s) use relative URLs. Replace them with full http:// or https:// addresses before sending.` });
    }
    const headStyles = doc.head.querySelectorAll('style, link[rel~="stylesheet"]').length;
    if (headStyles) {
      warnings.push({ code: "head-styles", message: `${headStyles} style source(s) in <head> will be omitted from the copied fragment. Inline the styles you need before generating.` });
    }
    const detectedWidth = detectDesignWidth(body, null);
    return {
      errors, warnings, relativeImageCount: relativeSources.length,
      normalizedImageUrl, imageExample,
      designWidth: detectedWidth || DEFAULT_TABLE_WIDTH,
      usedDefaultWidth: detectedWidth === null,
    };
  }

  function inspectHTML(html, options = {}) {
    return inspectDocument(parseInput(html), html, options.imageUrl || "");
  }

  function transformWithReport(html, options = {}) {
    const {
      imageUrl = "", description = "", campaignMedium = "",
      campaignName = "", isResponsive = false,
    } = options;
    const doc = parseInput(html);
    const inspection = inspectDocument(doc, html, imageUrl);
    if (inspection.errors.length) {
      const error = new Error(inspection.errors[0].message);
      error.inspection = inspection;
      throw error;
    }
    const body = doc.body;
    const designWidth = inspection.designWidth;
    const report = {
      designWidth, usedDefaultWidth: inspection.usedDefaultWidth,
      imageUrlsUpdated: 0, linksTagged: 0, spacerRowsRemoved: 0,
      warnings: inspection.warnings,
    };
    decomposeTables(body, isResponsive, designWidth, report);
    processTables(body, isResponsive, designWidth);
    processTds(body);
    processImages(body, inspection.normalizedImageUrl, isResponsive, designWidth, report);
    if (description.trim()) injectPreheader(body, description.trim());
    processAnchors(body, campaignMedium.trim(), campaignName.trim(), report);
    return { html: body.innerHTML.trim(), report, inspection };
  }

  function transformHTML(html, options = {}) {
    return transformWithReport(html, options).html;
  }

  globalThis.EmailHtmlModifier = Object.freeze({ transformHTML, transformWithReport, inspectHTML });
})();
