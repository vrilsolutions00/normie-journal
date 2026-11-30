/* Apply approved wording overlays on public journal pages. Safe no-op if the file is empty or the page has no match. */
(function () {
  const script = document.currentScript;
  const here = new URL(script && script.src ? script.src : window.location.href);
  // overlay.js lives at the site root.
  const root = new URL(".", here);
  if (here.pathname.indexOf("/collab/") !== -1) {
    // not used inside the collab app
  }
  const jsonUrl = new URL("edits/approved.json", root).href;

  function pageNumsFromLocation() {
    const path = window.location.pathname;
    const m = path.match(/p(\d+)(?:-(\d+))?\.html/);
    if (m) return [m[1], m[2]].filter(Boolean);
    const hash = window.location.hash || "";
    const h = hash.match(/p(\d+)/g);
    return h ? h.map((x) => x.slice(1)) : [];
  }

  function applyEdit(edit, sheet) {
    const region = edit.region || {};
    const box = document.createElement("div");
    box.className = "approved-edit";
    box.setAttribute("data-edit-id", edit.id || "");
    const left = region.left != null ? region.left : 7;
    const top = region.top != null ? region.top : 14;
    const width = region.width != null ? region.width : 86;
    const height = region.height != null ? region.height : 8;
    box.style.cssText = [
      "position:absolute",
      "left:" + left + "%",
      "top:" + top + "%",
      "width:" + width + "%",
      "min-height:" + height + "%",
      "box-sizing:border-box",
      "padding:6px 10px",
      "background:#fff",
      "color:#1F1F1F",
      "font:italic 13px/1.35 Lora,Georgia,serif",
      "border:1.5px solid #0B9AAB",
      "border-radius:8px",
      "box-shadow:0 0 0 3px rgba(11,154,171,0.15)",
      "z-index:3",
      "pointer-events:none",
    ].join(";");
    const label = document.createElement("div");
    label.textContent = (edit.field_label || "Updated wording") + " · approved";
    label.style.cssText = "font:700 9px/1.2 Montserrat,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#08727F;margin-bottom:3px";
    const body = document.createElement("div");
    body.textContent = edit.after_text || "";
    box.appendChild(label);
    box.appendChild(body);
    sheet.style.position = sheet.style.position || "relative";
    sheet.appendChild(box);
  }

  fetch(jsonUrl, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : { edits: [] }))
    .then((data) => {
      const nums = pageNumsFromLocation();
      const edits = (data && data.edits) || [];
      const mine = edits.filter((e) => {
        const id = String(e.page_id || "");
        const ids = (e.page_ids || []).map(String);
        return nums.includes(id) || ids.some((n) => nums.includes(n));
      });
      if (!mine.length) return;
      const sheets = document.querySelectorAll(".sheet");
      mine.forEach((edit) => {
        const side = (edit.region && edit.region.sheet) || "l";
        let sheet = document.querySelector(".sheet." + side);
        if (!sheet && sheets.length) {
          // book.html may have many spreads; pick the sheet whose img matches the page id
          const want = String(edit.page_id || "");
          sheet = Array.from(document.querySelectorAll(".sheet img")).find((img) =>
            (img.getAttribute("src") || "").indexOf("p-" + want.padStart(2, "0")) !== -1 ||
            (img.getAttribute("src") || "").indexOf("p-" + want) !== -1
          );
          if (sheet) sheet = sheet.closest(".sheet");
        }
        if (sheet) applyEdit(edit, sheet);
      });
    })
    .catch(() => {});
})();
