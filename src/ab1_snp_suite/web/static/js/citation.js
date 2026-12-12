(function () {
  "use strict";

  var PROTO = "htt" + "ps:/" + "/";

  var FALLBACK_META = {
    title: "AB1 SNP Suite",
    subtitle: "Zero-dependency Python software for Sanger (.ab1) chromatogram visualization, heterozygous SNP/indel calling, F/R concordance, and coding amino acid annotation",
    version: "1.0.0",
    release_date: "2026-12-11",
    year: 2026,
    license: "MIT",
    authors: [
      {
        given_names: "Umut",
        family_names: "Polat",
        name: "Umut Polat",
        affiliation: "Istanbul University-Cerrahpasa, Faculty of Veterinary Medicine, Department of Biochemistry"
      }
    ],
    repo_host: "github.com",
    repo_path: "umutpvet/ab1-snp-suite",
    doi: "10.5281/zenodo.25136490",
    citation_key: "polat2026ab1snpsuite"
  };

  var _cachedMeta = null;
  var _activeTab = "bibtex";
  var _toastFn = null;

  function _t(key) {
    return (typeof window !== "undefined" && window.AB1_I18N) ? window.AB1_I18N.t(key) : key;
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getMeta() {
    if (_cachedMeta) return _cachedMeta;
    var parsed = null;
    try {
      if (typeof document !== "undefined" && typeof document.getElementById === "function") {
        var el = document.getElementById("citationMetaJson");
        if (el && el.textContent && el.textContent.trim()) {
          parsed = JSON.parse(el.textContent);
        }
      }
    } catch (e) {
      parsed = null;
    }
    if (parsed && typeof parsed === "object" && parsed.title) {
      _cachedMeta = parsed;
    } else {
      _cachedMeta = FALLBACK_META;
    }
    return _cachedMeta;
  }

  function getRepoUrl(meta) {
    var m = meta || getMeta();
    if (!m.repo_host || !m.repo_path) return "";
    return PROTO + String(m.repo_host).replace(/^\/+|\/+$/g, "") + "/" + String(m.repo_path).replace(/^\/+/, "");
  }

  function getDoiUrl(meta) {
    var m = meta || getMeta();
    var doi = String(m.doi || "").trim();
    return doi ? (PROTO + "doi.org/" + doi) : "";
  }

  function formatBibtex() {
    var m = getMeta();
    var authors = Array.isArray(m.authors) && m.authors.length ? m.authors : FALLBACK_META.authors;
    var authorParts = [];
    for (var i = 0; i < authors.length; i++) {
      var a = authors[i];
      authorParts.push((a.family_names || "") + ", " + (a.given_names || ""));
    }
    var lines = [
      "@software{" + (m.citation_key || "polat2026ab1snpsuite") + ",",
      "  author       = {" + authorParts.join(" and ") + "},",
      "  title        = {" + (m.title || "AB1 SNP Suite") + ": " + (m.subtitle || "") + "},",
      "  version      = {" + (m.version || "1.0.0") + "},",
      "  year         = {" + (m.year || 2026) + "},",
      "  license      = {" + (m.license || "MIT") + "},",
      "  url          = {" + getRepoUrl(m) + "},"
    ];
    var doi = String(m.doi || "").trim();
    if (doi) {
      lines.push("  doi          = {" + doi + "},");
    }
    lines.push("}");
    return lines.join("\n");
  }

  function formatApa() {
    var m = getMeta();
    var authors = Array.isArray(m.authors) && m.authors.length ? m.authors : FALLBACK_META.authors;
    var formatted = [];
    for (var i = 0; i < authors.length; i++) {
      var a = authors[i];
      var givenParts = String(a.given_names || "").trim().split(/\s+/);
      var initials = [];
      for (var j = 0; j < givenParts.length; j++) {
        if (givenParts[j]) initials.push(givenParts[j].charAt(0) + ".");
      }
      formatted.push((a.family_names || "") + ", " + initials.join(" "));
    }
    var authorStr = formatted.length === 1
      ? formatted[0]
      : (formatted.slice(0, -1).join(", ") + ", & " + formatted[formatted.length - 1]);
    var urlPart = getDoiUrl(m) || getRepoUrl(m);
    return authorStr + " (" + (m.year || 2026) + "). "
      + (m.title || "AB1 SNP Suite") + " (Version " + (m.version || "1.0.0") + ") [Computer software]. "
      + urlPart;
  }

  function formatRis() {
    var m = getMeta();
    var authors = Array.isArray(m.authors) && m.authors.length ? m.authors : FALLBACK_META.authors;
    var lines = ["TY  - COMP"];
    for (var i = 0; i < authors.length; i++) {
      var a = authors[i];
      lines.push("AU  - " + (a.family_names || "") + ", " + (a.given_names || ""));
    }
    lines.push("TI  - " + (m.title || "AB1 SNP Suite") + ": " + (m.subtitle || ""));
    lines.push("PY  - " + (m.year || 2026));
    lines.push("VL  - " + (m.version || "1.0.0"));
    lines.push("UR  - " + getRepoUrl(m));
    var doi = String(m.doi || "").trim();
    if (doi) {
      lines.push("DO  - " + doi);
    }
    lines.push("ER  -");
    return lines.join("\n");
  }

  function getFormattedByTab(tab) {
    if (tab === "apa") return formatApa();
    if (tab === "ris") return formatRis();
    return formatBibtex();
  }

  function renderCiteModalContent() {
    if (typeof document === "undefined" || typeof document.getElementById !== "function") return;
    var m = getMeta();
    var authorBox = document.getElementById("citeAuthorBox");
    if (authorBox) {
      var authors = Array.isArray(m.authors) && m.authors.length ? m.authors : FALLBACK_META.authors;
      var aHtml = "";
      for (var i = 0; i < authors.length; i++) {
        var a = authors[i];
        var dispName = a.name || ((a.given_names || "") + " " + (a.family_names || "")).trim();
        aHtml += '<div class="cite-author-name">' + escapeHtml(dispName) + "</div>";
        if (a.affiliation) {
          aHtml += '<div class="cite-affiliation">' + escapeHtml(a.affiliation) + "</div>";
        }
      }
      aHtml += '<div class="cite-pills">'
        + '<span class="badge badge-ref">' + escapeHtml(_t("cite.version")) + ': v' + escapeHtml(m.version || "1.0.0") + "</span>"
        + '<span class="badge badge-plus">' + escapeHtml(_t("cite.license")) + ': ' + escapeHtml(m.license || "MIT") + "</span>"
        + (m.release_date ? ('<span class="badge badge-low">' + escapeHtml(_t("cite.release")) + ': ' + escapeHtml(m.release_date) + "</span>") : "")
        + (m.doi ? ('<span class="badge badge-3geno">DOI: ' + escapeHtml(m.doi) + "</span>") : "")
        + "</div>";
      authorBox.innerHTML = aHtml;
    }

    var codeEl = document.getElementById("citeCodeBlock");
    if (codeEl) {
      codeEl.textContent = getFormattedByTab(_activeTab);
    }

    if (typeof document.querySelectorAll === "function") {
      var tabs = document.querySelectorAll("button[data-cite-tab]");
      for (var t = 0; t < tabs.length; t++) {
        var tName = tabs[t].getAttribute("data-cite-tab");
        if (tabs[t].classList && typeof tabs[t].classList.toggle === "function") {
          tabs[t].classList.toggle("active", tName === _activeTab);
        }
      }
    }
  }

  function openCiteModal(initialTab) {
    if (initialTab === "bibtex" || initialTab === "apa" || initialTab === "ris") {
      _activeTab = initialTab;
    }
    renderCiteModalContent();
    if (typeof document !== "undefined" && typeof document.getElementById === "function") {
      var modal = document.getElementById("citeModal");
      if (modal && modal.classList && typeof modal.classList.remove === "function") {
        modal.classList.remove("hidden");
      }
    }
  }

  function closeCiteModal() {
    if (typeof document !== "undefined" && typeof document.getElementById === "function") {
      var modal = document.getElementById("citeModal");
      if (modal && modal.classList && typeof modal.classList.add === "function") {
        modal.classList.add("hidden");
      }
    }
  }

  function copyCitationText(text) {
    var done = function () {
      if (typeof _toastFn === "function") {
        _toastFn(_t("cite.copied"), false);
      }
      if (typeof document !== "undefined" && typeof document.getElementById === "function") {
        var st = document.getElementById("citeCopyStatus");
        if (st) {
          st.className = "status-msg status-ok";
          st.textContent = _t("cite.copied");
        }
      }
    };
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(text).then(done, function () {
          fallbackCopy(text, done);
        });
        return;
      }
    } catch (e) {}
    fallbackCopy(text, done);
  }

  function fallbackCopy(text, onDone) {
    try {
      if (typeof document !== "undefined" && typeof document.createElement === "function" && document.body) {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        if (typeof document.execCommand === "function") document.execCommand("copy");
        document.body.removeChild(ta);
      }
    } catch (e) {}
    if (typeof onDone === "function") onDone();
  }

  function wireCiteUi(showToastFn) {
    _toastFn = showToastFn || null;
    if (typeof document === "undefined" || typeof document.getElementById !== "function") return;
    var openers = ["citeBtn", "homeCiteBtn", "footerCiteBtn", "homeFooterCiteBtn"];
    for (var i = 0; i < openers.length; i++) {
      var btn = document.getElementById(openers[i]);
      if (btn) {
        btn.onclick = function () { openCiteModal(); };
      }
    }
    var closeBtn = document.getElementById("closeCiteModalBtn");
    if (closeBtn) closeBtn.onclick = closeCiteModal;
    var modal = document.getElementById("citeModal");
    if (modal && typeof modal.addEventListener === "function") {
      modal.addEventListener("click", function (ev) {
        if (ev.target === modal) closeCiteModal();
      });
    }
    if (typeof document.querySelectorAll === "function") {
      var tabs = document.querySelectorAll("button[data-cite-tab]");
      for (var t = 0; t < tabs.length; t++) {
        tabs[t].onclick = function (ev) {
          var tName = ev.currentTarget.getAttribute("data-cite-tab") || "bibtex";
          _activeTab = tName;
          var st = document.getElementById("citeCopyStatus");
          if (st) st.textContent = "";
          renderCiteModalContent();
        };
      }
    }
    var copyBtn = document.getElementById("copyCiteBtn");
    if (copyBtn) {
      copyBtn.onclick = function () {
        copyCitationText(getFormattedByTab(_activeTab));
      };
    }
  }

  if (typeof window !== "undefined") {
    window.AB1_CITATION = {
      getMeta: getMeta,
      getRepoUrl: getRepoUrl,
      getDoiUrl: getDoiUrl,
      formatBibtex: formatBibtex,
      formatApa: formatApa,
      formatRis: formatRis,
      openCiteModal: openCiteModal,
      closeCiteModal: closeCiteModal,
      renderCiteModalContent: renderCiteModalContent,
      wireCiteUi: wireCiteUi
    };
  }
})();
