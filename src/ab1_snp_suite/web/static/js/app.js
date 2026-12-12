(function () {
  "use strict";

  var SERVER_MODE = __SERVER_MODE__;
  var PROJECTS_ENABLED = __PROJECTS_ENABLED__;

  function _t(key, params) {
    if (typeof window !== "undefined" && window.AB1_I18N && typeof window.AB1_I18N.t === "function") {
      return window.AB1_I18N.t(key, params);
    }
    return key;
  }

  function getFrPairsData() {
    var fr = state.payload && state.payload.fr_pairs;
    if (fr && typeof fr === "object" && Number(fr.pair_count || 0) > 0) {
      return fr;
    }
    return null;
  }

  function hasFrPairs() {
    return !!getFrPairsData();
  }

  function getFrSamplePairMap() {
    var fr = getFrPairsData();
    var map = {};
    if (!fr || !Array.isArray(fr.pairs)) return map;
    for (var i = 0; i < fr.pairs.length; i++) {
      var pr = fr.pairs[i];
      if (!pr || typeof pr !== "object") continue;
      var fwd = pr.forward_sample || pr.forward || pr.fwd_sample || pr.f_sample || pr.fwd || "";
      var rev = pr.reverse_sample || pr.reverse || pr.rev_sample || pr.r_sample || pr.rev || "";
      var baseId = pr.pair_id || pr.base_id || pr.base_name || pr.id || ("Pair " + (i + 1));
      if (fwd) map[fwd] = { role: "F", partner: rev, baseId: baseId };
      if (rev) map[rev] = { role: "R", partner: fwd, baseId: baseId };
    }
    return map;
  }

  function getFrOverallConcordancePct(fr) {
    if (!fr || typeof fr !== "object") return null;
    if (fr.concordance_pct != null) return Number(fr.concordance_pct);
    if (fr.overall_concordance_pct != null) return Number(fr.overall_concordance_pct);
    if (Array.isArray(fr.pairs) && fr.pairs.length > 0) {
      var totConc = 0, totDisc = 0;
      for (var i = 0; i < fr.pairs.length; i++) {
        var pr = fr.pairs[i];
        if (!pr) continue;
        totConc += Number(pr.concordant_count || pr.concordant_loci || 0);
        totDisc += Number(pr.discordant_count || pr.discordant_loci || 0);
      }
      if (totConc + totDisc > 0) return (totConc / (totConc + totDisc)) * 100.0;
      if (fr.pairs[0].concordance_pct != null) return Number(fr.pairs[0].concordance_pct);
    }
    return null;
  }

  function getFrStatusForPos(pos, row) {
    var fr = getFrPairsData();
    if (!fr) return null;
    var pKey = String(pos);
    var preMap = fr.by_position || fr.locus_concordance || fr.positions || null;
    var pre = (preMap && preMap[pKey]) || (row && row.fr_concordance) || null;
    if (pre && typeof pre === "object") {
      var cCnt = Number(pre.concordant || pre.concordant_pairs || 0);
      var dCnt = Number(pre.discordant || pre.discordant_pairs || 0);
      var sCnt = Number(pre.single_strand || pre.single || pre.single_strand_pairs || 0)
        + Number(pre.low_qual_one_strand || 0);
      var stRaw = String(pre.status || "").toLowerCase();
      var status = "single";
      if (stRaw.indexOf("discord") >= 0 || dCnt > 0) status = "discordant";
      else if (stRaw.indexOf("concord") >= 0 || cCnt > 0) status = "concordant";
      return {
        status: status,
        concordant: cCnt,
        discordant: dCnt,
        single: sCnt,
        tooltip: "F/R: " + cCnt + " concordant, " + dCnt + " discordant, " + sCnt + " single-strand"
      };
    }

    var pairs = Array.isArray(fr.pairs) ? fr.pairs : [];
    var callsMap = (row && (row.evalCalls || row.calls)) || {};
    var conc = 0, disc = 0, single = 0;
    for (var i = 0; i < pairs.length; i++) {
      var pr = pairs[i];
      if (!pr) continue;
      var fwd = pr.forward_sample || pr.forward || pr.fwd_sample || pr.f_sample || pr.fwd || "";
      var rev = pr.reverse_sample || pr.reverse || pr.rev_sample || pr.r_sample || pr.rev || "";
      var fc = callsMap[fwd] ? (callsMap[fwd].eff || callsMap[fwd]) : null;
      var rc = callsMap[rev] ? (callsMap[rev].eff || callsMap[rev]) : null;
      var fValid = fc && fc.genotype_class && fc.genotype_class !== "NO_COV" && fc.genotype_class !== "LOW_QUAL";
      var rValid = rc && rc.genotype_class && rc.genotype_class !== "NO_COV" && rc.genotype_class !== "LOW_QUAL";
      if (fValid && rValid) {
        if (String(fc.call || "").toUpperCase() === String(rc.call || "").toUpperCase()) conc++;
        else disc++;
      } else if (fValid || rValid) {
        single++;
      }
    }
    var st = disc > 0 ? "discordant" : (conc > 0 ? "concordant" : "single");
    return {
      status: st,
      concordant: conc,
      discordant: disc,
      single: single,
      tooltip: "F/R: " + conc + " concordant, " + disc + " discordant, " + single + " single-strand"
    };
  }

  function renderFrPillHtml(frInfo) {
    if (!frInfo) return "";
    if (frInfo.status === "discordant") {
      return '<span class="fr-pill fr-discordant" title="' + escapeHtml(frInfo.tooltip) + '">\u26A0 F/R</span>';
    }
    if (frInfo.status === "concordant") {
      return '<span class="fr-pill fr-concordant" title="' + escapeHtml(frInfo.tooltip) + '">\u2713 F/R</span>';
    }
    return '<span class="fr-pill fr-single" title="' + escapeHtml(frInfo.tooltip) + '">1x</span>';
  }

  function getRowAnnotation(row, sampleNames) {
    if (typeof window === "undefined" || !window.AB1_ANNOTATION) return null;
    var refSeq = (state.payload && state.payload.reference && state.payload.reference.sequence) || "";
    if (!refSeq || !state.regions || !state.regions.length) return null;
    return window.AB1_ANNOTATION.annotateMatrixRow(refSeq, row, sampleNames, state.regions);
  }

  function renderAaBadgeHtml(ann) {
    if (!ann) return "";
    var tip = ann.region_name + " (" + ann.region_type + ", frame +" + ann.frame + ", strand " + ann.strand + ")"
      + "\nCodon #" + ann.codon_index + ": " + ann.ref_codon + " -> " + ann.alt_codon
      + "\n" + ann.badge_text;
    return '<span class="aa-badge ' + escapeHtml(ann.css_class || "aa-mis") + '" title="' + escapeHtml(tip) + '">'
      + escapeHtml(ann.badge_text) + "</span>";
  }
  var IUPAC_PAIR = {
    "AG": "R", "GA": "R",
    "CT": "Y", "TC": "Y",
    "CG": "S", "GC": "S",
    "AT": "W", "TA": "W",
    "GT": "K", "TG": "K",
    "AC": "M", "CA": "M"
  };
  var IUPAC_TO_DIPLOID = {
    "A": "A/A", "C": "C/C", "G": "G/G", "T": "T/T",
    "R": "A/G", "Y": "C/T", "S": "G/C", "W": "A/T", "K": "G/T", "M": "A/C"
  };
  var IUPAC_COMP = {
    "A": "T", "T": "A", "C": "G", "G": "C",
    "R": "Y", "Y": "R", "S": "S", "W": "W", "K": "M", "M": "K",
    "B": "V", "V": "B", "D": "H", "H": "D", "N": "N", "-": "-"
  };
  var IUPAC_REGEX_MAP = {
    "A": "A", "C": "C", "G": "G", "T": "T", "U": "T",
    "R": "[AG]", "Y": "[CT]", "S": "[GC]", "W": "[AT]", "K": "[GT]", "M": "[AC]",
    "B": "[CGT]", "D": "[AGT]", "H": "[ACT]", "V": "[ACG]", "N": "[ACGTN]"
  };

  var state = {
    payload: null,
    selectedPos: null,
    selectedSample: null,
    viewMode: "stacked",
    toolMode: "select",
    autoScaleY: true,
    rcView: false,
    showPhred: true,
    showBaseNum: true,
    showRefTrack: true,
    xZoom: 1.0,
    yGain: 1.0,
    windowBp: 15,
    channels: { A: true, C: true, G: true, T: true },
    enabledSamples: {},
    sampleGlobalMax: {},
    trackPreset: "all",
    minPhred: 20,
    minRatio: 0.25,
    searchPos: "",
    searchSample: "",
    segFilter: "all",
    onlyPolymorphic: true,
    motifQuery: "",
    motifMatches: [],
    motifMatchIdx: -1,
    selStart: null,
    selEnd: null,
    selSource: "__REF__",
    selIncludeIupac: true,
    renderedTracks: [],
    lastRenderMeta: null,
    dragActive: false,
    dragStartX: 0,
    dragStartPos: 1,
    dragMoved: false,
    selectDragActive: false,
    selectAnchorPos: null,
    minimapDragActive: false,
    theme: "light",
    refFile: null,
    ab1Files: [],
    activeProjectMeta: null,
    projectsList: [],
    newStudyRefFile: null,
    newStudyAb1Files: [],
    addAb1Files: [],
    coordMode: "ref",
    regions: [],
    activeRegionId: "",
    filterByRegion: false,
    sampleRefToRawPos: {},
    sampleRefToAlignedPos: {},
    activeView: "workspace",
    isDirty: false,
    homeFilter: "all",
    homeSearch: "",
    editMetaProjectId: null,
    focusRange: null,
    flags: [],
    flagFilter: "all",
    flagSearch: "",
    editingFlagId: null,
    activeFlagIdx: -1,
    triage: { decisions: {}, history: [] },
    triageUseMotif: false,
    triageShowReviewed: false,
    triageSkipCount: 0,
    triageSampleScope: "all",
    triageViewMode: "stacked",
    triageXZoom: 1.0,
    triageYGain: 1.0,
    triageRcView: false,
    lastTriagePos: null,
    confirmFilter: "right",
    confirmChromScope: "all",
    confirmExpandedPos: {},
    aaRegionId: "",
    aaStrand: "+",
    aaFrame: 1,
    aaVariantScope: "all"
  };

  var FLAG_STATUS_META = {
    confirmed: { icon: "\u2705", label: "Do\u011fruland\u0131", color: "#10b981" },
    review: { icon: "\u26a0\ufe0f", label: "\u015e\u00fcpheli", color: "#f59e0b" },
    artifact: { icon: "\u274c", label: "Artefakt", color: "#ef4444" },
    note: { icon: "\uD83D\uDEA9", label: "Not", color: "#6366f1" }
  };

  function getFlagStatusMeta(status) {
    return FLAG_STATUS_META[status] || FLAG_STATUS_META.note;
  }

  function normalizeFlagObj(raw, idx) {
    if (!raw || typeof raw !== "object") return null;
    var p = Math.round(Number(raw.pos));
    if (isNaN(p) || p < 1) return null;
    var ep = (raw.end_pos != null && raw.end_pos !== "" && !isNaN(Number(raw.end_pos))) ? Math.round(Number(raw.end_pos)) : null;
    if (ep != null && ep < p) { var tmp = p; p = ep; ep = tmp; }
    if (ep != null && ep === p) ep = null;
    var st = String(raw.status || "note");
    if (!FLAG_STATUS_META[st]) st = "note";
    return {
      id: String(raw.id || ("flg_" + Date.now() + "_" + (idx || 0) + "_" + Math.floor(Math.random() * 10000))),
      pos: p,
      end_pos: ep,
      status: st,
      label: String(raw.label || "").trim(),
      sample: String(raw.sample || "").trim(),
      note: String(raw.note || "").trim(),
      created_at: String(raw.created_at || new Date().toISOString())
    };
  }

  function getFlags() {
    return state.flags.slice();
  }

  function getFlagsAtPos(refPos) {
    if (refPos == null) return [];
    var out = [];
    for (var i = 0; i < state.flags.length; i++) {
      var f = state.flags[i];
      if (f.pos === refPos || (f.end_pos != null && refPos >= f.pos && refPos <= f.end_pos)) {
        out.push(f);
      }
    }
    return out;
  }

  function autoSaveFlagsToServer() {
    markDirty();
    if (SERVER_MODE && PROJECTS_ENABLED && state.activeProjectMeta && state.activeProjectMeta.id && typeof fetch === "function") {
      var pid = state.activeProjectMeta.id;
      var ui = collectUiState();
      apiJson("/api/projects/" + encodeURIComponent(pid) + "/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ui_state: ui })
      }).then(function (data) {
        if (data.meta && state.activeProjectMeta && state.activeProjectMeta.id === pid) {
          state.activeProjectMeta = data.meta;
        }
        setDirty(false);
        renderStudyBar();
      }).catch(function () {});
    }
  }

  function addFlag(opts, skipAutoSave) {
    var flg = normalizeFlagObj(opts, state.flags.length);
    if (!flg) return null;
    state.flags.push(flg);
    state.flags.sort(function (a, b) {
      if (a.pos !== b.pos) return a.pos - b.pos;
      return a.created_at < b.created_at ? -1 : 1;
    });
    if (!skipAutoSave) autoSaveFlagsToServer();
    renderFlagsPanel();
    renderMatrix();
    renderChromatogram();
    return flg;
  }

  function updateFlag(id, patch) {
    for (var i = 0; i < state.flags.length; i++) {
      if (state.flags[i].id === id) {
        var merged = {
          id: state.flags[i].id,
          pos: patch.pos != null ? patch.pos : state.flags[i].pos,
          end_pos: patch.hasOwnProperty("end_pos") ? patch.end_pos : state.flags[i].end_pos,
          status: patch.status != null ? patch.status : state.flags[i].status,
          label: patch.label != null ? patch.label : state.flags[i].label,
          sample: patch.sample != null ? patch.sample : state.flags[i].sample,
          note: patch.note != null ? patch.note : state.flags[i].note,
          created_at: state.flags[i].created_at
        };
        var norm = normalizeFlagObj(merged, i);
        if (!norm) return null;
        state.flags[i] = norm;
        state.flags.sort(function (a, b) { return a.pos - b.pos; });
        autoSaveFlagsToServer();
        renderFlagsPanel();
        renderMatrix();
        renderChromatogram();
        return norm;
      }
    }
    return null;
  }

  function removeFlag(id) {
    var next = [];
    var removed = false;
    for (var i = 0; i < state.flags.length; i++) {
      if (state.flags[i].id === id) removed = true;
      else next.push(state.flags[i]);
    }
    if (!removed) return false;
    state.flags = next;
    autoSaveFlagsToServer();
    renderFlagsPanel();
    renderMatrix();
    renderChromatogram();
    return true;
  }

  function jumpToFlag(id) {
    var target = null;
    var foundIdx = -1;
    for (var i = 0; i < state.flags.length; i++) {
      if (state.flags[i].id === id) { target = state.flags[i]; foundIdx = i; break; }
    }
    if (!target) return false;
    state.activeFlagIdx = foundIdx;
    var b = getActiveBounds();
    if (b.focused && (target.pos < b.lo || target.pos > b.hi || (target.end_pos != null && target.end_pos > b.hi))) {
      state.focusRange = null;
      refreshActiveMotifAfterFocusChange();
      showToast("Focus kald\u0131r\u0131ld\u0131 \u2014 Flag pozisyonuna (#" + target.pos + ") atland\u0131.", false);
    }
    state.selectedPos = clampPos(target.pos);
    if (target.end_pos != null && target.end_pos > target.pos) {
      state.selStart = clampPos(target.pos);
      state.selEnd = clampPos(target.end_pos);
    }
    if (target.sample) {
      state.selectedSample = target.sample;
      if (!state.enabledSamples[target.sample]) {
        state.trackPreset = "custom";
        state.enabledSamples[target.sample] = true;
      }
    }
    renderFocusBar();
    renderHeaderAndKpis();
    var rows = renderMatrix();
    renderPosSelector(rows);
    renderSampleToggles();
    renderChromatogram();
    var sec = el("chromSection");
    if (sec && typeof sec.scrollIntoView === "function") {
      try { sec.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {}
    }
    return true;
  }

  function openFlagModal(preset) {
    var modal = el("flagModal");
    if (!modal) return;
    var opts = preset || {};
    var editObj = null;
    if (opts.editId) {
      for (var i = 0; i < state.flags.length; i++) {
        if (state.flags[i].id === opts.editId) { editObj = state.flags[i]; break; }
      }
    }
    state.editingFlagId = editObj ? editObj.id : null;
    if (el("flagModalTitle")) {
      el("flagModalTitle").textContent = editObj ? "\uD83D\uDEA9 Flag D\u00fczenle" : "\uD83D\uDEA9 Flag / Yer \u0130mi Ekle";
    }
    var refLen = getRefLength();
    var defPos = editObj ? editObj.pos : (opts.pos != null ? opts.pos : (state.selectedPos || 1));
    var defEnd = editObj ? editObj.end_pos : (opts.end_pos != null ? opts.end_pos : null);
    if (el("flagPosInput")) {
      if (refLen > 0) el("flagPosInput").max = String(refLen);
      el("flagPosInput").value = defPos != null ? String(defPos) : "";
    }
    if (el("flagEndPosInput")) {
      if (refLen > 0) el("flagEndPosInput").max = String(refLen);
      el("flagEndPosInput").value = defEnd != null ? String(defEnd) : "";
    }
    if (el("flagStatusSelect")) el("flagStatusSelect").value = editObj ? editObj.status : (opts.status || "note");
    if (el("flagLabelInput")) el("flagLabelInput").value = editObj ? editObj.label : (opts.label || "");
    if (el("flagNoteInput")) el("flagNoteInput").value = editObj ? editObj.note : (opts.note || "");

    var sSel = el("flagSampleSelect");
    if (sSel) {
      var names = (state.payload && state.payload.sample_names) || [];
      var curS = editObj ? editObj.sample : (opts.sample != null ? opts.sample : (state.selectedSample || ""));
      var sHtml = '<option value="">(T\u00fcm \u00f6rnekler / Genel)</option>';
      for (var j = 0; j < names.length; j++) {
        sHtml += '<option value="' + escapeHtml(names[j]) + '"' + (names[j] === curS ? " selected" : "") + '>' + escapeHtml(names[j]) + '</option>';
      }
      sSel.innerHTML = sHtml;
    }
    if (el("flagModalStatus")) el("flagModalStatus").textContent = "";
    modal.classList.remove("hidden");
  }

  function renderFlagsPanel() {
    var total = state.flags.length;
    if (el("flagsCountBadge")) el("flagsCountBadge").textContent = String(total);
    if (el("topFlagsBadge")) el("topFlagsBadge").textContent = "\uD83D\uDEA9 " + total + " Flag";

    var listEl = el("flagsList");
    if (!listEl) return;

    var q = String(state.flagSearch || "").trim().toLowerCase();
    var filtered = [];
    for (var i = 0; i < state.flags.length; i++) {
      var f = state.flags[i];
      if (state.flagFilter !== "all" && f.status !== state.flagFilter) continue;
      if (q) {
        var hay = (String(f.pos) + " " + String(f.end_pos || "") + " " + f.label + " " + f.sample + " " + f.note + " " + f.status).toLowerCase();
        if (hay.indexOf(q) === -1) continue;
      }
      filtered.push(f);
    }

    if (filtered.length === 0) {
      listEl.innerHTML = '<div style="grid-column:1 / -1;text-align:center;padding:22px 12px;color:var(--text-faint);font-size:12px;">'
        + (total === 0
          ? "Hen\u00fcz i\u015faretlenmi\u015f pozisyon yok \u2014 kromatogramda <strong>F</strong> tu\u015funa bas\u0131n, <strong>\uD83D\uDEA9 Flag Ekle</strong>&apos;ye t\u0131klay\u0131n veya SNP Matrisi sat\u0131rlar\u0131ndaki \uD83D\uDEA9 ikonunu kullan\u0131n."
          : "Filtreye uyan flag bulunamad\u0131.")
        + '</div>';
      return;
    }

    var refSeq = ((state.payload && state.payload.reference && state.payload.reference.sequence) || "").toUpperCase();
    var html = "";
    for (var j = 0; j < filtered.length; j++) {
      var fl = filtered[j];
      var sm = getFlagStatusMeta(fl.status);
      var posRangeStr = fl.end_pos != null ? ("Pos " + fl.pos + "\u2013" + fl.end_pos) : ("Pos " + fl.pos);
      var refB = (fl.pos >= 1 && fl.pos <= refSeq.length) ? (" (" + refSeq.charAt(fl.pos - 1) + ")") : "";
      var reg = getRegionForPos(fl.pos);
      var regTag = reg ? (' <span class="region-badge region-pill-' + escapeHtml(reg.type || "Custom") + '">' + escapeHtml(reg.name) + ' #' + reg.localPos + '</span>') : "";
      var sampleTag = fl.sample ? (' <span class="badge badge-plus">' + escapeHtml(fl.sample) + '</span>') : "";
      var fidAttr = escapeHtml(fl.id);
      html += '<article class="flag-card flag-card-' + escapeHtml(fl.status) + '" data-flag-card="' + fidAttr + '">'
        + '<div class="flag-card-top">'
        + '<span class="flag-card-pos">' + escapeHtml(posRangeStr + refB) + regTag + '</span>'
        + '<span class="flag-badge flag-status-' + escapeHtml(fl.status) + '">' + sm.icon + ' ' + escapeHtml(sm.label) + '</span>'
        + '</div>'
        + (fl.label || sampleTag ? ('<div style="font-size:12px;font-weight:700;color:var(--text);">' + escapeHtml(fl.label || "") + sampleTag + '</div>') : "")
        + (fl.note ? ('<div class="flag-card-note">' + escapeHtml(fl.note) + '</div>') : "")
        + '<div class="flag-card-actions">'
        + '<button type="button" class="btn btn-sm btn-primary" data-flag-act="jump" data-fid="' + fidAttr + '">Git</button>'
        + '<button type="button" class="btn btn-sm" data-flag-act="edit" data-fid="' + fidAttr + '">D\u00fczenle</button>'
        + '<button type="button" class="btn btn-sm" data-flag-act="delete" data-fid="' + fidAttr + '">Sil</button>'
        + '</div>'
        + '</article>';
    }
    listEl.innerHTML = html;

    var cards = listEl.querySelectorAll(".flag-card");
    for (var c = 0; c < cards.length; c++) {
      cards[c].onclick = function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest("button[data-flag-act]")) return;
        jumpToFlag(ev.currentTarget.getAttribute("data-flag-card"));
      };
    }
    var btns = listEl.querySelectorAll("button[data-flag-act]");
    for (var b = 0; b < btns.length; b++) {
      btns[b].onclick = function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var act = ev.currentTarget.getAttribute("data-flag-act");
        var fid = ev.currentTarget.getAttribute("data-fid");
        if (act === "jump") jumpToFlag(fid);
        else if (act === "edit") openFlagModal({ editId: fid });
        else if (act === "delete") removeFlag(fid);
      };
    }
  }

  var REGION_COLORS = {
    Exon: { stroke: "#059669", fill: "rgba(16, 185, 129, 0.22)", text: "#047857" },
    Intron: { stroke: "#d97706", fill: "rgba(217, 119, 6, 0.20)", text: "#b45309" },
    CDS: { stroke: "#4f46e5", fill: "rgba(79, 70, 229, 0.22)", text: "#4338ca" },
    UTR: { stroke: "#0284c7", fill: "rgba(2, 132, 199, 0.22)", text: "#0369a1" },
    Custom: { stroke: "#9333ea", fill: "rgba(147, 51, 234, 0.22)", text: "#7e22ce" }
  };

  function getRegionColors(type) {
    return REGION_COLORS[type] || REGION_COLORS.Custom;
  }

  function getActiveRegion() {
    if (!state.activeRegionId) return null;
    for (var i = 0; i < state.regions.length; i++) {
      if (state.regions[i].id === state.activeRegionId) return state.regions[i];
    }
    return null;
  }

  function getRegionForPos(refPos) {
    if (refPos == null || isNaN(Number(refPos))) return null;
    var p = Number(refPos);
    var act = getActiveRegion();
    if (act && p >= act.start && p <= act.end) {
      var offA = act.startNum != null ? Number(act.startNum) : 1;
      return {
        id: act.id,
        name: act.name,
        type: act.type || "Custom",
        start: act.start,
        end: act.end,
        startNum: offA,
        localPos: offA + (p - act.start)
      };
    }
    for (var i = 0; i < state.regions.length; i++) {
      var r = state.regions[i];
      if (p >= r.start && p <= r.end) {
        var off = r.startNum != null ? Number(r.startNum) : 1;
        return {
          id: r.id,
          name: r.name,
          type: r.type || "Custom",
          start: r.start,
          end: r.end,
          startNum: off,
          localPos: off + (p - r.start)
        };
      }
    }
    return null;
  }

  function getSampleRawAb1Pos(sampleName, refPos) {
    if (!sampleName || refPos == null) return null;
    var smap = state.sampleRefToRawPos && state.sampleRefToRawPos[sampleName];
    if (smap && smap[refPos] != null) return Number(smap[refPos]);
    return null;
  }

  function getSampleAlignedPos(sampleName, refPos) {
    if (!sampleName || refPos == null) return null;
    var smap = state.sampleRefToAlignedPos && state.sampleRefToAlignedPos[sampleName];
    if (smap && smap[refPos] != null) return Number(smap[refPos]);
    return null;
  }

  function formatPositionLabel(refPos, sampleName, mode) {
    var m = mode || state.coordMode || "ref";
    if (m === "sample") {
      var rawP = sampleName ? getSampleRawAb1Pos(sampleName, refPos) : null;
      if (rawP != null) return "#" + rawP;
      return refPos != null ? ("Ref " + refPos) : "INS";
    }
    if (m === "region") {
      var reg = getRegionForPos(refPos);
      if (reg) return reg.name + " #" + reg.localPos;
      if (refPos != null && state.selStart != null && state.selEnd != null) {
        var sLo = Math.min(state.selStart, state.selEnd);
        var sHi = Math.max(state.selStart, state.selEnd);
        if (refPos >= sLo && refPos <= sHi) {
          return "Sel #" + (refPos - sLo + 1);
        }
      }
      return refPos != null ? ("Ref " + refPos) : "INS";
    }
    return refPos != null ? String(refPos) : "INS";
  }

  function getTrackRulerTickInfo(bObj, sampleName) {
    var m = state.coordMode || "ref";
    if (m === "sample") {
      var rp = bObj.raw_pos != null ? Number(bObj.raw_pos) : (bObj.ref_pos != null ? getSampleRawAb1Pos(sampleName, bObj.ref_pos) : null);
      if (rp != null) return { num: rp, label: String(rp), mode: "sample" };
      if (bObj.ref_pos != null) return { num: Number(bObj.ref_pos), label: String(bObj.ref_pos), mode: "ref" };
      return null;
    }
    if (m === "region") {
      if (bObj.ref_pos != null) {
        var reg = getRegionForPos(bObj.ref_pos);
        if (reg) return { num: reg.localPos, label: String(reg.localPos), mode: "region" };
        if (state.selStart != null && state.selEnd != null) {
          var sLo = Math.min(state.selStart, state.selEnd);
          var sHi = Math.max(state.selStart, state.selEnd);
          if (bObj.ref_pos >= sLo && bObj.ref_pos <= sHi) {
            var sp = bObj.ref_pos - sLo + 1;
            return { num: sp, label: String(sp), mode: "selection" };
          }
        }
        return { num: Number(bObj.ref_pos), label: String(bObj.ref_pos), mode: "fallback" };
      }
      return null;
    }
    if (bObj.ref_pos != null) return { num: Number(bObj.ref_pos), label: String(bObj.ref_pos), mode: "ref" };
    return null;
  }

  function renderRegionBar() {
    var sel = el("activeRegionSelect");
    if (sel) {
      var html = '<option value="">' + escapeHtml(_t("region.all_ref")) + '</option>';
      for (var i = 0; i < state.regions.length; i++) {
        var r = state.regions[i];
        var lbl = r.name + " (" + r.type + ": " + r.start + "\u2013" + r.end + ")";
        var sAttr = r.id === state.activeRegionId ? " selected" : "";
        html += '<option value="' + escapeHtml(r.id) + '"' + sAttr + '>' + escapeHtml(lbl) + '</option>';
      }
      sel.innerHTML = html;
    }
    if (el("filterByRegionChk")) {
      el("filterByRegionChk").checked = !!state.filterByRegion;
      el("filterByRegionChk").disabled = !state.activeRegionId;
    }
    var pills = el("regionPills");
    if (!pills) return;
    if (state.regions.length === 0) {
      pills.innerHTML = '<span style="font-size:11px;color:var(--text-faint);">' + escapeHtml(_t("region.empty_hint")) + '</span>';
      return;
    }
    var pHtml = "";
    for (var j = 0; j < state.regions.length; j++) {
      var rg = state.regions[j];
      var isAct = rg.id === state.activeRegionId;
      var lenBp = rg.end - rg.start + 1;
      var offStr = (rg.startNum != null && Number(rg.startNum) !== 1) ? (" [#" + rg.startNum + "..]") : "";
      var isCoding = rg.type === "Exon" || rg.type === "CDS";
      var frameVal = (rg.frame === 2 || rg.frame === 3) ? rg.frame : 1;
      var strandVal = rg.strand === "-" ? "-" : "+";
      var codingTag = isCoding ? (", +" + frameVal + "/" + strandVal) : "";
      pHtml += '<span class="region-pill region-pill-' + escapeHtml(rg.type || "Custom") + (isAct ? " active" : "") + '" data-region-id="' + escapeHtml(rg.id) + '" title="Click to jump &amp; activate region">'
        + '<span>' + escapeHtml(rg.name) + ' (' + rg.start + '\u2013' + rg.end + ', ' + lenBp + 'bp' + codingTag + offStr + ')</span>'
        + '<button type="button" class="region-pill-focus" data-focus-region="' + escapeHtml(rg.id) + '" title="Focus on this region">&#127919;</button>'
        + '<button type="button" class="region-pill-rm" data-del-region="' + escapeHtml(rg.id) + '" title="Delete region">&times;</button>'
        + '</span>';
    }
    pills.innerHTML = pHtml;

    var pillEls = pills.querySelectorAll(".region-pill");
    for (var p = 0; p < pillEls.length; p++) {
      pillEls[p].onclick = function (ev) {
        if (ev.target && ev.target.getAttribute && (ev.target.getAttribute("data-del-region") || ev.target.getAttribute("data-focus-region"))) return;
        var rid = ev.currentTarget.getAttribute("data-region-id");
        state.activeRegionId = rid;
        var found = getActiveRegion();
        if (found) {
          state.selectedPos = clampPos(found.start);
        }
        renderRegionBar();
        var rows = renderMatrix();
        applyTrackPreset();
        renderPosSelector(rows);
        renderSampleToggles();
        renderChromatogram();
      };
    }
    var focusBtns = pills.querySelectorAll(".region-pill-focus");
    for (var f = 0; f < focusBtns.length; f++) {
      focusBtns[f].onclick = function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var fid = ev.currentTarget.getAttribute("data-focus-region");
        for (var rfi = 0; rfi < state.regions.length; rfi++) {
          if (state.regions[rfi].id === fid) {
            state.activeRegionId = fid;
            setFocusRange(state.regions[rfi].start, state.regions[rfi].end, state.regions[rfi].name);
            break;
          }
        }
      };
    }
    var delBtns = pills.querySelectorAll(".region-pill-rm");
    for (var d = 0; d < delBtns.length; d++) {
      delBtns[d].onclick = function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var delId = ev.currentTarget.getAttribute("data-del-region");
        var next = [];
        for (var k = 0; k < state.regions.length; k++) {
          if (state.regions[k].id !== delId) next.push(state.regions[k]);
        }
        state.regions = next;
        if (state.activeRegionId === delId) {
          state.activeRegionId = "";
          state.filterByRegion = false;
        }
        markDirty();
        renderRegionBar();
        var rows = renderMatrix();
        renderPosSelector(rows);
        renderChromatogram();
      };
    }
  }

  function el(id) { return document.getElementById(id); }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function compBase(ch) {
    var u = String(ch || "").toUpperCase();
    return IUPAC_COMP[u] || u;
  }

  function revCompSeq(seq) {
    var out = "";
    for (var i = seq.length - 1; i >= 0; i--) {
      out += compBase(seq.charAt(i));
    }
    return out;
  }

  function getRefLength() {
    var ref = (state.payload && state.payload.reference) || {};
    if (ref.length && ref.length > 0) return Number(ref.length);
    if (ref.sequence) return ref.sequence.length;
    var pos = (state.payload && state.payload.positions) || [];
    return pos.length > 0 ? Math.max.apply(null, pos) : 0;
  }

  function getActiveBounds() {
    var refLen = getRefLength();
    if (refLen <= 0) return { lo: 1, hi: 0, len: 0, focused: false, label: "" };
    if (state.focusRange && state.focusRange.start != null && state.focusRange.end != null) {
      var lo = Math.max(1, Math.min(refLen, Math.round(Math.min(state.focusRange.start, state.focusRange.end))));
      var hi = Math.max(lo, Math.min(refLen, Math.round(Math.max(state.focusRange.start, state.focusRange.end))));
      return {
        lo: lo,
        hi: hi,
        len: hi - lo + 1,
        focused: true,
        label: String(state.focusRange.label || "")
      };
    }
    return { lo: 1, hi: refLen, len: refLen, focused: false, label: "" };
  }

  function renderFocusBar() {
    var b = getActiveBounds();
    var refLen = getRefLength();
    if (el("focusStartInput")) {
      if (refLen > 0) el("focusStartInput").max = String(refLen);
      if (b.focused) el("focusStartInput").value = String(b.lo);
    }
    if (el("focusEndInput")) {
      if (refLen > 0) {
        el("focusEndInput").max = String(refLen);
        el("focusEndInput").placeholder = String(refLen);
      }
      if (b.focused) el("focusEndInput").value = String(b.hi);
    }
    if (el("clearFocusBtn")) {
      el("clearFocusBtn").classList.toggle("hidden", !b.focused);
      el("clearFocusBtn").disabled = !b.focused;
    }
    if (el("focusActiveBadge")) {
      if (b.focused) {
        el("focusActiveBadge").classList.remove("hidden");
        var lblPart = b.label ? (b.label + " (") : "";
        var lblEnd = b.label ? ")" : "";
        el("focusActiveBadge").textContent = "\uD83C\uDFAF Focus: " + lblPart + b.lo + "\u2013" + b.hi + " \u00b7 " + b.len + " bp" + lblEnd;
      } else {
        el("focusActiveBadge").classList.add("hidden");
        el("focusActiveBadge").textContent = "";
      }
    }
    if (el("gotoPosInput") && b.len > 0) {
      el("gotoPosInput").min = String(b.lo);
      el("gotoPosInput").max = String(b.hi);
      el("gotoPosInput").placeholder = b.lo + ".." + b.hi;
    }
  }

  function refreshActiveMotifAfterFocusChange() {
    if (!state.motifQuery) return;
    var rcOn = el("motifRcChk") ? !!el("motifRcChk").checked : true;
    state.motifMatches = findMotifMatches(state.motifQuery, rcOn);
    state.motifMatchIdx = state.motifMatches.length > 0 ? 0 : -1;
    var st = el("motifMatchStatus");
    if (st) {
      if (state.motifMatches.length === 0) {
        st.className = "status-msg status-err";
        st.textContent = "0 matches";
      } else {
        var m = state.motifMatches[0];
        st.className = "status-msg status-ok";
        st.textContent = "1 / " + state.motifMatches.length + " @ " + m.start + "\u2013" + m.end + " (" + m.strand + ")";
      }
    }
  }

  function setFocusRange(start, end, label, skipDirty) {
    var refLen = getRefLength();
    var sNum = Number(start);
    var eNum = Number(end);
    if (isNaN(sNum) || isNaN(eNum) || sNum < 1 || eNum < 1) return false;
    var lo = Math.round(Math.min(sNum, eNum));
    var hi = Math.round(Math.max(sNum, eNum));
    if (refLen > 0) {
      lo = Math.max(1, Math.min(refLen, lo));
      hi = Math.max(lo, Math.min(refLen, hi));
    }
    state.focusRange = { start: lo, end: hi, label: String(label || "").trim() };
    if (state.selStart != null && state.selEnd != null) {
      var sLo = Math.min(state.selStart, state.selEnd);
      var sHi = Math.max(state.selStart, state.selEnd);
      if (sHi < lo || sLo > hi) {
        state.selStart = null;
        state.selEnd = null;
      } else {
        state.selStart = Math.max(lo, sLo);
        state.selEnd = Math.min(hi, sHi);
      }
    }
    if (state.selectedPos == null || state.selectedPos < lo || state.selectedPos > hi) {
      var inPos = null;
      var positions = (state.payload && state.payload.positions) || [];
      for (var i = 0; i < positions.length; i++) {
        if (positions[i] >= lo && positions[i] <= hi) { inPos = positions[i]; break; }
      }
      state.selectedPos = inPos != null ? inPos : Math.round((lo + hi) / 2);
    }
    refreshActiveMotifAfterFocusChange();
    if (!skipDirty) markDirty();
    renderAll();
    return true;
  }

  function clearFocusRange(skipDirty) {
    state.focusRange = null;
    refreshActiveMotifAfterFocusChange();
    if (!skipDirty) markDirty();
    renderAll();
  }

  function clampPos(pos) {
    var b = getActiveBounds();
    if (b.len <= 0) return pos;
    return Math.max(b.lo, Math.min(b.hi, Math.round(pos)));
  }

  function getFilteredSampleNames() {
    var all = (state.payload && state.payload.sample_names) || [];
    var q = state.searchSample.trim().toLowerCase();
    if (!q) return all;
    var out = [];
    for (var i = 0; i < all.length; i++) {
      if (all[i].toLowerCase().indexOf(q) !== -1) out.push(all[i]);
    }
    return out;
  }

  function callToDiploid(eff) {
    if (!eff) return "NA";
    if (eff.genotype_class === "LOW_QUAL" || eff.genotype_class === "NO_COV" || eff.genotype_class === "INDEL") {
      return "NA";
    }
    var key = String(eff.call || "").trim().toUpperCase();
    return IUPAC_TO_DIPLOID[key] || "NA";
  }

  function evalCall(vc, minPhred, minRatio) {
    if (!vc) {
      return { call: ".", genotype_class: "NO_COV", secondary_ratio: 0, phred: 0 };
    }
    var g = vc.genotype_class;
    if (g === "NO_COV" || g === "INDEL") {
      return {
        call: vc.call,
        genotype_class: g,
        secondary_ratio: vc.secondary_ratio || 0,
        phred: vc.phred || 0
      };
    }
    var phred = Number(vc.phred || 0);
    if (phred < minPhred) {
      return {
        call: "N",
        genotype_class: "LOW_QUAL",
        secondary_ratio: vc.secondary_ratio || 0,
        phred: phred
      };
    }
    var pBase = (vc.primary_base || "").toUpperCase();
    var sBase = (vc.secondary_base || "").toUpperCase();
    var ratio = Number(vc.secondary_ratio || 0);
    var refBase = (vc.ref_base || "").toUpperCase();

    if (pBase && sBase && pBase !== sBase && ratio >= minRatio) {
      var code = IUPAC_PAIR[pBase + sBase] || vc.call || "N";
      return { call: code, genotype_class: "HET", secondary_ratio: ratio, phred: phred };
    }
    if (pBase) {
      if (pBase === refBase) {
        return { call: pBase, genotype_class: "REF", secondary_ratio: ratio, phred: phred };
      }
      return { call: pBase, genotype_class: "HOM_ALT", secondary_ratio: ratio, phred: phred };
    }
    return {
      call: vc.call,
      genotype_class: g,
      secondary_ratio: ratio,
      phred: phred
    };
  }

  function computeHomopolymerRun(refSeq, refPos) {
    var seq = String(refSeq || "").toUpperCase();
    var n = seq.length;
    if (n === 0 || refPos < 1 || refPos > n) return { run: 0, base: "" };
    var centerIdx = refPos - 1;
    var bestLen = 0;
    var bestBase = "";
    var cands = [centerIdx, centerIdx - 1, centerIdx + 1];
    for (var ci = 0; ci < cands.length; ci++) {
      var idx = cands[ci];
      if (idx < 0 || idx >= n) continue;
      var ch = seq.charAt(idx);
      if (ch !== "A" && ch !== "C" && ch !== "G" && ch !== "T") continue;
      var lo = idx;
      while (lo > 0 && seq.charAt(lo - 1) === ch) lo--;
      var hi = idx;
      while (hi + 1 < n && seq.charAt(hi + 1) === ch) hi++;
      var len = hi - lo + 1;
      if (len > bestLen) {
        bestLen = len;
        bestBase = ch;
      }
    }
    return { run: bestLen, base: bestBase };
  }

  function getFilteredRows() {
    var p = state.payload;
    if (!p || !Array.isArray(p.matrix)) return [];
    var sampleNames = getFilteredSampleNames();
    var refSeq = (p.reference && p.reference.sequence) || "";
    var q = state.searchPos.trim();
    var bounds = getActiveBounds();
    var actReg = (state.filterByRegion && state.activeRegionId) ? getActiveRegion() : null;
    var out = [];
    var totalIndelLoci = 0;
    var meaningfulIndelLoci = 0;

    for (var i = 0; i < p.matrix.length; i++) {
      var row = p.matrix[i];
      if (bounds.focused && (row.ref_pos < bounds.lo || row.ref_pos > bounds.hi)) {
        continue;
      }
      if (actReg && (row.ref_pos < actReg.start || row.ref_pos > actReg.end)) {
        continue;
      }
      var evalCalls = {};
      var altCount = 0, homCount = 0, hetCount = 0, delCount = 0, insCount = 0, refCount = 0, coveredCount = 0;
      var indelAlleleCounts = {};
      for (var j = 0; j < sampleNames.length; j++) {
        var sname = sampleNames[j];
        var raw = (row.calls && row.calls[sname]) || null;
        var ev = evalCall(raw, state.minPhred, state.minRatio);
        evalCalls[sname] = { raw: raw, eff: ev };
        if (ev.genotype_class !== "NO_COV") coveredCount++;
        if (ev.genotype_class === "REF") refCount++;
        else if (ev.genotype_class === "HOM_ALT") { homCount++; altCount++; }
        else if (ev.genotype_class === "HET") { hetCount++; altCount++; }
        else if (ev.genotype_class === "INDEL") {
          var cs = String(ev.call || "").trim();
          if (cs === "-") delCount++;
          else insCount++;
          if (cs) indelAlleleCounts[cs] = (indelAlleleCounts[cs] || 0) + 1;
          altCount++;
        }
      }
      var indelCount = delCount + insCount;
      var indelFreqPct = coveredCount > 0 ? Number(((100.0 * indelCount) / coveredCount).toFixed(2)) : 0;
      var indelType = (delCount > 0 && insCount > 0) ? "DEL+INS" : (delCount > 0 ? "DEL" : (insCount > 0 ? "INS" : ""));
      var meaningfulIndel = (indelCount >= 2 && indelFreqPct >= 5.0) ? "YES" : (indelCount >= 1 ? "LOW_FREQ" : "");

      if (indelCount > 0) {
        totalIndelLoci++;
        if (meaningfulIndel === "YES") meaningfulIndelLoci++;
      }

      if (q && String(row.ref_pos).indexOf(q) === -1 && String(row.ref_base).toUpperCase().indexOf(q.toUpperCase()) === -1) {
        continue;
      }
      if (state.onlyPolymorphic && altCount === 0) {
        continue;
      }

      var validSamples = refCount + hetCount + homCount;
      var segStatus = "OTHER";
      if (refCount > 0 && hetCount > 0 && homCount > 0) {
        segStatus = "ALL_3_GENOTYPES";
      } else if (homCount > 0 && refCount === 0 && hetCount === 0) {
        segStatus = "FIXED_ALT";
      } else if (homCount > 0) {
        segStatus = "HOM_ALT_CONFIRMED";
      } else if (hetCount > 0 && homCount === 0) {
        segStatus = "HET_ONLY";
      } else if (indelCount > 0 && hetCount === 0 && homCount === 0) {
        segStatus = "INDEL";
      }
      var altAlleleFreq = validSamples > 0 ? ((hetCount + 2 * homCount) / (2 * validSamples)) : 0;
      var expectedAltHom = validSamples > 0 ? Number((validSamples * altAlleleFreq * altAlleleFreq).toFixed(2)) : 0;
      var validationFlag = "OK";
      if (segStatus === "ALL_3_GENOTYPES") {
        validationFlag = "CONFIRMED_3GENO";
      } else if (homCount === 0 && expectedAltHom >= 2.0) {
        validationFlag = "SUSPECT_HET_EXCESS";
      }

      if (state.segFilter === "all3" && segStatus !== "ALL_3_GENOTYPES") continue;
      if (state.segFilter === "has_hom_alt" && homCount < 1) continue;
      if (state.segFilter === "het_only" && segStatus !== "HET_ONLY") continue;
      if (state.segFilter === "suspect_hwe" && validationFlag !== "SUSPECT_HET_EXCESS") continue;
      if (state.segFilter === "all_indels" && indelCount === 0) continue;
      if (state.segFilter === "meaningful_indels" && meaningfulIndel !== "YES") continue;
      if (state.segFilter === "del_only" && delCount === 0) continue;
      if (state.segFilter === "ins_only" && insCount === 0) continue;

      var iaKeys = Object.keys(indelAlleleCounts).sort(function (a, b) {
        if (indelAlleleCounts[b] !== indelAlleleCounts[a]) return indelAlleleCounts[b] - indelAlleleCounts[a];
        return a < b ? -1 : (a > b ? 1 : 0);
      });
      var iaParts = [];
      for (var ik = 0; ik < iaKeys.length; ik++) iaParts.push(iaKeys[ik] + ": " + indelAlleleCounts[iaKeys[ik]]);
      var hp = computeHomopolymerRun(refSeq, row.ref_pos);

      var called = refCount + altCount;
      var rowReg = getRegionForPos(row.ref_pos);
      out.push({
        ref_pos: row.ref_pos,
        ref_base: row.ref_base,
        region_name: rowReg ? rowReg.name : "",
        region_type: rowReg ? rowReg.type : "",
        region_pos: rowReg ? rowReg.localPos : null,
        ref_hom_count: refCount,
        alt_count: altCount,
        hom_alt_count: homCount,
        het_count: hetCount,
        indel_count: indelCount,
        del_count: delCount,
        ins_count: insCount,
        covered_samples: coveredCount,
        indel_freq_percent: indelFreqPct,
        indel_type: indelType,
        indel_alleles: iaParts.join(", "),
        homopolymer_run: hp.run,
        homopolymer_base: hp.base,
        meaningful_indel: meaningfulIndel,
        valid_samples: validSamples,
        called_samples: called,
        alt_freq: called > 0 ? (altCount / called) : 0,
        segregation_status: segStatus,
        expected_alt_hom: expectedAltHom,
        validation_flag: validationFlag,
        evalCalls: evalCalls
      });
    }

    var pillEl = el("indelSummaryPill");
    if (pillEl) {
      if (totalIndelLoci > 0) {
        pillEl.classList.remove("hidden");
        pillEl.textContent = "Indels: " + totalIndelLoci + " (" + meaningfulIndelLoci + " meaningful)";
        pillEl.setAttribute("data-meaningful-count", String(meaningfulIndelLoci));
      } else {
        pillEl.classList.add("hidden");
      }
    }
    return out;
  }

  function loadPayload(payload) {
    state.payload = payload || {};
    var params = state.payload.params || {};
    state.minPhred = params.min_phred != null ? Number(params.min_phred) : 20;
    state.minRatio = params.min_secondary_ratio != null ? Number(params.min_secondary_ratio) : 0.25;
    state.windowBp = state.payload.window_bp != null ? Number(state.payload.window_bp) : 15;

    el("filterPhred").value = String(state.minPhred);
    if (el("minPhredNum")) el("minPhredNum").value = String(state.minPhred);
    el("filterRatio").value = state.minRatio.toFixed(2);
    if (el("minRatioNum")) el("minRatioNum").value = state.minRatio.toFixed(2);
    state.segFilter = "all";
    el("segFilterSelect").value = "all";
    state.searchPos = "";
    el("searchPos").value = "";
    state.searchSample = "";
    el("searchSample").value = "";
    state.motifQuery = "";
    state.motifMatches = [];
    state.motifMatchIdx = -1;
    state.selStart = null;
    state.selEnd = null;
    state.selSource = "__REF__";
    state.coordMode = "ref";
    state.regions = [];
    state.activeRegionId = "";
    state.filterByRegion = false;
    state.focusRange = null;
    state.flags = [];
    state.flagFilter = "all";
    state.flagSearch = "";
    state.activeFlagIdx = -1;
    state.triage = { decisions: {}, history: [] };
    state.triageUseMotif = false;
    state.triageShowReviewed = false;
    state.triageSkipCount = 0;
    state.triageSampleScope = "all";
    state.lastTriagePos = null;
    state.confirmFilter = "right";
    state.confirmChromScope = "all";
    state.confirmExpandedPos = {};
    state.aaRegionId = "";
    state.aaStrand = "+";
    state.aaFrame = 1;
    state.aaVariantScope = "all";
    if (el("coordModeSelect")) el("coordModeSelect").value = "ref";
    el("motifSearchInput").value = "";
    el("motifMatchStatus").textContent = "";

    // Precompute global max trace signal & O(1) ref_pos -> native .ab1 base index per sample
    state.sampleGlobalMax = {};
    state.sampleRefToRawPos = {};
    state.sampleRefToAlignedPos = {};
    var ftMap = state.payload.full_traces || {};
    var ftNames = Object.keys(ftMap);
    for (var fi = 0; fi < ftNames.length; fi++) {
      var fn = ftNames[fi];
      var ftObj = ftMap[fn];
      var gMax = 1;
      if (ftObj && ftObj.traces) {
        var cks = ["A", "C", "G", "T"];
        for (var ci = 0; ci < cks.length; ci++) {
          var arr = ftObj.traces[cks[ci]] || [];
          for (var ai = 0; ai < arr.length; ai++) if (arr[ai] > gMax) gMax = arr[ai];
        }
      }
      state.sampleGlobalMax[fn] = gMax;
      var rMap = {};
      var aMap = {};
      if (ftObj && Array.isArray(ftObj.base_ref_pos)) {
        var rawArr = Array.isArray(ftObj.base_raw_pos) ? ftObj.base_raw_pos : [];
        for (var bi = 0; bi < ftObj.base_ref_pos.length; bi++) {
          var rpVal = ftObj.base_ref_pos[bi];
          if (rpVal > 0) {
            if (bi < rawArr.length && rawArr[bi] > 0) rMap[rpVal] = rawArr[bi];
            aMap[rpVal] = bi + 1;
          }
        }
      }
      state.sampleRefToRawPos[fn] = rMap;
      state.sampleRefToAlignedPos[fn] = aMap;
    }
    // Also seed sampleRefToRawPos from matrix call metadata if present (e.g. legacy payload without full_traces)
    var matArr = state.payload.matrix || [];
    for (var mr = 0; mr < matArr.length; mr++) {
      var mRow = matArr[mr];
      var mCalls = mRow.calls || {};
      var mNames = Object.keys(mCalls);
      for (var mn = 0; mn < mNames.length; mn++) {
        var snM = mNames[mn];
        var ab1P = mCalls[snM] && mCalls[snM].sample_ab1_pos;
        if (ab1P != null) {
          if (!state.sampleRefToRawPos[snM]) state.sampleRefToRawPos[snM] = {};
          if (state.sampleRefToRawPos[snM][mRow.ref_pos] == null) {
            state.sampleRefToRawPos[snM][mRow.ref_pos] = Number(ab1P);
          }
        }
      }
    }

    var refLen = getRefLength();
    if (refLen > 0) {
      el("gotoPosInput").max = String(refLen);
      el("gotoPosInput").placeholder = "1.." + refLen;
      if (el("regionStartInput")) el("regionStartInput").max = String(refLen);
      if (el("regionEndInput")) {
        el("regionEndInput").max = String(refLen);
        el("regionEndInput").placeholder = String(refLen);
      }
    }

    var names = state.payload.sample_names || [];
    state.trackPreset = names.length > 12 ? "representative" : "all";
    state.enabledSamples = {};
    for (var i = 0; i < names.length; i++) {
      state.enabledSamples[names[i]] = true;
    }

    var positions = state.payload.positions || [];
    if (positions.length > 0) {
      state.selectedPos = positions[0];
    } else if (refLen > 0) {
      state.selectedPos = Math.min(1, refLen);
    } else {
      state.selectedPos = null;
    }
    state.selectedSample = null;

    renderAll();
  }

  function getRowCallsMap(pos) {
    var p = state.payload || {};
    if (pos != null && Array.isArray(p.matrix)) {
      for (var i = 0; i < p.matrix.length; i++) {
        if (p.matrix[i].ref_pos === pos) {
          return p.matrix[i].calls || {};
        }
      }
    }
    return {};
  }

  function isSampleCoveredAtPos(sampleName, pos) {
    var p = state.payload || {};
    var ftMap = p.full_traces || {};
    var ft = ftMap[sampleName];
    if (ft) {
      return !!(ft.covered && pos >= ft.ref_start && pos <= ft.ref_end && ft.base_x && ft.base_x.length > 0);
    }
    var chrom = p.chromatograms && p.chromatograms[String(pos)];
    return !!(chrom && chrom[sampleName] && chrom[sampleName].covered);
  }

  function applyTrackPreset() {
    var p = state.payload || {};
    var names = p.sample_names || [];
    if (names.length === 0) return;

    var preset = state.trackPreset || "all";
    if (preset === "custom") {
      if (state.selectedSample && state.enabledSamples.hasOwnProperty(state.selectedSample)) {
        state.enabledSamples[state.selectedSample] = true;
      }
      return;
    }

    var next = {};
    for (var i = 0; i < names.length; i++) next[names[i]] = false;

    if (preset === "all") {
      for (var a = 0; a < names.length; a++) next[names[a]] = true;
      state.enabledSamples = next;
      return;
    }
    if (preset === "none") {
      state.enabledSamples = next;
      return;
    }

    var rowMap = getRowCallsMap(state.selectedPos);
    var hasRowMap = Object.keys(rowMap).length > 0;

    if (preset === "variants") {
      var anyVar = false;
      if (hasRowMap) {
        for (var v = 0; v < names.length; v++) {
          var vn = names[v];
          var effV = evalCall(rowMap[vn], state.minPhred, state.minRatio);
          if (effV.genotype_class === "HOM_ALT" || effV.genotype_class === "HET" || effV.genotype_class === "INDEL") {
            next[vn] = true;
            anyVar = true;
          }
        }
      }
      if (!anyVar) {
        // Non-SNP browsing fallback: pick up to 6 covered samples
        var cnt = 0;
        for (var v2 = 0; v2 < names.length && cnt < 6; v2++) {
          if (state.selectedPos != null && isSampleCoveredAtPos(names[v2], state.selectedPos)) {
            next[names[v2]] = true;
            cnt++;
          }
        }
      }
      if (state.selectedSample && next.hasOwnProperty(state.selectedSample)) {
        next[state.selectedSample] = true;
      }
      state.enabledSamples = next;
      return;
    }

    // Representative (Ref + Het + Alt + Indel), up to ~6-8 tracks spanning genotype classes
    var sampleQc = {};
    var sArr = p.samples || [];
    for (var q = 0; q < sArr.length; q++) sampleQc[sArr[q].sample_name] = sArr[q];

    var buckets = { HOM_ALT: [], HET: [], INDEL: [], REF: [], LOW_QUAL: [], NO_COV: [] };
    for (var r = 0; r < names.length; r++) {
      var sn = names[r];
      var vc = hasRowMap ? (rowMap[sn] || null) : null;
      var cov = state.selectedPos != null && isSampleCoveredAtPos(sn, state.selectedPos);
      var qc = sampleQc[sn] || {};
      var eff = hasRowMap
        ? evalCall(vc, state.minPhred, state.minRatio)
        : { genotype_class: cov ? "REF" : "NO_COV", phred: qc.mean_quality || 0, secondary_ratio: 0 };
      var item = {
        name: sn,
        phred: Number(eff.phred || qc.mean_quality || 0),
        ratio: Number(eff.secondary_ratio || 0),
        strand: (vc && vc.strand) || qc.strand || "+",
        covered: cov
      };
      if (buckets[eff.genotype_class]) buckets[eff.genotype_class].push(item);
      else buckets.NO_COV.push(item);
    }

    function pickBest(list, limit) {
      if (!list || list.length === 0) return [];
      var sorted = list.slice().sort(function (x, y) {
        if (x.covered !== y.covered) return x.covered ? -1 : 1;
        return y.phred - x.phred;
      });
      var chosen = [];
      var usedStrands = {};
      for (var k = 0; k < sorted.length && chosen.length < limit; k++) {
        if (!usedStrands[sorted[k].strand]) {
          chosen.push(sorted[k].name);
          usedStrands[sorted[k].strand] = true;
        }
      }
      for (var k2 = 0; k2 < sorted.length && chosen.length < limit; k2++) {
        if (chosen.indexOf(sorted[k2].name) === -1) chosen.push(sorted[k2].name);
      }
      return chosen;
    }

    var picked = [];
    function addPicked(arr) {
      for (var m = 0; m < arr.length; m++) {
        if (picked.indexOf(arr[m]) === -1) picked.push(arr[m]);
      }
    }

    if (state.selectedSample && names.indexOf(state.selectedSample) !== -1) {
      picked.push(state.selectedSample);
    }
    var refLimit = hasRowMap ? 2 : 6;
    addPicked(pickBest(buckets.REF, refLimit));
    addPicked(pickBest(buckets.HET, 2));
    addPicked(pickBest(buckets.HOM_ALT, 2));
    addPicked(pickBest(buckets.INDEL, 2));
    if (picked.length === 0) {
      addPicked(names.slice(0, Math.min(6, names.length)));
    }
    if (picked.length > 8) {
      picked = picked.slice(0, 8);
    }
    for (var pi = 0; pi < picked.length; pi++) {
      next[picked[pi]] = true;
    }
    state.enabledSamples = next;
  }

  function renderAll() {
    renderFocusBar();
    renderHeaderAndKpis();
    renderQcTable();
    renderRegionBar();
    renderFlagsPanel();
    var filtered = renderMatrix();
    applyTrackPreset();
    renderPosSelector(filtered);
    renderSampleToggles();
    renderChromatogram();
    updateNavBadges();
    if (state.activeView === "triage") renderTriageView();
    if (state.activeView === "confirm") renderConfirmView();
  }

  function renderHeaderAndKpis() {
    var p = state.payload || {};
    var ref = p.reference || {};
    var sum = p.summary || {};
    var b = getActiveBounds();
    var refLabel = ref.name
      ? ("Reference: " + ref.name + " (" + (ref.length || 0) + " bp)"
          + (b.focused ? ("  |  Focus: " + (b.label ? (b.label + " ") : "") + b.lo + "\u2013" + b.hi + " (" + b.len + " bp)") : ""))
      : "No dataset loaded";
    el("refSubtitle").textContent = refLabel;

    var varCount = sum.variant_count || 0;
    var homCalls = sum.hom_alt_calls || 0;
    var hetCalls = sum.het_calls || 0;
    var indelCalls = sum.indel_calls || 0;
    if (b.focused) {
      var fRows = getFilteredRows();
      varCount = fRows.length;
      homCalls = 0;
      hetCalls = 0;
      indelCalls = 0;
      for (var fi = 0; fi < fRows.length; fi++) {
        homCalls += fRows[fi].hom_alt_count || 0;
        hetCalls += fRows[fi].het_count || 0;
        indelCalls += fRows[fi].indel_count || 0;
      }
    }

    var cards = [
      {
        label: b.focused ? _t("kpi.ref_focused") : _t("kpi.ref"),
        value: (b.focused ? b.len : (ref.length || 0)) + " bp",
        sub: b.focused ? ((b.label ? (b.label + ": ") : "") + b.lo + "\u2013" + b.hi + " / " + (ref.length || 0) + " bp") : (ref.name || "\u2014")
      },
      { label: _t("kpi.samples"), value: (sum.aligned_count || 0) + "/" + (sum.sample_count || 0), sub: _t("kpi.aligned_total") },
      { label: b.focused ? _t("kpi.variant_loci_focus") : _t("kpi.variant_loci"), value: String(varCount), sub: b.focused ? ("Within " + b.lo + "\u2013" + b.hi) : _t("kpi.poly_indel") },
      { label: _t("kpi.hom_alt"), value: String(homCalls), sub: _t("kpi.hom_alt_sub") },
      { label: _t("kpi.het"), value: String(hetCalls), sub: _t("kpi.het_sub") },
      { label: _t("kpi.indel"), value: String(indelCalls), sub: _t("kpi.indel_sub") },
      { label: _t("kpi.mean_id"), value: (sum.mean_identity_pct || 0).toFixed(1) + "%", sub: "Mean Phred Q" + (sum.mean_quality || 0).toFixed(1) }
    ];

    var frData = getFrPairsData();
    var frPill = el("frSummaryPill");
    if (frData) {
      var frRate = getFrOverallConcordancePct(frData);
      var frValTxt = frRate != null ? (frRate.toFixed(1) + "%") : (String(frData.pair_count) + " pairs");
      cards.push({
        label: _t("kpi.fr_conc"),
        value: frValTxt,
        sub: _t("kpi.fr_pairs_sub", { pairs: frData.pair_count })
      });
      if (frPill) {
        frPill.classList.remove("hidden");
        frPill.textContent = "\u2713 F/R: " + frData.pair_count + " pairs" + (frRate != null ? (" (" + frRate.toFixed(1) + "%)") : "");
      }
    } else if (frPill) {
      frPill.classList.add("hidden");
    }

    var html = "";
    for (var i = 0; i < cards.length; i++) {
      html += '<div class="kpi">'
        + '<div class="kpi-label">' + escapeHtml(cards[i].label) + '</div>'
        + '<div class="kpi-value">' + escapeHtml(cards[i].value) + '</div>'
        + '<div class="kpi-sub" title="' + escapeHtml(cards[i].sub) + '">' + escapeHtml(cards[i].sub) + '</div>'
        + '</div>';
    }
    el("kpiGrid").innerHTML = html;
  }

  function renderQcTable() {
    var samples = (state.payload && state.payload.samples) || [];
    var tbody = el("qcTableBody");
    if (samples.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">' + escapeHtml(_t("qc.empty")) + '</td></tr>';
      return;
    }
    var pairMap = getFrSamplePairMap();
    var html = "";
    for (var i = 0; i < samples.length; i++) {
      var s = samples[i];
      var strandCls = s.strand === "-" ? "badge-minus" : "badge-plus";
      var strandTxt = s.strand === "-" ? "- RC" : "+ FWD";
      var span = s.aligned ? (s.ref_start + " \u2013 " + s.ref_end) : _t("qc.unaligned");
      var idPct = Number(s.identity_pct || 0);
      var qVal = Number(s.mean_quality || 0);
      var qColor = qVal >= 30 ? "#16a34a" : (qVal >= 20 ? "#d97706" : "#dc2626");
      var statusBadge = s.aligned
        ? '<span class="badge badge-plus">' + escapeHtml(_t("qc.aligned")) + '</span>'
        : '<span class="badge badge-hom">' + escapeHtml(_t("qc.unaligned")) + '</span>';
      var frPair = pairMap[s.sample_name];
      var frTag = frPair
        ? (' <span class="fr-pill fr-concordant" title="Paired with ' + escapeHtml(frPair.partner || frPair.baseId) + '">' + escapeHtml(frPair.role) + '/pair</span>')
        : "";
      html += "<tr>"
        + '<td style="font-weight:700;font-family:var(--font-mono);">' + escapeHtml(s.sample_name) + frTag + "</td>"
        + '<td><span class="badge ' + strandCls + '">' + strandTxt + "</span></td>"
        + '<td style="font-family:var(--font-mono);">' + escapeHtml(s.trimmed_length) + " bp</td>"
        + '<td style="font-family:var(--font-mono);">' + escapeHtml(span) + "</td>"
        + '<td><span class="qc-bar-bg"><span class="qc-bar-fill" style="width:' + Math.min(100, Math.max(0, idPct)) + '%"></span></span><span style="font-family:var(--font-mono);">' + idPct.toFixed(2) + "%</span></td>"
        + '<td style="font-family:var(--font-mono);font-weight:700;color:' + qColor + ';">Q' + qVal.toFixed(1) + "</td>"
        + "<td>" + statusBadge + "</td>"
        + "</tr>";
    }
    tbody.innerHTML = html;
  }

  function renderMatrix() {
    var p = state.payload || {};
    var sampleNames = getFilteredSampleNames();
    var sampleMeta = {};
    var sList = p.samples || [];
    for (var k = 0; k < sList.length; k++) sampleMeta[sList[k].sample_name] = sList[k];

    var rows = getFilteredRows();
    var bounds = getActiveBounds();
    var showFrCol = hasFrPairs();
    var focusNote = bounds.focused ? (" [Focus " + bounds.lo + "\u2013" + bounds.hi + "]") : "";
    var sampleNote = state.searchSample.trim()
      ? (", " + sampleNames.length + "/" + ((p.sample_names || []).length) + " samples")
      : "";
    el("matrixCountLabel").textContent = "(" + rows.length + " of " + ((p.positions || []).length) + " loci" + focusNote + sampleNote + ")";

    var headHtml = "<tr>"
      + '<th class="sticky-col-1">' + escapeHtml(_t("matrix.col_pos")) + '</th>'
      + '<th class="sticky-col-2">' + escapeHtml(_t("matrix.col_ref")) + '</th>'
      + '<th class="sticky-col-3" title="Valid Ref/Ref, Het, Alt/Alt counts">' + escapeHtml(_t("matrix.col_counts")) + '</th>'
      + '<th class="sticky-col-4" title="Mendelian segregation &amp; Hardy-Weinberg Hom-Alt validation">' + escapeHtml(_t("matrix.col_seg")) + '</th>'
      + '<th title="Defined Exon/Intron region and local position">' + escapeHtml(_t("matrix.col_region")) + '</th>'
      + '<th title="Live NCBI Table 1 codon &amp; amino acid consequence in Exon/CDS regions">' + escapeHtml(_t("matrix.col_aa")) + '</th>'
      + (showFrCol ? ('<th title="Forward / Reverse read pair concordance">' + escapeHtml(_t("matrix.col_fr")) + '</th>') : '');
    for (var j = 0; j < sampleNames.length; j++) {
      var sn = sampleNames[j];
      var sm = sampleMeta[sn];
      var stTag = sm ? (sm.strand === "-" ? " (-)" : " (+)") : "";
      headHtml += '<th style="text-align:center;" title="' + escapeHtml(sn + stTag) + '">' + escapeHtml(sn) + '<span style="font-size:10px;opacity:0.7;">' + stTag + "</span></th>";
    }
    headHtml += "</tr>";
    el("snpTableHead").innerHTML = headHtml;

    if (rows.length === 0) {
      var spanCols = (showFrCol ? 7 : 6) + sampleNames.length;
      el("snpTableBody").innerHTML = '<tr><td colspan="' + spanCols + '" class="empty-state">' + escapeHtml(_t("matrix.empty")) + '</td></tr>';
      return rows;
    }

    var bodyHtml = "";
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var isAct = row.ref_pos === state.selectedPos;
      var segBadgeCls = "badge-low";
      var segBadgeTxt = "Other";
      if (row.segregation_status === "ALL_3_GENOTYPES") {
        segBadgeCls = "badge-3geno";
        segBadgeTxt = "3-Geno";
      } else if (row.segregation_status === "FIXED_ALT") {
        segBadgeCls = "badge-fixed";
        segBadgeTxt = "Fixed";
      } else if (row.segregation_status === "HOM_ALT_CONFIRMED") {
        segBadgeCls = "badge-hom";
        segBadgeTxt = "Hom-Alt";
      } else if (row.validation_flag === "SUSPECT_HET_EXCESS") {
        segBadgeCls = "badge-hwe";
        segBadgeTxt = "HWE!";
      } else if (row.segregation_status === "HET_ONLY") {
        segBadgeCls = "badge-het";
        segBadgeTxt = "Het-Only";
      } else if (row.segregation_status === "INDEL") {
        if (row.indel_type === "DEL") {
          segBadgeCls = "badge-del";
          segBadgeTxt = row.meaningful_indel === "YES" ? "DEL!" : "DEL";
        } else if (row.indel_type === "INS") {
          segBadgeCls = "badge-ins";
          segBadgeTxt = row.meaningful_indel === "YES" ? "INS!" : "INS";
        } else {
          segBadgeCls = "badge-indel";
          segBadgeTxt = row.meaningful_indel === "YES" ? "Indel!" : "Indel";
        }
      }
      var extraIndelBadge = "";
      if (row.indel_count > 0 && row.segregation_status !== "INDEL") {
        var iCls = row.indel_type === "DEL" ? "badge-del" : (row.indel_type === "INS" ? "badge-ins" : "badge-indel");
        extraIndelBadge = ' <span class="badge ' + iCls + '">' + escapeHtml(row.indel_type || "IND") + (row.meaningful_indel === "YES" ? "!" : "") + "</span>";
      }
      var polyBadge = (row.indel_count > 0 && row.homopolymer_run >= 4 && row.homopolymer_base)
        ? ('<span class="badge badge-poly">Poly-' + escapeHtml(row.homopolymer_base) + "\u00d7" + row.homopolymer_run + "</span>")
        : "";
      var segTip = row.segregation_status + " (" + row.validation_flag + ")"
        + "\nRef/Ref: " + row.ref_hom_count + " | Het: " + row.het_count + " | Alt/Alt: " + row.hom_alt_count
        + (row.indel_count > 0 ? ("\nIndel: " + row.indel_type + " (" + row.indel_alleles + ") | Freq: " + row.indel_freq_percent.toFixed(2) + "% (" + row.indel_count + "/" + row.covered_samples + ") | Meaningful: " + row.meaningful_indel + (row.homopolymer_run >= 2 ? (" | Homopolymer: " + row.homopolymer_base + "\u00d7" + row.homopolymer_run) : "")) : "")
        + "\nHWE Expected Alt/Alt: " + row.expected_alt_hom.toFixed(2);
      var indelTag = row.indel_count > 0 ? (' <span style="color:var(--cell-indel-fg);font-size:10px;">(I:' + row.indel_count + ")</span>") : "";
      var regCellHtml = row.region_name
        ? ('<span class="region-badge region-pill-' + escapeHtml(row.region_type || "Custom") + '">' + escapeHtml(row.region_name) + ' #' + row.region_pos + '</span>')
        : '<span style="color:var(--text-faint);">\u2014</span>';
      var rowAnn = getRowAnnotation(row, sampleNames);
      var aaCellHtml = rowAnn ? renderAaBadgeHtml(rowAnn) : '<span style="color:var(--text-faint);">\u2014</span>';
      var frCellHtml = showFrCol ? ('<td>' + renderFrPillHtml(getFrStatusForPos(row.ref_pos, row)) + '</td>') : '';
      var rowFlags = getFlagsAtPos(row.ref_pos);
      var fMeta = rowFlags.length > 0 ? getFlagStatusMeta(rowFlags[0].status) : null;
      var flagBtnTip = rowFlags.length > 0
        ? (fMeta.label + (rowFlags[0].label ? (": " + rowFlags[0].label) : "") + (rowFlags[0].note ? ("\n" + rowFlags[0].note) : "") + "\n(Click to edit/add)")
        : "Quick-flag this position";
      var flagBtnHtml = '<button type="button" class="matrix-flag-btn' + (rowFlags.length > 0 ? (' flagged flag-status-' + escapeHtml(rowFlags[0].status)) : '') + '" data-row-flag-pos="' + row.ref_pos + '" title="' + escapeHtml(flagBtnTip) + '">' + (fMeta ? fMeta.icon : "\uD83D\uDEA9") + '</button>';
      bodyHtml += '<tr class="snp-row' + (isAct ? " active-row" : "") + '" data-pos="' + row.ref_pos + '">'
        + '<td class="sticky-col-1">' + row.ref_pos + flagBtnHtml + "</td>"
        + '<td class="sticky-col-2">' + escapeHtml(row.ref_base) + "</td>"
        + '<td class="sticky-col-3" title="' + escapeHtml(segTip) + '">'
        + row.ref_hom_count + "/" + row.het_count + "/" + row.hom_alt_count + indelTag
        + "</td>"
        + '<td class="sticky-col-4" title="' + escapeHtml(segTip) + '">'
        + '<span class="badge ' + segBadgeCls + '">' + segBadgeTxt + "</span>" + extraIndelBadge + polyBadge
        + "</td>"
        + '<td>' + regCellHtml + "</td>"
        + '<td>' + aaCellHtml + "</td>"
        + frCellHtml;

      for (var c = 0; c < sampleNames.length; c++) {
        var sname = sampleNames[c];
        var item = row.evalCalls[sname];
        var raw = item.raw || {};
        var eff = item.eff;
        var cellAct = isAct && state.selectedSample === sname;
        var ab1Own = getSampleRawAb1Pos(sname, row.ref_pos);
        var tip = sname + " @ Ref #" + row.ref_pos
          + (ab1Own != null ? (" | AB1 Own #" + ab1Own) : "")
          + (row.region_name ? (" | " + row.region_name + " #" + row.region_pos) : "")
          + "\nCall: " + eff.call + " (" + eff.genotype_class + ")"
          + "\nPrimary: " + (raw.primary_base || "-") + " (" + (raw.primary_height || 0) + ")"
          + "\nSecondary: " + (raw.secondary_base || "-") + " (" + (raw.secondary_height || 0) + ")"
          + "\nRatio: " + Number(eff.secondary_ratio || 0).toFixed(3)
          + " | Phred: Q" + eff.phred
          + " | Strand: " + (raw.strand || "+");
        var badge = (eff.genotype_class === "HET")
          ? '<span class="ratio-pill">' + Number(eff.secondary_ratio || 0).toFixed(2) + "</span>"
          : "";
        bodyHtml += '<td class="snp-cell gt-' + escapeHtml(eff.genotype_class) + (cellAct ? " active-cell" : "") + '"'
          + ' data-pos="' + row.ref_pos + '" data-sample="' + escapeHtml(sname) + '"'
          + ' title="' + escapeHtml(tip) + '">'
          + escapeHtml(eff.call) + badge + "</td>";
      }
      bodyHtml += "</tr>";
    }
    el("snpTableBody").innerHTML = bodyHtml;
    if (typeof renderAaPanel === "function") renderAaPanel(rows);
    return rows;
  }

  function renderPosSelector(rows) {
    var sel = el("posSelect");
    var html = "";
    var matchedSnp = false;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var selectedAttr = r.ref_pos === state.selectedPos ? " selected" : "";
      if (selectedAttr) matchedSnp = true;
      html += '<option value="' + r.ref_pos + '"' + selectedAttr + '>Pos ' + r.ref_pos + " (" + escapeHtml(r.ref_base) + ")</option>";
    }
    if (!matchedSnp && state.selectedPos != null) {
      var refSeq = (state.payload && state.payload.reference && state.payload.reference.sequence) || "";
      var rb = (state.selectedPos >= 1 && state.selectedPos <= refSeq.length) ? refSeq.charAt(state.selectedPos - 1) : "";
      html = '<option value="' + state.selectedPos + '" selected>Pos ' + state.selectedPos + (rb ? (" (" + escapeHtml(rb) + ")") : "") + " [Browse]</option>" + html;
    }
    sel.innerHTML = html;

    if (state.selectedPos != null) {
      var refSeq2 = (state.payload && state.payload.reference && state.payload.reference.sequence) || "";
      var refChar = (state.selectedPos >= 1 && state.selectedPos <= refSeq2.length) ? refSeq2.charAt(state.selectedPos - 1) : "";
      el("focusedPosBadge").textContent = "Pos: " + state.selectedPos + (refChar ? (" (" + refChar + ")") : "");
      el("gotoPosInput").value = String(state.selectedPos);
    } else {
      el("focusedPosBadge").textContent = "No locus selected";
      el("gotoPosInput").value = "";
    }
    if (state.rcView) {
      el("rcIndicatorBadge").classList.remove("hidden");
      el("rcViewBtn").classList.add("active");
    } else {
      el("rcIndicatorBadge").classList.add("hidden");
      el("rcViewBtn").classList.remove("active");
    }
  }

  function renderSampleToggles() {
    var p = state.payload || {};
    var names = p.sample_names || [];
    var container = el("sampleToggles");
    if (names.length === 0) {
      container.innerHTML = "";
      return;
    }
    var rowMap = getRowCallsMap(state.selectedPos);
    var enabledCount = 0;
    for (var c = 0; c < names.length; c++) {
      if (state.enabledSamples[names[c]]) enabledCount++;
    }
    var preset = state.trackPreset || "custom";
    var presetLabel = preset === "representative"
      ? "Representative"
      : (preset === "variants" ? "Variant Only" : (preset === "all" ? "All" : (preset === "none" ? "None" : "Custom")));

    var html = '<div class="sample-toggles-bar">'
      + '<strong style="color:var(--text-muted);margin-right:4px;">Tracks:</strong>'
      + '<button type="button" class="btn btn-sm' + (preset === "representative" ? " active" : "") + '" id="selectRepSamplesBtn">Representative (Ref + Het + Alt)</button>'
      + '<button type="button" class="btn btn-sm' + (preset === "variants" ? " active" : "") + '" id="selectVarSamplesBtn">Variant Only (ALT/HET/INDEL)</button>'
      + '<button type="button" class="btn btn-sm' + (preset === "all" ? " active" : "") + '" id="selectAllSamplesBtn">All</button>'
      + '<button type="button" class="btn btn-sm' + (preset === "none" ? " active" : "") + '" id="selectNoneSamplesBtn">None</button>'
      + '<span class="track-count-pill">Showing ' + enabledCount + " / " + names.length + " tracks (" + presetLabel + ")</span>"
      + "</div>"
      + '<div class="sample-toggle-list">';

    for (var j = 0; j < names.length; j++) {
      var sn = names[j];
      var checked = state.enabledSamples[sn] ? " checked" : "";
      var vc = rowMap ? rowMap[sn] : null;
      var eff = vc ? evalCall(vc, state.minPhred, state.minRatio) : null;
      var callTag = eff ? (' <span class="badge gt-' + escapeHtml(eff.genotype_class) + '">' + escapeHtml(eff.call) + "</span>") : "";
      html += '<label class="sample-toggle-chip">'
        + '<input type="checkbox" data-sample-toggle="' + escapeHtml(sn) + '"' + checked + '>'
        + '<span style="font-family:var(--font-mono);font-weight:600;">' + escapeHtml(sn) + "</span>"
        + callTag
        + "</label>";
    }
    html += "</div>";
    container.innerHTML = html;

    el("selectRepSamplesBtn").onclick = function () {
      state.trackPreset = "representative";
      applyTrackPreset();
      renderSampleToggles();
      renderChromatogram();
    };
    el("selectVarSamplesBtn").onclick = function () {
      state.trackPreset = "variants";
      applyTrackPreset();
      renderSampleToggles();
      renderChromatogram();
    };
    el("selectAllSamplesBtn").onclick = function () {
      state.trackPreset = "all";
      applyTrackPreset();
      renderSampleToggles();
      renderChromatogram();
    };
    el("selectNoneSamplesBtn").onclick = function () {
      state.trackPreset = "none";
      applyTrackPreset();
      renderSampleToggles();
      renderChromatogram();
    };
    var boxes = container.querySelectorAll("input[data-sample-toggle]");
    for (var b = 0; b < boxes.length; b++) {
      boxes[b].onchange = function (evt) {
        var name = evt.target.getAttribute("data-sample-toggle");
        state.trackPreset = "custom";
        state.enabledSamples[name] = evt.target.checked;
        renderSampleToggles();
        renderChromatogram();
      };
    }
  }

  function getTraceColor(base) {
    if (base === "A") return cssVar("--trace-A") || "#16a34a";
    if (base === "C") return cssVar("--trace-C") || "#2563eb";
    if (base === "G") return cssVar("--trace-G") || "#111827";
    if (base === "T") return cssVar("--trace-T") || "#dc2626";
    return cssVar("--text-muted") || "#64748b";
  }

  function sliceFullTraceWindow(sampleName, refPos, windowBp) {
    var p = state.payload || {};
    var refSeq = (p.reference && p.reference.sequence) || "";
    var ftMap = p.full_traces || {};
    var ft = ftMap[sampleName];
    var bounds = getActiveBounds();

    if (!ft) {
      // Fallback to legacy per-SNP windows if full_traces absent
      var chromMap = p.chromatograms || p.windows || {};
      var legacy = chromMap[String(refPos)] && chromMap[String(refPos)][sampleName];
      if (!legacy) {
        return { sample_name: sampleName, strand: "+", ref_pos: refPos, covered: false, center_trace_x: 0, bases: [], traces: { A: [], C: [], G: [], T: [] }, x_start: 0, x_end: 0 };
      }
      if (!bounds.focused) return legacy;
      var filtLegacyBases = [];
      var lb = legacy.bases || [];
      for (var lbi = 0; lbi < lb.length; lbi++) {
        var lrp = lb[lbi].ref_pos;
        if (lrp == null || (lrp >= bounds.lo && lrp <= bounds.hi)) filtLegacyBases.push(lb[lbi]);
      }
      return {
        sample_name: legacy.sample_name,
        strand: legacy.strand,
        ref_pos: legacy.ref_pos,
        covered: legacy.covered,
        center_trace_x: legacy.center_trace_x,
        bases: filtLegacyBases,
        traces: legacy.traces,
        x_start: legacy.x_start,
        x_end: legacy.x_end
      };
    }

    if (!ft.covered || refPos < ft.ref_start || refPos > ft.ref_end || !ft.base_x || ft.base_x.length === 0) {
      return { sample_name: sampleName, strand: ft.strand || "+", ref_pos: refPos, covered: false, center_trace_x: 0, bases: [], traces: { A: [], C: [], G: [], T: [] }, x_start: 0, x_end: 0 };
    }

    var baseRefPos = ft.base_ref_pos || [];
    var baseRawPos = ft.base_raw_pos || [];
    var baseChars = ft.base_chars || "";
    var basePhred = ft.base_phred || [];
    var baseX = ft.base_x || [];
    var nBases = baseX.length;

    // Locate center index (exact match or interpolated across deletion)
    var centerIdx = -1;
    var centerTraceX = 0;
    var leftIdx = -1;
    var rightIdx = -1;
    for (var i = 0; i < nBases; i++) {
      var rp = baseRefPos[i];
      if (rp === refPos) {
        centerIdx = i;
        centerTraceX = baseX[i];
        break;
      }
      if (rp > 0 && rp < refPos) leftIdx = i;
      if (rp > refPos && rightIdx === -1) rightIdx = i;
    }
    if (centerIdx === -1) {
      if (leftIdx !== -1 && rightIdx !== -1) {
        centerIdx = leftIdx;
        centerTraceX = Math.round((baseX[leftIdx] + baseX[rightIdx]) / 2);
      } else if (leftIdx !== -1) {
        centerIdx = leftIdx;
        centerTraceX = baseX[leftIdx];
      } else if (rightIdx !== -1) {
        centerIdx = rightIdx;
        centerTraceX = baseX[rightIdx];
      } else {
        return { sample_name: sampleName, strand: ft.strand || "+", ref_pos: refPos, covered: false, center_trace_x: 0, bases: [], traces: { A: [], C: [], G: [], T: [] }, x_start: 0, x_end: 0 };
      }
    }

    var qLo = Math.max(0, centerIdx - windowBp);
    var qHi = Math.min(nBases - 1, centerIdx + windowBp);

    // Strictly clamp qLo..qHi to active Focus interval [bounds.lo .. bounds.hi]
    if (bounds.focused) {
      var fLo = -1;
      var fHi = -1;
      for (var fi2 = qLo; fi2 <= qHi; fi2++) {
        var rpf = baseRefPos[fi2];
        if (rpf > 0 && rpf >= bounds.lo && rpf <= bounds.hi) {
          if (fLo === -1) fLo = fi2;
          fHi = fi2;
        }
      }
      if (fLo === -1) {
        return { sample_name: sampleName, strand: ft.strand || "+", ref_pos: refPos, covered: false, center_trace_x: 0, bases: [], traces: { A: [], C: [], G: [], T: [] }, x_start: 0, x_end: 0 };
      }
      qLo = fLo;
      qHi = fHi;
    }

    var diffs = [];
    for (var d = qLo; d < qHi; d++) {
      var df = baseX[d + 1] - baseX[d];
      if (df > 0) diffs.push(df);
    }
    diffs.sort(function (a, b) { return a - b; });
    var step = diffs.length > 0 ? diffs[Math.floor(diffs.length / 2)] : 12;
    var pad = bounds.focused ? Math.max(4, Math.round(step * 0.55)) : Math.max(step, 10);

    var trA = ft.traces.A || [];
    var trC = ft.traces.C || [];
    var trG = ft.traces.G || [];
    var trT = ft.traces.T || [];
    var traceLen = Math.max(trA.length, trC.length, trG.length, trT.length);
    if (traceLen === 0) {
      return { sample_name: sampleName, strand: ft.strand || "+", ref_pos: refPos, covered: false, center_trace_x: 0, bases: [], traces: { A: [], C: [], G: [], T: [] }, x_start: 0, x_end: 0 };
    }

    var sStart = Math.max(0, Math.min(baseX[qLo], centerTraceX) - pad);
    var sEnd = Math.min(traceLen - 1, Math.max(baseX[qHi], centerTraceX) + pad);

    function peakSig(arr, idx) {
      if (!arr || arr.length === 0) return 0;
      var lo = Math.max(0, idx - 1);
      var hi = Math.min(arr.length - 1, idx + 1);
      var mx = 0;
      for (var k = lo; k <= hi; k++) if (arr[k] > mx) mx = arr[k];
      return mx;
    }

    var bases = [];
    for (var qi = qLo; qi <= qHi; qi++) {
      var bRp = baseRefPos[qi] > 0 ? baseRefPos[qi] : null;
      var bRaw = (qi < baseRawPos.length && baseRawPos[qi] > 0) ? baseRawPos[qi] : null;
      var bRef = (bRp && bRp <= refSeq.length) ? refSeq.charAt(bRp - 1) : "";
      var bx = baseX[qi];
      bases.push({
        ref_pos: bRp,
        raw_pos: bRaw,
        aligned_pos: qi + 1,
        query_idx: qi,
        base: baseChars.charAt(qi),
        ref_base: bRef,
        phred: basePhred[qi] || 0,
        x: bx - centerTraceX,
        sigA: peakSig(trA, bx),
        sigC: peakSig(trC, bx),
        sigG: peakSig(trG, bx),
        sigT: peakSig(trT, bx)
      });
    }

    return {
      sample_name: sampleName,
      strand: ft.strand || "+",
      ref_pos: refPos,
      covered: true,
      center_trace_x: centerTraceX,
      bases: bases,
      traces: {
        A: trA.slice(sStart, sEnd + 1),
        C: trC.slice(sStart, sEnd + 1),
        G: trG.slice(sStart, sEnd + 1),
        T: trT.slice(sStart, sEnd + 1)
      },
      x_start: sStart - centerTraceX,
      x_end: sEnd - centerTraceX
    };
  }

  function applyRcTransform(win) {
    if (!win || !win.covered || !state.rcView) return win;
    var oldT = win.traces || { A: [], C: [], G: [], T: [] };
    var newTraces = {
      A: (oldT.T || []).slice().reverse(),
      T: (oldT.A || []).slice().reverse(),
      C: (oldT.G || []).slice().reverse(),
      G: (oldT.C || []).slice().reverse()
    };
    var oldBases = win.bases || [];
    var newBases = [];
    for (var i = oldBases.length - 1; i >= 0; i--) {
      var b = oldBases[i];
      newBases.push({
        ref_pos: b.ref_pos,
        raw_pos: b.raw_pos != null ? b.raw_pos : null,
        aligned_pos: b.aligned_pos != null ? b.aligned_pos : null,
        query_idx: b.query_idx,
        base: compBase(b.base),
        ref_base: compBase(b.ref_base),
        phred: b.phred,
        x: -Number(b.x),
        sigA: b.sigT != null ? b.sigT : 0,
        sigT: b.sigA != null ? b.sigA : 0,
        sigC: b.sigG != null ? b.sigG : 0,
        sigG: b.sigC != null ? b.sigC : 0
      });
    }
    return {
      sample_name: win.sample_name,
      strand: win.strand,
      ref_pos: win.ref_pos,
      covered: true,
      center_trace_x: win.center_trace_x,
      bases: newBases,
      traces: newTraces,
      x_start: -Number(win.x_end),
      x_end: -Number(win.x_start)
    };
  }

  function getActiveMotifSpan() {
    if (state.motifMatchIdx >= 0 && state.motifMatchIdx < state.motifMatches.length) {
      return state.motifMatches[state.motifMatchIdx];
    }
    return null;
  }

  function updateInspectorText(sampleName, strand, bObj) {
    var bar = el("peakInspectorBar");
    if (!bObj) {
      bar.innerHTML = '<span>Hover or click any peak on a track to inspect signal heights, Phred score, and secondary peak ratio. Drag horizontally or use &larr;/&rarr; keys to pan.</span>';
      return;
    }
    var sigs = [
      { b: "A", v: Number(bObj.sigA || 0) },
      { b: "C", v: Number(bObj.sigC || 0) },
      { b: "G", v: Number(bObj.sigG || 0) },
      { b: "T", v: Number(bObj.sigT || 0) }
    ].sort(function (a, c) { return c.v - a.v; });
    var ratio = sigs[0].v > 0 ? (sigs[1].v / sigs[0].v) : 0;
    var posTxt = bObj.ref_pos != null ? ("#" + String(bObj.ref_pos)) : "INS";
    var rawAb1 = bObj.raw_pos != null ? Number(bObj.raw_pos) : (bObj.ref_pos != null ? getSampleRawAb1Pos(sampleName, bObj.ref_pos) : null);
    var alignedIdx = bObj.aligned_pos != null ? Number(bObj.aligned_pos) : (bObj.ref_pos != null ? getSampleAlignedPos(sampleName, bObj.ref_pos) : null);
    var ab1Str = rawAb1 != null
      ? ("#" + rawAb1 + (alignedIdx != null ? (" (Aligned #" + alignedIdx + ")") : ""))
      : (alignedIdx != null ? ("Aligned #" + alignedIdx) : "\u2014");
    var regInfo = bObj.ref_pos != null ? getRegionForPos(bObj.ref_pos) : null;
    var regionStr = "";
    if (regInfo) {
      regionStr = regInfo.name + " #" + regInfo.localPos;
    } else if (bObj.ref_pos != null && state.selStart != null && state.selEnd != null) {
      var sLoI = Math.min(state.selStart, state.selEnd);
      var sHiI = Math.max(state.selStart, state.selEnd);
      if (bObj.ref_pos >= sLoI && bObj.ref_pos <= sHiI) {
        regionStr = "Se\u00e7im #" + (bObj.ref_pos - sLoI + 1);
      }
    }
    var strandTxt = strand === "-" ? "- RC-norm" : "+ FWD";
    if (state.rcView) strandTxt += " [RC View]";

    var aaHtml = "";
    if (bObj.ref_pos != null && typeof window !== "undefined" && window.AB1_ANNOTATION) {
      var refSeqI = (state.payload && state.payload.reference && state.payload.reference.sequence) || "";
      if (refSeqI && state.regions && state.regions.length > 0) {
        var fwdRefForAnn = state.rcView ? compBase(bObj.ref_base || "") : (bObj.ref_base || "");
        var fwdCallForAnn = state.rcView ? compBase(bObj.base || "") : (bObj.base || "");
        var callForAnn = fwdCallForAnn || fwdRefForAnn || "";
        var annI = window.AB1_ANNOTATION.annotateVariant(refSeqI, bObj.ref_pos, fwdRefForAnn, callForAnn, state.regions);
        if (annI) {
          aaHtml = '<span class="inspector-item">| AA: ' + renderAaBadgeHtml(annI) + '</span>';
        }
      }
    }

    bar.innerHTML = ''
      + '<span class="inspector-item">Sample: <strong>' + escapeHtml(sampleName) + '</strong></span>'
      + '<span class="inspector-item">| Ref <strong>' + escapeHtml(posTxt) + '</strong></span>'
      + '<span class="inspector-item">| AB1 Own <strong>' + escapeHtml(ab1Str) + '</strong></span>'
      + (regionStr ? ('<span class="inspector-item">| Region: <strong>' + escapeHtml(regionStr) + '</strong></span>') : '')
      + '<span class="inspector-item">| Ref &rarr; Base: <strong>' + escapeHtml(bObj.ref_base || "-") + ' &rarr; ' + escapeHtml(bObj.base || "-") + '</strong></span>'
      + aaHtml
      + '<span class="inspector-item">| Phred: <strong>Q' + escapeHtml(bObj.phred || 0) + '</strong></span>'
      + '<span class="inspector-item">| Signal: '
      + '<span class="ch-A">A:' + (bObj.sigA || 0) + '</span> '
      + '<span class="ch-C">C:' + (bObj.sigC || 0) + '</span> '
      + '<span class="ch-G">G:' + (bObj.sigG || 0) + '</span> '
      + '<span class="ch-T">T:' + (bObj.sigT || 0) + '</span></span>'
      + '<span class="inspector-item">| 2nd Ratio: <strong>' + ratio.toFixed(3) + '</strong> (' + sigs[1].b + '/' + sigs[0].b + ')</span>'
      + '<span class="inspector-item">| Strand: <strong>' + escapeHtml(strandTxt) + '</strong></span>';
  }

  function getIndelMarkersByPos() {
    var p = state.payload || {};
    var out = {};
    if (p.locus_summary) {
      var keys = Object.keys(p.locus_summary);
      for (var i = 0; i < keys.length; i++) {
        var info = p.locus_summary[keys[i]];
        if (info && (Number(info.del_count || 0) + Number(info.ins_count || 0)) > 0) {
          out[Number(keys[i])] = {
            type: info.indel_type || "IND",
            del: Number(info.del_count || 0),
            ins: Number(info.ins_count || 0),
            meaningful: info.meaningful_indel === "YES"
          };
        }
      }
      return out;
    }
    var mat = p.matrix || [];
    for (var m = 0; m < mat.length; m++) {
      var r = mat[m];
      var calls = r.calls || {};
      var dc = 0, ic = 0;
      var cKeys = Object.keys(calls);
      for (var j = 0; j < cKeys.length; j++) {
        var vc = calls[cKeys[j]];
        if (vc && vc.genotype_class === "INDEL") {
          if (String(vc.call || "").trim() === "-") dc++;
          else ic++;
        }
      }
      if (dc + ic > 0) {
        out[Number(r.ref_pos)] = {
          type: (dc > 0 && ic > 0) ? "DEL+INS" : (dc > 0 ? "DEL" : "INS"),
          del: dc,
          ins: ic,
          meaningful: (dc + ic) >= 2
        };
      }
    }
    return out;
  }

  function getEffectiveHalfBp() {
    var baseHalfBp = Math.max(4, Number(state.windowBp || 15));
    var zoom = Math.max(0.15, Math.min(4.0, Number(state.xZoom || 1.0)));
    var b = getActiveBounds();
    var maxHalf = b.len > 0 ? Math.max(4, Math.ceil(b.len / 2)) : 250;
    return Math.max(4, Math.min(maxHalf, Math.round(baseHalfBp / zoom)));
  }

  function renderChromatogram() {
    var canvas = el("chromCanvas");
    var refCanvas = el("refHeaderCanvas");
    var stickyWrap = el("stickyRefWrap");
    var emptyEl = el("chromEmptyState");
    var p = state.payload || {};
    var pos = state.selectedPos;
    var allNames = p.sample_names || [];
    var activeSamples = [];
    for (var i = 0; i < allNames.length; i++) {
      if (state.enabledSamples[allNames[i]]) activeSamples.push(allNames[i]);
    }

    state.renderedTracks = [];

    if (pos == null || activeSamples.length === 0) {
      canvas.style.display = "none";
      if (stickyWrap) stickyWrap.classList.add("hidden");
      emptyEl.classList.remove("hidden");
      emptyEl.textContent = (pos == null)
        ? "Select a SNP locus or jump to any reference position (1..N) to inspect aligned chromatograms."
        : "Enable at least one sample track to display chromatograms.";
      return;
    }
    canvas.style.display = "block";
    if (stickyWrap) stickyWrap.classList.remove("hidden");
    emptyEl.classList.add("hidden");

    // True FinchTV/SnapGene viewport zoom: fixed container width, X-Zoom adjusts visible bp span
    var effectiveHalfBp = getEffectiveHalfBp();
    var visibleBpSpan = effectiveHalfBp * 2 + 1;

    // Extract windows dynamically from full_traces (or legacy fallback) + apply RC view if toggled
    var winBySample = {};
    var stepSamples = [];
    for (var s = 0; s < activeSamples.length; s++) {
      var sn = activeSamples[s];
      var wRaw = sliceFullTraceWindow(sn, pos, effectiveHalfBp);
      var w = applyRcTransform(wRaw);
      winBySample[sn] = w;
      if (w && w.covered && w.x_end > w.x_start) {
        var wb = w.bases || [];
        for (var k = 0; k < wb.length - 1; k++) {
          var dx = Math.abs(Number(wb[k + 1].x) - Number(wb[k].x));
          if (dx > 0 && dx < 40) stepSamples.push(dx);
        }
      }
    }
    stepSamples.sort(function (a, b) { return a - b; });
    var medianStep = stepSamples.length > 0 ? stepSamples[Math.floor(stepSamples.length / 2)] : 12;

    var halfSpan = Math.max((effectiveHalfBp + 0.8) * medianStep, 48);
    var domainMin = -halfSpan;
    var domainMax = halfSpan;

    // Fixed full container width — NEVER multiplied by state.xZoom!
    var scrollEl = el("canvasScroll");
    var containerW = (scrollEl && scrollEl.clientWidth) ? scrollEl.clientWidth : 960;
    var cssWidth = Math.max(680, Math.floor(containerW - 20));
    var padLeft = 24;
    var padRight = 24;
    var plotWidth = cssWidth - padLeft - padRight;
    var pxPerBp = plotWidth / Math.max(1, visibleBpSpan);

    // Adaptive density thresholds so zoomed-out views (60-200+ bp) remain clean and readable
    var tickStep = pxPerBp >= 34 ? 1 : (pxPerBp >= 14 ? 5 : (pxPerBp >= 7 ? 10 : (pxPerBp >= 4 ? 20 : 25)));
    var showBaseLetters = pxPerBp >= 6.5;
    var refBaseFontPx = pxPerBp >= 13 ? 12 : (pxPerBp >= 9 ? 10 : 8.5);
    var trackBaseFontPx = pxPerBp >= 13 ? 11 : (pxPerBp >= 9 ? 9.5 : 8);
    var trackRefFontPx = pxPerBp >= 13 ? 10 : (pxPerBp >= 9 ? 9 : 8);
    var qBarW = Math.max(1.5, Math.min(6, pxPerBp * 0.45));
    var traceLineW = pxPerBp < 7 ? 1.15 : 1.65;

    var rowCalls = getRowCallsMap(pos);
    var motifSpan = getActiveMotifSpan();
    var indelMarkers = getIndelMarkersByPos();
    var dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));

    var bgColor = cssVar("--canvas-bg") || "#ffffff";
    var trackBg = cssVar("--canvas-track-bg") || "#f8fafc";
    var gridColor = cssVar("--canvas-grid") || "#e2e8f0";
    var borderColor = cssVar("--border") || "#cbd5e1";
    var textColor = cssVar("--text") || "#0f172a";
    var mutedColor = cssVar("--text-faint") || "#64748b";
    var highlightColor = cssVar("--canvas-highlight") || "rgba(37,99,235,0.12)";
    var motifColor = cssVar("--canvas-motif") || "rgba(245,158,11,0.22)";
    var motifBorder = cssVar("--canvas-motif-border") || "#d97706";
    var guideColor = cssVar("--canvas-guide") || "#2563eb";
    var monoFont = cssVar("--font-mono") || "monospace";

    function xToPx(xVal) {
      return padLeft + ((xVal - domainMin) / (domainMax - domainMin)) * plotWidth;
    }

    // Build shared refPos -> x map from visible covered tracks (exact pixel alignment with tracks below)
    var refPosXAccum = {};
    for (var rs = 0; rs < activeSamples.length; rs++) {
      var rw = winBySample[activeSamples[rs]];
      if (!rw || !rw.covered || !rw.bases) continue;
      for (var rbIdx = 0; rbIdx < rw.bases.length; rbIdx++) {
        var rItem = rw.bases[rbIdx];
        if (rItem.ref_pos != null) {
          if (!refPosXAccum[rItem.ref_pos]) refPosXAccum[rItem.ref_pos] = [];
          refPosXAccum[rItem.ref_pos].push(Number(rItem.x));
        }
      }
    }
    var refSeq = ((p.reference && p.reference.sequence) || "").toUpperCase();
    var bounds = getActiveBounds();
    var winLoPos = Math.max(bounds.lo, pos - effectiveHalfBp - 2);
    var winHiPos = Math.min(bounds.hi || (pos + effectiveHalfBp + 2), pos + effectiveHalfBp + 2);
    var refPosToX = {};
    var refGridItems = [];
    for (var rpCur = winLoPos; rpCur <= winHiPos; rpCur++) {
      var arrX = refPosXAccum[rpCur];
      var xCoord;
      if (arrX && arrX.length > 0) {
        arrX.sort(function (a, b) { return a - b; });
        xCoord = arrX[Math.floor(arrX.length / 2)];
      } else {
        xCoord = (rpCur - pos) * medianStep * (state.rcView ? -1 : 1);
      }
      refPosToX[rpCur] = xCoord;
      var rawBase = (rpCur >= 1 && rpCur <= refSeq.length) ? refSeq.charAt(rpCur - 1) : "";
      var dispBase = state.rcView ? compBase(rawBase) : rawBase;
      refGridItems.push({ ref_pos: rpCur, x: xCoord, base: dispBase });
    }

    function computeSpanPxRange(bases, sStart, sEnd) {
      if (sStart == null || sEnd == null || !bases || bases.length === 0) return null;
      var lo = Math.min(sStart, sEnd);
      var hi = Math.max(sStart, sEnd);
      var loPx = Infinity;
      var hiPx = -Infinity;
      for (var bi = 0; bi < bases.length; bi++) {
        var rp = bases[bi].ref_pos;
        if (rp != null && rp >= lo && rp <= hi) {
          var px = xToPx(Number(bases[bi].x));
          if (px < loPx) loPx = px;
          if (px > hiPx) hiPx = px;
        }
      }
      if (loPx === Infinity) return null;
      var halfCol = Math.max(3, Math.min(14, pxPerBp * 0.45));
      return { left: Math.max(padLeft, loPx - halfCol), right: Math.min(padLeft + plotWidth, hiPx + halfCol) };
    }

    function computeMotifPxRange(bases) {
      if (!motifSpan) return null;
      return computeSpanPxRange(bases, motifSpan.start, motifSpan.end);
    }

    // ---- Render Sticky Top Reference Sequence Track Canvas ----
    if (refCanvas) {
      var hasRegions = state.regions && state.regions.length > 0;
      var refH = hasRegions ? 88 : 74;
      var regBandY = 23;
      var regBandH = hasRegions ? 14 : 0;
      var contentTop = 22 + regBandH;
      refCanvas.width = Math.round(cssWidth * dpr);
      refCanvas.height = Math.round(refH * dpr);
      refCanvas.style.width = cssWidth + "px";
      refCanvas.style.height = refH + "px";

      var rctx = refCanvas.getContext("2d");
      rctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      rctx.fillStyle = bgColor;
      rctx.fillRect(0, 0, cssWidth, refH);

      rctx.fillStyle = cssVar("--surface-alt") || "#f1f5f9";
      rctx.fillRect(padLeft, 2, plotWidth, refH - 4);
      rctx.strokeStyle = borderColor;
      rctx.lineWidth = 1;
      rctx.strokeRect(padLeft, 2, plotWidth, refH - 4);

      // Labeled colored Exon/Intron/Custom region annotation bands along top of sticky ref header
      if (hasRegions) {
        for (var rgIdx = 0; rgIdx < state.regions.length; rgIdx++) {
          var rgObj = state.regions[rgIdx];
          var rgPx = computeSpanPxRange(refGridItems, rgObj.start, rgObj.end);
          if (!rgPx) continue;
          var rgCols = getRegionColors(rgObj.type);
          var rgW = Math.max(4, rgPx.right - rgPx.left);
          rctx.fillStyle = rgCols.fill;
          rctx.fillRect(rgPx.left, regBandY, rgW, regBandH - 1);
          rctx.strokeStyle = rgCols.stroke;
          rctx.lineWidth = (rgObj.id === state.activeRegionId) ? 1.5 : 1;
          rctx.strokeRect(rgPx.left, regBandY + 0.5, rgW, regBandH - 2);
          if (rgW >= 34) {
            rctx.fillStyle = rgCols.text;
            rctx.font = "bold 9px " + monoFont;
            rctx.textAlign = "center";
            rctx.textBaseline = "middle";
            var rgLabel = rgObj.name + " (" + rgObj.type + ")";
            if (rctx.measureText(rgLabel).width > rgW - 6) rgLabel = rgObj.name;
            if (rctx.measureText(rgLabel).width <= rgW - 4) {
              rctx.fillText(rgLabel, rgPx.left + rgW / 2, regBandY + (regBandH - 1) / 2);
            }
          }
        }
      }

      // Motif highlight band on sticky ref header
      var refMotifPx = computeMotifPxRange(refGridItems);
      if (refMotifPx) {
        rctx.fillStyle = motifColor;
        rctx.fillRect(refMotifPx.left, contentTop, refMotifPx.right - refMotifPx.left, refH - contentTop - 2);
        rctx.strokeStyle = motifBorder;
        rctx.lineWidth = 1;
        rctx.strokeRect(refMotifPx.left, contentTop + 0.5, refMotifPx.right - refMotifPx.left, refH - contentTop - 3);
      }

      // Selection highlight band on sticky ref header
      var refSelPx = computeSpanPxRange(refGridItems, state.selStart, state.selEnd);
      if (refSelPx) {
        rctx.fillStyle = "rgba(99, 102, 241, 0.22)";
        rctx.fillRect(refSelPx.left, contentTop, refSelPx.right - refSelPx.left, refH - contentTop - 2);
        rctx.strokeStyle = "#4f46e5";
        rctx.lineWidth = 1.25;
        rctx.strokeRect(refSelPx.left, contentTop + 0.5, refSelPx.right - refSelPx.left, refH - contentTop - 3);
      }

      // Active position highlight & dashed guide line
      var refCenterPx = xToPx(0);
      var refBandW = Math.max(6, Math.min(28, pxPerBp * 0.85));
      rctx.fillStyle = highlightColor;
      rctx.fillRect(refCenterPx - refBandW / 2, contentTop, refBandW, refH - contentTop - 2);

      rctx.save();
      rctx.strokeStyle = guideColor;
      rctx.lineWidth = 1.25;
      rctx.setLineDash([4, 3]);
      rctx.beginPath();
      rctx.moveTo(refCenterPx, contentTop);
      rctx.lineTo(refCenterPx, refH - 2);
      rctx.stroke();
      rctx.restore();

      // Header bar text
      var refName = (p.reference && p.reference.name) || "Reference";
      var orientTxt = state.rcView ? "RC 5'->3' (<- Ref #)" : "FWD 5'->3' (Ref # ->)";
      var focusReg = getRegionForPos(pos);
      var focusRegTxt = focusReg ? ("  |  " + focusReg.name + " #" + focusReg.localPos) : "";
      var coordTag = state.coordMode === "sample"
        ? "  |  Track Ruler: Own AB1 Pos"
        : (state.coordMode === "region" ? "  |  Track Ruler: Region / Sel Pos" : "");
      var focusRangeTxt = bounds.focused
        ? ("  |  \uD83C\uDFAF Focus: " + (bounds.label ? (bounds.label + " ") : "") + bounds.lo + "\u2013" + bounds.hi + " (" + bounds.len + " bp)")
        : "";
      rctx.fillStyle = textColor;
      rctx.font = "bold 11px " + monoFont;
      rctx.textAlign = "left";
      rctx.textBaseline = "middle";
      rctx.fillText(
        "REF: " + refName + " (" + orientTxt + ")  |  Focus: Ref #" + pos + focusRegTxt + focusRangeTxt + "  |  View: \u00b1" + effectiveHalfBp + " bp (" + visibleBpSpan + " bp)" + coordTag,
        padLeft + 10,
        12
      );
      rctx.strokeStyle = gridColor;
      rctx.beginPath();
      rctx.moveTo(padLeft, 22);
      rctx.lineTo(padLeft + plotWidth, 22);
      rctx.stroke();

      // Reference ruler numbers (always Ref Pos), colored bases, and DEL/INS markers
      rctx.textAlign = "center";
      rctx.textBaseline = "middle";
      var rulerY = contentTop + 9;
      var baseY = contentTop + 24;
      var indelY = contentTop + 33;
      for (var gi = 0; gi < refGridItems.length; gi++) {
        var gItem = refGridItems[gi];
        var gPx = xToPx(gItem.x);
        if (gPx < padLeft + 6 || gPx > padLeft + plotWidth - 6) continue;
        var isFocus = gItem.ref_pos === pos;
        var showTick = isFocus || (gItem.ref_pos % tickStep === 0 && Math.abs(gPx - refCenterPx) >= 24);
        if (showTick) {
          rctx.fillStyle = isFocus ? guideColor : mutedColor;
          rctx.font = (isFocus ? "bold 10px " : "9px ") + monoFont;
          rctx.fillText(String(gItem.ref_pos), gPx, rulerY);
        }
        if (gItem.base && (showBaseLetters || isFocus)) {
          rctx.fillStyle = getTraceColor(gItem.base);
          rctx.font = (isFocus ? "bold 13px " : ("bold " + refBaseFontPx + "px ")) + monoFont;
          rctx.fillText(gItem.base, gPx, baseY);
        }
        var im = indelMarkers[gItem.ref_pos];
        if (im) {
          var mTxt = im.del > 0 && im.ins > 0 ? "D/I" : (im.del > 0 ? "DEL" : "INS");
          var mFill = im.del > 0 ? "#db2777" : "#0d9488";
          rctx.fillStyle = mFill;
          if (pxPerBp >= 11) {
            rctx.fillRect(gPx - 12, indelY, 24, 13);
            rctx.fillStyle = "#ffffff";
            rctx.font = "bold 8px " + monoFont;
            rctx.fillText(mTxt, gPx, indelY + 6.5);
          } else {
            rctx.fillRect(gPx - 3, indelY + 1, 6, 11);
          }
        }
        var gFlags = getFlagsAtPos(gItem.ref_pos);
        if (gFlags.length > 0) {
          var gfm = getFlagStatusMeta(gFlags[0].status);
          rctx.fillStyle = gfm.color;
          rctx.beginPath();
          rctx.moveTo(gPx, contentTop + 6);
          rctx.lineTo(gPx - 4.5, contentTop);
          rctx.lineTo(gPx + 4.5, contentTop);
          rctx.closePath();
          rctx.fill();
        }
      }
    }

    if (state.viewMode === "stacked") {
      var trackH = 198;
      var trackGap = 10;
      var topPad = 14;
      var cssHeight = topPad + activeSamples.length * (trackH + trackGap) + 12;

      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeight * dpr);
      canvas.style.width = cssWidth + "px";
      canvas.style.height = cssHeight + "px";

      var ctx = canvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, cssWidth, cssHeight);

      var centerPx = xToPx(0);
      var colBandW = Math.max(6, Math.min(28, pxPerBp * 0.85));

      for (var idx = 0; idx < activeSamples.length; idx++) {
        var sname = activeSamples[idx];
        var w = winBySample[sname];
        var vc = rowCalls[sname] || null;
        var eff = vc ? evalCall(vc, state.minPhred, state.minRatio) : null;
        var y0 = topPad + idx * (trackH + trackGap);

        ctx.fillStyle = trackBg;
        ctx.fillRect(padLeft, y0, plotWidth, trackH);
        var isSelTrack = (state.selStart != null && state.selSource === sname);
        ctx.strokeStyle = isSelTrack ? "#4f46e5" : ((state.selectedSample === sname) ? guideColor : borderColor);
        ctx.lineWidth = (isSelTrack || state.selectedSample === sname) ? 2 : 1;
        ctx.strokeRect(padLeft, y0, plotWidth, trackH);

        var hdrH = 26;
        ctx.fillStyle = isSelTrack ? "rgba(99, 102, 241, 0.14)" : (cssVar("--surface-alt") || "#f1f5f9");
        ctx.fillRect(padLeft + 1, y0 + 1, plotWidth - 2, hdrH);
        ctx.beginPath();
        ctx.moveTo(padLeft, y0 + hdrH);
        ctx.lineTo(padLeft + plotWidth, y0 + hdrH);
        ctx.strokeStyle = gridColor;
        ctx.lineWidth = 1;
        ctx.stroke();

        var strandStr = (w && w.strand === "-") ? "- RC-normalized" : "+ FWD";
        var focusOwnAb1 = getSampleRawAb1Pos(sname, pos);
        var infoStr = sname + "  [" + strandStr + "]";
        if (focusOwnAb1 != null) {
          infoStr += "  |  AB1 #" + focusOwnAb1;
        }
        if (state.coordMode === "sample") {
          infoStr += " [Own AB1 #]";
        } else if (state.coordMode === "region") {
          infoStr += " [B\u00f6lge #]";
        }
        if (eff) {
          infoStr += "  |  Call: " + eff.call + " (" + eff.genotype_class + ")";
        }
        if (vc && vc.primary_base) {
          infoStr += "  |  P:" + vc.primary_base + "(" + vc.primary_height + ")";
          if (vc.secondary_base) {
            infoStr += " S:" + vc.secondary_base + "(" + vc.secondary_height + ") ratio=" + Number(vc.secondary_ratio || 0).toFixed(2);
          }
          infoStr += "  Q" + vc.phred;
        }
        ctx.fillStyle = textColor;
        ctx.font = "bold 12px " + monoFont;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(infoStr, padLeft + 10, y0 + hdrH / 2);

        // Clickable [Info] badge on right side of track header
        var infoBox = { x0: padLeft + plotWidth - 52, x1: padLeft + plotWidth - 6, y0: y0 + 4, y1: y0 + hdrH - 4 };
        ctx.fillStyle = cssVar("--surface") || "#ffffff";
        ctx.fillRect(infoBox.x0, infoBox.y0, infoBox.x1 - infoBox.x0, infoBox.y1 - infoBox.y0);
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 1;
        ctx.strokeRect(infoBox.x0, infoBox.y0, infoBox.x1 - infoBox.x0, infoBox.y1 - infoBox.y0);
        ctx.fillStyle = guideColor;
        ctx.font = "bold 10px " + monoFont;
        ctx.textAlign = "center";
        ctx.fillText("Info", (infoBox.x0 + infoBox.x1) / 2, y0 + hdrH / 2);

        // Motif highlight span (if active match intersects this track)
        var motifPx = (w && w.covered) ? computeMotifPxRange(w.bases) : null;
        if (motifPx) {
          ctx.fillStyle = motifColor;
          ctx.fillRect(motifPx.left, y0 + hdrH, motifPx.right - motifPx.left, trackH - hdrH);
          ctx.strokeStyle = motifBorder;
          ctx.lineWidth = 1;
          ctx.strokeRect(motifPx.left, y0 + hdrH + 0.5, motifPx.right - motifPx.left, trackH - hdrH - 1);
        }

        // Selection highlight band across this track
        var selPx = computeSpanPxRange(refGridItems, state.selStart, state.selEnd);
        if (selPx) {
          ctx.fillStyle = isSelTrack ? "rgba(99, 102, 241, 0.22)" : "rgba(99, 102, 241, 0.11)";
          ctx.fillRect(selPx.left, y0 + hdrH, selPx.right - selPx.left, trackH - hdrH);
          ctx.strokeStyle = "#4f46e5";
          ctx.lineWidth = isSelTrack ? 1.5 : 0.8;
          ctx.strokeRect(selPx.left, y0 + hdrH + 0.5, selPx.right - selPx.left, trackH - hdrH - 1);
        }

        // Target column highlight & vertical guide line at x = 0
        ctx.fillStyle = highlightColor;
        ctx.fillRect(centerPx - colBandW / 2, y0 + hdrH, colBandW, trackH - hdrH);

        ctx.save();
        ctx.strokeStyle = guideColor;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(centerPx, y0 + hdrH);
        ctx.lineTo(centerPx, y0 + trackH);
        ctx.stroke();
        ctx.restore();

        if (!w || !w.covered || !w.traces) {
          ctx.fillStyle = mutedColor;
          ctx.font = "12px " + (cssVar("--font-sans") || "sans-serif");
          ctx.textAlign = "center";
          ctx.fillText("No coverage at reference position " + pos, padLeft + plotWidth / 2, y0 + hdrH + (trackH - hdrH) / 2);
          continue;
        }

        var curY = y0 + hdrH + 2;
        var numRowY = null;
        var refRowY = null;
        if (state.showBaseNum) {
          numRowY = curY + 7;
          curY += 14;
        }
        if (state.showRefTrack) {
          refRowY = curY + 7;
          curY += 14;
        }
        var baseRowY = curY + 8;
        curY += 16;
        var qBarBottom = null;
        var qBarMaxH = 13;
        if (state.showPhred) {
          qBarBottom = curY + qBarMaxH;
          curY += qBarMaxH + 3;
        }
        var traceTop = curY + 2;
        var traceBottom = y0 + trackH - 10;
        var traceH = Math.max(40, traceBottom - traceTop);

        ctx.strokeStyle = gridColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, traceBottom);
        ctx.lineTo(padLeft + plotWidth, traceBottom);
        ctx.stroke();

        var bases = w.bases || [];
        var trackHits = [];
        var presentRefPos = {};
        var minTrackRp = Infinity;
        var maxTrackRp = -Infinity;
        for (var pIdx = 0; pIdx < bases.length; pIdx++) {
          var bRpVal = bases[pIdx].ref_pos;
          if (bRpVal != null) {
            presentRefPos[bRpVal] = true;
            if (bRpVal < minTrackRp) minTrackRp = bRpVal;
            if (bRpVal > maxTrackRp) maxTrackRp = bRpVal;
          }
        }

        // Visually mark internal deletions (missing reference positions inside this sample's aligned span)
        if (minTrackRp !== Infinity && maxTrackRp > minTrackRp) {
          for (var delRp = minTrackRp + 1; delRp < maxTrackRp; delRp++) {
            if (!presentRefPos[delRp] && refPosToX.hasOwnProperty(delRp)) {
              var delPx = xToPx(refPosToX[delRp]);
              if (delPx >= padLeft + 8 && delPx <= padLeft + plotWidth - 8) {
                ctx.fillStyle = "rgba(219, 39, 119, 0.13)";
                ctx.fillRect(delPx - 7, y0 + hdrH, 14, trackH - hdrH);
                ctx.save();
                ctx.strokeStyle = "#db2777";
                ctx.lineWidth = 1.25;
                ctx.setLineDash([3, 2]);
                ctx.beginPath();
                ctx.moveTo(delPx, y0 + hdrH);
                ctx.lineTo(delPx, traceBottom);
                ctx.stroke();
                ctx.restore();
                ctx.fillStyle = "#db2777";
                ctx.fillRect(delPx - 6, baseRowY - 7, 12, 14);
                ctx.fillStyle = "#ffffff";
                ctx.font = "bold 11px " + monoFont;
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillText("-", delPx, baseRowY);
              }
            }
          }
        }

        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (var bi = 0; bi < bases.length; bi++) {
          var bObj = bases[bi];
          var bx = xToPx(Number(bObj.x));
          if (bx < padLeft + 6 || bx > padLeft + plotWidth - 6) continue;

          trackHits.push({ px: bx, base: bObj });

          var isTarget = bObj.ref_pos === pos;
          var isIns = bObj.ref_pos == null;
          if (isIns) {
            ctx.fillStyle = "rgba(13, 148, 136, 0.15)";
            ctx.fillRect(bx - 7, y0 + hdrH, 14, trackH - hdrH);
            ctx.fillStyle = "#0d9488";
            ctx.fillRect(bx - 9, (refRowY != null ? refRowY : baseRowY - 13) - 6, 18, 12);
            ctx.fillStyle = "#ffffff";
            ctx.font = "bold 9px " + monoFont;
            ctx.fillText("+" + String(bObj.base || ""), bx, (refRowY != null ? refRowY : baseRowY - 13));
          }
          var tickInfo = numRowY != null ? getTrackRulerTickInfo(bObj, sname) : null;
          if (tickInfo != null && (isTarget || (tickInfo.num % tickStep === 0 && Math.abs(bx - centerPx) >= 24))) {
            var tickClr = isTarget
              ? guideColor
              : (tickInfo.mode === "sample" ? "#0f766e" : (tickInfo.mode === "region" || tickInfo.mode === "selection" ? "#4338ca" : mutedColor));
            ctx.fillStyle = tickClr;
            ctx.font = (isTarget ? "bold 10px " : "9px ") + monoFont;
            ctx.fillText(tickInfo.label, bx, numRowY);
          }
          if (!isIns && refRowY != null && bObj.ref_base && (showBaseLetters || isTarget)) {
            ctx.fillStyle = isTarget ? guideColor : mutedColor;
            ctx.font = (isTarget ? "bold 10px " : (trackRefFontPx + "px ")) + monoFont;
            ctx.fillText(String(bObj.ref_base), bx, refRowY);
          }

          var baseChar = String(bObj.base || "");
          if (showBaseLetters || isTarget) {
            ctx.fillStyle = getTraceColor(baseChar);
            ctx.font = (isTarget ? "bold 13px " : ("bold " + trackBaseFontPx + "px ")) + monoFont;
            ctx.fillText(baseChar, bx, baseRowY);
          }

          if (qBarBottom != null) {
            var q = Math.max(0, Math.min(60, Number(bObj.phred || 0)));
            var bh = Math.max(2, (q / 60) * qBarMaxH);
            var qCut = Math.max(0, Math.min(60, Number(state.minPhred || 20)));
            ctx.fillStyle = q >= 30 ? "#16a34a" : (q >= qCut ? "#2563eb" : "#dc2626");
            ctx.fillRect(bx - qBarW / 2, qBarBottom - bh, qBarW, bh);
          }
        }
        // Subtle dashed Phred quality cutoff line (Q<minPhred>)
        if (qBarBottom != null) {
          var qCutLine = Math.max(0, Math.min(60, Number(state.minPhred || 20)));
          var qCutY = qBarBottom - (qCutLine / 60) * qBarMaxH;
          ctx.save();
          ctx.strokeStyle = "rgba(220, 38, 38, 0.55)";
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(padLeft + 1, qCutY);
          ctx.lineTo(padLeft + plotWidth - 1, qCutY);
          ctx.stroke();
          ctx.restore();
          ctx.fillStyle = mutedColor;
          ctx.font = "8px " + monoFont;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText("Q" + qCutLine, padLeft + 3, qCutY);
        }
        state.renderedTracks.push({
          sampleName: sname,
          strand: w.strand || "+",
          y0: y0,
          y1: y0 + trackH,
          infoBox: infoBox,
          bases: trackHits
        });

        var localMaxSig = 1;
        var chKeys = ["A", "C", "G", "T"];
        for (var ck = 0; ck < chKeys.length; ck++) {
          var chName = chKeys[ck];
          if (!state.channels[chName]) continue;
          var arr = w.traces[chName] || [];
          for (var ai = 0; ai < arr.length; ai++) {
            if (arr[ai] > localMaxSig) localMaxSig = arr[ai];
          }
        }
        var maxSig = state.autoScaleY ? localMaxSig : Math.max(localMaxSig, Number(state.sampleGlobalMax[sname] || localMaxSig));

        ctx.save();
        ctx.beginPath();
        ctx.rect(padLeft + 1, traceTop, plotWidth - 2, traceH + 2);
        ctx.clip();

        var xStart = Number(w.x_start || 0);
        for (var ci = 0; ci < chKeys.length; ci++) {
          var ch = chKeys[ci];
          if (!state.channels[ch]) continue;
          var vals = w.traces[ch] || [];
          if (vals.length === 0) continue;

          ctx.strokeStyle = getTraceColor(ch);
          ctx.lineWidth = traceLineW;
          ctx.beginPath();
          for (var vi = 0; vi < vals.length; vi++) {
            var px = xToPx(xStart + vi);
            var norm = (vals[vi] / maxSig) * state.yGain;
            var py = traceBottom - Math.min(norm, 1.4) * (traceH - 4);
            if (vi === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
        ctx.restore();
      }
    } else {
      // OVERLAY VIEW
      var cssHeightOv = 440;
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeightOv * dpr);
      canvas.style.width = cssWidth + "px";
      canvas.style.height = cssHeightOv + "px";

      var ctxOv = canvas.getContext("2d");
      ctxOv.setTransform(dpr, 0, 0, dpr, 0, 0);

      ctxOv.fillStyle = bgColor;
      ctxOv.fillRect(0, 0, cssWidth, cssHeightOv);

      var yTop = 54;
      var yBot = cssHeightOv - 26;
      var hPlot = yBot - yTop;

      ctxOv.fillStyle = trackBg;
      ctxOv.fillRect(padLeft, yTop, plotWidth, hPlot);
      ctxOv.strokeStyle = borderColor;
      ctxOv.lineWidth = 1;
      ctxOv.strokeRect(padLeft, yTop, plotWidth, hPlot);

      // Find first covered sample for reference ruler & motif band
      var firstCovWin = null;
      for (var rf0 = 0; rf0 < activeSamples.length; rf0++) {
        var wc = winBySample[activeSamples[rf0]];
        if (wc && wc.covered && wc.bases && wc.bases.length > 0) {
          firstCovWin = wc;
          break;
        }
      }
      if (firstCovWin) {
        var mOv = computeMotifPxRange(firstCovWin.bases);
        if (mOv) {
          ctxOv.fillStyle = motifColor;
          ctxOv.fillRect(mOv.left, yTop, mOv.right - mOv.left, hPlot);
          ctxOv.strokeStyle = motifBorder;
          ctxOv.lineWidth = 1;
          ctxOv.strokeRect(mOv.left, yTop + 0.5, mOv.right - mOv.left, hPlot - 1);
        }
      }
      var ovSelPx = computeSpanPxRange(refGridItems, state.selStart, state.selEnd);
      if (ovSelPx) {
        ctxOv.fillStyle = "rgba(99, 102, 241, 0.16)";
        ctxOv.fillRect(ovSelPx.left, yTop, ovSelPx.right - ovSelPx.left, hPlot);
        ctxOv.strokeStyle = "#4f46e5";
        ctxOv.lineWidth = 1.25;
        ctxOv.strokeRect(ovSelPx.left, yTop + 0.5, ovSelPx.right - ovSelPx.left, hPlot - 1);
      }

      var cPx = xToPx(0);
      var bandW = Math.max(6, Math.min(28, pxPerBp * 0.85));
      ctxOv.fillStyle = highlightColor;
      ctxOv.fillRect(cPx - bandW / 2, yTop, bandW, hPlot);

      ctxOv.save();
      ctxOv.strokeStyle = guideColor;
      ctxOv.lineWidth = 1.5;
      ctxOv.setLineDash([5, 3]);
      ctxOv.beginPath();
      ctxOv.moveTo(cPx, yTop);
      ctxOv.lineTo(cPx, yBot);
      ctxOv.stroke();
      ctxOv.restore();

      // Overlay legend
      var dashPatterns = [[], [8, 4], [3, 3], [10, 3, 2, 3], [5, 5]];
      ctxOv.font = "bold 11px " + monoFont;
      ctxOv.textBaseline = "middle";
      ctxOv.textAlign = "left";
      var lx = padLeft;
      var ly = 20;
      for (var li = 0; li < activeSamples.length; li++) {
        var sName = activeSamples[li];
        var vcOv = rowCalls[sName];
        var effOv = vcOv ? evalCall(vcOv, state.minPhred, state.minRatio) : null;
        var dp = dashPatterns[li % dashPatterns.length];

        ctxOv.save();
        ctxOv.strokeStyle = textColor;
        ctxOv.lineWidth = 2;
        ctxOv.setLineDash(dp);
        ctxOv.beginPath();
        ctxOv.moveTo(lx, ly);
        ctxOv.lineTo(lx + 24, ly);
        ctxOv.stroke();
        ctxOv.restore();

        var lbl = effOv ? (sName + " (" + effOv.call + ")") : sName;
        ctxOv.fillStyle = textColor;
        ctxOv.fillText(lbl, lx + 28, ly);
        lx += 38 + ctxOv.measureText(lbl).width;
        if (lx > cssWidth - 140) {
          lx = padLeft;
          ly += 16;
        }
      }

      if (firstCovWin) {
        var ovHits = [];
        ctxOv.textAlign = "center";
        ctxOv.textBaseline = "middle";
        for (var rbi = 0; rbi < firstCovWin.bases.length; rbi++) {
          var rb = firstCovWin.bases[rbi];
          var rbx = xToPx(Number(rb.x));
          if (rbx < padLeft + 6 || rbx > padLeft + plotWidth - 6) continue;
          ovHits.push({ px: rbx, base: rb });
          var isTgt = rb.ref_pos === pos;
          var ovTick = state.showBaseNum ? getTrackRulerTickInfo(rb, firstCovWin.sample_name) : null;
          if (ovTick != null && (isTgt || (ovTick.num % tickStep === 0 && Math.abs(rbx - cPx) >= 24))) {
            ctxOv.fillStyle = isTgt ? guideColor : mutedColor;
            ctxOv.font = (isTgt ? "bold 10px " : "9px ") + monoFont;
            ctxOv.fillText(ovTick.label, rbx, yTop + 10);
          }
          if (state.showRefTrack && (showBaseLetters || isTgt)) {
            ctxOv.fillStyle = isTgt ? guideColor : mutedColor;
            ctxOv.font = (isTgt ? "bold 12px " : (trackBaseFontPx + "px ")) + monoFont;
            ctxOv.fillText(String(rb.ref_base || rb.base || ""), rbx, yTop + 24);
          }
        }
        state.renderedTracks.push({
          sampleName: firstCovWin.sample_name + " (Overlay)",
          strand: firstCovWin.strand || "+",
          y0: yTop,
          y1: yBot,
          bases: ovHits
        });
      }

      var traceTopOv = yTop + 36;
      var traceBotOv = yBot - 6;
      var traceHOv = traceBotOv - traceTopOv;

      ctxOv.strokeStyle = gridColor;
      ctxOv.lineWidth = 1;
      ctxOv.beginPath();
      ctxOv.moveTo(padLeft, traceBotOv);
      ctxOv.lineTo(padLeft + plotWidth, traceBotOv);
      ctxOv.stroke();

      ctxOv.save();
      ctxOv.beginPath();
      ctxOv.rect(padLeft + 1, traceTopOv, plotWidth - 2, traceHOv + 2);
      ctxOv.clip();

      var chList = ["A", "C", "G", "T"];
      for (var si = 0; si < activeSamples.length; si++) {
        var wOv = winBySample[activeSamples[si]];
        if (!wOv || !wOv.covered || !wOv.traces) continue;

        var localSMax = 1;
        for (var c2 = 0; c2 < chList.length; c2++) {
          if (!state.channels[chList[c2]]) continue;
          var arr2 = wOv.traces[chList[c2]] || [];
          for (var k2 = 0; k2 < arr2.length; k2++) {
            if (arr2[k2] > localSMax) localSMax = arr2[k2];
          }
        }
        var sMax = state.autoScaleY ? localSMax : Math.max(localSMax, Number(state.sampleGlobalMax[activeSamples[si]] || localSMax));

        var x0Ov = Number(wOv.x_start || 0);
        var dashP = dashPatterns[si % dashPatterns.length];
        ctxOv.globalAlpha = Math.max(0.45, 0.92 - si * 0.08);
        ctxOv.setLineDash(dashP);
        ctxOv.lineWidth = si === 0 ? 2.1 : 1.5;

        for (var c3 = 0; c3 < chList.length; c3++) {
          var chKey = chList[c3];
          if (!state.channels[chKey]) continue;
          var valsOv = wOv.traces[chKey] || [];
          if (valsOv.length === 0) continue;
          ctxOv.strokeStyle = getTraceColor(chKey);
          ctxOv.beginPath();
          for (var vi2 = 0; vi2 < valsOv.length; vi2++) {
            var px2 = xToPx(x0Ov + vi2);
            var n2 = (valsOv[vi2] / sMax) * state.yGain;
            var py2 = traceBotOv - Math.min(n2, 1.4) * (traceHOv - 4);
            if (vi2 === 0) ctxOv.moveTo(px2, py2);
            else ctxOv.lineTo(px2, py2);
          }
          ctxOv.stroke();
        }
      }
      ctxOv.restore();

      ctxOv.fillStyle = mutedColor;
      ctxOv.font = "11px " + monoFont;
      ctxOv.textAlign = "center";
      ctxOv.fillText(
        "Overlay aligned at Ref Pos " + pos + " (x = 0)" + (state.rcView ? " [RC View 3'->5']" : ""),
        padLeft + plotWidth / 2,
        cssHeightOv - 10
      );
    }

    state.lastRenderMeta = {
      cssWidth: cssWidth,
      padLeft: padLeft,
      padRight: padRight,
      plotWidth: plotWidth,
      domainMin: domainMin,
      domainMax: domainMax,
      effectiveHalfBp: effectiveHalfBp,
      visibleBpSpan: visibleBpSpan,
      pxPerBp: pxPerBp,
      tickStep: tickStep,
      showBaseLetters: showBaseLetters,
      qBarW: qBarW,
      refGridItems: refGridItems,
      refPosToX: refPosToX,
      winBySample: winBySample,
      activeSamples: activeSamples,
      indelMarkers: indelMarkers,
      motifSpan: motifSpan,
      pos: pos
    };

    renderMinimap();
    renderSelectionBar();
  }

  // ---- Pure Sequence Selection, Multi-FASTA, Minimap, Trace Info & SVG/PNG Export ----
  function computeSeqStats(seq) {
    var s = String(seq || "").toUpperCase();
    var cA = 0, cC = 0, cG = 0, cT = 0, cOther = 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch === "A") cA++;
      else if (ch === "C") cC++;
      else if (ch === "G") cG++;
      else if (ch === "T") cT++;
      else cOther++;
    }
    var acgt = cA + cC + cG + cT;
    var gcPct = acgt > 0 ? Number((((cG + cC) / acgt) * 100).toFixed(1)) : 0.0;
    return {
      length: s.length,
      gcPct: gcPct,
      counts: { A: cA, C: cC, G: cG, T: cT, other: cOther }
    };
  }

  function extractSelectedSequence(source, startPos, endPos, opts) {
    var options = opts || {};
    var includeIupac = options.includeIupac != null ? !!options.includeIupac : state.selIncludeIupac;
    var rcFlag = options.rcView != null ? !!options.rcView : state.rcView;
    var lo = Math.min(Number(startPos || 1), Number(endPos || 1));
    var hi = Math.max(Number(startPos || 1), Number(endPos || 1));
    var p = state.payload || {};
    var refSeq = ((p.reference && p.reference.sequence) || "").toUpperCase();
    var seq = "";

    if (!source || source === "__REF__" || source === "Reference") {
      if (refSeq) {
        seq = refSeq.slice(Math.max(0, lo - 1), Math.min(refSeq.length, hi));
      }
    } else {
      // Collect live het calls for this sample if includeIupac is enabled
      var hetAtPos = {};
      if (includeIupac && Array.isArray(p.matrix)) {
        for (var m = 0; m < p.matrix.length; m++) {
          var rpM = p.matrix[m].ref_pos;
          if (rpM >= lo && rpM <= hi) {
            var rawCall = p.matrix[m].calls && p.matrix[m].calls[source];
            if (rawCall) {
              var evM = evalCall(rawCall, state.minPhred, state.minRatio);
              if (evM.genotype_class === "HET" && evM.call) {
                hetAtPos[rpM] = evM.call;
              }
            }
          }
        }
      }

      var ft = p.full_traces && p.full_traces[source];
      if (ft && ft.covered && ft.base_ref_pos && ft.base_chars) {
        var bRp = ft.base_ref_pos;
        var bCh = ft.base_chars;
        var chars = [];
        var lastRp = 0;
        for (var i = 0; i < bRp.length; i++) {
          var rp = bRp[i];
          if (rp > 0) lastRp = rp;
          if ((rp >= lo && rp <= hi) || (rp === 0 && lastRp >= lo && lastRp < hi)) {
            var ch = (includeIupac && rp > 0 && hetAtPos[rp]) ? hetAtPos[rp] : bCh.charAt(i);
            chars.push(ch);
          }
        }
        seq = chars.join("").toUpperCase();
      } else if (refSeq) {
        // Fallback for legacy payloads without full_traces
        var callByPos = {};
        if (Array.isArray(p.matrix)) {
          for (var m2 = 0; m2 < p.matrix.length; m2++) {
            var row2 = p.matrix[m2];
            if (row2.ref_pos >= lo && row2.ref_pos <= hi && row2.calls && row2.calls[source]) {
              callByPos[row2.ref_pos] = evalCall(row2.calls[source], state.minPhred, state.minRatio);
            }
          }
        }
        var fb = [];
        for (var rp2 = lo; rp2 <= hi; rp2++) {
          var ev2 = callByPos[rp2];
          if (ev2) {
            if (ev2.genotype_class === "NO_COV") continue;
            if (ev2.call === "-") continue;
            if (ev2.genotype_class === "HET" && !includeIupac && rp2 <= refSeq.length) {
              fb.push(refSeq.charAt(rp2 - 1));
            } else {
              fb.push(ev2.call.replace(/\+/g, ""));
            }
          } else if (rp2 >= 1 && rp2 <= refSeq.length) {
            fb.push(refSeq.charAt(rp2 - 1));
          }
        }
        seq = fb.join("").toUpperCase();
      }
    }

    if (rcFlag && seq) {
      seq = revCompSeq(seq);
    }
    var st = computeSeqStats(seq);
    return {
      source: source || "__REF__",
      startPos: lo,
      endPos: hi,
      sequence: seq,
      length: st.length,
      gcPct: st.gcPct,
      counts: st.counts
    };
  }

  function formatSelectionFasta(source, startPos, endPos, opts) {
    var options = opts || {};
    var rcFlag = options.rcView != null ? !!options.rcView : state.rcView;
    var rcTag = rcFlag ? "_RC" : "";
    var lo = Math.min(Number(startPos || 1), Number(endPos || 1));
    var hi = Math.max(Number(startPos || 1), Number(endPos || 1));

    if (source === "__ALL_VISIBLE__") {
      var names = options.sampleNames || [];
      if (names.length === 0) {
        var allN = (state.payload && state.payload.sample_names) || [];
        for (var i = 0; i < allN.length; i++) {
          if (state.enabledSamples[allN[i]]) names.push(allN[i]);
        }
      }
      var records = [];
      for (var j = 0; j < names.length; j++) {
        var res = extractSelectedSequence(names[j], lo, hi, options);
        if (res.sequence) {
          records.push(">" + names[j] + "_" + lo + "-" + hi + rcTag + "\n" + res.sequence);
        }
      }
      return records.join("\n") + (records.length ? "\n" : "");
    }

    var resSingle = extractSelectedSequence(source, lo, hi, options);
    var label = (!source || source === "__REF__")
      ? (((state.payload && state.payload.reference && state.payload.reference.name) || "Reference"))
      : source;
    return ">" + label + "_" + lo + "-" + hi + rcTag + "\n" + resSingle.sequence + "\n";
  }

  function renderSelectionBar() {
    var bar = el("selectionBar");
    if (!bar) return;
    if (state.selStart == null || state.selEnd == null) {
      bar.classList.add("hidden");
      return;
    }
    bar.classList.remove("hidden");

    // Populate source selector
    var selEl = el("selSourceSelect");
    var names = (state.payload && state.payload.sample_names) || [];
    var optHtml = '<option value="__REF__"' + (state.selSource === "__REF__" ? " selected" : "") + '>Reference</option>'
      + '<option value="__ALL_VISIBLE__"' + (state.selSource === "__ALL_VISIBLE__" ? " selected" : "") + '>All Visible Samples (Multi-FASTA)</option>';
    for (var i = 0; i < names.length; i++) {
      var sn = names[i];
      optHtml += '<option value="' + escapeHtml(sn) + '"' + (state.selSource === sn ? " selected" : "") + '>' + escapeHtml(sn) + '</option>';
    }
    selEl.innerHTML = optHtml;
    el("selIupacChk").checked = !!state.selIncludeIupac;

    var lo = Math.min(state.selStart, state.selEnd);
    var hi = Math.max(state.selStart, state.selEnd);
    var regLo = getRegionForPos(lo);
    var regHi = getRegionForPos(hi);
    var regSpanTxt = "";
    if (regLo && regHi && regLo.id === regHi.id) {
      regSpanTxt = " | " + regLo.name + ": " + regLo.localPos + "\u2013" + regHi.localPos;
    } else if (regLo) {
      regSpanTxt = " | " + regLo.name + ": #" + regLo.localPos + "..";
    }
    var ab1SampleForSpan = (state.selSource !== "__REF__" && state.selSource !== "__ALL_VISIBLE__")
      ? state.selSource
      : (state.selectedSample || null);
    var ab1SpanTxt = "";
    if (ab1SampleForSpan) {
      var rA = getSampleRawAb1Pos(ab1SampleForSpan, lo);
      var rB = getSampleRawAb1Pos(ab1SampleForSpan, hi);
      if (rA != null && rB != null) {
        ab1SpanTxt = " | AB1: " + rA + "\u2013" + rB;
      } else if (rA != null || rB != null) {
        ab1SpanTxt = " | AB1: #" + (rA != null ? rA : rB);
      }
    }
    if (state.selSource === "__ALL_VISIBLE__") {
      var visCount = 0;
      for (var v = 0; v < names.length; v++) if (state.enabledSamples[names[v]]) visCount++;
      var multi = formatSelectionFasta("__ALL_VISIBLE__", lo, hi, { includeIupac: state.selIncludeIupac, rcView: state.rcView });
      el("selectionStats").textContent = "Selected: All Visible (" + visCount + " samples) | Ref " + lo + "\u2013" + hi + " (" + (hi - lo + 1) + " bp span)" + regSpanTxt + (state.rcView ? " [RC]" : "");
      el("selectionPreview").textContent = multi.trim() || "(No aligned bases in selected range)";
    } else {
      var info = extractSelectedSequence(state.selSource, lo, hi, { includeIupac: state.selIncludeIupac, rcView: state.rcView });
      var srcLabel = state.selSource === "__REF__" ? "Reference" : state.selSource;
      var c = info.counts;
      var otherTxt = c.other > 0 ? (" IUPAC/N:" + c.other) : "";
      el("selectionStats").textContent = "Selected: " + srcLabel
        + " | Ref " + lo + "\u2013" + hi + " (" + info.length + " bp)"
        + regSpanTxt
        + ab1SpanTxt
        + " | GC " + info.gcPct.toFixed(1) + "%"
        + " | A:" + c.A + " C:" + c.C + " G:" + c.G + " T:" + c.T + otherTxt
        + (state.rcView ? " [RC]" : "");
      el("selectionPreview").textContent = info.sequence || "(No aligned bases in selected range)";
    }
  }

  function renderMinimap() {
    var wrap = el("minimapWrap");
    var mCanvas = el("minimapCanvas");
    if (!wrap || !mCanvas) return;
    var bounds = getActiveBounds();
    if (bounds.len <= 0 || state.selectedPos == null) {
      wrap.classList.add("hidden");
      return;
    }
    wrap.classList.remove("hidden");
    var minLo = bounds.lo;
    var minHi = bounds.hi;
    var minLen = bounds.len;

    var cssW = Math.max(320, wrap.clientWidth - 32);
    var cssH = 36;
    var dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    mCanvas.width = Math.round(cssW * dpr);
    mCanvas.height = Math.round(cssH * dpr);
    mCanvas.style.width = cssW + "px";
    mCanvas.style.height = cssH + "px";

    var ctx = mCanvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var bgC = cssVar("--canvas-bg") || "#ffffff";
    var mutedC = cssVar("--text-faint") || "#64748b";
    var guideC = cssVar("--canvas-guide") || "#2563eb";
    var monoF = cssVar("--font-mono") || "monospace";

    ctx.fillStyle = bgC;
    ctx.fillRect(0, 0, cssW, cssH);

    var pad = 10;
    var wPlot = Math.max(20, cssW - pad * 2);
    function posToX(rp) {
      var frac = minHi > minLo
        ? (state.rcView ? ((minHi - rp) / (minHi - minLo)) : ((rp - minLo) / (minHi - minLo)))
        : 0.5;
      return pad + Math.max(0, Math.min(1, frac)) * wPlot;
    }
    function spanToX(pA, pB, minW) {
      var xA = posToX(pA);
      var xB = posToX(pB);
      var loX = Math.min(xA, xB);
      var hiX = Math.max(xA, xB);
      if (minW && (hiX - loX) < minW) {
        var mid = (loX + hiX) / 2;
        loX = Math.max(pad, mid - minW / 2);
        hiX = Math.min(pad + wPlot, loX + minW);
      }
      return { x1: loX, x2: hiX };
    }

    // Center axis & ruler ticks strictly over [minLo .. minHi] (flipped left<->right in RC View)
    ctx.strokeStyle = cssVar("--border-subtle") || "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, 22);
    ctx.lineTo(pad + wPlot, 22);
    ctx.stroke();

    var tickStep = minLen <= 60 ? 10 : (minLen <= 160 ? 25 : (minLen <= 600 ? 50 : 100));
    ctx.fillStyle = mutedC;
    ctx.font = "9px " + monoF;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(state.rcView ? (String(minHi) + " (RC)") : String(minLo), pad, cssH - 1);
    ctx.textAlign = "center";
    var firstTick = Math.ceil((minLo + 1) / tickStep) * tickStep;
    for (var tk = firstTick; tk < minHi; tk += tickStep) {
      var tx = posToX(tk);
      if (tx > pad + 42 && tx < pad + wPlot - 32) {
        ctx.fillText(String(tk), tx, cssH - 1);
      }
    }
    if (minHi > minLo) {
      ctx.textAlign = "right";
      ctx.fillText(state.rcView ? String(minLo) : String(minHi), pad + wPlot, cssH - 1);
    }

    // Custom Exon / Intron / Region annotation bands on minimap (clipped to Focus bounds)
    if (state.regions && state.regions.length > 0) {
      for (var rmi = 0; rmi < state.regions.length; rmi++) {
        var rmg = state.regions[rmi];
        if (rmg.end < minLo || rmg.start > minHi) continue;
        var rSpan = spanToX(Math.max(minLo, rmg.start), Math.min(minHi, rmg.end), 3);
        var rx1 = rSpan.x1;
        var rx2 = rSpan.x2;
        var rCols = getRegionColors(rmg.type);
        ctx.fillStyle = rCols.fill;
        ctx.fillRect(rx1, 2, rx2 - rx1, 20);
        ctx.fillStyle = rCols.stroke;
        ctx.fillRect(rx1, 2, rx2 - rx1, 3);
        if (rx2 - rx1 >= 28) {
          ctx.fillStyle = rCols.text;
          ctx.font = "bold 8px " + monoF;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          var rLbl = rmg.name;
          if (ctx.measureText(rLbl).width <= (rx2 - rx1 - 4)) {
            ctx.fillText(rLbl, (rx1 + rx2) / 2, 6);
          }
        }
      }
    }

    // Draw SNP & Indel ticks strictly within [minLo .. minHi]
    var p = state.payload || {};
    var lsum = p.locus_summary || {};
    var positions = p.positions || [];
    for (var i = 0; i < positions.length; i++) {
      var rp = positions[i];
      if (rp < minLo || rp > minHi) continue;
      var lx = posToX(rp);
      var info = lsum[String(rp)] || null;
      if (info && (Number(info.del_count || 0) + Number(info.ins_count || 0)) > 0) {
        ctx.fillStyle = Number(info.del_count || 0) > 0 ? "#db2777" : "#0d9488";
        ctx.fillRect(lx - 1, 5, 2.5, 16);
      } else if (info && Number(info.alt_hom_count || 0) > 0) {
        ctx.fillStyle = "#dc2626";
        ctx.fillRect(lx - 1, 8, 2, 13);
      } else {
        ctx.fillStyle = "#d97706";
        ctx.fillRect(lx - 0.75, 11, 1.5, 10);
      }
    }

    // Motif matches (gold top ticks, strictly within [minLo .. minHi])
    for (var mi = 0; mi < state.motifMatches.length; mi++) {
      var mm = state.motifMatches[mi];
      if (mm.end < minLo || mm.start > minHi) continue;
      var mSpan = spanToX(Math.max(minLo, mm.start), Math.min(minHi, mm.end), 3);
      ctx.fillStyle = "#f59e0b";
      ctx.fillRect(mSpan.x1, 1, mSpan.x2 - mSpan.x1, 5);
    }

    // Flag markers along top edge of minimap (strictly within [minLo .. minHi])
    for (var fli = 0; fli < state.flags.length; fli++) {
      var flm = state.flags[fli];
      var fEnd = flm.end_pos != null ? flm.end_pos : flm.pos;
      if (fEnd < minLo || flm.pos > minHi) continue;
      var fCol = getFlagStatusMeta(flm.status).color;
      ctx.fillStyle = fCol;
      if (flm.end_pos != null && flm.end_pos > flm.pos) {
        var fSpan = spanToX(Math.max(minLo, flm.pos), Math.min(minHi, flm.end_pos), 4);
        ctx.fillRect(fSpan.x1, 0, fSpan.x2 - fSpan.x1, 6);
      } else {
        var fx1 = posToX(Math.max(minLo, flm.pos));
        ctx.beginPath();
        ctx.moveTo(fx1, 7);
        ctx.lineTo(fx1 - 4, 0);
        ctx.lineTo(fx1 + 4, 0);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Active selection band (indigo)
    if (state.selStart != null && state.selEnd != null) {
      var sA = Math.min(state.selStart, state.selEnd);
      var sB = Math.max(state.selStart, state.selEnd);
      if (sB >= minLo && sA <= minHi) {
        var sSpan = spanToX(Math.max(minLo, sA), Math.min(minHi, sB), 3);
        ctx.fillStyle = "rgba(99, 102, 241, 0.35)";
        ctx.fillRect(sSpan.x1, 2, sSpan.x2 - sSpan.x1, 22);
        ctx.strokeStyle = "#4f46e5";
        ctx.lineWidth = 1;
        ctx.strokeRect(sSpan.x1, 2, sSpan.x2 - sSpan.x1, 22);
      }
    }

    // Visible viewport window box (scales dynamically with X-Zoom, clamped to Focus bounds)
    var effHalf = getEffectiveHalfBp();
    var vLo = Math.max(minLo, state.selectedPos - effHalf);
    var vHi = Math.min(minHi, state.selectedPos + effHalf);
    var vSpan = spanToX(vLo, vHi, 8);
    ctx.fillStyle = "rgba(37, 99, 235, 0.16)";
    ctx.fillRect(vSpan.x1, 3, vSpan.x2 - vSpan.x1, 20);
    ctx.strokeStyle = guideC;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(vSpan.x1, 3, vSpan.x2 - vSpan.x1, 20);

    // Center needle
    var cx = posToX(state.selectedPos);
    ctx.strokeStyle = guideC;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, 1);
    ctx.lineTo(cx, 25);
    ctx.stroke();
  }

  function openTraceInfoModal(sampleName) {
    var modal = el("traceInfoModal");
    if (!modal) return;
    var p = state.payload || {};
    var names = p.sample_names || [];
    var sel = el("traceInfoSampleSelect");
    var target = sampleName && names.indexOf(sampleName) !== -1
      ? sampleName
      : (state.selectedSample && names.indexOf(state.selectedSample) !== -1 ? state.selectedSample : (names[0] || ""));

    var html = "";
    for (var i = 0; i < names.length; i++) {
      html += '<option value="' + escapeHtml(names[i]) + '"' + (names[i] === target ? " selected" : "") + '>' + escapeHtml(names[i]) + '</option>';
    }
    sel.innerHTML = html;
    modal.classList.remove("hidden");
    renderTraceInfoModal();
  }

  function renderTraceInfoModal() {
    var sname = el("traceInfoSampleSelect").value;
    var p = state.payload || {};
    var samples = p.samples || [];
    var qc = null;
    for (var i = 0; i < samples.length; i++) {
      if (samples[i].sample_name === sname) { qc = samples[i]; break; }
    }
    var refLen = getRefLength();
    var info = sname ? extractSelectedSequence(sname, 1, Math.max(1, refLen), { includeIupac: true, rcView: state.rcView }) : { sequence: "", length: 0, gcPct: 0, counts: { A: 0, C: 0, G: 0, T: 0, other: 0 } };
    var c = info.counts;
    var span = (qc && qc.aligned) ? (qc.ref_start + " \u2013 " + qc.ref_end) : "Unaligned";
    var strandTxt = (qc && qc.strand === "-") ? "- RC-normalized" : "+ FWD";
    var stats = [
      { k: "Sample", v: sname || "-" },
      { k: "Strand", v: strandTxt },
      { k: "Aligned Span", v: span },
      { k: "Trimmed Len", v: (qc ? qc.trimmed_length : 0) + " bp" },
      { k: "Identity", v: (qc ? Number(qc.identity_pct || 0).toFixed(2) : "0.00") + "%" },
      { k: "Mean Phred", v: "Q" + (qc ? Number(qc.mean_quality || 0).toFixed(1) : "0.0") },
      { k: "GC Content", v: info.gcPct.toFixed(1) + "%" },
      { k: "Base Counts", v: "A:" + c.A + " C:" + c.C + " G:" + c.G + " T:" + c.T + (c.other ? (" N:" + c.other) : "") }
    ];
    var sHtml = "";
    for (var j = 0; j < stats.length; j++) {
      sHtml += '<div class="modal-stat"><div class="modal-stat-k">' + escapeHtml(stats[j].k) + '</div><div class="modal-stat-v">' + escapeHtml(stats[j].v) + '</div></div>';
    }
    el("traceInfoStats").innerHTML = sHtml;
    el("traceInfoSeq").textContent = info.sequence || "(Unaligned / no sequence)";
  }

  function buildChromatogramSvg() {
    var meta = state.lastRenderMeta;
    if (!meta || !meta.activeSamples || meta.activeSamples.length === 0) return "";
    var svgNs = "http" + "://www.w3.org/2000/svg";
    var wCss = meta.cssWidth;
    var padLeft = meta.padLeft;
    var plotWidth = meta.plotWidth;
    var domainMin = meta.domainMin;
    var domainMax = meta.domainMax;
    var refH = 74;
    var trackH = 198;
    var trackGap = 10;
    var totalH = refH + 14 + (state.viewMode === "stacked" ? meta.activeSamples.length * (trackH + trackGap) + 12 : 440);

    var bgC = cssVar("--canvas-bg") || "#ffffff";
    var trackBg = cssVar("--canvas-track-bg") || "#f8fafc";
    var surfAlt = cssVar("--surface-alt") || "#f1f5f9";
    var borderC = cssVar("--border") || "#cbd5e1";
    var textC = cssVar("--text") || "#0f172a";
    var mutedC = cssVar("--text-faint") || "#64748b";
    var guideC = cssVar("--canvas-guide") || "#2563eb";
    var hlC = "rgba(37,99,235,0.12)";
    var motifC = "rgba(245,158,11,0.22)";

    function xPx(v) { return padLeft + ((v - domainMin) / (domainMax - domainMin)) * plotWidth; }

    var out = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<svg xmlns="' + svgNs + '" width="' + wCss + '" height="' + totalH + '" viewBox="0 0 ' + wCss + ' ' + totalH + '">',
      '<defs><clipPath id="plotClip"><rect x="' + (padLeft + 1) + '" y="0" width="' + (plotWidth - 2) + '" height="' + totalH + '"/></clipPath></defs>',
      '<rect width="100%" height="100%" fill="' + xmlEscape(bgC) + '"/>'
    ];

    // Sticky Ref Header
    out.push('<rect x="' + padLeft + '" y="2" width="' + plotWidth + '" height="' + (refH - 4) + '" fill="' + xmlEscape(surfAlt) + '" stroke="' + xmlEscape(borderC) + '"/>');
    var refName = ((state.payload && state.payload.reference && state.payload.reference.name) || "Reference");
    var orient = state.rcView ? "3'-&gt;5' RC" : "5'-&gt;3'";
    out.push('<text x="' + (padLeft + 10) + '" y="15" font-family="monospace" font-size="11" font-weight="bold" fill="' + xmlEscape(textC) + '">REF: ' + xmlEscape(refName) + ' (' + orient + ') | Focus: Pos ' + meta.pos + '</text>');
    var cPx = xPx(0);
    out.push('<line x1="' + cPx.toFixed(1) + '" y1="22" x2="' + cPx.toFixed(1) + '" y2="' + (totalH - 6) + '" stroke="' + xmlEscape(guideC) + '" stroke-dasharray="4,3" stroke-width="1.2"/>');

    var svgTickStep = meta.tickStep || 5;
    var svgShowBases = meta.showBaseLetters !== false;
    var svgQBarW = meta.qBarW || 6;
    var svgColBandW = Math.max(6, Math.min(28, (meta.pxPerBp || 20) * 0.85));

    for (var gi = 0; gi < meta.refGridItems.length; gi++) {
      var g = meta.refGridItems[gi];
      var gx = xPx(g.x);
      if (gx < padLeft + 6 || gx > padLeft + plotWidth - 6) continue;
      var isSvgFocus = g.ref_pos === meta.pos;
      if (isSvgFocus || (g.ref_pos % svgTickStep === 0 && Math.abs(gx - cPx) >= 24)) {
        out.push('<text x="' + gx.toFixed(1) + '" y="34" text-anchor="middle" font-family="monospace" font-size="9" fill="' + xmlEscape(isSvgFocus ? guideC : mutedC) + '">' + g.ref_pos + '</text>');
      }
      if (g.base && (svgShowBases || isSvgFocus)) {
        out.push('<text x="' + gx.toFixed(1) + '" y="50" text-anchor="middle" font-family="monospace" font-size="' + (isSvgFocus ? 12 : ((meta.pxPerBp || 20) >= 13 ? 11 : 9)) + '" font-weight="bold" fill="' + xmlEscape(getTraceColor(g.base)) + '">' + xmlEscape(g.base) + '</text>');
      }
      var im = meta.indelMarkers[g.ref_pos];
      if (im) {
        var mFill = im.del > 0 ? "#db2777" : "#0d9488";
        var mTxt = im.del > 0 && im.ins > 0 ? "D/I" : (im.del > 0 ? "DEL" : "INS");
        if ((meta.pxPerBp || 20) >= 11) {
          out.push('<rect x="' + (gx - 12).toFixed(1) + '" y="55" width="24" height="13" fill="' + mFill + '"/>');
          out.push('<text x="' + gx.toFixed(1) + '" y="64" text-anchor="middle" font-family="monospace" font-size="8" font-weight="bold" fill="#ffffff">' + mTxt + '</text>');
        } else {
          out.push('<rect x="' + (gx - 3).toFixed(1) + '" y="56" width="6" height="11" fill="' + mFill + '"/>');
        }
      }
    }

    var chKeys = ["A", "C", "G", "T"];
    if (state.viewMode === "stacked") {
      for (var idx = 0; idx < meta.activeSamples.length; idx++) {
        var sname = meta.activeSamples[idx];
        var w = meta.winBySample[sname];
        var y0 = refH + 14 + idx * (trackH + trackGap);
        var hdrH = 26;
        out.push('<rect x="' + padLeft + '" y="' + y0 + '" width="' + plotWidth + '" height="' + trackH + '" fill="' + xmlEscape(trackBg) + '" stroke="' + xmlEscape(borderC) + '"/>');
        out.push('<rect x="' + (padLeft + 1) + '" y="' + (y0 + 1) + '" width="' + (plotWidth - 2) + '" height="' + hdrH + '" fill="' + xmlEscape(surfAlt) + '"/>');
        out.push('<text x="' + (padLeft + 10) + '" y="' + (y0 + 16) + '" font-family="monospace" font-size="12" font-weight="bold" fill="' + xmlEscape(textC) + '">' + xmlEscape(sname + " [" + ((w && w.strand === "-") ? "- RC" : "+ FWD") + "]") + '</text>');
        out.push('<rect x="' + (cPx - svgColBandW / 2).toFixed(1) + '" y="' + (y0 + hdrH) + '" width="' + svgColBandW.toFixed(1) + '" height="' + (trackH - hdrH) + '" fill="' + hlC + '"/>');

        if (!w || !w.covered || !w.traces) continue;
        var traceTop = y0 + hdrH + 54;
        var traceBot = y0 + trackH - 10;
        var traceH = Math.max(40, traceBot - traceTop);
        var bases = w.bases || [];
        for (var bi = 0; bi < bases.length; bi++) {
          var b = bases[bi];
          var bx = xPx(Number(b.x));
          if (bx < padLeft + 6 || bx > padLeft + plotWidth - 6) continue;
          var isSvgTgt = b.ref_pos === meta.pos;
          if (svgShowBases || isSvgTgt) {
            out.push('<text x="' + bx.toFixed(1) + '" y="' + (y0 + hdrH + 28) + '" text-anchor="middle" font-family="monospace" font-size="' + (isSvgTgt ? 12 : ((meta.pxPerBp || 20) >= 13 ? 11 : 8.5)) + '" font-weight="bold" fill="' + xmlEscape(getTraceColor(b.base)) + '">' + xmlEscape(b.base) + '</text>');
          }
          if (state.showPhred) {
            var q = Math.max(0, Math.min(60, Number(b.phred || 0)));
            var bh = Math.max(2, (q / 60) * 13);
            var qCol = q >= 30 ? "#16a34a" : (q >= state.minPhred ? "#2563eb" : "#dc2626");
            out.push('<rect x="' + (bx - svgQBarW / 2).toFixed(1) + '" y="' + (y0 + hdrH + 46 - bh).toFixed(1) + '" width="' + svgQBarW.toFixed(1) + '" height="' + bh.toFixed(1) + '" fill="' + qCol + '"/>');
          }
        }
        var lMax = 1;
        for (var ck = 0; ck < chKeys.length; ck++) {
          if (!state.channels[chKeys[ck]]) continue;
          var arr = w.traces[chKeys[ck]] || [];
          for (var ai = 0; ai < arr.length; ai++) if (arr[ai] > lMax) lMax = arr[ai];
        }
        var mSig = state.autoScaleY ? lMax : Math.max(lMax, Number(state.sampleGlobalMax[sname] || lMax));
        var xStart = Number(w.x_start || 0);
        for (var ci = 0; ci < chKeys.length; ci++) {
          var ch = chKeys[ci];
          if (!state.channels[ch]) continue;
          var vals = w.traces[ch] || [];
          if (vals.length === 0) continue;
          var pts = [];
          for (var vi = 0; vi < vals.length; vi++) {
            var px = xPx(xStart + vi);
            var nrm = (vals[vi] / mSig) * state.yGain;
            var py = traceBot - Math.min(nrm, 1.4) * (traceH - 4);
            pts.push(px.toFixed(1) + "," + py.toFixed(1));
          }
          out.push('<polyline clip-path="url(#plotClip)" fill="none" stroke="' + xmlEscape(getTraceColor(ch)) + '" stroke-width="' + ((meta.pxPerBp || 20) < 7 ? '1.15' : '1.6') + '" points="' + pts.join(" ") + '"/>');
        }
      }
    } else {
      var yTop = refH + 24;
      var yBot = totalH - 22;
      var hOv = yBot - yTop;
      out.push('<rect x="' + padLeft + '" y="' + yTop + '" width="' + plotWidth + '" height="' + hOv + '" fill="' + xmlEscape(trackBg) + '" stroke="' + xmlEscape(borderC) + '"/>');
      for (var si = 0; si < meta.activeSamples.length; si++) {
        var snOv = meta.activeSamples[si];
        var wOv = meta.winBySample[snOv];
        if (!wOv || !wOv.covered || !wOv.traces) continue;
        var lMax2 = 1;
        for (var c2 = 0; c2 < chKeys.length; c2++) {
          if (!state.channels[chKeys[c2]]) continue;
          var a2 = wOv.traces[chKeys[c2]] || [];
          for (var k2 = 0; k2 < a2.length; k2++) if (a2[k2] > lMax2) lMax2 = a2[k2];
        }
        var sMax2 = state.autoScaleY ? lMax2 : Math.max(lMax2, Number(state.sampleGlobalMax[snOv] || lMax2));
        var x0Ov = Number(wOv.x_start || 0);
        for (var c3 = 0; c3 < chKeys.length; c3++) {
          var chK = chKeys[c3];
          if (!state.channels[chK]) continue;
          var v2 = wOv.traces[chK] || [];
          if (v2.length === 0) continue;
          var pts2 = [];
          for (var vi2 = 0; vi2 < v2.length; vi2++) {
            var px2 = xPx(x0Ov + vi2);
            var n2 = (v2[vi2] / sMax2) * state.yGain;
            var py2 = (yBot - 6) - Math.min(n2, 1.4) * (hOv - 18);
            pts2.push(px2.toFixed(1) + "," + py2.toFixed(1));
          }
          out.push('<polyline clip-path="url(#plotClip)" fill="none" stroke="' + xmlEscape(getTraceColor(chK)) + '" stroke-opacity="0.75" stroke-width="' + ((meta.pxPerBp || 20) < 7 ? '1.15' : '1.6') + '" points="' + pts2.join(" ") + '"/>');
        }
      }
    }

    out.push('</svg>');
    return out.join("\n");
  }

  function exportChromatogramSvg() {
    var svg = buildChromatogramSvg();
    if (!svg) return;
    triggerBlobDownload(
      new Blob([svg], { type: "image/svg+xml;charset=utf-8" }),
      "chromatogram_pos_" + (state.selectedPos || "view") + "_" + state.viewMode + (state.rcView ? "_rc" : "") + ".svg"
    );
  }

  function exportChromatogramPng() {
    var canvas = el("chromCanvas");
    var refCanvas = el("refHeaderCanvas");
    if (!canvas || canvas.style.display === "none") return;
    var outCanvas = document.createElement("canvas");
    var refH = (refCanvas && refCanvas.height) ? refCanvas.height : 0;
    outCanvas.width = canvas.width;
    outCanvas.height = refH + canvas.height;
    var octx = outCanvas.getContext("2d");
    octx.fillStyle = cssVar("--canvas-bg") || "#ffffff";
    octx.fillRect(0, 0, outCanvas.width, outCanvas.height);
    if (refH > 0) octx.drawImage(refCanvas, 0, 0);
    octx.drawImage(canvas, 0, refH);
    var a = document.createElement("a");
    a.href = outCanvas.toDataURL("image/png");
    a.download = "chromatogram_pos_" + (state.selectedPos || "view") + "_" + state.viewMode + (state.rcView ? "_rc" : "") + ".png";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  // ---- FinchTV Navigation & Motif Search ----
  function navigateToPos(newPos, keepSample) {
    if (newPos == null || isNaN(newPos)) return;
    state.selectedPos = clampPos(newPos);
    if (!keepSample) state.selectedSample = null;
    var rows = renderMatrix();
    applyTrackPreset();
    renderPosSelector(rows);
    renderSampleToggles();
    renderChromatogram();
  }

  function stepPosition(delta) {
    var rows = getFilteredRows();
    if (rows.length === 0) return;
    var curIdx = -1;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].ref_pos === state.selectedPos) { curIdx = i; break; }
    }
    var nextIdx;
    if (curIdx === -1) {
      if (delta > 0) {
        nextIdx = 0;
        for (var j = 0; j < rows.length; j++) {
          if (rows[j].ref_pos > state.selectedPos) { nextIdx = j; break; }
        }
      } else {
        nextIdx = rows.length - 1;
        for (var k = rows.length - 1; k >= 0; k--) {
          if (rows[k].ref_pos < state.selectedPos) { nextIdx = k; break; }
        }
      }
    } else {
      nextIdx = (curIdx + delta + rows.length) % rows.length;
    }
    navigateToPos(rows[nextIdx].ref_pos, false);
  }

  function buildIupacPattern(motif) {
    var pat = "";
    for (var i = 0; i < motif.length; i++) {
      var ch = motif.charAt(i).toUpperCase();
      if (!IUPAC_REGEX_MAP[ch]) return null;
      pat += IUPAC_REGEX_MAP[ch];
    }
    return new RegExp(pat, "g");
  }

  function findMotifMatches(query, searchRc) {
    var refSeq = ((state.payload && state.payload.reference && state.payload.reference.sequence) || "").toUpperCase();
    var clean = String(query || "").replace(/\s+/g, "").toUpperCase();
    if (!clean || !refSeq) return [];
    var bounds = getActiveBounds();
    var scanSeq = bounds.focused ? refSeq.slice(bounds.lo - 1, bounds.hi) : refSeq;
    var baseOffset = bounds.focused ? (bounds.lo - 1) : 0;
    if (!scanSeq || scanSeq.length < clean.length) return [];
    var hits = [];
    var seen = {};

    function scanPattern(patStr, strandLabel) {
      var rx = buildIupacPattern(patStr);
      if (!rx) return;
      var idx = 0;
      while (idx <= scanSeq.length - patStr.length) {
        rx.lastIndex = idx;
        var m = rx.exec(scanSeq);
        if (!m) break;
        var start1 = baseOffset + m.index + 1;
        var end1 = baseOffset + m.index + m[0].length;
        var key = start1 + ":" + end1;
        if (!seen[key]) {
          seen[key] = true;
          hits.push({ start: start1, end: end1, strand: strandLabel, matched: m[0] });
        }
        idx = m.index + 1;
      }
    }

    scanPattern(clean, "+");
    if (searchRc) {
      var rcPat = revCompSeq(clean);
      if (rcPat !== clean) scanPattern(rcPat, "-");
    }
    hits.sort(function (a, b) { return a.start - b.start; });
    return hits;
  }

  function updateMotifStatusAndJump() {
    var st = el("motifMatchStatus");
    if (!state.motifQuery) {
      st.className = "status-msg";
      st.textContent = "";
      return;
    }
    if (state.motifMatches.length === 0) {
      st.className = "status-msg status-err";
      st.textContent = "0 matches";
      renderChromatogram();
      return;
    }
    var m = state.motifMatches[state.motifMatchIdx];
    st.className = "status-msg status-ok";
    st.textContent = (state.motifMatchIdx + 1) + " / " + state.motifMatches.length
      + " @ " + m.start + "\u2013" + m.end + " (" + m.strand + ")";
    var mid = Math.floor((m.start + m.end) / 2);
    navigateToPos(mid, false);
  }

  function runMotifSearch() {
    var raw = el("motifSearchInput").value.trim();
    if (!raw) {
      state.motifQuery = "";
      state.motifMatches = [];
      state.motifMatchIdx = -1;
      el("motifMatchStatus").textContent = "";
      renderChromatogram();
      return;
    }
    // Pure integer -> jump directly to position
    if (/^\d+$/.test(raw)) {
      state.motifQuery = "";
      state.motifMatches = [];
      state.motifMatchIdx = -1;
      el("motifMatchStatus").className = "status-msg status-ok";
      el("motifMatchStatus").textContent = "Jumped to pos " + raw;
      navigateToPos(Number(raw), false);
      return;
    }
    state.motifQuery = raw;
    state.motifMatches = findMotifMatches(raw, el("motifRcChk").checked);
    state.motifMatchIdx = state.motifMatches.length > 0 ? 0 : -1;
    updateMotifStatusAndJump();
  }

  // ---- Client-Side Filtered Matrix Exporters (CSV, TSV, Diploid CSV, Clipboard, Pure-JS OOXML .xlsx) ----
  function csvQuote(v, sep) {
    var s = String(v == null ? "" : v);
    if (s.indexOf(sep) !== -1 || s.indexOf('"') !== -1 || s.indexOf("\n") !== -1 || s.indexOf("\r") !== -1) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function triggerBlobDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function buildFilteredIupacTable() {
    var names = getFilteredSampleNames();
    var rows = getFilteredRows();
    var headers = [
      "Ref_Pos", "Ref_Base", "Region", "Region_Pos", "Ref_Hom_Count", "Het_Count", "Alt_Hom_Count",
      "Indel_Count", "Called_Samples", "Alt_Freq",
      "Segregation_Status", "Expected_Alt_Hom", "Validation_Flag"
    ].concat(names);
    var outRows = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var line = [
        r.ref_pos, r.ref_base, r.region_name || "", r.region_pos != null ? r.region_pos : "",
        r.ref_hom_count, r.het_count, r.hom_alt_count,
        r.indel_count, r.called_samples, Number(r.alt_freq.toFixed(4)),
        r.segregation_status, Number(r.expected_alt_hom.toFixed(2)), r.validation_flag
      ];
      for (var j = 0; j < names.length; j++) {
        line.push(r.evalCalls[names[j]].eff.call);
      }
      outRows.push(line);
    }
    return { headers: headers, rows: outRows };
  }

  function buildFilteredDiploidTable() {
    var names = getFilteredSampleNames();
    var rows = getFilteredRows();
    var headers = ["Sample"];
    for (var i = 0; i < rows.length; i++) {
      headers.push("Pos_" + rows[i].ref_pos + "_" + rows[i].ref_base);
    }
    var outRows = [];
    for (var s = 0; s < names.length; s++) {
      var sn = names[s];
      var line = [sn];
      for (var r = 0; r < rows.length; r++) {
        line.push(callToDiploid(rows[r].evalCalls[sn].eff));
      }
      outRows.push(line);
    }
    return { headers: headers, rows: outRows };
  }

  function buildFilteredSummaryTable() {
    var names = getFilteredSampleNames();
    var rows = getFilteredRows();
    var headers = [
      "Ref_Pos", "Ref_Base", "Region", "Region_Pos", "Column_Name", "Valid_Samples", "Missing_NA",
      "Genotype_Distribution", "Minor_Allele", "MAF_Percent",
      "Ref_Hom_Count", "Het_Count", "Alt_Hom_Count",
      "Segregation_Status", "Expected_Alt_Hom", "Validation_Flag",
      "Del_Count", "Ins_Count", "Covered_Samples", "Indel_Freq_Percent",
      "Indel_Type", "Indel_Alleles", "Homopolymer_Run", "Meaningful_Indel"
    ];
    var outRows = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var gtCounts = {};
      var alleleCounts = {};
      var valid = 0;
      var missing = 0;
      for (var s = 0; s < names.length; s++) {
        var dip = callToDiploid(r.evalCalls[names[s]].eff);
        if (dip === "NA") {
          missing++;
        } else {
          valid++;
          gtCounts[dip] = (gtCounts[dip] || 0) + 1;
          var parts = dip.split("/");
          alleleCounts[parts[0]] = (alleleCounts[parts[0]] || 0) + 1;
          alleleCounts[parts[1]] = (alleleCounts[parts[1]] || 0) + 1;
        }
      }
      var gtKeys = Object.keys(gtCounts).sort(function (a, b) {
        if (gtCounts[b] !== gtCounts[a]) return gtCounts[b] - gtCounts[a];
        return a < b ? -1 : (a > b ? 1 : 0);
      });
      var distParts = [];
      for (var gk = 0; gk < gtKeys.length; gk++) {
        distParts.push(gtKeys[gk] + ": " + gtCounts[gtKeys[gk]]);
      }
      var minorAllele = "-";
      var mafPct = 0.0;
      var aKeys = Object.keys(alleleCounts);
      if (valid > 0 && aKeys.length >= 2) {
        aKeys.sort(function (a, b) {
          if (alleleCounts[b] !== alleleCounts[a]) return alleleCounts[b] - alleleCounts[a];
          var aRef = a === r.ref_base ? 0 : 1;
          var bRef = b === r.ref_base ? 0 : 1;
          if (aRef !== bRef) return aRef - bRef;
          return a < b ? -1 : (a > b ? 1 : 0);
        });
        minorAllele = aKeys[1];
        mafPct = Number(((alleleCounts[minorAllele] / (2 * valid)) * 100).toFixed(2));
      }
      outRows.push([
        r.ref_pos, r.ref_base, r.region_name || "", r.region_pos != null ? r.region_pos : "",
        "Pos_" + r.ref_pos + "_" + r.ref_base,
        valid, missing, distParts.join(", "), minorAllele, mafPct,
        r.ref_hom_count, r.het_count, r.hom_alt_count,
        r.segregation_status, Number(r.expected_alt_hom.toFixed(2)), r.validation_flag,
        r.del_count, r.ins_count, r.covered_samples, r.indel_freq_percent,
        r.indel_type, r.indel_alleles, r.homopolymer_run, r.meaningful_indel
      ]);
    }
    return { headers: headers, rows: outRows };
  }

  function buildFilteredIndelSummaryTable() {
    var rows = getFilteredRows();
    var headers = [
      "Ref_Pos", "Ref_Base", "Indel_Type", "Del_Count", "Ins_Count",
      "Covered_Samples", "Indel_Freq_Percent", "Indel_Alleles",
      "Homopolymer_Run", "Meaningful_Indel"
    ];
    var outRows = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if ((r.del_count + r.ins_count) <= 0) continue;
      outRows.push([
        r.ref_pos, r.ref_base, r.indel_type, r.del_count, r.ins_count,
        r.covered_samples, r.indel_freq_percent, r.indel_alleles,
        r.homopolymer_run, r.meaningful_indel
      ]);
    }
    return { headers: headers, rows: outRows };
  }

  function tableToDelimitedText(tbl, sep) {
    var lines = [tbl.headers.map(function (v) { return csvQuote(v, sep); }).join(sep)];
    for (var i = 0; i < tbl.rows.length; i++) {
      lines.push(tbl.rows[i].map(function (v) { return csvQuote(v, sep); }).join(sep));
    }
    return lines.join("\n") + "\n";
  }

  function downloadFilteredIupac(sep, ext, mime) {
    var txt = tableToDelimitedText(buildFilteredIupacTable(), sep);
    triggerBlobDownload(new Blob([txt], { type: mime }), "snp_matrix_filtered." + ext);
  }

  function downloadFilteredDiploidCsv() {
    var txt = tableToDelimitedText(buildFilteredDiploidTable(), ",");
    triggerBlobDownload(new Blob([txt], { type: "text/csv;charset=utf-8" }), "snp_matrix_diploid_filtered.csv");
  }

  function copyFilteredTsvToClipboard() {
    var txt = tableToDelimitedText(buildFilteredIupacTable(), "\t");
    var btn = el("copyTsvBtn");
    function flashCopied() {
      var old = btn.textContent;
      btn.textContent = "Copied!";
      setTimeout(function () { btn.textContent = old; }, 1400);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(flashCopied, function () {
        fallbackCopy(txt);
        flashCopied();
      });
    } else {
      fallbackCopy(txt);
      flashCopied();
    }
  }

  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(ta);
  }

  // ---- Pure Client-Side OOXML .xlsx Generator (Zero Dependencies) ----
  var _CRC32_TABLE = (function () {
    var tbl = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      tbl[n] = c >>> 0;
    }
    return tbl;
  })();

  function crc32Bytes(u8) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) {
      c = _CRC32_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(str);
    }
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var code = str.charCodeAt(i);
      if (code < 0x80) out.push(code);
      else if (code < 0x800) { out.push(0xC0 | (code >> 6), 0x80 | (code & 0x3F)); }
      else { out.push(0xE0 | (code >> 12), 0x80 | ((code >> 6) & 0x3F), 0x80 | (code & 0x3F)); }
    }
    return new Uint8Array(out);
  }

  function xmlEscape(val) {
    var s = val == null ? "" : String(val);
    s = s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, "");
    return s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function colLetter(n) {
    var s = "";
    while (n > 0) {
      var rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function buildSheetXml(tbl, tabSelected) {
    var headers = tbl.headers || [];
    var rows = tbl.rows || [];
    var nCols = Math.max(1, headers.length);
    var nRows = 1 + rows.length;
    var dim = "A1:" + colLetter(nCols) + nRows;
    var parts = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<worksheet xmlns="WORKSHEET_NS">',
      '<dimension ref="' + dim + '"/>',
      '<sheetViews><sheetView' + (tabSelected ? ' tabSelected="1"' : '') + ' workbookViewId="0">',
      '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>',
      '</sheetView></sheetViews>',
      '<sheetData>'
    ];
    var hCells = [];
    for (var c = 0; c < headers.length; c++) {
      hCells.push('<c r="' + colLetter(c + 1) + '1" s="1" t="inlineStr"><is><t xml:space="preserve">' + xmlEscape(headers[c]) + '</t></is></c>');
    }
    parts.push('<row r="1">' + hCells.join("") + '</row>');
    for (var r = 0; r < rows.length; r++) {
      var rNum = r + 2;
      var row = rows[r];
      var cells = [];
      for (var j = 0; j < row.length; j++) {
        var v = row[j];
        var ref = colLetter(j + 1) + rNum;
        if (typeof v === "number" && isFinite(v)) {
          cells.push('<c r="' + ref + '" s="0" t="n"><v>' + v + '</v></c>');
        } else {
          cells.push('<c r="' + ref + '" s="0" t="inlineStr"><is><t xml:space="preserve">' + xmlEscape(v) + '</t></is></c>');
        }
      }
      parts.push('<row r="' + rNum + '">' + cells.join("") + '</row>');
    }
    parts.push('</sheetData></worksheet>');
    return parts.join("");
  }

  function buildZipStoreBytes(entries) {
    var localParts = [];
    var centralParts = [];
    var offset = 0;
    for (var i = 0; i < entries.length; i++) {
      var nameBytes = utf8Bytes(entries[i].name);
      var dataBytes = utf8Bytes(entries[i].content);
      var crc = crc32Bytes(dataBytes);
      var sz = dataBytes.length;

      var lh = new Uint8Array(30 + nameBytes.length);
      var lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034B50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, sz, true);
      lv.setUint32(22, sz, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);

      var ch = new Uint8Array(46 + nameBytes.length);
      var cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014B50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, sz, true);
      cv.setUint32(24, sz, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);

      localParts.push(lh, dataBytes);
      centralParts.push(ch);
      offset += lh.length + dataBytes.length;
    }

    var cdSize = 0;
    for (var j = 0; j < centralParts.length; j++) cdSize += centralParts[j].length;

    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054B50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    var totalLen = offset + cdSize + eocd.length;
    var out = new Uint8Array(totalLen);
    var pos = 0;
    for (var a = 0; a < localParts.length; a++) { out.set(localParts[a], pos); pos += localParts[a].length; }
    for (var b = 0; b < centralParts.length; b++) { out.set(centralParts[b], pos); pos += centralParts[b].length; }
    out.set(eocd, pos);
    return out;
  }

  function buildFlagsTable() {
    var headers = ["Pos", "End_Pos", "Region", "Status", "Label", "Sample", "Note", "Ref_Base", "Created_At"];
    var refSeq = ((state.payload && state.payload.reference && state.payload.reference.sequence) || "").toUpperCase();
    var outRows = [];
    for (var i = 0; i < state.flags.length; i++) {
      var f = state.flags[i];
      var reg = getRegionForPos(f.pos);
      var refB = (f.pos >= 1 && f.pos <= refSeq.length) ? refSeq.charAt(f.pos - 1) : "";
      outRows.push([
        f.pos,
        f.end_pos != null ? f.end_pos : "",
        reg ? (reg.name + " #" + reg.localPos) : "",
        f.status,
        f.label || "",
        f.sample || "",
        f.note || "",
        refB,
        f.created_at || ""
      ]);
    }
    return { headers: headers, rows: outRows };
  }

  function downloadFlagsCsv() {
    var txt = tableToDelimitedText(buildFlagsTable(), ",");
    triggerBlobDownload(new Blob([txt], { type: "text/csv;charset=utf-8" }), "flags_bookmarks.csv");
  }

  function buildTriageReviewTable() {
    var headers = ["Pos", "Ref_Base", "Region", "Swipe", "Final_Confirmation", "MAF_Percent", "Genotype_Distribution", "Note", "Updated_At"];
    var decisions = (state.triage && state.triage.decisions) || {};
    var keys = Object.keys(decisions).map(Number).filter(function (n) { return !isNaN(n); }).sort(function (a, b) { return a - b; });
    var sumTbl = buildFilteredSummaryTable();
    var sumByPos = {};
    for (var si = 0; si < sumTbl.rows.length; si++) {
      sumByPos[sumTbl.rows[si][0]] = sumTbl.rows[si];
    }
    var refSeq = ((state.payload && state.payload.reference && state.payload.reference.sequence) || "").toUpperCase();
    var outRows = [];
    for (var i = 0; i < keys.length; i++) {
      var pos = keys[i];
      var dec = decisions[String(pos)];
      if (!dec) continue;
      var refB = (pos >= 1 && pos <= refSeq.length) ? refSeq.charAt(pos - 1) : "";
      var reg = getRegionForPos(pos);
      var sRow = sumByPos[pos] || null;
      var gtDist = sRow ? sRow[7] : "";
      var mafPct = sRow ? sRow[9] : "";
      outRows.push([
        pos,
        refB,
        reg ? (reg.name + " #" + reg.localPos) : "",
        dec.swipe || "",
        dec.confirm || "pending",
        mafPct,
        gtDist,
        dec.note || "",
        dec.updated_at || ""
      ]);
    }
    return { headers: headers, rows: outRows };
  }

  function buildConfirmedSnpsTables() {
    var names = getFilteredSampleNames();
    var allRows = getFilteredRows();
    var decisions = (state.triage && state.triage.decisions) || {};
    var confRows = [];
    for (var i = 0; i < allRows.length; i++) {
      var dec = decisions[String(allRows[i].ref_pos)];
      if (dec && dec.confirm === "confirmed_snp") {
        confRows.push({ row: allRows[i], dec: dec });
      }
    }

    var matHeaders = [
      "Ref_Pos", "Ref_Base", "Region", "Region_Pos", "Triage_Note",
      "Ref_Hom_Count", "Het_Count", "Alt_Hom_Count", "Indel_Count",
      "Called_Samples", "Alt_Freq", "Segregation_Status", "Validation_Flag"
    ].concat(names);
    var matRows = [];
    for (var m = 0; m < confRows.length; m++) {
      var r = confRows[m].row;
      var d = confRows[m].dec;
      var line = [
        r.ref_pos, r.ref_base, r.region_name || "", r.region_pos != null ? r.region_pos : "",
        d.note || "", r.ref_hom_count, r.het_count, r.hom_alt_count, r.indel_count,
        r.called_samples, Number(r.alt_freq.toFixed(4)), r.segregation_status, r.validation_flag
      ];
      for (var j = 0; j < names.length; j++) line.push(r.evalCalls[names[j]].eff.call);
      matRows.push(line);
    }

    var dipHeaders = ["Sample"];
    for (var d1 = 0; d1 < confRows.length; d1++) {
      dipHeaders.push("Pos_" + confRows[d1].row.ref_pos + "_" + confRows[d1].row.ref_base);
    }
    var dipRows = [];
    for (var s = 0; s < names.length; s++) {
      var sn = names[s];
      var dl = [sn];
      for (var d2 = 0; d2 < confRows.length; d2++) {
        dl.push(callToDiploid(confRows[d2].row.evalCalls[sn].eff));
      }
      dipRows.push(dl);
    }

    var sumHeaders = [
      "Ref_Pos", "Ref_Base", "Region", "Region_Pos", "Valid_Samples", "Missing_NA",
      "Genotype_Distribution", "Minor_Allele", "MAF_Percent", "Segregation_Status", "Validation_Flag", "Triage_Note"
    ];
    var sumRows = [];
    for (var k = 0; k < confRows.length; k++) {
      var rc = confRows[k].row;
      var dc = confRows[k].dec;
      var stats = computeRowDistAndMaf(rc, names);
      sumRows.push([
        rc.ref_pos, rc.ref_base, rc.region_name || "", rc.region_pos != null ? rc.region_pos : "",
        stats.valid, stats.missing, stats.distStr, stats.minorAllele, stats.mafPct,
        rc.segregation_status, rc.validation_flag, dc.note || ""
      ]);
    }
    return {
      matrix: { headers: matHeaders, rows: matRows },
      diploid: { headers: dipHeaders, rows: dipRows },
      summary: { headers: sumHeaders, rows: sumRows }
    };
  }

  function computeRowDistAndMaf(r, names) {
    var gtCounts = {};
    var alleleCounts = {};
    var valid = 0;
    var missing = 0;
    for (var s = 0; s < names.length; s++) {
      var ev = r.evalCalls[names[s]];
      var dip = ev ? callToDiploid(ev.eff) : "NA";
      if (dip === "NA") {
        missing++;
      } else {
        valid++;
        gtCounts[dip] = (gtCounts[dip] || 0) + 1;
        var parts = dip.split("/");
        alleleCounts[parts[0]] = (alleleCounts[parts[0]] || 0) + 1;
        alleleCounts[parts[1]] = (alleleCounts[parts[1]] || 0) + 1;
      }
    }
    var gtKeys = Object.keys(gtCounts).sort(function (a, b) {
      if (gtCounts[b] !== gtCounts[a]) return gtCounts[b] - gtCounts[a];
      return a < b ? -1 : (a > b ? 1 : 0);
    });
    var distParts = [];
    for (var gk = 0; gk < gtKeys.length; gk++) distParts.push(gtKeys[gk] + ": " + gtCounts[gtKeys[gk]]);
    var minorAllele = "-";
    var mafPct = 0.0;
    var aKeys = Object.keys(alleleCounts);
    if (valid > 0 && aKeys.length >= 2) {
      aKeys.sort(function (a, b) {
        if (alleleCounts[b] !== alleleCounts[a]) return alleleCounts[b] - alleleCounts[a];
        var aRef = a === r.ref_base ? 0 : 1;
        var bRef = b === r.ref_base ? 0 : 1;
        if (aRef !== bRef) return aRef - bRef;
        return a < b ? -1 : (a > b ? 1 : 0);
      });
      minorAllele = aKeys[1];
      mafPct = Number(((alleleCounts[minorAllele] / (2 * valid)) * 100).toFixed(2));
    }
    return { valid: valid, missing: missing, distStr: distParts.join(", "), minorAllele: minorAllele, mafPct: mafPct };
  }

  function buildXlsxPackageFromSheets(sheetDefs) {
    var nsOpen = "http" + "://schemas.openxmlformats.org";
    var wsNs = nsOpen + "/spreadsheetml/2006/main";
    var fixWs = function (xml) { return xml.replace("WORKSHEET_NS", wsNs); };

    var ctOverrides = [
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
      '<Default Extension="xml" ContentType="application/xml"/>',
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    ];
    var wbSheets = [];
    var wbRels = [];
    var zipEntries = [];

    for (var i = 0; i < sheetDefs.length; i++) {
      var idx = i + 1;
      ctOverrides.push('<Override PartName="/xl/worksheets/sheet' + idx + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>');
      wbSheets.push('<sheet name="' + xmlEscape(sheetDefs[i].name) + '" sheetId="' + idx + '" r:id="rId' + idx + '"/>');
      wbRels.push('<Relationship Id="rId' + idx + '" Type="' + nsOpen + '/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + idx + '.xml"/>');
    }
    var styleRid = "rId" + (sheetDefs.length + 1);
    wbRels.push('<Relationship Id="' + styleRid + '" Type="' + nsOpen + '/officeDocument/2006/relationships/styles" Target="styles.xml"/>');

    var contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="' + nsOpen + '/package/2006/content-types">' + ctOverrides.join("") + '</Types>';
    var rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="' + nsOpen + '/package/2006/relationships"><Relationship Id="rId1" Type="' + nsOpen + '/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
    var workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="' + wsNs + '" xmlns:r="' + nsOpen + '/officeDocument/2006/relationships"><sheets>' + wbSheets.join("") + '</sheets></workbook>';
    var wbRelsXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="' + nsOpen + '/package/2006/relationships">' + wbRels.join("") + '</Relationships>';
    var styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<styleSheet xmlns="' + wsNs + '">'
      + '<fonts count="2">'
      + '<font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>'
      + '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>'
      + '</fonts>'
      + '<fills count="3">'
      + '<fill><patternFill patternType="none"/></fill>'
      + '<fill><patternFill patternType="gray125"/></fill>'
      + '<fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/><bgColor indexed="64"/></patternFill></fill>'
      + '</fills>'
      + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + '<cellXfs count="2">'
      + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
      + '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>'
      + '</cellXfs>'
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
      + '</styleSheet>';

    zipEntries.push(
      { name: "[Content_Types].xml", content: contentTypes },
      { name: "_rels/.rels", content: rootRels },
      { name: "xl/workbook.xml", content: workbook },
      { name: "xl/_rels/workbook.xml.rels", content: wbRelsXml },
      { name: "xl/styles.xml", content: styles }
    );
    for (var j = 0; j < sheetDefs.length; j++) {
      zipEntries.push({
        name: "xl/worksheets/sheet" + (j + 1) + ".xml",
        content: fixWs(buildSheetXml(sheetDefs[j].table, j === 0))
      });
    }
    return buildZipStoreBytes(zipEntries);
  }

  function buildClientXlsxBytes() {
    return buildXlsxPackageFromSheets([
      { name: "SNP_Matrix", table: buildFilteredIupacTable() },
      { name: "Diploid_Matrix", table: buildFilteredDiploidTable() },
      { name: "SNP_Summary", table: buildFilteredSummaryTable() },
      { name: "Indel_Summary", table: buildFilteredIndelSummaryTable() },
      { name: "Flags", table: buildFlagsTable() },
      { name: "Triage_Review", table: buildTriageReviewTable() }
    ]);
  }

  function buildConfirmedSnpsXlsxBytes() {
    var tbls = buildConfirmedSnpsTables();
    return buildXlsxPackageFromSheets([
      { name: "Confirmed_SNP_Matrix", table: tbls.matrix },
      { name: "Confirmed_Diploid_Matrix", table: tbls.diploid },
      { name: "Confirmed_SNP_Summary", table: tbls.summary }
    ]);
  }

  function downloadConfirmedSnpsXlsx() {
    var bytes = buildConfirmedSnpsXlsxBytes();
    triggerBlobDownload(
      new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
      "confirmed_snps.xlsx"
    );
  }

  function downloadConfirmedSnpsCsv() {
    var tbls = buildConfirmedSnpsTables();
    var txt = tableToDelimitedText(tbls.matrix, ",");
    triggerBlobDownload(new Blob([txt], { type: "text/csv;charset=utf-8" }), "confirmed_snps.csv");
  }

  function downloadFilteredXlsx() {
    var bytes = buildClientXlsxBytes();
    triggerBlobDownload(
      new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
      "snp_matrix_filtered.xlsx"
    );
  }

  function setupUploadPanel() {
    if (!SERVER_MODE) return;
    el("toggleUploadBtn").classList.remove("hidden");
    el("downloadXlsxBtn").classList.remove("hidden");
    el("downloadDetailedCsvBtn").classList.remove("hidden");

    var hasData = state.payload && (state.payload.samples || []).length > 0;
    if (!hasData) el("uploadCard").classList.remove("hidden");

    el("toggleUploadBtn").onclick = function () {
      el("uploadCard").classList.toggle("hidden");
    };
    el("closeUploadBtn").onclick = function () {
      el("uploadCard").classList.add("hidden");
    };
    el("downloadXlsxBtn").onclick = function () {
      window.location.href = "/api/export/xlsx";
    };
    el("downloadDetailedCsvBtn").onclick = function () {
      window.location.href = "/api/export/detailed.csv";
    };

    function updateFileChips() {
      el("refFileList").innerHTML = state.refFile
        ? ('<span class="file-chip">' + escapeHtml(state.refFile.name) + "</span>")
        : "";
      var chips = "";
      for (var i = 0; i < state.ab1Files.length; i++) {
        chips += '<span class="file-chip">' + escapeHtml(state.ab1Files[i].name) + "</span>";
      }
      el("ab1FileList").innerHTML = chips;
    }

    function wireDropzone(zoneEl, inputEl, multiple, onFiles) {
      inputEl.onchange = function (e) {
        var fl = e.target.files;
        if (fl && fl.length > 0) onFiles(fl);
      };
      zoneEl.ondragover = function (e) {
        e.preventDefault();
        zoneEl.classList.add("dragover");
      };
      zoneEl.ondragleave = function () {
        zoneEl.classList.remove("dragover");
      };
      zoneEl.ondrop = function (e) {
        e.preventDefault();
        zoneEl.classList.remove("dragover");
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          onFiles(e.dataTransfer.files);
        }
      };
    }

    wireDropzone(el("refDropzone"), el("refFileInput"), false, function (files) {
      state.refFile = files[0];
      updateFileChips();
    });
    wireDropzone(el("ab1Dropzone"), el("ab1FileInput"), true, function (files) {
      state.ab1Files = Array.prototype.slice.call(files);
      updateFileChips();
    });

    el("runAnalyzeBtn").onclick = function () {
      var statusEl = el("uploadStatus");
      if (!state.refFile || state.ab1Files.length === 0) {
        statusEl.className = "status-msg status-err";
        statusEl.textContent = "Please select a reference FASTA and at least one .ab1 file.";
        return;
      }
      statusEl.className = "status-msg";
      statusEl.textContent = "Analyzing traces...";
      el("runAnalyzeBtn").disabled = true;

      var form = new FormData();
      form.append("ref", state.refFile, state.refFile.name);
      for (var i = 0; i < state.ab1Files.length; i++) {
        form.append("ab1", state.ab1Files[i], state.ab1Files[i].name);
      }
      form.append("min_phred", el("upMinPhred").value);
      form.append("min_secondary_ratio", el("upMinHet").value);
      form.append("trim_error_prob", el("upTrimErr").value);
      form.append("window_bp", el("upWindowBp").value);

      fetch("/api/analyze", { method: "POST", body: form })
        .then(function (resp) {
          return resp.json().then(function (body) {
            if (!resp.ok) throw new Error(body.error || ("HTTP " + resp.status));
            return body;
          });
        })
        .then(function (payload) {
          statusEl.className = "status-msg status-ok";
          statusEl.textContent = "Analysis complete (" + ((payload.positions || []).length) + " variant loci).";
          state.activeProjectMeta = null;
          loadPayload(payload);
          renderStudyBar();
        })
        .catch(function (err) {
          statusEl.className = "status-msg status-err";
          statusEl.textContent = "Error: " + err.message;
        })
        .finally(function () {
          el("runAnalyzeBtn").disabled = false;
        });
    };
  }

  function wireCanvasInteraction() {
    var canvas = el("chromCanvas");
    var refCanvas = el("refHeaderCanvas");
    var minimapCanvas = el("minimapCanvas");

    function pxToRefPos(mx) {
      var meta = state.lastRenderMeta;
      if (!meta || !meta.refGridItems || meta.refGridItems.length === 0) return state.selectedPos;
      var bestPos = meta.refGridItems[0].ref_pos;
      var bestDist = Infinity;
      for (var i = 0; i < meta.refGridItems.length; i++) {
        var g = meta.refGridItems[i];
        var gx = meta.padLeft + ((g.x - meta.domainMin) / (meta.domainMax - meta.domainMin)) * meta.plotWidth;
        var d = Math.abs(gx - mx);
        if (d < bestDist) {
          bestDist = d;
          bestPos = g.ref_pos;
        }
      }
      return bestPos;
    }

    function hitTestTrack(clientY) {
      var rect = canvas.getBoundingClientRect();
      var my = clientY - rect.top;
      for (var i = 0; i < state.renderedTracks.length; i++) {
        var tr = state.renderedTracks[i];
        if (my >= tr.y0 && my <= tr.y1) return tr;
      }
      return null;
    }

    function hitTestCanvas(clientX, clientY) {
      var rect = canvas.getBoundingClientRect();
      var mx = clientX - rect.left;
      var my = clientY - rect.top;
      for (var i = 0; i < state.renderedTracks.length; i++) {
        var tr = state.renderedTracks[i];
        if (my >= tr.y0 && my <= tr.y1) {
          if (tr.infoBox && mx >= tr.infoBox.x0 && mx <= tr.infoBox.x1 && my >= tr.infoBox.y0 && my <= tr.infoBox.y1) {
            return { infoClick: true, sampleName: tr.sampleName };
          }
          var best = null;
          var bestDist = 26;
          for (var j = 0; j < tr.bases.length; j++) {
            var d = Math.abs(tr.bases[j].px - mx);
            if (d < bestDist) {
              bestDist = d;
              best = tr.bases[j].base;
            }
          }
          if (best) return { sampleName: tr.sampleName, strand: tr.strand, base: best };
        }
      }
      return null;
    }

    function startSelectDrag(clientX, sourceName) {
      var rect = canvas.getBoundingClientRect();
      var anchor = pxToRefPos(clientX - rect.left);
      if (anchor == null) return;
      state.selectDragActive = true;
      state.selectAnchorPos = anchor;
      state.selSource = sourceName;
      state.selStart = anchor;
      state.selEnd = anchor;
      state.dragMoved = false;
      renderChromatogram();
    }

    function updateSelectDrag(clientX) {
      var rect = canvas.getBoundingClientRect();
      var curPos = pxToRefPos(clientX - rect.left);
      if (curPos == null || state.selectAnchorPos == null) return;
      if (curPos !== state.selectAnchorPos) state.dragMoved = true;
      var lo = Math.min(state.selectAnchorPos, curPos);
      var hi = Math.max(state.selectAnchorPos, curPos);
      if (lo !== state.selStart || hi !== state.selEnd) {
        state.selStart = lo;
        state.selEnd = hi;
        renderChromatogram();
      }
    }

    canvas.addEventListener("mousedown", function (e) {
      if (state.selectedPos == null) return;
      // Middle-click or Alt+drag or Pan tool -> Pan mode
      var wantPan = (e.button === 1) || (e.button === 0 && (state.toolMode === "pan" || e.altKey));
      if (wantPan) {
        if (e.button === 1) e.preventDefault();
        state.dragActive = true;
        state.dragMoved = false;
        state.dragStartX = e.clientX;
        state.dragStartPos = state.selectedPos;
        canvas.classList.add("dragging");
        return;
      }
      if (e.button !== 0) return;

      // Check track [Info] badge click first
      var hit = hitTestCanvas(e.clientX, e.clientY);
      if (hit && hit.infoClick) {
        openTraceInfoModal(hit.sampleName);
        return;
      }
      var tr = hitTestTrack(e.clientY);
      var src = (tr && tr.sampleName && state.viewMode === "stacked") ? tr.sampleName : "__REF__";
      startSelectDrag(e.clientX, src);
    });

    if (refCanvas) {
      refCanvas.addEventListener("mousedown", function (e) {
        if (e.button !== 0 || state.selectedPos == null) return;
        if (state.toolMode === "pan" || e.altKey) {
          state.dragActive = true;
          state.dragMoved = false;
          state.dragStartX = e.clientX;
          state.dragStartPos = state.selectedPos;
          canvas.classList.add("dragging");
          return;
        }
        startSelectDrag(e.clientX, "__REF__");
      });
    }

    window.addEventListener("mousemove", function (e) {
      if (state.minimapDragActive) {
        scrubMinimap(e.clientX);
        return;
      }
      if (state.selectDragActive) {
        updateSelectDrag(e.clientX);
        return;
      }
      if (state.dragActive) {
        var dx = e.clientX - state.dragStartX;
        if (Math.abs(dx) > 4) state.dragMoved = true;
        var pxPerBp = (state.lastRenderMeta && state.lastRenderMeta.pxPerBp) ? state.lastRenderMeta.pxPerBp : Math.max(4, 26 * state.xZoom);
        var sign = state.rcView ? 1 : -1;
        var deltaBp = Math.round((dx / pxPerBp) * sign);
        var target = clampPos(state.dragStartPos + deltaBp);
        if (target !== state.selectedPos) {
          state.selectedPos = target;
          var rows = renderMatrix();
          renderPosSelector(rows);
          renderChromatogram();
        }
      }
    });

    canvas.addEventListener("mousemove", function (e) {
      if (state.dragActive || state.selectDragActive) return;
      var hit = hitTestCanvas(e.clientX, e.clientY);
      if (hit && !hit.infoClick) updateInspectorText(hit.sampleName, hit.strand, hit.base);
    });

    window.addEventListener("mouseup", function () {
      if (state.minimapDragActive) {
        state.minimapDragActive = false;
        applyTrackPreset();
        renderSampleToggles();
        renderChromatogram();
        return;
      }
      if (state.selectDragActive) {
        state.selectDragActive = false;
        renderSelectionBar();
        return;
      }
      if (!state.dragActive) return;
      state.dragActive = false;
      canvas.classList.remove("dragging");
      if (state.dragMoved) {
        applyTrackPreset();
        renderSampleToggles();
        renderChromatogram();
      }
    });

    canvas.addEventListener("click", function (e) {
      if (state.dragMoved) {
        state.dragMoved = false;
        return;
      }
      var hit = hitTestCanvas(e.clientX, e.clientY);
      if (hit && !hit.infoClick) updateInspectorText(hit.sampleName, hit.strand, hit.base);
    });

    canvas.addEventListener("wheel", function (e) {
      if (!e.shiftKey || state.selectedPos == null) return;
      e.preventDefault();
      var step = (e.deltaY > 0 || e.deltaX > 0) ? 5 : -5;
      if (state.rcView) step = -step;
      navigateToPos(state.selectedPos + step, false);
    }, { passive: false });

    function scrubMinimap(clientX) {
      if (!minimapCanvas) return;
      var bounds = getActiveBounds();
      if (bounds.len <= 0) return;
      var rect = minimapCanvas.getBoundingClientRect();
      var pad = 10;
      var wPlot = Math.max(20, rect.width - pad * 2);
      var frac = Math.max(0, Math.min(1, (clientX - rect.left - pad) / wPlot));
      var spanLen = Math.max(0, bounds.hi - bounds.lo);
      var target = clampPos(state.rcView
        ? (bounds.hi - Math.round(frac * spanLen))
        : (bounds.lo + Math.round(frac * spanLen)));
      if (target !== state.selectedPos) {
        state.selectedPos = target;
        var rows = renderMatrix();
        renderPosSelector(rows);
        renderChromatogram();
      }
    }

    if (minimapCanvas) {
      minimapCanvas.addEventListener("mousedown", function (e) {
        if (e.button !== 0) return;
        state.minimapDragActive = true;
        scrubMinimap(e.clientX);
      });
    }
  }

  function wireEvents() {
    function syncThemeLabels() {
      var lbl = state.theme === "light" ? _t("btn.dark_mode") : _t("btn.light_mode");
      if (el("themeToggleBtn")) el("themeToggleBtn").textContent = lbl;
      if (el("homeThemeToggleBtn")) el("homeThemeToggleBtn").textContent = lbl;
    }
    function toggleTheme() {
      state.theme = state.theme === "light" ? "dark" : "light";
      document.documentElement.setAttribute("data-theme", state.theme);
      syncThemeLabels();
      markDirty();
      if (state.activeView === "workspace") renderChromatogram();
      else if (state.activeView === "triage") renderTriageView();
      else if (state.activeView === "confirm") renderConfirmView();
    }
    el("themeToggleBtn").onclick = toggleTheme;
    if (el("homeThemeToggleBtn")) el("homeThemeToggleBtn").onclick = toggleTheme;

    if (typeof window !== "undefined" && window.AB1_I18N) {
      var langBindings = [
        ["langEnBtn", "en"],
        ["langTrBtn", "tr"],
        ["langDeBtn", "de"],
        ["langFrBtn", "fr"],
        ["homeLangEnBtn", "en"],
        ["homeLangTrBtn", "tr"],
        ["homeLangDeBtn", "de"],
        ["homeLangFrBtn", "fr"]
      ];
      for (var li = 0; li < langBindings.length; li++) {
        (function (btnId, code) {
          var bEl = el(btnId);
          if (bEl) {
            bEl.onclick = function () {
              window.AB1_I18N.setLang(code);
            };
          }
        })(langBindings[li][0], langBindings[li][1]);
      }
      window.AB1_I18N.onChange(function () {
        syncThemeLabels();
        updateSaveBadge();
        renderStudyBar();
        renderHeaderAndKpis();
        renderQcTable();
        renderRegionBar();
        renderMatrix();
        renderHomeGrid();
        renderFlagsPanel();
        if (typeof renderAaPanel === "function") renderAaPanel();
        if (state.activeView === "triage") renderTriageView();
        if (state.activeView === "confirm") renderConfirmView();
        if (window.AB1_CITATION && typeof window.AB1_CITATION.renderCiteModalContent === "function") {
          window.AB1_CITATION.renderCiteModalContent();
        }
        if (window.AB1_HELP && typeof window.AB1_HELP.renderHelpContent === "function") {
          window.AB1_HELP.renderHelpContent();
        }
      });
    }

    el("toggleQcBtn").onclick = function () {
      var wrap = el("qcWrap");
      wrap.classList.toggle("hidden");
      el("toggleQcBtn").textContent = wrap.classList.contains("hidden") ? _t("btn.expand") : _t("btn.collapse");
    };

    // Matrix export buttons
    el("downloadCsvBtn").onclick = function () { downloadFilteredIupac(",", "csv", "text/csv;charset=utf-8"); };
    el("exportIupacCsvBtn").onclick = function () { downloadFilteredIupac(",", "csv", "text/csv;charset=utf-8"); };
    el("exportTsvBtn").onclick = function () { downloadFilteredIupac("\t", "tsv", "text/tab-separated-values;charset=utf-8"); };
    el("exportDiploidCsvBtn").onclick = downloadFilteredDiploidCsv;
    el("exportMatrixXlsxBtn").onclick = downloadFilteredXlsx;
    el("copyTsvBtn").onclick = copyFilteredTsvToClipboard;

    function refreshMatrixAndChrom() {
      var rows = renderMatrix();
      applyTrackPreset();
      renderPosSelector(rows);
      renderSampleToggles();
      renderChromatogram();
    }

    function clampNum(val, minV, maxV) {
      if (isNaN(val)) return minV;
      return Math.max(minV, Math.min(maxV, val));
    }

    function bindSliderNumberSync(sliderId, numId, minV, maxV, decimals, onValue) {
      var sEl = el(sliderId);
      var nEl = el(numId);
      if (!sEl || !nEl) return;
      function fmt(v) { return decimals > 0 ? v.toFixed(decimals) : String(Math.round(v)); }
      sEl.oninput = function (e) {
        var v = clampNum(Number(e.target.value), minV, maxV);
        nEl.value = fmt(v);
        onValue(v);
      };
      nEl.oninput = function (e) {
        var raw = String(e.target.value || "").trim();
        if (raw === "" || raw === "-" || raw === ".") return;
        var parsed = Number(raw);
        if (isNaN(parsed)) return;
        var v = clampNum(parsed, minV, maxV);
        sEl.value = fmt(v);
        onValue(v);
      };
      nEl.onchange = function (e) {
        var parsed = Number(e.target.value);
        var v = clampNum(isNaN(parsed) ? Number(sEl.value) : parsed, minV, maxV);
        var f = fmt(v);
        sEl.value = f;
        nEl.value = f;
        onValue(v);
      };
    }

    bindSliderNumberSync("filterPhred", "minPhredNum", 0, 60, 0, function (v) {
      state.minPhred = Math.round(v);
      markDirty();
      refreshMatrixAndChrom();
    });

    bindSliderNumberSync("filterRatio", "minRatioNum", 0.05, 0.95, 2, function (v) {
      state.minRatio = Number(v.toFixed(2));
      markDirty();
      refreshMatrixAndChrom();
    });

    el("searchPos").oninput = function (e) {
      state.searchPos = e.target.value;
      refreshMatrixAndChrom();
    };

    el("searchSample").oninput = function (e) {
      state.searchSample = e.target.value;
      refreshMatrixAndChrom();
    };

    el("segFilterSelect").onchange = function (e) {
      state.segFilter = e.target.value;
      markDirty();
      var rows = renderMatrix();
      if (rows.length > 0) {
        var inRows = false;
        for (var i = 0; i < rows.length; i++) if (rows[i].ref_pos === state.selectedPos) { inRows = true; break; }
        if (!inRows) state.selectedPos = rows[0].ref_pos;
      }
      applyTrackPreset();
      renderPosSelector(rows);
      renderSampleToggles();
      renderChromatogram();
    };

    var indelPill = el("indelSummaryPill");
    if (indelPill) {
      indelPill.onclick = function () {
        var mc = Number(indelPill.getAttribute("data-meaningful-count") || "0");
        var targetFilter = mc > 0 ? "meaningful_indels" : "all_indels";
        el("segFilterSelect").value = targetFilter;
        el("segFilterSelect").onchange({ target: el("segFilterSelect") });
      };
    }

    el("onlyPolymorphicChk").onchange = function (e) {
      state.onlyPolymorphic = e.target.checked;
      markDirty();
      refreshMatrixAndChrom();
    };

    el("resetFiltersBtn").onclick = function () {
      var params = (state.payload && state.payload.params) || {};
      state.minPhred = params.min_phred != null ? Number(params.min_phred) : 20;
      state.minRatio = params.min_secondary_ratio != null ? Number(params.min_secondary_ratio) : 0.25;
      state.searchPos = "";
      state.searchSample = "";
      state.segFilter = "all";
      state.onlyPolymorphic = true;
      el("filterPhred").value = String(state.minPhred);
      if (el("minPhredNum")) el("minPhredNum").value = String(state.minPhred);
      el("filterRatio").value = state.minRatio.toFixed(2);
      if (el("minRatioNum")) el("minRatioNum").value = state.minRatio.toFixed(2);
      el("searchPos").value = "";
      el("searchSample").value = "";
      el("segFilterSelect").value = "all";
      el("onlyPolymorphicChk").checked = true;
      refreshMatrixAndChrom();
    };

    el("snpTableBody").onclick = function (e) {
      var flagBtn = e.target && e.target.closest ? e.target.closest("button[data-row-flag-pos]") : null;
      if (flagBtn) {
        e.stopPropagation();
        var fPos = Number(flagBtn.getAttribute("data-row-flag-pos"));
        var existing = getFlagsAtPos(fPos);
        if (existing.length > 0) {
          openFlagModal({ editId: existing[0].id });
        } else {
          openFlagModal({ pos: fPos, status: "review" });
        }
        return;
      }
      var cell = e.target.closest("td[data-pos]");
      var row = e.target.closest("tr[data-pos]");
      if (!row) return;
      state.selectedSample = cell ? cell.getAttribute("data-sample") : null;
      navigateToPos(Number(row.getAttribute("data-pos")), true);
    };

    el("posSelect").onchange = function (e) {
      navigateToPos(Number(e.target.value), false);
    };

    el("prevPosBtn").onclick = function () { stepPosition(-1); };
    el("nextPosBtn").onclick = function () { stepPosition(1); };

    // FinchTV Go-To-Pos & Pan buttons
    el("gotoPosBtn").onclick = function () {
      var v = Number(el("gotoPosInput").value);
      if (!isNaN(v) && v >= 1) navigateToPos(v, false);
    };
    el("gotoPosInput").addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        el("gotoPosBtn").click();
      }
    });
    el("panLeftBigBtn").onclick = function () { if (state.selectedPos != null) { var bs = Math.max(10, getEffectiveHalfBp()); navigateToPos(state.selectedPos + (state.rcView ? bs : -bs), false); } };
    el("panLeftBtn").onclick = function () { if (state.selectedPos != null) navigateToPos(state.selectedPos + (state.rcView ? 1 : -1), false); };
    el("panRightBtn").onclick = function () { if (state.selectedPos != null) navigateToPos(state.selectedPos + (state.rcView ? -1 : 1), false); };
    el("panRightBigBtn").onclick = function () { if (state.selectedPos != null) { var bs = Math.max(10, getEffectiveHalfBp()); navigateToPos(state.selectedPos + (state.rcView ? -bs : bs), false); } };

    // FinchTV Motif Search
    el("motifFindBtn").onclick = runMotifSearch;
    el("motifSearchInput").addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        runMotifSearch();
      }
    });
    el("motifPrevBtn").onclick = function () {
      if (state.motifMatches.length === 0) return;
      state.motifMatchIdx = (state.motifMatchIdx - 1 + state.motifMatches.length) % state.motifMatches.length;
      updateMotifStatusAndJump();
    };
    el("motifNextBtn").onclick = function () {
      if (state.motifMatches.length === 0) return;
      state.motifMatchIdx = (state.motifMatchIdx + 1) % state.motifMatches.length;
      updateMotifStatusAndJump();
    };
    el("motifClearBtn").onclick = function () {
      state.motifQuery = "";
      state.motifMatches = [];
      state.motifMatchIdx = -1;
      el("motifSearchInput").value = "";
      el("motifMatchStatus").textContent = "";
      renderChromatogram();
    };

    // FinchTV Tool Mode & View Toggles
    function copyTextWithFlash(text, btnEl) {
      if (!text) return;
      function flash() {
        if (!btnEl) return;
        var old = btnEl.textContent;
        btnEl.textContent = "Copied!";
        setTimeout(function () { btnEl.textContent = old; }, 1300);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(flash, function () { fallbackCopy(text); flash(); });
      } else {
        fallbackCopy(text);
        flash();
      }
    }

    el("toolSelectBtn").onclick = function () {
      state.toolMode = "select";
      el("toolSelectBtn").classList.add("active");
      el("toolPanBtn").classList.remove("active");
      el("chromCanvas").classList.remove("pan-mode");
    };
    el("toolPanBtn").onclick = function () {
      state.toolMode = "pan";
      el("toolPanBtn").classList.add("active");
      el("toolSelectBtn").classList.remove("active");
      el("chromCanvas").classList.add("pan-mode");
    };
    el("autoScaleYBtn").onclick = function () {
      state.autoScaleY = !state.autoScaleY;
      el("autoScaleYBtn").classList.toggle("active", state.autoScaleY);
      renderChromatogram();
    };

    // Selection Bar Controls
    el("selSourceSelect").onchange = function (e) {
      state.selSource = e.target.value;
      renderChromatogram();
    };
    el("selIupacChk").onchange = function (e) {
      state.selIncludeIupac = e.target.checked;
      renderSelectionBar();
    };
    el("copySelSeqBtn").onclick = function () {
      if (state.selStart == null || state.selEnd == null) return;
      var txt = state.selSource === "__ALL_VISIBLE__"
        ? formatSelectionFasta("__ALL_VISIBLE__", state.selStart, state.selEnd, { includeIupac: state.selIncludeIupac, rcView: state.rcView })
        : extractSelectedSequence(state.selSource, state.selStart, state.selEnd, { includeIupac: state.selIncludeIupac, rcView: state.rcView }).sequence;
      copyTextWithFlash(txt, el("copySelSeqBtn"));
    };
    el("copySelRcBtn").onclick = function () {
      if (state.selStart == null || state.selEnd == null) return;
      var txt = state.selSource === "__ALL_VISIBLE__"
        ? formatSelectionFasta("__ALL_VISIBLE__", state.selStart, state.selEnd, { includeIupac: state.selIncludeIupac, rcView: !state.rcView })
        : extractSelectedSequence(state.selSource, state.selStart, state.selEnd, { includeIupac: state.selIncludeIupac, rcView: !state.rcView }).sequence;
      copyTextWithFlash(txt, el("copySelRcBtn"));
    };
    el("copySelFastaBtn").onclick = function () {
      if (state.selStart == null || state.selEnd == null) return;
      var fasta = formatSelectionFasta(state.selSource, state.selStart, state.selEnd, { includeIupac: state.selIncludeIupac, rcView: state.rcView });
      copyTextWithFlash(fasta, el("copySelFastaBtn"));
    };
    el("findSelectedBtn").onclick = function () {
      if (state.selStart == null || state.selEnd == null) return;
      var src = state.selSource === "__ALL_VISIBLE__" ? "__REF__" : state.selSource;
      var seq = extractSelectedSequence(src, state.selStart, state.selEnd, { includeIupac: state.selIncludeIupac, rcView: state.rcView }).sequence;
      if (!seq) return;
      el("motifSearchInput").value = seq;
      runMotifSearch();
    };
    el("clearSelBtn").onclick = function () {
      state.selStart = null;
      state.selEnd = null;
      renderChromatogram();
    };

    // Flags / Bookmarks Controls & Modal
    function openCurrentPosFlagModal() {
      var preset = { pos: state.selectedPos || 1, sample: state.selectedSample || "" };
      if (state.selStart != null && state.selEnd != null) {
        var lo = Math.min(state.selStart, state.selEnd);
        var hi = Math.max(state.selStart, state.selEnd);
        preset.pos = lo;
        if (hi > lo) preset.end_pos = hi;
        if (state.selSource && state.selSource !== "__REF__" && state.selSource !== "__ALL_VISIBLE__") {
          preset.sample = state.selSource;
        }
      }
      openFlagModal(preset);
    }
    if (el("addFlagBtn")) el("addFlagBtn").onclick = openCurrentPosFlagModal;
    if (el("panelAddFlagBtn")) el("panelAddFlagBtn").onclick = openCurrentPosFlagModal;
    if (el("flagFromSelBtn")) {
      el("flagFromSelBtn").onclick = function () {
        if (state.selStart == null || state.selEnd == null) return;
        openCurrentPosFlagModal();
      };
    }
    if (el("topFlagsBadge")) {
      el("topFlagsBadge").onclick = function () {
        var fp = el("flagsPanel");
        if (fp && typeof fp.scrollIntoView === "function") {
          try { fp.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {}
        }
      };
    }
    if (el("exportFlagsCsvBtn")) el("exportFlagsCsvBtn").onclick = downloadFlagsCsv;
    if (el("prevFlagBtn")) {
      el("prevFlagBtn").onclick = function () {
        if (state.flags.length === 0) return;
        state.activeFlagIdx = (state.activeFlagIdx - 1 + state.flags.length) % state.flags.length;
        jumpToFlag(state.flags[state.activeFlagIdx].id);
      };
    }
    if (el("nextFlagBtn")) {
      el("nextFlagBtn").onclick = function () {
        if (state.flags.length === 0) return;
        state.activeFlagIdx = (state.activeFlagIdx + 1) % state.flags.length;
        jumpToFlag(state.flags[state.activeFlagIdx].id);
      };
    }
    if (el("flagSearchInput")) {
      el("flagSearchInput").oninput = function (e) {
        state.flagSearch = e.target.value || "";
        renderFlagsPanel();
      };
    }
    var flagFilterBtns = document.querySelectorAll("button[data-flag-filter]");
    for (var ffi = 0; ffi < flagFilterBtns.length; ffi++) {
      flagFilterBtns[ffi].onclick = function (ev) {
        state.flagFilter = ev.currentTarget.getAttribute("data-flag-filter") || "all";
        var allF = document.querySelectorAll("button[data-flag-filter]");
        for (var k = 0; k < allF.length; k++) {
          allF[k].classList.toggle("active", allF[k].getAttribute("data-flag-filter") === state.flagFilter);
        }
        renderFlagsPanel();
      };
    }
    if (el("closeFlagModalBtn")) {
      el("closeFlagModalBtn").onclick = function () { el("flagModal").classList.add("hidden"); };
    }
    if (el("flagModal")) {
      el("flagModal").addEventListener("click", function (e) {
        if (e.target === el("flagModal")) el("flagModal").classList.add("hidden");
      });
    }
    if (el("saveFlagBtn")) {
      el("saveFlagBtn").onclick = function () {
        var posVal = Number(el("flagPosInput") && el("flagPosInput").value);
        if (isNaN(posVal) || posVal < 1) {
          if (el("flagModalStatus")) {
            el("flagModalStatus").className = "status-msg status-err";
            el("flagModalStatus").textContent = "Geçerli bir başlangıç pozisyonu girin.";
          }
          return;
        }
        var endRaw = String((el("flagEndPosInput") && el("flagEndPosInput").value) || "").trim();
        var endVal = endRaw ? Number(endRaw) : null;
        var payloadObj = {
          pos: Math.round(posVal),
          end_pos: (endVal != null && !isNaN(endVal) && endVal >= 1) ? Math.round(endVal) : null,
          status: (el("flagStatusSelect") && el("flagStatusSelect").value) || "note",
          label: String((el("flagLabelInput") && el("flagLabelInput").value) || "").trim(),
          sample: String((el("flagSampleSelect") && el("flagSampleSelect").value) || "").trim(),
          note: String((el("flagNoteInput") && el("flagNoteInput").value) || "").trim()
        };
        if (state.editingFlagId) {
          updateFlag(state.editingFlagId, payloadObj);
          showToast("Flag güncellendi \u2713", false);
        } else {
          addFlag(payloadObj);
          showToast("Flag eklendi \u2713", false);
        }
        state.editingFlagId = null;
        el("flagModal").classList.add("hidden");
      };
    }

    // Trace Info Modal
    el("traceInfoBtn").onclick = function () { openTraceInfoModal(state.selectedSample); };
    el("traceInfoSampleSelect").onchange = renderTraceInfoModal;
    el("copyFullFastaBtn").onclick = function () {
      var sn = el("traceInfoSampleSelect").value;
      if (!sn) return;
      var fasta = formatSelectionFasta(sn, 1, Math.max(1, getRefLength()), { includeIupac: true, rcView: state.rcView });
      copyTextWithFlash(fasta, el("copyFullFastaBtn"));
    };
    el("closeTraceInfoBtn").onclick = function () { el("traceInfoModal").classList.add("hidden"); };
    el("traceInfoModal").addEventListener("click", function (e) {
      if (e.target === el("traceInfoModal")) el("traceInfoModal").classList.add("hidden");
    });

    el("modeStackedBtn").onclick = function () {
      state.viewMode = "stacked";
      el("modeStackedBtn").classList.add("active");
      el("modeOverlayBtn").classList.remove("active");
      markDirty();
      renderChromatogram();
    };
    el("modeOverlayBtn").onclick = function () {
      state.viewMode = "overlay";
      el("modeOverlayBtn").classList.add("active");
      el("modeStackedBtn").classList.remove("active");
      markDirty();
      renderChromatogram();
    };
    el("rcViewBtn").onclick = function () {
      state.rcView = !state.rcView;
      markDirty();
      renderPosSelector(getFilteredRows());
      renderChromatogram();
    };
    el("showPhredChk").onchange = function (e) { state.showPhred = e.target.checked; markDirty(); renderChromatogram(); };
    el("showBaseNumChk").onchange = function (e) { state.showBaseNum = e.target.checked; markDirty(); renderChromatogram(); };
    el("showRefTrackChk").onchange = function (e) { state.showRefTrack = e.target.checked; markDirty(); renderChromatogram(); };

    if (el("coordModeSelect")) {
      el("coordModeSelect").onchange = function (e) {
        var v = e.target.value;
        state.coordMode = (v === "sample" || v === "region") ? v : "ref";
        markDirty();
        renderChromatogram();
      };
    }

    if (el("addRegionBtn")) {
      el("addRegionBtn").onclick = function () {
        var nameVal = String((el("regionNameInput") && el("regionNameInput").value) || "").trim();
        var typeVal = String((el("regionTypeSelect") && el("regionTypeSelect").value) || "Exon");
        var sVal = Number(el("regionStartInput") && el("regionStartInput").value);
        var eVal = Number(el("regionEndInput") && el("regionEndInput").value);
        var offVal = Number(el("regionOffsetInput") && el("regionOffsetInput").value);
        var frameRaw = Number(el("regionFrameSelect") && el("regionFrameSelect").value);
        var frameVal = (frameRaw === 2 || frameRaw === 3) ? frameRaw : 1;
        var strandVal = (el("regionStrandSelect") && el("regionStrandSelect").value === "-") ? "-" : "+";
        var refLen = getRefLength();
        if (isNaN(sVal) || isNaN(eVal) || sVal < 1 || eVal < 1) {
          setStudyStatus("Enter valid Start and End positions.", "status-err");
          return;
        }
        var lo = Math.round(Math.min(sVal, eVal));
        var hi = Math.round(Math.max(sVal, eVal));
        if (refLen > 0) {
          lo = Math.max(1, Math.min(refLen, lo));
          hi = Math.max(lo, Math.min(refLen, hi));
        }
        if (!nameVal) nameVal = typeVal + " " + (state.regions.length + 1);
        var rid = "reg_" + Date.now() + "_" + Math.floor(Math.random() * 10000);
        state.regions.push({
          id: rid,
          name: nameVal,
          type: typeVal,
          start: lo,
          end: hi,
          startNum: isNaN(offVal) ? 1 : Math.round(offVal),
          frame: frameVal,
          strand: strandVal
        });
        state.activeRegionId = rid;
        if (el("regionNameInput")) el("regionNameInput").value = "";
        markDirty();
        renderRegionBar();
        var rows = renderMatrix();
        renderPosSelector(rows);
        renderChromatogram();
        setStudyStatus("Bölge eklendi: " + nameVal + " (" + lo + "\u2013" + hi + ")", "status-ok");
      };
    }

    if (el("regionFromSelBtn")) {
      el("regionFromSelBtn").onclick = function () {
        if (state.selStart == null || state.selEnd == null) {
          setStudyStatus("Önce kromatogramda sürükleyerek bir aralık seçin.", "status-err");
          return;
        }
        var lo = Math.min(state.selStart, state.selEnd);
        var hi = Math.max(state.selStart, state.selEnd);
        if (el("regionStartInput")) el("regionStartInput").value = String(lo);
        if (el("regionEndInput")) el("regionEndInput").value = String(hi);
        if (el("regionNameInput") && !el("regionNameInput").value.trim()) {
          var t = (el("regionTypeSelect") && el("regionTypeSelect").value) || "Exon";
          el("regionNameInput").value = t + " " + (state.regions.length + 1);
        }
        setStudyStatus("Seçim aralığı aktarıldı: " + lo + "\u2013" + hi, "status-ok");
      };
    }

    if (el("activeRegionSelect")) {
      el("activeRegionSelect").onchange = function (e) {
        state.activeRegionId = e.target.value || "";
        if (!state.activeRegionId) state.filterByRegion = false;
        var act = getActiveRegion();
        if (act) state.selectedPos = clampPos(act.start);
        markDirty();
        renderRegionBar();
        var rows = renderMatrix();
        applyTrackPreset();
        renderPosSelector(rows);
        renderSampleToggles();
        renderChromatogram();
      };
    }

    if (el("filterByRegionChk")) {
      el("filterByRegionChk").onchange = function (e) {
        state.filterByRegion = !!e.target.checked && !!state.activeRegionId;
        markDirty();
        var rows = renderMatrix();
        applyTrackPreset();
        renderPosSelector(rows);
        renderSampleToggles();
        renderChromatogram();
      };
    }

    if (el("applyFocusBtn")) {
      el("applyFocusBtn").onclick = function () {
        var sVal = Number(el("focusStartInput") && el("focusStartInput").value);
        var eVal = Number(el("focusEndInput") && el("focusEndInput").value);
        if (isNaN(sVal) || isNaN(eVal) || sVal < 1 || eVal < 1) {
          setStudyStatus("Geçerli Focus Başlangıç ve Bitiş pozisyonu girin.", "status-err");
          return;
        }
        var lo = Math.round(Math.min(sVal, eVal));
        var hi = Math.round(Math.max(sVal, eVal));
        var matchLabel = "";
        for (var rfi = 0; rfi < state.regions.length; rfi++) {
          if (state.regions[rfi].start === lo && state.regions[rfi].end === hi) {
            matchLabel = state.regions[rfi].name;
            break;
          }
        }
        setFocusRange(lo, hi, matchLabel);
        setStudyStatus("\uD83C\uDFAF Focus aktif: " + lo + "\u2013" + hi, "status-ok");
      };
    }
    if (el("focusFromSelBtn")) {
      el("focusFromSelBtn").onclick = function () {
        if (state.selStart == null || state.selEnd == null) {
          setStudyStatus("Önce kromatogramda sürükleyerek bir aralık seçin.", "status-err");
          return;
        }
        var lo = Math.min(state.selStart, state.selEnd);
        var hi = Math.max(state.selStart, state.selEnd);
        if (el("focusStartInput")) el("focusStartInput").value = String(lo);
        if (el("focusEndInput")) el("focusEndInput").value = String(hi);
        setFocusRange(lo, hi, "Se\u00e7im");
        setStudyStatus("\uD83C\uDFAF Seçim Focuslandı: " + lo + "\u2013" + hi, "status-ok");
      };
    }
    if (el("clearFocusBtn")) {
      el("clearFocusBtn").onclick = function () {
        clearFocusRange();
        setStudyStatus("Focus kaldırıldı — tüm referans aktif.", "status-ok");
      };
    }
    ["focusStartInput", "focusEndInput"].forEach(function (fid) {
      var fEl = el(fid);
      if (fEl) {
        fEl.addEventListener("keydown", function (e) {
          if (e.key === "Enter") {
            e.preventDefault();
            if (el("applyFocusBtn")) el("applyFocusBtn").click();
          }
        });
      }
    });

    bindSliderNumberSync("xZoomSlider", "xZoomNum", 0.15, 4.0, 2, function (v) {
      state.xZoom = Number(v.toFixed(2));
      markDirty();
      renderChromatogram();
    });
    bindSliderNumberSync("yGainSlider", "yGainNum", 0.3, 4.0, 2, function (v) {
      state.yGain = Number(v.toFixed(2));
      markDirty();
      renderChromatogram();
    });
    el("resetViewBtn").onclick = function () {
      state.xZoom = 1.0;
      state.yGain = 1.0;
      state.rcView = false;
      state.autoScaleY = true;
      state.showPhred = true;
      state.showBaseNum = true;
      state.showRefTrack = true;
      state.channels = { A: true, C: true, G: true, T: true };
      el("xZoomSlider").value = "1.00";
      if (el("xZoomNum")) el("xZoomNum").value = "1.00";
      el("yGainSlider").value = "1.00";
      if (el("yGainNum")) el("yGainNum").value = "1.00";
      el("autoScaleYBtn").classList.add("active");
      el("showPhredChk").checked = true;
      el("showBaseNumChk").checked = true;
      el("showRefTrackChk").checked = true;
      var chBoxes2 = document.querySelectorAll("input[data-ch]");
      for (var k = 0; k < chBoxes2.length; k++) chBoxes2[k].checked = true;
      markDirty();
      renderPosSelector(getFilteredRows());
      renderChromatogram();
    };

    var chBoxes = document.querySelectorAll("input[data-ch]");
    for (var i = 0; i < chBoxes.length; i++) {
      chBoxes[i].onchange = function (evt) {
        state.channels[evt.target.getAttribute("data-ch")] = evt.target.checked;
        markDirty();
        renderChromatogram();
      };
    }

    el("exportSvgBtn").onclick = exportChromatogramSvg;
    el("exportPngBtn").onclick = exportChromatogramPng;

    // Keyboard navigation, Ctrl/Cmd+S save, Ctrl/Cmd+C selection copy, and Esc
    document.addEventListener("keydown", function (e) {
      var tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : "";
      if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === "s") {
        if (state.activeView === "workspace") {
          e.preventDefault();
          saveActiveStudy();
          return;
        }
      }
      if (e.key === "Escape") {
        var modalIds = ["flagModal", "editStudyMetaModal", "newStudyModal", "addAb1Modal", "traceInfoModal"];
        for (var mi = 0; mi < modalIds.length; mi++) {
          var mEl = el(modalIds[mi]);
          if (mEl && !mEl.classList.contains("hidden")) {
            mEl.classList.add("hidden");
            return;
          }
        }
        if (state.selStart != null) {
          state.selStart = null;
          state.selEnd = null;
          renderChromatogram();
          return;
        }
      }
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (state.activeView === "triage") {
        var kLow = String(e.key || "").toLowerCase();
        if (e.key === "ArrowLeft" || kLow === "a") {
          e.preventDefault();
          triggerAnimatedSwipe("left");
          return;
        }
        if (e.key === "ArrowRight" || kLow === "d") {
          e.preventDefault();
          triggerAnimatedSwipe("right");
          return;
        }
        if (kLow === "z" || e.key === "Backspace") {
          e.preventDefault();
          undoTriage();
          return;
        }
        if (e.key === "ArrowDown") {
          e.preventDefault();
          skipTriageCard();
          return;
        }
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && String(e.key).toLowerCase() === "f" && state.activeView === "workspace") {
        e.preventDefault();
        openCurrentPosFlagModal();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === "c" && state.selStart != null && state.selEnd != null) {
        var domSel = (typeof window.getSelection === "function" && window.getSelection()) ? String(window.getSelection()) : "";
        if (!domSel) {
          e.preventDefault();
          el("copySelSeqBtn").click();
          return;
        }
      }
      if (state.selectedPos == null) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        var stepL = e.shiftKey ? Math.max(10, getEffectiveHalfBp()) : 1;
        navigateToPos(state.selectedPos + (state.rcView ? stepL : -stepL), false);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        var stepR = e.shiftKey ? Math.max(10, getEffectiveHalfBp()) : 1;
        navigateToPos(state.selectedPos + (state.rcView ? -stepR : stepR), false);
      }
    });

    wireCanvasInteraction();

    window.addEventListener("resize", function () {
      renderChromatogram();
    });
  }

  var _toastTimer = null;
  function showToast(msg, isErr) {
    var box = el("toastBanner");
    if (!box) return;
    box.textContent = String(msg || "");
    box.className = "toast-bar" + (isErr ? " toast-err" : "");
    if (_toastTimer) clearTimeout(_toastTimer);
    _toastTimer = setTimeout(function () {
      box.classList.add("hidden");
    }, 2600);
  }

  function updateSaveBadge() {
    var b = el("saveStateBadge");
    if (!b) return;
    if (state.isDirty) {
      b.className = "save-badge save-badge-dirty";
      b.textContent = _t("study.unsaved");
    } else {
      b.className = "save-badge save-badge-saved";
      b.textContent = _t("study.saved");
    }
  }

  function setDirty(flag) {
    state.isDirty = !!flag;
    updateSaveBadge();
  }

  function markDirty() {
    if (!state.isDirty) setDirty(true);
  }

  function switchView(viewName) {
    var target = "workspace";
    if (viewName === "home" && SERVER_MODE && PROJECTS_ENABLED) target = "home";
    else if (viewName === "triage") target = "triage";
    else if (viewName === "confirm") target = "confirm";
    else target = "workspace";

    state.activeView = target;
    var isHome = target === "home";
    if (el("homeView")) el("homeView").classList.toggle("hidden", !isHome);
    if (el("appHeaderWrap")) el("appHeaderWrap").classList.toggle("hidden", isHome);
    if (el("workspaceView")) el("workspaceView").classList.toggle("hidden", target !== "workspace");
    if (el("triageView")) el("triageView").classList.toggle("hidden", target !== "triage");
    if (el("confirmView")) el("confirmView").classList.toggle("hidden", target !== "confirm");

    if (el("navWorkspaceBtn")) el("navWorkspaceBtn").classList.toggle("active", target === "workspace");
    if (el("navTriageBtn")) el("navTriageBtn").classList.toggle("active", target === "triage");
    if (el("navConfirmBtn")) el("navConfirmBtn").classList.toggle("active", target === "confirm");

    if (target === "home") {
      renderHomeGrid();
      refreshProjectsList();
    } else if (target === "triage") {
      renderStudyBar();
      updateNavBadges();
      renderTriageView();
    } else if (target === "confirm") {
      renderStudyBar();
      updateNavBadges();
      renderConfirmView();
    } else {
      renderStudyBar();
      updateNavBadges();
      renderChromatogram();
      if (typeof renderAaPanel === "function") renderAaPanel();
    }
  }

  // ---- 2-Stage Tinder SNP Triage & Final Confirmation Engine ----
  function getTriageState() {
    var decs = (state.triage && state.triage.decisions) || {};
    var copyDecs = {};
    var ks = Object.keys(decs);
    for (var i = 0; i < ks.length; i++) copyDecs[ks[i]] = Object.assign({}, decs[ks[i]]);
    return {
      decisions: copyDecs,
      history: (state.triage && Array.isArray(state.triage.history)) ? state.triage.history.slice() : []
    };
  }

  function getTriageSourceRows() {
    var rows = getFilteredRows();
    if (state.triageUseMotif && state.motifMatches && state.motifMatches.length > 0) {
      var out = [];
      for (var i = 0; i < rows.length; i++) {
        var rp = rows[i].ref_pos;
        var hit = false;
        for (var m = 0; m < state.motifMatches.length; m++) {
          if (rp >= state.motifMatches[m].start && rp <= state.motifMatches[m].end) { hit = true; break; }
        }
        if (hit) out.push(rows[i]);
      }
      return out;
    }
    return rows;
  }

  function getTriageQueue(opts) {
    var src = getTriageSourceRows();
    var decs = (state.triage && state.triage.decisions) || {};
    var showRev = (opts && opts.includeReviewed != null) ? !!opts.includeReviewed : !!state.triageShowReviewed;
    var list = [];
    for (var i = 0; i < src.length; i++) {
      var rp = src[i].ref_pos;
      if (showRev || !decs[String(rp)]) {
        list.push(src[i]);
      }
    }
    if (list.length > 1 && state.triageSkipCount > 0 && !(opts && opts.includeReviewed != null)) {
      var shift = state.triageSkipCount % list.length;
      list = list.slice(shift).concat(list.slice(0, shift));
    }
    return list;
  }

  function updateNavBadges() {
    var src = getTriageSourceRows();
    var decs = (state.triage && state.triage.decisions) || {};
    var unrev = 0;
    for (var i = 0; i < src.length; i++) {
      if (!decs[String(src[i].ref_pos)]) unrev++;
    }
    var rightCnt = 0;
    var confCnt = 0;
    var dKeys = Object.keys(decs);
    for (var j = 0; j < dKeys.length; j++) {
      var d = decs[dKeys[j]];
      if (!d) continue;
      if (d.swipe === "right") rightCnt++;
      if (d.confirm === "confirmed_snp") confCnt++;
    }
    if (el("triagePendingBadge")) el("triagePendingBadge").textContent = String(unrev);
    if (el("confirmCountBadge")) el("confirmCountBadge").textContent = confCnt > 0 ? (confCnt + "/" + rightCnt) : String(rightCnt);
  }

  function getTriageSamples(pos, scope) {
    var p = state.payload || {};
    var names = getFilteredSampleNames();
    if (names.length === 0) names = (p.sample_names || []).slice();
    var mode = (scope === "all" || scope === "variants" || scope === "rep") ? scope : (state.triageSampleScope || "all");
    var rowMap = getRowCallsMap(pos) || {};
    var metaByName = {};
    var sArr = p.samples || [];
    for (var mi = 0; mi < sArr.length; mi++) {
      if (sArr[mi] && sArr[mi].name) metaByName[sArr[mi].name] = sArr[mi];
    }

    var PRIORITY = { HOM_ALT: 0, HET: 1, INDEL: 2, REF: 3, LOW_QUAL: 4 };
    var covered = [];
    for (var i = 0; i < names.length; i++) {
      var sn = names[i];
      var vc = rowMap[sn] || null;
      var eff = vc ? evalCall(vc, state.minPhred, state.minRatio) : null;
      var isCov = false;
      if (vc) {
        isCov = vc.genotype_class !== "NO_COV" && (!eff || eff.genotype_class !== "NO_COV");
      } else {
        var sm = metaByName[sn];
        if (sm && sm.ref_start != null && sm.ref_end != null) {
          isCov = pos >= Number(sm.ref_start) && pos <= Number(sm.ref_end);
        } else {
          var ft = p.full_traces && p.full_traces[sn];
          isCov = !!(ft && ft.aligned && pos >= Number(ft.ref_start || 0) && pos <= Number(ft.ref_end || 0));
        }
      }
      if (!isCov) continue;
      var cls = eff ? eff.genotype_class : (vc ? vc.genotype_class : "REF");
      var rank = PRIORITY[cls] != null ? PRIORITY[cls] : 5;
      var secRatio = (vc && vc.secondary_ratio != null) ? Number(vc.secondary_ratio) : 0;
      var phred = (vc && vc.phred != null) ? Number(vc.phred) : 0;
      covered.push({ name: sn, cls: cls, rank: rank, secRatio: secRatio, phred: phred, origIdx: i });
    }

    // Priority sort: HOM_ALT -> HET (highest secondary_ratio first) -> INDEL -> REF -> LOW_QUAL
    covered.sort(function (a, b) {
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (a.cls === "HET" && b.cls === "HET" && b.secRatio !== a.secRatio) return b.secRatio - a.secRatio;
      if (b.phred !== a.phred) return b.phred - a.phred;
      return a.origIdx - b.origIdx;
    });

    if (mode === "all") {
      return covered.map(function (item) { return item.name; });
    }
    if (mode === "variants") {
      var vars = [];
      for (var vi = 0; vi < covered.length; vi++) {
        var c = covered[vi].cls;
        if (c === "HOM_ALT" || c === "HET" || c === "INDEL") vars.push(covered[vi].name);
      }
      return vars;
    }

    // "rep": compact 6-sample representative summary preserving priority order
    var limit = 6;
    if (covered.length <= limit) return covered.map(function (item) { return item.name; });
    var buckets = { HOM_ALT: [], HET: [], INDEL: [], REF: [], OTHER: [] };
    for (var bi = 0; bi < covered.length; bi++) {
      var bc = covered[bi].cls;
      if (buckets[bc]) buckets[bc].push(covered[bi].name);
      else buckets.OTHER.push(covered[bi].name);
    }
    var picked = [];
    var seen = {};
    function take(arr, n) {
      var taken = 0;
      for (var k = 0; k < arr.length && taken < n && picked.length < limit; k++) {
        if (!seen[arr[k]]) { seen[arr[k]] = true; picked.push(arr[k]); taken++; }
      }
    }
    take(buckets.HOM_ALT, 2);
    take(buckets.HET, 2);
    take(buckets.INDEL, 2);
    take(buckets.REF, 2);
    take(covered.map(function (it) { return it.name; }), limit);
    return picked;
  }

  function pickRepresentativeSamplesForPos(pos, maxTracks) {
    var rep = getTriageSamples(pos, "rep");
    return maxTracks ? rep.slice(0, maxTracks) : rep;
  }

  function renderMiniChromatogram(refCanvas, chromCanvas, targetPos, opts) {
    if (!chromCanvas || targetPos == null) return { displayedCount: 0, totalSamples: 0, sampleList: [] };
    var o = opts || {};
    var viewMode = o.viewMode || "stacked";
    var xZoom = Math.max(0.25, Math.min(3.0, Number(o.xZoom || 1.0)));
    var yGain = Math.max(0.4, Math.min(3.5, Number(o.yGain || 1.0)));
    var rcView = !!o.rcView;
    var scope = o.scope || "all";
    var p = state.payload || {};
    var filteredNames = getFilteredSampleNames();
    var totalSamples = filteredNames.length > 0 ? filteredNames.length : ((p.sample_names && p.sample_names.length) || 0);
    var sampleList = Array.isArray(o.sampleList) ? o.sampleList.slice() : getTriageSamples(targetPos, scope);

    var wrapW = (o.containerEl && o.containerEl.clientWidth) ? o.containerEl.clientWidth : 920;
    var cssWidth = Math.max(580, Math.floor(wrapW - 24));
    var padLeft = 18;
    var padRight = 18;
    var plotWidth = cssWidth - padLeft - padRight;
    var baseDpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));

    var bgColor = cssVar("--canvas-bg") || "#ffffff";
    var trackBg = cssVar("--canvas-track-bg") || "#f8fafc";
    var surfAlt = cssVar("--surface-alt") || "#f1f5f9";
    var borderColor = cssVar("--border") || "#cbd5e1";
    var textColor = cssVar("--text") || "#0f172a";
    var mutedColor = cssVar("--text-faint") || "#64748b";
    var guideColor = cssVar("--canvas-guide") || "#2563eb";
    var highlightColor = cssVar("--canvas-highlight") || "rgba(37,99,235,0.12)";
    var monoFont = cssVar("--font-mono") || "monospace";

    if (sampleList.length === 0) {
      if (refCanvas) {
        refCanvas.width = Math.round(cssWidth * baseDpr);
        refCanvas.height = Math.round(44 * baseDpr);
        refCanvas.style.width = cssWidth + "px";
        refCanvas.style.height = "44px";
        var rc0 = refCanvas.getContext("2d");
        rc0.setTransform(baseDpr, 0, 0, baseDpr, 0, 0);
        rc0.fillStyle = bgColor;
        rc0.fillRect(0, 0, cssWidth, 44);
      }
      chromCanvas.width = Math.round(cssWidth * baseDpr);
      chromCanvas.height = Math.round(92 * baseDpr);
      chromCanvas.style.width = cssWidth + "px";
      chromCanvas.style.height = "92px";
      var c0 = chromCanvas.getContext("2d");
      c0.setTransform(baseDpr, 0, 0, baseDpr, 0, 0);
      c0.fillStyle = bgColor;
      c0.fillRect(0, 0, cssWidth, 92);
      c0.fillStyle = mutedColor;
      c0.font = "12px " + monoFont;
      c0.textAlign = "center";
      c0.textBaseline = "middle";
      c0.fillText("Bu kapsamda g\u00f6sterilecek \u00f6rnek yok (T\u00fcm\u00fc sekmesine ge\u00e7in).", cssWidth / 2, 46);
      return { displayedCount: 0, totalSamples: totalSamples, sampleList: [] };
    }

    var prevRc = state.rcView;
    state.rcView = rcView;
    var baseHalf = Math.max(6, Number(state.windowBp || 15));
    var effHalf = Math.max(5, Math.min(45, Math.round(baseHalf / xZoom)));
    var winByS = {};
    var stepSamples = [];
    for (var s = 0; s < sampleList.length; s++) {
      var sn = sampleList[s];
      var w = applyRcTransform(sliceFullTraceWindow(sn, targetPos, effHalf));
      winByS[sn] = w;
      if (w && w.covered && w.bases && stepSamples.length < 300) {
        for (var k = 0; k < w.bases.length - 1; k++) {
          var dx = Math.abs(Number(w.bases[k + 1].x) - Number(w.bases[k].x));
          if (dx > 0 && dx < 40) stepSamples.push(dx);
        }
      }
    }
    state.rcView = prevRc;

    stepSamples.sort(function (a, b) { return a - b; });
    var medianStep = stepSamples.length > 0 ? stepSamples[Math.floor(stepSamples.length / 2)] : 12;
    var halfSpan = Math.max((effHalf + 0.8) * medianStep, 48);
    var domainMin = -halfSpan;
    var domainMax = halfSpan;
    var pxPerBp = plotWidth / Math.max(1, effHalf * 2 + 1);

    function xToPx(v) { return padLeft + ((v - domainMin) / (domainMax - domainMin)) * plotWidth; }
    var cPx = xToPx(0);
    var bandW = Math.max(8, Math.min(26, pxPerBp * 0.85));
    var tickStep = pxPerBp >= 34 ? 1 : (pxPerBp >= 14 ? 5 : 10);
    var showLetters = pxPerBp >= 7;

    // Render sticky Ref header canvas if provided
    if (refCanvas) {
      var refH = 54;
      refCanvas.width = Math.round(cssWidth * baseDpr);
      refCanvas.height = Math.round(refH * baseDpr);
      refCanvas.style.width = cssWidth + "px";
      refCanvas.style.height = refH + "px";
      var rctx = refCanvas.getContext("2d");
      rctx.setTransform(baseDpr, 0, 0, baseDpr, 0, 0);
      rctx.fillStyle = bgColor;
      rctx.fillRect(0, 0, cssWidth, refH);
      rctx.fillStyle = surfAlt;
      rctx.fillRect(padLeft, 2, plotWidth, refH - 4);
      rctx.strokeStyle = borderColor;
      rctx.strokeRect(padLeft, 2, plotWidth, refH - 4);
      rctx.fillStyle = highlightColor;
      rctx.fillRect(cPx - bandW / 2, 2, bandW, refH - 4);

      var refSeq = ((p.reference && p.reference.sequence) || "").toUpperCase();
      var refLen = getRefLength();
      var loP = Math.max(1, targetPos - effHalf);
      var hiP = Math.min(refLen || (targetPos + effHalf), targetPos + effHalf);
      rctx.textAlign = "center";
      rctx.textBaseline = "middle";
      for (var rp = loP; rp <= hiP; rp++) {
        var gx = xToPx((rp - targetPos) * medianStep * (rcView ? -1 : 1));
        if (gx < padLeft + 6 || gx > padLeft + plotWidth - 6) continue;
        var isFoc = rp === targetPos;
        if (isFoc || (rp % tickStep === 0 && Math.abs(gx - cPx) >= 22)) {
          rctx.fillStyle = isFoc ? guideColor : mutedColor;
          rctx.font = (isFoc ? "bold 10px " : "9px ") + monoFont;
          rctx.fillText(String(rp), gx, 16);
        }
        var chR = (rp >= 1 && rp <= refSeq.length) ? refSeq.charAt(rp - 1) : "";
        if (rcView && chR) chR = compBase(chR);
        if (chR && (showLetters || isFoc)) {
          rctx.fillStyle = getTraceColor(chR);
          rctx.font = (isFoc ? "bold 13px " : "bold 11px ") + monoFont;
          rctx.fillText(chR, gx, 36);
        }
      }
    }

    var rowCalls = getRowCallsMap(targetPos) || {};
    var chKeys = ["A", "C", "G", "T"];
    if (viewMode === "stacked") {
      var trH = 112;
      var trGap = 6;
      var cssH = sampleList.length * (trH + trGap) + 6;
      // Guard against browser max canvas backing-store limits on large panels (56-150+ samples)
      var chromDpr = Math.min(window.devicePixelRatio || 1, cssH > 7000 ? 1 : 2);
      if (chromDpr < 1) chromDpr = 1;
      if (cssH * chromDpr > 15000) {
        chromDpr = Math.max(0.5, 15000 / cssH);
      }
      chromCanvas.width = Math.round(cssWidth * chromDpr);
      chromCanvas.height = Math.round(cssH * chromDpr);
      chromCanvas.style.width = cssWidth + "px";
      chromCanvas.style.height = cssH + "px";
      var ctx = chromCanvas.getContext("2d");
      ctx.setTransform(chromDpr, 0, 0, chromDpr, 0, 0);
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, cssWidth, cssH);

      for (var i = 0; i < sampleList.length; i++) {
        var sname = sampleList[i];
        var wObj = winByS[sname];
        var vc = rowCalls[sname] || null;
        var eff = vc ? evalCall(vc, state.minPhred, state.minRatio) : null;
        var y0 = 2 + i * (trH + trGap);
        var hdrH = 22;

        ctx.fillStyle = trackBg;
        ctx.fillRect(padLeft, y0, plotWidth, trH);
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 1;
        ctx.strokeRect(padLeft, y0, plotWidth, trH);

        ctx.fillStyle = surfAlt;
        ctx.fillRect(padLeft + 1, y0 + 1, plotWidth - 2, hdrH);
        var lbl = (i + 1) + ". " + sname + " [" + ((wObj && wObj.strand === "-") ? "- RC" : "+ FWD") + "]";
        if (eff) lbl += " | " + eff.call + " (" + eff.genotype_class + ")";
        if (vc && vc.secondary_ratio > 0 && eff && eff.genotype_class === "HET") {
          lbl += " r=" + Number(vc.secondary_ratio).toFixed(2);
        }
        if (vc && vc.phred != null) lbl += " Q" + vc.phred;
        ctx.fillStyle = textColor;
        ctx.font = "bold 11px " + monoFont;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(lbl, padLeft + 8, y0 + hdrH / 2);

        ctx.fillStyle = highlightColor;
        ctx.fillRect(cPx - bandW / 2, y0 + hdrH, bandW, trH - hdrH);
        ctx.save();
        ctx.strokeStyle = guideColor;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(cPx, y0 + hdrH);
        ctx.lineTo(cPx, y0 + trH);
        ctx.stroke();
        ctx.restore();

        if (!wObj || !wObj.covered || !wObj.traces) continue;
        var bases = wObj.bases || [];
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (var bi = 0; bi < bases.length; bi++) {
          var bx = xToPx(Number(bases[bi].x));
          if (bx < padLeft + 5 || bx > padLeft + plotWidth - 5) continue;
          var isT = bases[bi].ref_pos === targetPos;
          if (showLetters || isT) {
            ctx.fillStyle = getTraceColor(bases[bi].base);
            ctx.font = (isT ? "bold 12px " : "bold 10px ") + monoFont;
            ctx.fillText(String(bases[bi].base || ""), bx, y0 + hdrH + 10);
          }
        }

        var tTop = y0 + hdrH + 19;
        var tBot = y0 + trH - 6;
        var tH = Math.max(30, tBot - tTop);
        var lMax = 1;
        for (var c1 = 0; c1 < chKeys.length; c1++) {
          var a1 = wObj.traces[chKeys[c1]] || [];
          for (var k1 = 0; k1 < a1.length; k1++) if (a1[k1] > lMax) lMax = a1[k1];
        }
        ctx.save();
        ctx.beginPath();
        ctx.rect(padLeft + 1, tTop, plotWidth - 2, tH + 2);
        ctx.clip();
        var xStart = Number(wObj.x_start || 0);
        for (var c2 = 0; c2 < chKeys.length; c2++) {
          var ch = chKeys[c2];
          var vals = wObj.traces[ch] || [];
          if (vals.length === 0) continue;
          ctx.strokeStyle = getTraceColor(ch);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          for (var vi = 0; vi < vals.length; vi++) {
            var px = xToPx(xStart + vi);
            var nrm = (vals[vi] / lMax) * yGain;
            var py = tBot - Math.min(nrm, 1.35) * (tH - 3);
            if (vi === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
        ctx.restore();
      }
    } else {
      var cssHOv = 260;
      chromCanvas.width = Math.round(cssWidth * baseDpr);
      chromCanvas.height = Math.round(cssHOv * baseDpr);
      chromCanvas.style.width = cssWidth + "px";
      chromCanvas.style.height = cssHOv + "px";
      var ctxOv = chromCanvas.getContext("2d");
      ctxOv.setTransform(baseDpr, 0, 0, baseDpr, 0, 0);
      ctxOv.fillStyle = bgColor;
      ctxOv.fillRect(0, 0, cssWidth, cssHOv);
      ctxOv.fillStyle = trackBg;
      ctxOv.fillRect(padLeft, 4, plotWidth, cssHOv - 10);
      ctxOv.strokeStyle = borderColor;
      ctxOv.strokeRect(padLeft, 4, plotWidth, cssHOv - 10);
      ctxOv.fillStyle = highlightColor;
      ctxOv.fillRect(cPx - bandW / 2, 4, bandW, cssHOv - 10);

      ctxOv.save();
      ctxOv.beginPath();
      ctxOv.rect(padLeft + 1, 8, plotWidth - 2, cssHOv - 18);
      ctxOv.clip();
      var dashes = [[], [7, 4], [3, 3], [9, 3, 2, 3]];
      // Draw reverse priority order so highest-priority variants sit crisply on top
      for (var si = sampleList.length - 1; si >= 0; si--) {
        var wO = winByS[sampleList[si]];
        if (!wO || !wO.covered || !wO.traces) continue;
        var sMax = 1;
        for (var c3 = 0; c3 < chKeys.length; c3++) {
          var a3 = wO.traces[chKeys[c3]] || [];
          for (var k3 = 0; k3 < a3.length; k3++) if (a3[k3] > sMax) sMax = a3[k3];
        }
        ctxOv.globalAlpha = sampleList.length > 10
          ? (si < 4 ? 0.72 : 0.25)
          : Math.max(0.45, 0.9 - si * 0.08);
        ctxOv.setLineDash(sampleList.length > 10 ? [] : dashes[si % dashes.length]);
        ctxOv.lineWidth = si === 0 ? 2 : (sampleList.length > 10 ? 1.1 : 1.4);
        var x0O = Number(wO.x_start || 0);
        for (var c4 = 0; c4 < chKeys.length; c4++) {
          var ck = chKeys[c4];
          var vv = wO.traces[ck] || [];
          if (vv.length === 0) continue;
          ctxOv.strokeStyle = getTraceColor(ck);
          ctxOv.beginPath();
          for (var v2 = 0; v2 < vv.length; v2++) {
            var px2 = xToPx(x0O + v2);
            var n2 = (vv[v2] / sMax) * yGain;
            var py2 = (cssHOv - 12) - Math.min(n2, 1.35) * (cssHOv - 28);
            if (v2 === 0) ctxOv.moveTo(px2, py2);
            else ctxOv.lineTo(px2, py2);
          }
          ctxOv.stroke();
        }
      }
      ctxOv.restore();
    }
    return { displayedCount: sampleList.length, totalSamples: totalSamples, sampleList: sampleList };
  }

  function swipeTriage(direction, optPos) {
    var dir = direction === "right" ? "right" : "left";
    var targetPos = null;
    if (optPos != null && !isNaN(Number(optPos))) {
      targetPos = Math.round(Number(optPos));
    } else {
      var q = getTriageQueue();
      if (q.length === 0) return null;
      targetPos = q[0].ref_pos;
    }
    var key = String(targetPos);
    var prev = state.triage.decisions[key] || null;
    state.triage.history.push({ pos: targetPos, prevDecision: prev ? Object.assign({}, prev) : null });
    if (state.triage.history.length > 200) state.triage.history.shift();
    var nextDec = {
      swipe: dir,
      confirm: (dir === "right" && prev && prev.swipe === "right" && prev.confirm) ? prev.confirm : "pending",
      note: (prev && prev.note) || "",
      updated_at: new Date().toISOString()
    };
    state.triage.decisions[key] = nextDec;
    if (state.triageShowReviewed) state.triageSkipCount++;
    autoSaveFlagsToServer();
    updateNavBadges();
    renderTriageView();
    if (state.activeView === "confirm") renderConfirmView();
    return Object.assign({ pos: targetPos, ref_pos: targetPos }, nextDec);
  }

  function undoTriage() {
    if (!state.triage || !Array.isArray(state.triage.history) || state.triage.history.length === 0) return null;
    var last = state.triage.history.pop();
    var key = String(last.pos);
    if (last.prevDecision) {
      state.triage.decisions[key] = Object.assign({}, last.prevDecision);
    } else {
      delete state.triage.decisions[key];
    }
    state.triageSkipCount = 0;
    autoSaveFlagsToServer();
    updateNavBadges();
    renderTriageView();
    if (state.activeView === "confirm") renderConfirmView();
    showToast("Son karar geri al\u0131nd\u0131 (Pos " + last.pos + ").", false);
    return { pos: last.pos, restored: last.prevDecision };
  }

  function skipTriageCard() {
    state.triageSkipCount++;
    renderTriageView();
  }

  function confirmTriage(pos, status, note) {
    var pNum = Math.round(Number(pos));
    if (isNaN(pNum) || pNum < 1) return null;
    var validSt = (status === "confirmed_snp" || status === "rejected_artifact" || status === "pending") ? status : "pending";
    var key = String(pNum);
    var cur = state.triage.decisions[key] || { swipe: "right", confirm: "pending", note: "", updated_at: "" };
    var next = {
      swipe: validSt === "confirmed_snp" ? "right" : (cur.swipe || "right"),
      confirm: validSt,
      note: note !== undefined ? String(note) : (cur.note || ""),
      updated_at: new Date().toISOString()
    };
    state.triage.decisions[key] = next;

    // Auto-sync a matching confirmed Flag when confirmed as a real SNP
    if (validSt === "confirmed_snp") {
      var existingF = getFlagsAtPos(pNum);
      var matchF = null;
      for (var fi = 0; fi < existingF.length; fi++) {
        if (existingF[fi].pos === pNum && existingF[fi].end_pos == null) { matchF = existingF[fi]; break; }
      }
      if (matchF) {
        matchF.status = "confirmed";
        if (next.note && !matchF.note) matchF.note = next.note;
      } else {
        addFlag({
          pos: pNum,
          status: "confirmed",
          label: "Onayl\u0131 SNP",
          note: next.note || "Teyit listesinden onayland\u0131"
        }, true);
      }
    }

    autoSaveFlagsToServer();
    updateNavBadges();
    renderConfirmView();
    renderFlagsPanel();
    renderMatrix();
    if (state.activeView === "triage") renderTriageView();
    return Object.assign({ pos: pNum }, next);
  }

  function triggerAnimatedSwipe(dir) {
    var card = el("triageCard");
    var q = getTriageQueue();
    if (!card || q.length === 0) { swipeTriage(dir); return; }
    card.classList.remove("dragging");
    card.style.transform = "";
    card.classList.add(dir === "right" ? "fly-right" : "fly-left");
    setTimeout(function () {
      card.classList.remove("fly-right", "fly-left");
      if (el("triageStampRight")) el("triageStampRight").style.opacity = "0";
      if (el("triageStampLeft")) el("triageStampLeft").style.opacity = "0";
      swipeTriage(dir);
    }, 180);
  }

  function buildSegBadgesHtml(row) {
    var out = "";
    if (row.segregation_status === "ALL_3_GENOTYPES") out += '<span class="badge badge-3geno">3-Geno</span> ';
    else if (row.segregation_status === "FIXED_ALT") out += '<span class="badge badge-fixed">Fixed</span> ';
    else if (row.segregation_status === "HOM_ALT_CONFIRMED") out += '<span class="badge badge-hom">Hom-Alt</span> ';
    else if (row.validation_flag === "SUSPECT_HET_EXCESS") out += '<span class="badge badge-hwe">HWE!</span> ';
    else if (row.segregation_status === "HET_ONLY") out += '<span class="badge badge-het">Het-Only</span> ';
    if (row.indel_count > 0) {
      var iCls = row.indel_type === "DEL" ? "badge-del" : (row.indel_type === "INS" ? "badge-ins" : "badge-indel");
      out += '<span class="badge ' + iCls + '">' + escapeHtml(row.indel_type || "INDEL") + (row.meaningful_indel === "YES" ? "!" : "") + '</span> ';
    }
    if (row.indel_count > 0 && row.homopolymer_run >= 4 && row.homopolymer_base) {
      out += '<span class="badge badge-poly">Poly-' + escapeHtml(row.homopolymer_base) + '\u00d7' + row.homopolymer_run + '</span> ';
    }
    return out;
  }

  function renderTriageView() {
    var src = getTriageSourceRows();
    var q = getTriageQueue();
    var decs = (state.triage && state.triage.decisions) || {};
    var rightCnt = 0, leftCnt = 0, revCnt = 0;
    for (var i = 0; i < src.length; i++) {
      var d = decs[String(src[i].ref_pos)];
      if (d) {
        revCnt++;
        if (d.swipe === "right") rightCnt++;
        else if (d.swipe === "left") leftCnt++;
      }
    }

    var b = getActiveBounds();
    var sumParts = ["Q\u2265" + state.minPhred, "Ratio\u2265" + Number(state.minRatio).toFixed(2)];
    if (state.segFilter && state.segFilter !== "all") sumParts.push("Seg:" + state.segFilter);
    if (b.focused) sumParts.push("Focus:" + b.lo + "\u2013" + b.hi);
    if (state.filterByRegion && state.activeRegionId) {
      var ar = getActiveRegion();
      if (ar) sumParts.push("B\u00f6lge:" + ar.name);
    }
    if (state.triageUseMotif && state.motifQuery) sumParts.push("Motif:" + state.motifQuery);
    if (el("triageFilterSummary")) el("triageFilterSummary").textContent = "Filtre: " + sumParts.join(" \u00b7 ") + " (" + src.length + " aday)";

    if (el("triageMotifToggleWrap")) {
      el("triageMotifToggleWrap").classList.toggle("hidden", !(state.motifMatches && state.motifMatches.length > 0));
    }
    if (el("triageUseMotifChk")) el("triageUseMotifChk").checked = !!state.triageUseMotif;
    if (el("triageModeUnreviewedBtn")) el("triageModeUnreviewedBtn").classList.toggle("active", !state.triageShowReviewed);
    if (el("triageModeAllBtn")) el("triageModeAllBtn").classList.toggle("active", !!state.triageShowReviewed);

    if (el("triageProgressText")) {
      el("triageProgressText").textContent = revCnt + " / " + src.length + " incelendi \u00b7 Sa\u011fa: " + rightCnt + " \u00b7 Sola: " + leftCnt;
    }
    if (el("triageProgressBar")) {
      var pct = src.length > 0 ? Math.round((revCnt / src.length) * 100) : 0;
      el("triageProgressBar").style.width = pct + "%";
    }
    if (el("swipeUndoBtn")) {
      el("swipeUndoBtn").disabled = !(state.triage && state.triage.history && state.triage.history.length > 0);
    }

    var cardEl = el("triageCard");
    var emptyEl = el("triageEmptyCard");
    if (q.length === 0) {
      if (cardEl) cardEl.classList.add("hidden");
      if (emptyEl) {
        emptyEl.classList.remove("hidden");
        if (el("triageEmptyTitle")) {
          el("triageEmptyTitle").textContent = src.length === 0 ? "Filtreye Uyan Aday Yok" : "\uD83C\uDF89 T\u00fcm\u00fc \u0130ncelendi!";
        }
        if (el("triageEmptyDesc")) {
          el("triageEmptyDesc").textContent = src.length === 0
            ? "\u00c7al\u0131\u015fma Alan\u0131ndaki filtreleri geni\u015fletin veya Focus/B\u00f6lge ayarlar\u0131n\u0131 kontrol edin."
            : (src.length + " aday\u0131n tamam\u0131 tarand\u0131. Sa\u011fa kayd\u0131r\u0131lan (Teyit Listesi): " + rightCnt + " \u00b7 Sola elenen: " + leftCnt);
        }
        if (el("triageGoConfirmBtn")) {
          el("triageGoConfirmBtn").textContent = "\u2705 Teyit Sayfas\u0131na Git (" + rightCnt + " Aday)";
        }
      }
      return;
    }

    if (cardEl) cardEl.classList.remove("hidden");
    if (emptyEl) emptyEl.classList.add("hidden");

    var cur = q[0];
    var names = getFilteredSampleNames();
    var stats = computeRowDistAndMaf(cur, names);
    var regTag = cur.region_name
      ? (' <span class="region-badge region-pill-' + escapeHtml(cur.region_type || "Custom") + '">' + escapeHtml(cur.region_name) + ' #' + cur.region_pos + '</span>')
      : "";
    var curDec = decs[String(cur.ref_pos)];
    var prevTag = curDec
      ? (' <span class="badge ' + (curDec.swipe === "right" ? "badge-plus" : "badge-low") + '">\u00d6nceki: ' + (curDec.swipe === "right" ? "Sa\u011fa" : "Sola") + '</span>')
      : "";

    var triageAnn = getRowAnnotation(cur, names);
    var triageAaTag = triageAnn ? (" " + renderAaBadgeHtml(triageAnn)) : "";
    var triageFrTag = hasFrPairs() ? (" " + renderFrPillHtml(getFrStatusForPos(cur.ref_pos, cur))) : "";

    if (el("triageCardMeta")) {
      el("triageCardMeta").innerHTML = '<strong style="font-size:17px;font-family:var(--font-mono);">Pos ' + cur.ref_pos + '</strong>'
        + ' <span class="badge badge-ref">Ref: ' + escapeHtml(cur.ref_base) + '</span>'
        + regTag + triageAaTag + triageFrTag + ' ' + buildSegBadgesHtml(cur)
        + ' <span class="track-count-pill">MAF: ' + stats.mafPct.toFixed(1) + '%</span>'
        + prevTag;
    }
    if (el("triageGenotypeSummary")) {
      el("triageGenotypeSummary").textContent = (stats.distStr || "No diploid calls") + " (Kalan: " + q.length + ")";
    }
    if (el("triageOpenWorkspaceBtn")) {
      el("triageOpenWorkspaceBtn").onclick = function () {
        state.selectedPos = clampPos(cur.ref_pos);
        switchView("workspace");
        navigateToPos(cur.ref_pos, false);
      };
    }

    var scopeBtns = document.querySelectorAll("#triageSampleScope button[data-triage-scope]");
    for (var sb = 0; sb < scopeBtns.length; sb++) {
      scopeBtns[sb].classList.toggle("active", scopeBtns[sb].getAttribute("data-triage-scope") === (state.triageSampleScope || "all"));
    }
    var scrollEl = el("triageChromScroll");
    if (scrollEl && state.lastTriagePos !== cur.ref_pos) {
      scrollEl.scrollTop = 0;
      state.lastTriagePos = cur.ref_pos;
    }

    var renderRes = renderMiniChromatogram(el("triageRefCanvas"), el("triageChromCanvas"), cur.ref_pos, {
      viewMode: state.triageViewMode,
      xZoom: state.triageXZoom,
      yGain: state.triageYGain,
      rcView: state.triageRcView,
      scope: state.triageSampleScope || "all",
      containerEl: scrollEl
    });
    if (el("triageSampleCountLabel")) {
      var scopeHint = state.triageSampleScope === "variants"
        ? "Sadece varyantlar"
        : (state.triageSampleScope === "rep" ? "Temsili \u00f6zet" : "\u00d6nce varyantlar");
      el("triageSampleCountLabel").textContent = renderRes.displayedCount + " / " + renderRes.totalSamples + " \u00f6rnek \u00b7 " + scopeHint;
    }
  }

  function renderConfirmView() {
    var decs = (state.triage && state.triage.decisions) || {};
    var allRows = (state.payload && state.payload.matrix) || [];
    var names = getFilteredSampleNames();
    var filteredMap = {};
    var fRows = getFilteredRows();
    for (var fi = 0; fi < fRows.length; fi++) filteredMap[fRows[fi].ref_pos] = fRows[fi];

    // Also evaluate any triaged locus even if current filters hide it
    function getRowForPos(pos) {
      if (filteredMap[pos]) return filteredMap[pos];
      for (var i = 0; i < allRows.length; i++) {
        if (allRows[i].ref_pos === pos) {
          var r = allRows[i];
          var evs = {};
          var refC = 0, hetC = 0, homC = 0, indC = 0;
          for (var j = 0; j < names.length; j++) {
            var ev = evalCall(r.calls && r.calls[names[j]], state.minPhred, state.minRatio);
            evs[names[j]] = { raw: r.calls && r.calls[names[j]], eff: ev };
            if (ev.genotype_class === "REF") refC++;
            else if (ev.genotype_class === "HET") hetC++;
            else if (ev.genotype_class === "HOM_ALT") homC++;
            else if (ev.genotype_class === "INDEL") indC++;
          }
          var rg = getRegionForPos(pos);
          return {
            ref_pos: pos,
            ref_base: r.ref_base,
            region_name: rg ? rg.name : "",
            region_type: rg ? rg.type : "",
            region_pos: rg ? rg.localPos : null,
            ref_hom_count: refC, het_count: hetC, hom_alt_count: homC, indel_count: indC,
            segregation_status: (refC > 0 && hetC > 0 && homC > 0) ? "ALL_3_GENOTYPES" : (homC > 0 ? "HOM_ALT_CONFIRMED" : (hetC > 0 ? "HET_ONLY" : "INDEL")),
            validation_flag: "OK",
            evalCalls: evs
          };
        }
      }
      return null;
    }

    var rightTotal = 0, confSnps = 0, rejArts = 0, pendCnt = 0, leftTotal = 0;
    var items = [];
    var dKeys = Object.keys(decs).map(Number).filter(function (n) { return !isNaN(n); }).sort(function (a, b) { return a - b; });
    for (var k = 0; k < dKeys.length; k++) {
      var pos = dKeys[k];
      var dec = decs[String(pos)];
      if (!dec) continue;
      if (dec.swipe === "right") {
        rightTotal++;
        if (dec.confirm === "confirmed_snp") confSnps++;
        else if (dec.confirm === "rejected_artifact") rejArts++;
        else pendCnt++;
      } else if (dec.swipe === "left") {
        leftTotal++;
      }
      var tab = state.confirmFilter || "right";
      var include = false;
      if (tab === "right") include = dec.swipe === "right";
      else if (tab === "confirmed_snp") include = dec.confirm === "confirmed_snp";
      else if (tab === "rejected_artifact") include = dec.swipe === "right" && dec.confirm === "rejected_artifact";
      else if (tab === "left") include = dec.swipe === "left";
      if (include) items.push({ pos: pos, dec: dec, row: getRowForPos(pos) });
    }

    if (el("confirmKpiGrid")) {
      var kCards = [
        { label: "Sa\u011fa Kayd\u0131r\u0131lan", val: String(rightTotal), sub: "Teyit kuyru\u011fu" },
        { label: "\u2705 Ger\u00e7ek SNP", val: String(confSnps), sub: "Kesin onayl\u0131 SNP" },
        { label: "\u274c Artefakt", val: String(rejArts), sub: "Teyitte reddedilen" },
        { label: "\u23f3 Teyit Bekleyen", val: String(pendCnt), sub: "Son karar bekliyor (Sola: " + leftTotal + ")" }
      ];
      var kh = "";
      for (var kc = 0; kc < kCards.length; kc++) {
        kh += '<div class="kpi"><div class="kpi-label">' + escapeHtml(kCards[kc].label) + '</div><div class="kpi-value">' + escapeHtml(kCards[kc].val) + '</div><div class="kpi-sub">' + escapeHtml(kCards[kc].sub) + '</div></div>';
      }
      el("confirmKpiGrid").innerHTML = kh;
    }

    if (el("confirmListCount")) el("confirmListCount").textContent = items.length + " aday";
    var listEl = el("confirmList");
    if (!listEl) return;

    if (items.length === 0) {
      listEl.innerHTML = '<div class="empty-state">Bu sekmede hen\u00fcz aday yok. <strong>\uD83C\uDCCF H\u0131zl\u0131 Tarama (Swipe)</strong> sayfas\u0131ndan adaylar\u0131 sa\u011fa kayd\u0131rarak buraya ekleyin.</div>';
      return;
    }

    var html = "";
    for (var idx = 0; idx < items.length; idx++) {
      var it = items[idx];
      var r = it.row;
      var d = it.dec;
      var stats = r ? computeRowDistAndMaf(r, names) : { distStr: "", mafPct: 0 };
      var cardCls = d.swipe === "left" ? "conf-left" : ("conf-" + (d.confirm || "pending"));
      var regHtml = (r && r.region_name) ? (' <span class="region-badge region-pill-' + escapeHtml(r.region_type || "Custom") + '">' + escapeHtml(r.region_name) + ' #' + r.region_pos + '</span>') : "";
      var segHtml = r ? buildSegBadgesHtml(r) : "";
      var isExp = !!state.confirmExpandedPos[it.pos];

      html += '<article class="confirm-card ' + cardCls + '" data-conf-pos="' + it.pos + '">'
        + '<div class="confirm-card-top">'
        + '<div class="chrom-group">'
        + '<strong style="font-size:15px;font-family:var(--font-mono);">Pos ' + it.pos + '</strong>'
        + (r ? (' <span class="badge badge-ref">Ref: ' + escapeHtml(r.ref_base) + '</span>') : "")
        + regHtml + ' ' + segHtml
        + ' <span class="track-count-pill">MAF: ' + stats.mafPct.toFixed(1) + '%</span>'
        + '<span style="font-family:var(--font-mono);font-size:11px;color:var(--text-muted);">' + escapeHtml(stats.distStr) + '</span>'
        + '</div>'
        + '<div class="confirm-toggle-group">'
        + (d.swipe === "left"
          ? ('<button type="button" class="btn btn-sm btn-primary" data-conf-act="move_right" data-cpos="' + it.pos + '">&rarr; Teyit Listesine Al</button>')
          : ('<span style="font-size:11px;font-weight:700;color:var(--text-muted);">Ger\u00e7ek bir SNP mi?</span>'
            + '<button type="button" class="btn btn-sm btn-confirm-snp' + (d.confirm === "confirmed_snp" ? " active" : "") + '" data-conf-act="confirmed_snp" data-cpos="' + it.pos + '">\u2705 Ger\u00e7ek SNP (Teyit Et)</button>'
            + '<button type="button" class="btn btn-sm btn-confirm-art' + (d.confirm === "rejected_artifact" ? " active" : "") + '" data-conf-act="rejected_artifact" data-cpos="' + it.pos + '">\u274c Artefakt (Reddet)</button>'
            + '<button type="button" class="btn btn-sm btn-confirm-pend' + ((!d.confirm || d.confirm === "pending") ? " active" : "") + '" data-conf-act="pending" data-cpos="' + it.pos + '">\u23f3 Beklemede</button>'))
        + '</div>'
        + '</div>'
        + '<div class="chrom-group" style="justify-content:space-between;">'
        + '<input type="text" class="mini-input" data-conf-note="' + it.pos + '" value="' + escapeHtml(d.note || "") + '" placeholder="Teyit notu ekle (otomatik kaydedilir)..." style="flex:1;min-width:220px;font-family:var(--font-sans);">'
        + '<div class="chrom-group">'
        + '<button type="button" class="btn btn-sm" data-conf-act="preview" data-cpos="' + it.pos + '">' + (isExp ? "Kromatogram\u0131 Gizle" : "\uD83D\uDC41 Kromatogram\u0131 G\u00f6ster") + '</button>'
        + '<button type="button" class="btn btn-sm" data-conf-act="open_ws" data-cpos="' + it.pos + '">\uD83D\uDCCA \u00c7al\u0131\u015fma Alan\u0131nda A\u00e7</button>'
        + '<button type="button" class="btn btn-sm" data-conf-act="remove" data-cpos="' + it.pos + '" title="Karar\u0131 sil ve tekrar incelenmemi\u015f yap">\u21a9 Listeden \u00c7\u0131kar</button>'
        + '</div>'
        + '</div>'
        + '<div class="confirm-preview-box' + (isExp ? "" : " hidden") + '" id="confirmPrevBox_' + it.pos + '">'
        + '<div class="confirm-preview-bar">'
        + '<div class="segmented" role="group" aria-label="Teyit \u00d6rnek Kapsam\u0131">'
        + '<button type="button" class="' + ((state.confirmChromScope || "all") === "all" ? "active" : "") + '" data-conf-scope="all">T\u00fcm\u00fc</button>'
        + '<button type="button" class="' + (state.confirmChromScope === "variants" ? "active" : "") + '" data-conf-scope="variants">Varyantlar</button>'
        + '<button type="button" class="' + (state.confirmChromScope === "rep" ? "active" : "") + '" data-conf-scope="rep">Temsili</button>'
        + '</div>'
        + '<span class="track-count-pill" id="confirmPrevCount_' + it.pos + '"></span>'
        + '</div>'
        + '<div class="confirm-preview-scroll" id="confirmPrevScroll_' + it.pos + '">'
        + '<div class="triage-sticky-ref"><canvas id="confirmPrevRef_' + it.pos + '" style="display:block;"></canvas></div>'
        + '<canvas id="confirmPrevChrom_' + it.pos + '" style="display:block;margin-top:4px;"></canvas>'
        + '</div>'
        + '</div>'
        + '</article>';
    }
    listEl.innerHTML = html;

    // Render any expanded inline previews (defaulting to ALL covered samples, variants-first)
    for (var ex = 0; ex < items.length; ex++) {
      var ep = items[ex].pos;
      if (state.confirmExpandedPos[ep]) {
        var cRes = renderMiniChromatogram(el("confirmPrevRef_" + ep), el("confirmPrevChrom_" + ep), ep, {
          viewMode: "stacked",
          xZoom: 1.0,
          yGain: 1.0,
          rcView: state.rcView,
          scope: state.confirmChromScope || "all",
          containerEl: el("confirmPrevScroll_" + ep)
        });
        var cntEl = el("confirmPrevCount_" + ep);
        if (cntEl) {
          var cHint = state.confirmChromScope === "variants"
            ? "Sadece varyantlar"
            : (state.confirmChromScope === "rep" ? "Temsili \u00f6zet" : "\u00d6nce varyantlar");
          cntEl.textContent = cRes.displayedCount + " / " + cRes.totalSamples + " \u00f6rnek \u00b7 " + cHint;
        }
      }
    }

    var csBtns = listEl.querySelectorAll("button[data-conf-scope]");
    for (var cs = 0; cs < csBtns.length; cs++) {
      csBtns[cs].onclick = function (ev) {
        var sc = ev.currentTarget.getAttribute("data-conf-scope") || "all";
        state.confirmChromScope = sc;
        renderConfirmView();
      };
    }

    var cBtns = listEl.querySelectorAll("button[data-conf-act]");
    for (var cb = 0; cb < cBtns.length; cb++) {
      cBtns[cb].onclick = function (ev) {
        var act = ev.currentTarget.getAttribute("data-conf-act");
        var cpos = Number(ev.currentTarget.getAttribute("data-cpos"));
        if (act === "confirmed_snp" || act === "rejected_artifact" || act === "pending") {
          confirmTriage(cpos, act);
        } else if (act === "move_right") {
          confirmTriage(cpos, "pending");
          state.triage.decisions[String(cpos)].swipe = "right";
          autoSaveFlagsToServer();
          updateNavBadges();
          renderConfirmView();
        } else if (act === "preview") {
          state.confirmExpandedPos[cpos] = !state.confirmExpandedPos[cpos];
          renderConfirmView();
        } else if (act === "open_ws") {
          var bnd = getActiveBounds();
          if (bnd.focused && (cpos < bnd.lo || cpos > bnd.hi)) clearFocusRange(true);
          state.selectedPos = clampPos(cpos);
          switchView("workspace");
          navigateToPos(cpos, false);
        } else if (act === "remove") {
          delete state.triage.decisions[String(cpos)];
          delete state.confirmExpandedPos[cpos];
          autoSaveFlagsToServer();
          updateNavBadges();
          renderConfirmView();
        }
      };
    }

    var nInputs = listEl.querySelectorAll("input[data-conf-note]");
    for (var ni = 0; ni < nInputs.length; ni++) {
      nInputs[ni].onchange = function (ev) {
        var cpos = Number(ev.target.getAttribute("data-conf-note"));
        var curD = state.triage.decisions[String(cpos)];
        if (curD) confirmTriage(cpos, curD.confirm || "pending", ev.target.value);
      };
    }
  }

  function setupTriageAndConfirmUi() {
    if (el("navWorkspaceBtn")) el("navWorkspaceBtn").onclick = function () { switchView("workspace"); };
    if (el("navTriageBtn")) el("navTriageBtn").onclick = function () { switchView("triage"); };
    if (el("navConfirmBtn")) el("navConfirmBtn").onclick = function () { switchView("confirm"); };

    if (el("swipeLeftBtn")) el("swipeLeftBtn").onclick = function () { triggerAnimatedSwipe("left"); };
    if (el("swipeRightBtn")) el("swipeRightBtn").onclick = function () { triggerAnimatedSwipe("right"); };
    if (el("swipeUndoBtn")) el("swipeUndoBtn").onclick = undoTriage;
    if (el("swipeSkipBtn")) el("swipeSkipBtn").onclick = skipTriageCard;

    if (el("triageUseMotifChk")) {
      el("triageUseMotifChk").onchange = function (e) {
        state.triageUseMotif = !!e.target.checked;
        state.triageSkipCount = 0;
        updateNavBadges();
        renderTriageView();
      };
    }
    if (el("triageModeUnreviewedBtn")) {
      el("triageModeUnreviewedBtn").onclick = function () {
        state.triageShowReviewed = false;
        state.triageSkipCount = 0;
        renderTriageView();
      };
    }
    if (el("triageModeAllBtn")) {
      el("triageModeAllBtn").onclick = function () {
        state.triageShowReviewed = true;
        state.triageSkipCount = 0;
        renderTriageView();
      };
    }
    if (el("triageStackedBtn")) {
      el("triageStackedBtn").onclick = function () {
        state.triageViewMode = "stacked";
        el("triageStackedBtn").classList.add("active");
        if (el("triageOverlayBtn")) el("triageOverlayBtn").classList.remove("active");
        renderTriageView();
      };
    }
    if (el("triageOverlayBtn")) {
      el("triageOverlayBtn").onclick = function () {
        state.triageViewMode = "overlay";
        el("triageOverlayBtn").classList.add("active");
        if (el("triageStackedBtn")) el("triageStackedBtn").classList.remove("active");
        renderTriageView();
      };
    }
    if (el("triageRcBtn")) {
      el("triageRcBtn").onclick = function () {
        state.triageRcView = !state.triageRcView;
        el("triageRcBtn").classList.toggle("active", state.triageRcView);
        renderTriageView();
      };
    }
    if (el("triageXZoom")) {
      el("triageXZoom").oninput = function (e) {
        state.triageXZoom = Number(e.target.value) || 1.0;
        if (el("triageXZoomVal")) el("triageXZoomVal").textContent = state.triageXZoom.toFixed(2) + "x";
        renderTriageView();
      };
    }
    if (el("triageYGain")) {
      el("triageYGain").oninput = function (e) {
        state.triageYGain = Number(e.target.value) || 1.0;
        if (el("triageYGainVal")) el("triageYGainVal").textContent = state.triageYGain.toFixed(2) + "x";
        renderTriageView();
      };
    }
    if (el("triageGoConfirmBtn")) el("triageGoConfirmBtn").onclick = function () { switchView("confirm"); };
    if (el("triageReviewAgainBtn")) {
      el("triageReviewAgainBtn").onclick = function () {
        state.triageShowReviewed = true;
        state.triageSkipCount = 0;
        renderTriageView();
      };
    }
    if (el("triageResetDeckBtn")) {
      el("triageResetDeckBtn").onclick = function () {
        var ok = typeof window.confirm === "function" ? window.confirm("T\u00fcm h\u0131zl\u0131 tarama kararlar\u0131 s\u0131f\u0131rlans\u0131n m\u0131?") : true;
        if (!ok) return;
        state.triage = { decisions: {}, history: [] };
        state.triageShowReviewed = false;
        state.triageSkipCount = 0;
        autoSaveFlagsToServer();
        updateNavBadges();
        renderTriageView();
      };
    }

    var tScopeBtns = document.querySelectorAll("#triageSampleScope button[data-triage-scope]");
    for (var ts = 0; ts < tScopeBtns.length; ts++) {
      tScopeBtns[ts].onclick = function (ev) {
        state.triageSampleScope = ev.currentTarget.getAttribute("data-triage-scope") || "all";
        renderTriageView();
      };
    }

    // Tinder-style mouse & touch horizontal drag-and-tilt on #triageCard
    // (never initiates inside #triageChromScroll so vertical chromatogram scrolling stays smooth)
    var card = el("triageCard");
    if (card) {
      var dragOn = false, startX = 0, curDx = 0;
      function isInsideChromScroll(node) {
        var cur = node;
        while (cur) {
          if (cur.id === "triageChromScroll") return true;
          cur = cur.parentElement;
        }
        return false;
      }
      function onDragStart(clientX, target) {
        if (isInsideChromScroll(target)) return;
        var tag = target && target.tagName ? target.tagName.toUpperCase() : "";
        if (tag === "BUTTON" || tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || tag === "LABEL" || tag === "CANVAS") return;
        dragOn = true;
        startX = clientX;
        curDx = 0;
        card.classList.add("dragging");
      }
      function onDragMove(clientX) {
        if (!dragOn) return;
        curDx = clientX - startX;
        var deg = Math.max(-14, Math.min(14, curDx / 18));
        card.style.transform = "translateX(" + curDx + "px) rotate(" + deg.toFixed(2) + "deg)";
        var ratio = Math.min(1, Math.abs(curDx) / 90);
        if (el("triageStampRight")) el("triageStampRight").style.opacity = curDx > 10 ? String(ratio) : "0";
        if (el("triageStampLeft")) el("triageStampLeft").style.opacity = curDx < -10 ? String(ratio) : "0";
      }
      function onDragEnd() {
        if (!dragOn) return;
        dragOn = false;
        card.classList.remove("dragging");
        if (curDx > 90) {
          triggerAnimatedSwipe("right");
        } else if (curDx < -90) {
          triggerAnimatedSwipe("left");
        } else {
          card.style.transform = "";
          if (el("triageStampRight")) el("triageStampRight").style.opacity = "0";
          if (el("triageStampLeft")) el("triageStampLeft").style.opacity = "0";
        }
        curDx = 0;
      }
      card.addEventListener("mousedown", function (e) { if (e.button === 0) onDragStart(e.clientX, e.target); });
      window.addEventListener("mousemove", function (e) { if (dragOn) onDragMove(e.clientX); });
      window.addEventListener("mouseup", onDragEnd);
      card.addEventListener("touchstart", function (e) { if (e.touches && e.touches[0]) onDragStart(e.touches[0].clientX, e.target); }, { passive: true });
      card.addEventListener("touchmove", function (e) { if (dragOn && e.touches && e.touches[0]) onDragMove(e.touches[0].clientX); }, { passive: true });
      card.addEventListener("touchend", onDragEnd);
    }

    // Confirm View filter tabs & export buttons
    var cfTabs = document.querySelectorAll("button[data-confirm-tab]");
    for (var ci = 0; ci < cfTabs.length; ci++) {
      cfTabs[ci].onclick = function (ev) {
        state.confirmFilter = ev.currentTarget.getAttribute("data-confirm-tab") || "right";
        var allT = document.querySelectorAll("button[data-confirm-tab]");
        for (var t = 0; t < allT.length; t++) {
          allT[t].classList.toggle("active", allT[t].getAttribute("data-confirm-tab") === state.confirmFilter);
        }
        renderConfirmView();
      };
    }
    if (el("exportConfirmedXlsxBtn")) el("exportConfirmedXlsxBtn").onclick = downloadConfirmedSnpsXlsx;
    if (el("exportConfirmedCsvBtn")) el("exportConfirmedCsvBtn").onclick = downloadConfirmedSnpsCsv;
  }

  function setHomeStatus(msg, cls) {
    var st = el("homeStatusMsg");
    if (!st) return;
    st.className = "status-msg" + (cls ? (" " + cls) : "");
    st.textContent = msg || "";
  }

  function formatTimestampShort(iso) {
    if (!iso) return "\u2014";
    return String(iso).replace("T", " ").replace(/Z$/, " UTC").slice(0, 19);
  }

  function renderHomeGrid() {
    var grid = el("projectGrid");
    if (!grid) return;
    var all = Array.isArray(state.projectsList) ? state.projectsList : [];
    var q = String(state.homeSearch || "").trim().toLowerCase();
    var filtered = [];
    for (var i = 0; i < all.length; i++) {
      var pr = all[i];
      if (state.homeFilter === "pinned" && !pr.pinned) continue;
      if (q) {
        var hay = (String(pr.name || "") + " " + String(pr.description || "") + " " + String(pr.ref_name || "") + " " + String(pr.id || "")).toLowerCase();
        if (hay.indexOf(q) === -1) continue;
      }
      filtered.push(pr);
    }
    if (el("homeStudyCount")) {
      el("homeStudyCount").textContent = _t("home.study_count_fmt", { filtered: filtered.length, total: all.length });
    }

    if (filtered.length === 0) {
      grid.innerHTML = '<div class="project-card" style="grid-column:1 / -1;text-align:center;padding:34px 20px;">'
        + '<div style="font-size:15px;font-weight:700;margin-bottom:6px;">'
        + escapeHtml(all.length === 0 ? _t("home.empty_none") : _t("home.empty_no_match"))
        + '</div>'
        + '<div style="font-size:12px;color:var(--text-muted);margin-bottom:12px;">' + escapeHtml(_t("home.empty_hint")) + '</div>'
        + '</div>';
      return;
    }

    var html = "";
    for (var j = 0; j < filtered.length; j++) {
      var p = filtered[j];
      var isPin = !!p.pinned;
      var pinHtml = isPin ? ('<span class="pinned-badge">' + escapeHtml(_t("study.pinned")) + '</span>') : "";
      var desc = p.description ? escapeHtml(p.description) : ('<span style="opacity:0.55;">' + escapeHtml(_t("home.no_desc")) + '</span>');
      var regCount = p.region_count != null ? Number(p.region_count) : ((p.ui_state && Array.isArray(p.ui_state.regions)) ? p.ui_state.regions.length : 0);
      var pidAttr = escapeHtml(p.id);
      html += '<article class="project-card" data-card-pid="' + pidAttr + '">'
        + '<div class="project-card-head">'
        + '<h3 class="project-card-title">' + escapeHtml(p.name || p.id) + '</h3>'
        + pinHtml
        + '</div>'
        + '<div class="project-card-desc">' + desc + '</div>'
        + '<div class="project-stats-row">'
        + '<div class="project-stat-chip" title="' + escapeHtml(p.ref_name || "") + '">Ref: <strong>' + escapeHtml(p.ref_name || "-") + '</strong> (' + (p.ref_length || 0) + ' bp)</div>'
        + '<div class="project-stat-chip">' + escapeHtml(_t("home.card_samples")) + ': <strong>' + (p.sample_count || 0) + '</strong></div>'
        + '<div class="project-stat-chip">' + escapeHtml(_t("home.card_variants")) + ': <strong>' + (p.variant_count || 0) + '</strong></div>'
        + '<div class="project-stat-chip">' + escapeHtml(_t("home.card_regions")) + ': <strong>' + regCount + '</strong></div>'
        + '</div>'
        + '<div class="project-card-meta">' + escapeHtml(_t("home.card_updated")) + ': ' + escapeHtml(formatTimestampShort(p.updated_at || p.created_at)) + '</div>'
        + '<div class="project-card-actions">'
        + '<button type="button" class="btn btn-sm btn-primary" data-home-act="open" data-pid="' + pidAttr + '">' + escapeHtml(_t("home.card_open")) + '</button>'
        + '<button type="button" class="btn btn-sm" data-home-act="duplicate" data-pid="' + pidAttr + '">' + escapeHtml(_t("home.card_duplicate")) + '</button>'
        + '<button type="button" class="btn btn-sm" data-home-act="edit" data-pid="' + pidAttr + '">' + escapeHtml(_t("home.card_edit")) + '</button>'
        + '<button type="button" class="btn btn-sm" data-home-act="html" data-pid="' + pidAttr + '">' + escapeHtml(_t("home.card_html")) + '</button>'
        + '<button type="button" class="btn btn-sm" data-home-act="delete" data-pid="' + pidAttr + '"' + (isPin ? (' disabled title="' + escapeHtml(_t("home.card_pinned_no_delete")) + '"') : '') + '>' + escapeHtml(_t("home.card_delete")) + '</button>'
        + '</div>'
        + '</article>';
    }
    grid.innerHTML = html;

    var actBtns = grid.querySelectorAll("button[data-home-act]");
    for (var b = 0; b < actBtns.length; b++) {
      actBtns[b].onclick = function (ev) {
        var act = ev.currentTarget.getAttribute("data-home-act");
        var pid = ev.currentTarget.getAttribute("data-pid");
        if (!pid) return;
        if (act === "open") {
          openProjectById(pid);
        } else if (act === "html") {
          window.location.href = "/api/projects/" + encodeURIComponent(pid) + "/export/html";
        } else if (act === "edit") {
          openEditMetaModal(pid);
        } else if (act === "duplicate") {
          duplicateProjectById(pid);
        } else if (act === "delete") {
          deleteProjectById(pid);
        }
      };
    }
  }

  function findProjectMetaById(pid) {
    for (var i = 0; i < state.projectsList.length; i++) {
      if (state.projectsList[i].id === pid) return state.projectsList[i];
    }
    if (state.activeProjectMeta && state.activeProjectMeta.id === pid) return state.activeProjectMeta;
    return null;
  }

  function openEditMetaModal(pid) {
    var modal = el("editStudyMetaModal");
    if (!modal) return;
    var meta = findProjectMetaById(pid);
    if (!meta) return;
    state.editMetaProjectId = meta.id;
    var isPin = !!meta.pinned;
    if (el("editMetaNameInput")) {
      el("editMetaNameInput").value = meta.name || "";
      el("editMetaNameInput").disabled = isPin;
    }
    if (el("editMetaPinnedHint")) el("editMetaPinnedHint").classList.toggle("hidden", !isPin);
    if (el("editMetaDescInput")) el("editMetaDescInput").value = meta.description || "";
    if (el("editMetaStatus")) el("editMetaStatus").textContent = "";
    modal.classList.remove("hidden");
  }

  function duplicateProjectById(pid) {
    var meta = findProjectMetaById(pid);
    if (!meta) return;
    var defName = (meta.name || pid) + " (Kopya)";
    var newName = typeof window.prompt === "function" ? window.prompt("Yeni kopya \u00e7al\u0131\u015fma ad\u0131:", defName) : defName;
    if (!newName || !newName.trim()) return;
    setStudyStatus("Kopyalan\u0131yor...", "");
    setHomeStatus("Kopyalan\u0131yor...", "");
    apiJson("/api/projects/" + encodeURIComponent(pid) + "/duplicate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName.trim() })
    }).then(function (data) {
      state.activeProjectMeta = data.meta || null;
      loadPayload(data.payload || {});
      if (data.meta && data.meta.ui_state) applyUiState(data.meta.ui_state);
      setDirty(false);
      switchView("workspace");
      return refreshProjectsList();
    }).then(function () {
      var msg = "Kopya olu\u015fturuldu: " + (state.activeProjectMeta ? state.activeProjectMeta.name : newName);
      setStudyStatus(msg, "status-ok");
      setHomeStatus("", "");
      showToast(msg, false);
    }).catch(function (err) {
      setStudyStatus("Kopyalama hatas\u0131: " + err.message, "status-err");
      setHomeStatus("Kopyalama hatas\u0131: " + err.message, "status-err");
    });
  }

  function deleteProjectById(pid) {
    var meta = findProjectMetaById(pid);
    if (!meta) return;
    if (meta.pinned) {
      showToast("Sabitlenmi\u015f \u00e7al\u0131\u015fma silinemez.", true);
      return;
    }
    var ok = typeof window.confirm === "function"
      ? window.confirm('"' + (meta.name || pid) + '" \u00e7al\u0131\u015fmas\u0131 kal\u0131c\u0131 olarak silinsin mi?')
      : true;
    if (!ok) return;
    setStudyStatus("Siliniyor...", "");
    setHomeStatus("Siliniyor...", "");
    var wasActive = !!(state.activeProjectMeta && state.activeProjectMeta.id === pid);
    apiJson("/api/projects/" + encodeURIComponent(pid), { method: "DELETE" })
      .then(function (res) {
        if (wasActive) state.activeProjectMeta = null;
        return refreshProjectsList().then(function () { return res; });
      })
      .then(function (res) {
        showToast("\u00c7al\u0131\u015fma silindi.", false);
        setHomeStatus("", "");
        if (state.activeView === "home") {
          renderHomeGrid();
        } else if (wasActive) {
          if (res && res.active_project_id) {
            openProjectById(res.active_project_id);
          } else {
            loadPayload({});
            switchView("home");
          }
        }
      })
      .catch(function (err) {
        setStudyStatus("Silme hatas\u0131: " + err.message, "status-err");
        setHomeStatus("Silme hatas\u0131: " + err.message, "status-err");
      });
  }

  function createDemoStudy() {
    if (!SERVER_MODE || !PROJECTS_ENABLED) return;
    if (el("homeDemoBtn")) el("homeDemoBtn").disabled = true;
    setHomeStatus("6 \u00f6rneklik sentetik Demo \u00e7al\u0131\u015fma olu\u015fturuluyor...", "");
    apiJson("/api/projects/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    }).then(function (data) {
      state.activeProjectMeta = data.meta || null;
      loadPayload(data.payload || {});
      if (data.meta && data.meta.ui_state) applyUiState(data.meta.ui_state);
      setDirty(false);
      switchView("workspace");
      return refreshProjectsList();
    }).then(function () {
      setHomeStatus("", "");
      showToast("Demo \u00e7al\u0131\u015fma olu\u015fturuldu ve a\u00e7\u0131ld\u0131!", false);
    }).catch(function (err) {
      setHomeStatus("Demo olu\u015fturulamad\u0131: " + err.message, "status-err");
      showToast("Demo hatas\u0131: " + err.message, true);
    }).finally(function () {
      if (el("homeDemoBtn")) el("homeDemoBtn").disabled = false;
    });
  }

  function importBundleToServer(file) {
    if (!file) return;
    if (!SERVER_MODE || !PROJECTS_ENABLED) {
      importStudyFile(file);
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var obj = JSON.parse(String(reader.result || "{}"));
        if (!obj || obj.format !== "ab1-snp-project-v1" || !obj.payload) {
          throw new Error("Ge\u00e7ersiz .ab1proj.json \u00e7al\u0131\u015fma dosyas\u0131.");
        }
        setHomeStatus("Uygulama k\u00fct\u00fcphanesine i\u00e7e aktar\u0131l\u0131yor...", "");
        apiJson("/api/projects/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bundle: obj })
        }).then(function (data) {
          state.activeProjectMeta = data.meta || null;
          loadPayload(data.payload || {});
          if (data.meta && data.meta.ui_state) applyUiState(data.meta.ui_state);
          setDirty(false);
          switchView("workspace");
          return refreshProjectsList();
        }).then(function () {
          setHomeStatus("", "");
          showToast("\u00c7al\u0131\u015fma uygulamaya kaydedildi!", false);
        }).catch(function (err) {
          setHomeStatus("\u0130\u00e7e aktarma hatas\u0131: " + err.message, "status-err");
        });
      } catch (err2) {
        setHomeStatus("Dosya a\u00e7\u0131lamad\u0131: " + err2.message, "status-err");
      }
    };
    reader.readAsText(file, "utf-8");
  }

  function setStudyStatus(msg, cls) {
    var st = el("studyBarStatus");
    if (!st) return;
    st.className = "status-msg" + (cls ? (" " + cls) : "");
    st.textContent = msg || "";
  }

  function collectUiState() {
    return {
      min_phred: state.minPhred,
      min_secondary_ratio: Number(Number(state.minRatio).toFixed(2)),
      x_zoom: Number(Number(state.xZoom).toFixed(2)),
      y_gain: Number(Number(state.yGain).toFixed(2)),
      view_mode: state.viewMode,
      tool_mode: state.toolMode,
      auto_scale_y: !!state.autoScaleY,
      rc_view: !!state.rcView,
      show_phred: !!state.showPhred,
      show_base_num: !!state.showBaseNum,
      show_ref_track: !!state.showRefTrack,
      seg_filter: state.segFilter,
      only_polymorphic: !!state.onlyPolymorphic,
      selected_pos: state.selectedPos,
      theme: state.theme,
      coord_mode: state.coordMode,
      regions: state.regions.slice(),
      active_region_id: state.activeRegionId,
      filter_by_region: !!state.filterByRegion,
      focus_range: state.focusRange
        ? { start: state.focusRange.start, end: state.focusRange.end, label: state.focusRange.label || "" }
        : null,
      flags: state.flags.slice(),
      triage: getTriageState(),
      channels: {
        A: !!state.channels.A,
        C: !!state.channels.C,
        G: !!state.channels.G,
        T: !!state.channels.T
      }
    };
  }

  function applyUiState(ui) {
    if (!ui || typeof ui !== "object") return;
    if (ui.min_phred != null && !isNaN(Number(ui.min_phred))) {
      state.minPhred = Math.max(0, Math.min(60, Math.round(Number(ui.min_phred))));
      if (el("filterPhred")) el("filterPhred").value = String(state.minPhred);
      if (el("minPhredNum")) el("minPhredNum").value = String(state.minPhred);
    }
    if (ui.min_secondary_ratio != null && !isNaN(Number(ui.min_secondary_ratio))) {
      state.minRatio = Math.max(0.05, Math.min(0.95, Number(ui.min_secondary_ratio)));
      if (el("filterRatio")) el("filterRatio").value = state.minRatio.toFixed(2);
      if (el("minRatioNum")) el("minRatioNum").value = state.minRatio.toFixed(2);
    }
    if (ui.x_zoom != null && !isNaN(Number(ui.x_zoom))) {
      state.xZoom = Math.max(0.15, Math.min(4.0, Number(ui.x_zoom)));
      if (el("xZoomSlider")) el("xZoomSlider").value = state.xZoom.toFixed(2);
      if (el("xZoomNum")) el("xZoomNum").value = state.xZoom.toFixed(2);
    }
    if (ui.y_gain != null && !isNaN(Number(ui.y_gain))) {
      state.yGain = Math.max(0.3, Math.min(4.0, Number(ui.y_gain)));
      if (el("yGainSlider")) el("yGainSlider").value = state.yGain.toFixed(2);
      if (el("yGainNum")) el("yGainNum").value = state.yGain.toFixed(2);
    }
    if (ui.view_mode === "stacked" || ui.view_mode === "overlay") {
      state.viewMode = ui.view_mode;
      if (el("modeStackedBtn")) el("modeStackedBtn").classList.toggle("active", state.viewMode === "stacked");
      if (el("modeOverlayBtn")) el("modeOverlayBtn").classList.toggle("active", state.viewMode === "overlay");
    }
    if (ui.tool_mode === "select" || ui.tool_mode === "pan") {
      state.toolMode = ui.tool_mode;
      if (el("toolSelectBtn")) el("toolSelectBtn").classList.toggle("active", state.toolMode === "select");
      if (el("toolPanBtn")) el("toolPanBtn").classList.toggle("active", state.toolMode === "pan");
      if (el("chromCanvas")) el("chromCanvas").classList.toggle("pan-mode", state.toolMode === "pan");
    }
    if (typeof ui.auto_scale_y === "boolean") {
      state.autoScaleY = ui.auto_scale_y;
      if (el("autoScaleYBtn")) el("autoScaleYBtn").classList.toggle("active", state.autoScaleY);
    }
    if (typeof ui.rc_view === "boolean") {
      state.rcView = ui.rc_view;
    }
    if (typeof ui.show_phred === "boolean") {
      state.showPhred = ui.show_phred;
      if (el("showPhredChk")) el("showPhredChk").checked = state.showPhred;
    }
    if (typeof ui.show_base_num === "boolean") {
      state.showBaseNum = ui.show_base_num;
      if (el("showBaseNumChk")) el("showBaseNumChk").checked = state.showBaseNum;
    }
    if (typeof ui.show_ref_track === "boolean") {
      state.showRefTrack = ui.show_ref_track;
      if (el("showRefTrackChk")) el("showRefTrackChk").checked = state.showRefTrack;
    }
    if (typeof ui.seg_filter === "string" && ui.seg_filter) {
      state.segFilter = ui.seg_filter;
      if (el("segFilterSelect")) el("segFilterSelect").value = state.segFilter;
    }
    if (typeof ui.only_polymorphic === "boolean") {
      state.onlyPolymorphic = ui.only_polymorphic;
      if (el("onlyPolymorphicChk")) el("onlyPolymorphicChk").checked = state.onlyPolymorphic;
    }
    if (ui.channels && typeof ui.channels === "object") {
      var cks = ["A", "C", "G", "T"];
      for (var ci = 0; ci < cks.length; ci++) {
        if (typeof ui.channels[cks[ci]] === "boolean") {
          state.channels[cks[ci]] = ui.channels[cks[ci]];
        }
      }
      var chBoxes = document.querySelectorAll("input[data-ch]");
      for (var k = 0; k < chBoxes.length; k++) {
        var ch = chBoxes[k].getAttribute("data-ch");
        if (ch && state.channels[ch] != null) chBoxes[k].checked = !!state.channels[ch];
      }
    }
    if (ui.theme === "light" || ui.theme === "dark") {
      state.theme = ui.theme;
      document.documentElement.setAttribute("data-theme", state.theme);
      var tLbl = state.theme === "light" ? _t("btn.dark_mode") : _t("btn.light_mode");
      if (el("themeToggleBtn")) el("themeToggleBtn").textContent = tLbl;
      if (el("homeThemeToggleBtn")) el("homeThemeToggleBtn").textContent = tLbl;
    }
    if (ui.selected_pos != null && !isNaN(Number(ui.selected_pos))) {
      var refLen = getRefLength();
      var p = Math.round(Number(ui.selected_pos));
      if (refLen > 0) state.selectedPos = Math.max(1, Math.min(refLen, p));
    }
    if (ui.coord_mode === "ref" || ui.coord_mode === "sample" || ui.coord_mode === "region") {
      state.coordMode = ui.coord_mode;
      if (el("coordModeSelect")) el("coordModeSelect").value = state.coordMode;
    }
    if (Array.isArray(ui.regions)) {
      var cleanRegs = [];
      for (var ri = 0; ri < ui.regions.length; ri++) {
        var rg = ui.regions[ri];
        if (!rg || typeof rg !== "object") continue;
        var rs = Math.round(Number(rg.start));
        var re = Math.round(Number(rg.end));
        if (isNaN(rs) || isNaN(re) || rs < 1 || re < 1) continue;
        var rfRaw = Number(rg.frame);
        cleanRegs.push({
          id: String(rg.id || ("reg_" + ri)),
          name: String(rg.name || ("Region " + (ri + 1))),
          type: String(rg.type || "Custom"),
          start: Math.min(rs, re),
          end: Math.max(rs, re),
          startNum: rg.startNum != null && !isNaN(Number(rg.startNum)) ? Math.round(Number(rg.startNum)) : 1,
          frame: (rfRaw === 2 || rfRaw === 3) ? rfRaw : 1,
          strand: String(rg.strand || "+") === "-" ? "-" : "+"
        });
      }
      state.regions = cleanRegs;
    }
    if (typeof ui.active_region_id === "string") {
      state.activeRegionId = ui.active_region_id;
    }
    if (typeof ui.filter_by_region === "boolean") {
      state.filterByRegion = ui.filter_by_region && !!state.activeRegionId;
    }
    if (ui.focus_range && typeof ui.focus_range === "object" && ui.focus_range.start != null && ui.focus_range.end != null) {
      var refLenF = getRefLength();
      var fs = Math.round(Number(ui.focus_range.start));
      var fe = Math.round(Number(ui.focus_range.end));
      if (!isNaN(fs) && !isNaN(fe) && fs >= 1 && fe >= 1) {
        var fLo = Math.min(fs, fe);
        var fHi = Math.max(fs, fe);
        if (refLenF > 0) {
          fLo = Math.max(1, Math.min(refLenF, fLo));
          fHi = Math.max(fLo, Math.min(refLenF, fHi));
        }
        state.focusRange = { start: fLo, end: fHi, label: String(ui.focus_range.label || "") };
        if (state.selectedPos != null) {
          state.selectedPos = Math.max(fLo, Math.min(fHi, state.selectedPos));
        }
      }
    } else if (ui.focus_range === null) {
      state.focusRange = null;
    }
    if (Array.isArray(ui.flags)) {
      var cleanFlags = [];
      for (var fli2 = 0; fli2 < ui.flags.length; fli2++) {
        var nf = normalizeFlagObj(ui.flags[fli2], fli2);
        if (nf) cleanFlags.push(nf);
      }
      cleanFlags.sort(function (a, b) { return a.pos - b.pos; });
      state.flags = cleanFlags;
    }
    if (ui.triage && typeof ui.triage === "object") {
      var inDecs = (ui.triage.decisions && typeof ui.triage.decisions === "object") ? ui.triage.decisions : {};
      var cleanDecs = {};
      var dks = Object.keys(inDecs);
      for (var di = 0; di < dks.length; di++) {
        var dk = dks[di];
        var dv = inDecs[dk];
        if (!dv || typeof dv !== "object") continue;
        var sw = (dv.swipe === "right" || dv.swipe === "left") ? dv.swipe : "right";
        var cf = (dv.confirm === "confirmed_snp" || dv.confirm === "rejected_artifact" || dv.confirm === "pending") ? dv.confirm : "pending";
        cleanDecs[String(dk)] = {
          swipe: sw,
          confirm: cf,
          note: String(dv.note || ""),
          updated_at: String(dv.updated_at || "")
        };
      }
      state.triage = {
        decisions: cleanDecs,
        history: Array.isArray(ui.triage.history) ? ui.triage.history.slice(-100) : []
      };
    }
    renderAll();
  }

  function renderStudyBar() {
    var meta = state.activeProjectMeta;
    var refName = (state.payload && state.payload.reference && state.payload.reference.name) || "";
    var activeName = (meta && meta.name) ? meta.name : (refName || _t("study.active_report"));
    var isPinned = !!(meta && meta.pinned);
    var hasServerProject = !!(SERVER_MODE && PROJECTS_ENABLED && meta && meta.id);

    if (el("activeStudyName")) el("activeStudyName").textContent = activeName;
    if (el("pinnedBadge")) el("pinnedBadge").classList.toggle("hidden", !isPinned);

    var sel = el("projectSelect");
    if (sel) {
      if (SERVER_MODE && PROJECTS_ENABLED) {
        sel.classList.remove("hidden");
        var html = "";
        if (state.projectsList.length === 0) {
          html = '<option value="">' + escapeHtml(_t("study.none_saved")) + '</option>';
        } else {
          for (var i = 0; i < state.projectsList.length; i++) {
            var pr = state.projectsList[i];
            var tag = pr.pinned ? ("[" + _t("study.pinned") + "] ") : "";
            var label = tag + pr.name + " (" + (pr.sample_count || 0) + " " + _t("home.card_samples").toLowerCase() + ", " + (pr.variant_count || 0) + " SNP)";
            var selectedAttr = (meta && meta.id === pr.id) ? " selected" : "";
            html += '<option value="' + escapeHtml(pr.id) + '"' + selectedAttr + '>' + escapeHtml(label) + "</option>";
          }
        }
        sel.innerHTML = html;
      } else {
        sel.classList.add("hidden");
      }
    }

    if (el("goHomeBtn")) el("goHomeBtn").classList.toggle("hidden", !(SERVER_MODE && PROJECTS_ENABLED));
    if (el("editStudyMetaBtn")) el("editStudyMetaBtn").classList.toggle("hidden", !hasServerProject);
    if (el("duplicateStudyBtn")) el("duplicateStudyBtn").classList.toggle("hidden", !hasServerProject);
    if (el("deleteStudyBtn")) {
      el("deleteStudyBtn").classList.toggle("hidden", !hasServerProject);
      el("deleteStudyBtn").disabled = isPinned;
      el("deleteStudyBtn").title = isPinned
        ? _t("study.delete_pinned_tip")
        : _t("study.delete_tip");
    }
    if (el("exportStudyHtmlBtn")) el("exportStudyHtmlBtn").classList.toggle("hidden", !hasServerProject);
    updateSaveBadge();
  }

  function readFileAsBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var res = String(reader.result || "");
        var idx = res.indexOf(",");
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = function () { reject(new Error("Dosya okunamadı: " + (file && file.name))); };
      reader.readAsDataURL(file);
    });
  }

  function exportStudyFile() {
    var meta = state.activeProjectMeta || {
      id: "local_study",
      name: (state.payload && state.payload.reference && state.payload.reference.name) || "ab1_study",
      pinned: false
    };
    var bundle = {
      format: "ab1-snp-project-v1",
      exported_at: new Date().toISOString(),
      meta: meta,
      ui_state: collectUiState(),
      payload: state.payload || {}
    };
    var safeName = String(meta.id || meta.name || "study").replace(/[^A-Za-z0-9._-]+/g, "_");
    var blob = new Blob([JSON.stringify(bundle)], { type: "application/json;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = safeName + ".ab1proj.json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    setStudyStatus("Çalışma dosyası indirildi (.ab1proj.json).", "status-ok");
  }

  function importStudyFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var obj = JSON.parse(String(reader.result || "{}"));
        var payload = null;
        var meta = null;
        var uiState = null;
        if (obj && obj.format === "ab1-snp-project-v1" && obj.payload) {
          payload = obj.payload;
          meta = obj.meta || { name: file.name.replace(/\.ab1proj\.json$/i, ""), pinned: false };
          uiState = obj.ui_state || (meta && meta.ui_state) || null;
        } else if (obj && obj.reference && obj.matrix) {
          payload = obj;
          meta = { name: file.name.replace(/\.json$/i, ""), pinned: false };
        } else {
          throw new Error("Geçersiz .ab1proj.json çalışma dosyası.");
        }
        // Mark as local imported view unless synced with server
        state.activeProjectMeta = {
          id: null,
          name: (meta && meta.name) || file.name,
          pinned: false,
          ref_name: (meta && meta.ref_name) || (payload.reference && payload.reference.name) || ""
        };
        loadPayload(payload);
        if (uiState) applyUiState(uiState);
        renderStudyBar();
        setStudyStatus("Yüklendi: " + state.activeProjectMeta.name, "status-ok");
      } catch (err) {
        setStudyStatus("Dosya açılamadı: " + err.message, "status-err");
      }
    };
    reader.onerror = function () {
      setStudyStatus("Dosya okuma hatası.", "status-err");
    };
    reader.readAsText(file, "utf-8");
  }

  function apiJson(url, opts) {
    return fetch(url, opts || {}).then(function (resp) {
      return resp.text().then(function (txt) {
        var data = {};
        try { data = txt ? JSON.parse(txt) : {}; } catch (e) { data = { error: txt }; }
        if (!resp.ok) {
          throw new Error((data && data.error) || ("HTTP " + resp.status));
        }
        return data;
      });
    });
  }

  function refreshProjectsList() {
    if (!SERVER_MODE || !PROJECTS_ENABLED || typeof fetch !== "function") {
      renderStudyBar();
      return Promise.resolve();
    }
    return apiJson("/api/projects").then(function (data) {
      state.projectsList = Array.isArray(data.projects) ? data.projects : [];
      if (data.active_project_id && (!state.activeProjectMeta || state.activeProjectMeta.id !== data.active_project_id)) {
        for (var i = 0; i < state.projectsList.length; i++) {
          if (state.projectsList[i].id === data.active_project_id) {
            state.activeProjectMeta = state.projectsList[i];
            break;
          }
        }
      }
      renderStudyBar();
      if (state.activeView === "home") renderHomeGrid();
    }).catch(function () {
      renderStudyBar();
      if (state.activeView === "home") renderHomeGrid();
    });
  }

  function openProjectById(pid) {
    if (!pid || !SERVER_MODE || !PROJECTS_ENABLED) return;
    setStudyStatus("Çalışma yükleniyor...", "");
    setHomeStatus("Çalışma açılıyor...", "");
    apiJson("/api/projects/" + encodeURIComponent(pid)).then(function (data) {
      state.activeProjectMeta = data.meta || null;
      loadPayload(data.payload || {});
      if (data.meta && data.meta.ui_state) {
        applyUiState(data.meta.ui_state);
      }
      setDirty(false);
      switchView("workspace");
      setHomeStatus("", "");
      setStudyStatus("Aktif çalışma: " + (data.meta ? data.meta.name : pid), "status-ok");
    }).catch(function (err) {
      setStudyStatus("Hata: " + err.message, "status-err");
      setHomeStatus("Hata: " + err.message, "status-err");
    });
  }

  function saveActiveStudy() {
    var ui = collectUiState();
    if (SERVER_MODE && PROJECTS_ENABLED && state.activeProjectMeta && state.activeProjectMeta.id) {
      setStudyStatus("Kaydediliyor...", "");
      apiJson("/api/projects/" + encodeURIComponent(state.activeProjectMeta.id) + "/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ui_state: ui })
      }).then(function (data) {
        if (data.meta) state.activeProjectMeta = data.meta;
        setDirty(false);
        renderStudyBar();
        setStudyStatus("Uygulamaya kaydedildi.", "status-ok");
        showToast("Çalışma ayarları ve bölgeler uygulamaya kaydedildi ✓", false);
        refreshProjectsList();
      }).catch(function (err) {
        setStudyStatus("Kaydetme hatası: " + err.message, "status-err");
        showToast("Kaydetme hatası: " + err.message, true);
      });
    } else {
      exportStudyFile();
      setDirty(false);
    }
  }

  function setupStudyWorkspace() {
    var sel = el("projectSelect");
    if (sel) {
      sel.onchange = function (e) {
        if (e.target.value) openProjectById(e.target.value);
      };
    }

    if (el("saveStudyBtn")) el("saveStudyBtn").onclick = saveActiveStudy;
    if (el("exportStudyFileBtn")) el("exportStudyFileBtn").onclick = exportStudyFile;
    if (el("importStudyFileInput")) {
      el("importStudyFileInput").onchange = function (e) {
        var f = e.target.files && e.target.files[0];
        if (f) importStudyFile(f);
        e.target.value = "";
      };
    }

    if (el("exportStudyHtmlBtn")) {
      el("exportStudyHtmlBtn").onclick = function () {
        if (!state.activeProjectMeta || !state.activeProjectMeta.id) return;
        window.location.href = "/api/projects/" + encodeURIComponent(state.activeProjectMeta.id) + "/export/html";
      };
    }

    if (el("goHomeBtn")) {
      el("goHomeBtn").onclick = function () {
        switchView("home");
      };
    }

    if (el("homeNewStudyBtn")) {
      el("homeNewStudyBtn").onclick = function () {
        if (el("newStudyBtn")) el("newStudyBtn").click();
      };
    }
    if (el("homeDemoBtn")) el("homeDemoBtn").onclick = createDemoStudy;
    if (el("homeImportInput")) {
      el("homeImportInput").onchange = function (e) {
        var f = e.target.files && e.target.files[0];
        if (f) importBundleToServer(f);
        e.target.value = "";
      };
    }
    if (el("homeSearchInput")) {
      el("homeSearchInput").oninput = function (e) {
        state.homeSearch = e.target.value || "";
        renderHomeGrid();
      };
    }
    if (el("homeFilterAllBtn")) {
      el("homeFilterAllBtn").onclick = function () {
        state.homeFilter = "all";
        el("homeFilterAllBtn").classList.add("active");
        if (el("homeFilterPinnedBtn")) el("homeFilterPinnedBtn").classList.remove("active");
        renderHomeGrid();
      };
    }
    if (el("homeFilterPinnedBtn")) {
      el("homeFilterPinnedBtn").onclick = function () {
        state.homeFilter = "pinned";
        el("homeFilterPinnedBtn").classList.add("active");
        if (el("homeFilterAllBtn")) el("homeFilterAllBtn").classList.remove("active");
        renderHomeGrid();
      };
    }

    if (el("editStudyMetaBtn")) {
      el("editStudyMetaBtn").onclick = function () {
        if (state.activeProjectMeta && state.activeProjectMeta.id) {
          openEditMetaModal(state.activeProjectMeta.id);
        }
      };
    }
    if (el("closeEditMetaBtn")) {
      el("closeEditMetaBtn").onclick = function () { el("editStudyMetaModal").classList.add("hidden"); };
    }
    if (el("editStudyMetaModal")) {
      el("editStudyMetaModal").addEventListener("click", function (e) {
        if (e.target === el("editStudyMetaModal")) el("editStudyMetaModal").classList.add("hidden");
      });
    }
    if (el("saveEditMetaBtn")) {
      el("saveEditMetaBtn").onclick = function () {
        var pid = state.editMetaProjectId;
        if (!pid) return;
        var meta = findProjectMetaById(pid);
        var isPin = !!(meta && meta.pinned);
        var descVal = String((el("editMetaDescInput") && el("editMetaDescInput").value) || "").trim();
        var body = { description: descVal };
        if (!isPin && el("editMetaNameInput")) {
          var nm = String(el("editMetaNameInput").value || "").trim();
          if (!nm) {
            if (el("editMetaStatus")) {
              el("editMetaStatus").className = "status-msg status-err";
              el("editMetaStatus").textContent = "Çalışma adı boş olamaz.";
            }
            return;
          }
          body.name = nm;
        }
        el("saveEditMetaBtn").disabled = true;
        apiJson("/api/projects/" + encodeURIComponent(pid) + "/state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body)
        }).then(function (data) {
          if (data.meta && state.activeProjectMeta && state.activeProjectMeta.id === pid) {
            state.activeProjectMeta = data.meta;
          }
          el("editStudyMetaModal").classList.add("hidden");
          return refreshProjectsList();
        }).then(function () {
          renderStudyBar();
          if (state.activeView === "home") renderHomeGrid();
          showToast("Çalışma bilgileri güncellendi ✓", false);
        }).catch(function (err) {
          if (el("editMetaStatus")) {
            el("editMetaStatus").className = "status-msg status-err";
            el("editMetaStatus").textContent = "Hata: " + err.message;
          }
        }).finally(function () {
          el("saveEditMetaBtn").disabled = false;
        });
      };
    }

    if (el("duplicateStudyBtn")) {
      el("duplicateStudyBtn").onclick = function () {
        if (!state.activeProjectMeta || !state.activeProjectMeta.id) return;
        duplicateProjectById(state.activeProjectMeta.id);
      };
    }

    if (el("deleteStudyBtn")) {
      el("deleteStudyBtn").onclick = function () {
        if (!state.activeProjectMeta || !state.activeProjectMeta.id) return;
        deleteProjectById(state.activeProjectMeta.id);
      };
    }

    // Helper to render removable file chips
    function renderRemovableChips(containerId, filesArr, onRemove) {
      var box = el(containerId);
      if (!box) return;
      var html = "";
      for (var i = 0; i < filesArr.length; i++) {
        html += '<span class="file-chip">' + escapeHtml(filesArr[i].name)
          + '<button type="button" class="file-chip-rm" data-idx="' + i + '" title="Kaldır">&times;</button></span>';
      }
      box.innerHTML = html;
      var btns = box.querySelectorAll(".file-chip-rm");
      for (var j = 0; j < btns.length; j++) {
        btns[j].onclick = function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          onRemove(Number(ev.target.getAttribute("data-idx")));
        };
      }
    }

    function wireModalDrop(zoneEl, inputEl, onFiles) {
      if (!zoneEl || !inputEl) return;
      inputEl.onchange = function (e) {
        if (e.target.files && e.target.files.length > 0) onFiles(e.target.files);
        e.target.value = "";
      };
      zoneEl.ondragover = function (e) { e.preventDefault(); zoneEl.classList.add("dragover"); };
      zoneEl.ondragleave = function () { zoneEl.classList.remove("dragover"); };
      zoneEl.ondrop = function (e) {
        e.preventDefault();
        zoneEl.classList.remove("dragover");
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          onFiles(e.dataTransfer.files);
        }
      };
    }

    function mergeAb1Files(existing, incoming) {
      var map = {};
      var out = [];
      for (var i = 0; i < existing.length; i++) { map[existing[i].name] = existing[i]; }
      for (var j = 0; j < incoming.length; j++) { map[incoming[j].name] = incoming[j]; }
      var keys = Object.keys(map);
      for (var k = 0; k < keys.length; k++) out.push(map[keys[k]]);
      return out;
    }

    // + Yeni Çalışma Modal
    function refreshNewStudyChips() {
      renderRemovableChips("newStudyRefChip", state.newStudyRefFile ? [state.newStudyRefFile] : [], function () {
        state.newStudyRefFile = null;
        refreshNewStudyChips();
      });
      renderRemovableChips("newStudyAb1Chips", state.newStudyAb1Files, function (idx) {
        state.newStudyAb1Files.splice(idx, 1);
        refreshNewStudyChips();
      });
    }

    wireModalDrop(el("newStudyRefDrop"), el("newStudyRefFile"), function (files) {
      state.newStudyRefFile = files[0];
      refreshNewStudyChips();
    });
    wireModalDrop(el("newStudyAb1Drop"), el("newStudyAb1Input"), function (files) {
      state.newStudyAb1Files = mergeAb1Files(state.newStudyAb1Files, Array.prototype.slice.call(files));
      refreshNewStudyChips();
    });

    if (el("newStudyBtn")) {
      el("newStudyBtn").onclick = function () {
        var modal = el("newStudyModal");
        if (!modal) return;
        var canServer = !!(SERVER_MODE && PROJECTS_ENABLED);
        if (el("newStudyOfflineNotice")) el("newStudyOfflineNotice").classList.toggle("hidden", canServer);
        if (el("newStudyFormWrap")) el("newStudyFormWrap").classList.toggle("hidden", !canServer);
        if (el("newStudyStatus")) el("newStudyStatus").textContent = "";
        modal.classList.remove("hidden");
      };
    }
    if (el("closeNewStudyBtn")) {
      el("closeNewStudyBtn").onclick = function () { el("newStudyModal").classList.add("hidden"); };
    }
    if (el("newStudyModal")) {
      el("newStudyModal").addEventListener("click", function (e) {
        if (e.target === el("newStudyModal")) el("newStudyModal").classList.add("hidden");
      });
    }

    if (el("createStudySubmitBtn")) {
      el("createStudySubmitBtn").onclick = function () {
        var statusEl = el("newStudyStatus");
        var studyName = String((el("newStudyName") && el("newStudyName").value) || "").trim();
        var pastedRef = String((el("newStudyRefText") && el("newStudyRefText").value) || "").trim();
        if (!studyName) {
          statusEl.className = "status-msg status-err";
          statusEl.textContent = "Lütfen bir çalışma adı girin.";
          return;
        }
        if (!state.newStudyRefFile && !pastedRef) {
          statusEl.className = "status-msg status-err";
          statusEl.textContent = "Referans FASTA dosyası yükleyin veya dizi yapıştırın.";
          return;
        }
        if (state.newStudyAb1Files.length === 0) {
          statusEl.className = "status-msg status-err";
          statusEl.textContent = "En az bir .ab1 dosyası ekleyin.";
          return;
        }
        statusEl.className = "status-msg";
        statusEl.textContent = "Dosyalar hazırlanıyor ve analiz ediliyor...";
        el("createStudySubmitBtn").disabled = true;

        var refPromise = state.newStudyRefFile
          ? readFileAsBase64(state.newStudyRefFile).then(function (b64) {
              return { ref_fasta_b64: b64, ref_name: state.newStudyRefFile.name };
            })
          : Promise.resolve({ ref_text: pastedRef, ref_name: studyName });

        var ab1Promises = [];
        for (var i = 0; i < state.newStudyAb1Files.length; i++) {
          (function (f) {
            ab1Promises.push(readFileAsBase64(f).then(function (b64) {
              return { filename: f.name, content_b64: b64 };
            }));
          })(state.newStudyAb1Files[i]);
        }

        Promise.all([refPromise, Promise.all(ab1Promises)])
          .then(function (res) {
            var refObj = res[0];
            var ab1List = res[1];
            var body = {
              name: studyName,
              description: String((el("newStudyDesc") && el("newStudyDesc").value) || "").trim(),
              ref_name: refObj.ref_name,
              ab1_files: ab1List,
              params: {
                min_phred: Number((el("nsMinPhred") && el("nsMinPhred").value) || 20),
                min_secondary_ratio: Number((el("nsMinHet") && el("nsMinHet").value) || 0.25),
                trim_error_prob: Number((el("nsTrimErr") && el("nsTrimErr").value) || 0.05)
              },
              ui_state: collectUiState()
            };
            if (refObj.ref_fasta_b64) body.ref_fasta_b64 = refObj.ref_fasta_b64;
            if (refObj.ref_text) body.ref_text = refObj.ref_text;
            return apiJson("/api/projects", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body)
            });
          })
          .then(function (data) {
            state.activeProjectMeta = data.meta || null;
            state.newStudyRefFile = null;
            state.newStudyAb1Files = [];
            if (el("newStudyName")) el("newStudyName").value = "";
            if (el("newStudyDesc")) el("newStudyDesc").value = "";
            if (el("newStudyRefText")) el("newStudyRefText").value = "";
            refreshNewStudyChips();
            loadPayload(data.payload || {});
            setDirty(false);
            el("newStudyModal").classList.add("hidden");
            switchView("workspace");
            return refreshProjectsList();
          })
          .then(function () {
            setStudyStatus("Yeni çalışma oluşturuldu ve kaydedildi!", "status-ok");
            showToast("Yeni çalışma uygulamaya kaydedildi ✓", false);
          })
          .catch(function (err) {
            statusEl.className = "status-msg status-err";
            statusEl.textContent = "Hata: " + err.message;
          })
          .finally(function () {
            el("createStudySubmitBtn").disabled = false;
          });
      };
    }

    // + .ab1 Ekle Modal
    function refreshAddAb1Chips() {
      renderRemovableChips("addAb1Chips", state.addAb1Files, function (idx) {
        state.addAb1Files.splice(idx, 1);
        refreshAddAb1Chips();
      });
    }

    wireModalDrop(el("addAb1Drop"), el("addAb1Input"), function (files) {
      state.addAb1Files = mergeAb1Files(state.addAb1Files, Array.prototype.slice.call(files));
      refreshAddAb1Chips();
    });

    if (el("addAb1Btn")) {
      el("addAb1Btn").onclick = function () {
        var modal = el("addAb1Modal");
        if (!modal) return;
        var canServer = !!(SERVER_MODE && PROJECTS_ENABLED);
        var meta = state.activeProjectMeta;
        if (el("addAb1OfflineNotice")) el("addAb1OfflineNotice").classList.toggle("hidden", canServer);
        if (el("addAb1FormWrap")) el("addAb1FormWrap").classList.toggle("hidden", !canServer);
        if (el("addAb1Status")) el("addAb1Status").textContent = "";
        if (canServer) {
          if (!meta || !meta.id) {
            if (el("addAb1TargetInfo")) el("addAb1TargetInfo").textContent = "Önce kayıtlı bir çalışma seçin veya '+ Yeni Çalışma' oluşturun.";
            if (el("addAb1PinnedNotice")) el("addAb1PinnedNotice").classList.add("hidden");
            if (el("addAb1SubmitBtn")) el("addAb1SubmitBtn").disabled = true;
            if (el("dupAndAddAb1Btn")) el("dupAndAddAb1Btn").classList.add("hidden");
          } else {
            var isPinned = !!meta.pinned;
            if (el("addAb1TargetInfo")) {
              el("addAb1TargetInfo").innerHTML = "Hedef çalışma: <strong>" + escapeHtml(meta.name) + "</strong> (Referans: <code>" + escapeHtml(meta.ref_name || "") + "</code>)";
            }
            if (el("addAb1PinnedNotice")) el("addAb1PinnedNotice").classList.toggle("hidden", !isPinned);
            if (el("dupAddCopyName")) el("dupAddCopyName").value = meta.name + " (Kopya)";
            if (el("addAb1SubmitBtn")) {
              el("addAb1SubmitBtn").classList.toggle("hidden", isPinned);
              el("addAb1SubmitBtn").disabled = false;
            }
            if (el("dupAndAddAb1Btn")) {
              el("dupAndAddAb1Btn").classList.toggle("hidden", !isPinned);
              el("dupAndAddAb1Btn").disabled = false;
            }
          }
        }
        modal.classList.remove("hidden");
      };
    }
    if (el("closeAddAb1Btn")) {
      el("closeAddAb1Btn").onclick = function () { el("addAb1Modal").classList.add("hidden"); };
    }
    if (el("addAb1Modal")) {
      el("addAb1Modal").addEventListener("click", function (e) {
        if (e.target === el("addAb1Modal")) el("addAb1Modal").classList.add("hidden");
      });
    }

    function submitAddAb1(duplicateFirst) {
      var statusEl = el("addAb1Status");
      var meta = state.activeProjectMeta;
      if (!meta || !meta.id) {
        statusEl.className = "status-msg status-err";
        statusEl.textContent = "Aktif kayıtlı çalışma bulunamadı.";
        return;
      }
      if (state.addAb1Files.length === 0) {
        statusEl.className = "status-msg status-err";
        statusEl.textContent = "En az bir .ab1 dosyası seçin.";
        return;
      }
      var copyName = String((el("dupAddCopyName") && el("dupAddCopyName").value) || (meta.name + " (Kopya)")).trim();
      statusEl.className = "status-msg";
      statusEl.textContent = duplicateFirst ? "Kopya oluşturuluyor ve yeni .ab1 dosyaları analiz ediliyor..." : "Yeni .ab1 dosyaları ekleniyor ve yeniden analiz ediliyor...";
      if (el("addAb1SubmitBtn")) el("addAb1SubmitBtn").disabled = true;
      if (el("dupAndAddAb1Btn")) el("dupAndAddAb1Btn").disabled = true;

      var ab1Promises = [];
      for (var i = 0; i < state.addAb1Files.length; i++) {
        (function (f) {
          ab1Promises.push(readFileAsBase64(f).then(function (b64) {
            return { filename: f.name, content_b64: b64 };
          }));
        })(state.addAb1Files[i]);
      }

      var targetIdPromise = duplicateFirst
        ? apiJson("/api/projects/" + encodeURIComponent(meta.id) + "/duplicate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: copyName })
          }).then(function (dupData) { return dupData.meta.id; })
        : Promise.resolve(meta.id);

      Promise.all([targetIdPromise, Promise.all(ab1Promises)])
        .then(function (res) {
          var targetId = res[0];
          var ab1List = res[1];
          return apiJson("/api/projects/" + encodeURIComponent(targetId) + "/ab1", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ab1_files: ab1List,
              params: {
                min_phred: state.minPhred,
                min_secondary_ratio: state.minRatio
              }
            })
          });
        })
        .then(function (data) {
          state.activeProjectMeta = data.meta || null;
          state.addAb1Files = [];
          refreshAddAb1Chips();
          loadPayload(data.payload || {});
          el("addAb1Modal").classList.add("hidden");
          return refreshProjectsList();
        })
        .then(function () {
          setStudyStatus(".ab1 dosyaları eklendi ve çalışma güncellendi!", "status-ok");
        })
        .catch(function (err) {
          statusEl.className = "status-msg status-err";
          statusEl.textContent = "Hata: " + err.message;
        })
        .finally(function () {
          if (el("addAb1SubmitBtn")) el("addAb1SubmitBtn").disabled = false;
          if (el("dupAndAddAb1Btn")) el("dupAndAddAb1Btn").disabled = false;
        });
    }

    if (el("addAb1SubmitBtn")) el("addAb1SubmitBtn").onclick = function () { submitAddAb1(false); };
    if (el("dupAndAddAb1Btn")) el("dupAndAddAb1Btn").onclick = function () { submitAddAb1(true); };
  }

  // =========================================================================
  // Dedicated Amino Acid & Protein Translation Panel (#aaPanel)
  // =========================================================================
  function getCodingRegionsList() {
    var out = [];
    for (var i = 0; i < state.regions.length; i++) {
      var rg = state.regions[i];
      if (rg && (rg.type === "Exon" || rg.type === "CDS")) out.push(rg);
    }
    return out;
  }

  function getAaPanelTarget() {
    var bounds = getActiveBounds();
    var refSeq = ((state.payload && state.payload.reference && state.payload.reference.sequence) || "").toUpperCase();
    var refLen = refSeq.length;
    if (refLen <= 0) return null;

    var codingRegs = getCodingRegionsList();
    var selectedReg = null;
    if (state.aaRegionId && state.aaRegionId !== "__FULL__") {
      for (var i = 0; i < codingRegs.length; i++) {
        if (codingRegs[i].id === state.aaRegionId) {
          selectedReg = codingRegs[i];
          break;
        }
      }
    }
    if (!selectedReg && state.aaRegionId !== "__FULL__" && codingRegs.length > 0) {
      // Default to active coding region if selected, else first coding region
      var act = getActiveRegion();
      if (act && (act.type === "Exon" || act.type === "CDS")) selectedReg = act;
      else selectedReg = codingRegs[0];
      state.aaRegionId = selectedReg.id;
      state.aaStrand = selectedReg.strand === "-" ? "-" : "+";
      state.aaFrame = (selectedReg.frame === 2 || selectedReg.frame === 3) ? selectedReg.frame : 1;
    }

    if (selectedReg) {
      return {
        id: selectedReg.id,
        name: selectedReg.name,
        type: selectedReg.type || "Exon",
        start: Math.max(1, Math.min(refLen, Number(selectedReg.start || 1))),
        end: Math.max(1, Math.min(refLen, Number(selectedReg.end || refLen))),
        strand: selectedReg.strand === "-" ? "-" : "+",
        frame: (selectedReg.frame === 2 || selectedReg.frame === 3) ? selectedReg.frame : 1,
        regionObj: selectedReg
      };
    }

    return {
      id: "__FULL__",
      name: _t("aa.full_ref"),
      type: "CDS",
      start: Math.max(1, Math.min(refLen, bounds.lo || 1)),
      end: Math.max(1, Math.min(refLen, bounds.hi || refLen)),
      strand: state.aaStrand === "-" ? "-" : "+",
      frame: (state.aaFrame === 2 || state.aaFrame === 3) ? state.aaFrame : 1,
      regionObj: null
    };
  }

  function getConfirmationInfoForPos(pos) {
    var decs = (state.triage && state.triage.decisions) || {};
    var dec = decs[String(pos)] || null;
    if (dec && dec.confirm === "confirmed_snp") {
      return { isConfirmed: true, kind: "confirmed", label: _t("aa.status_confirmed"), cls: "badge-plus" };
    }
    for (var fi = 0; fi < state.flags.length; fi++) {
      var fl = state.flags[fi];
      var fLo = Math.min(fl.pos, fl.end_pos != null ? fl.end_pos : fl.pos);
      var fHi = Math.max(fl.pos, fl.end_pos != null ? fl.end_pos : fl.pos);
      if (pos >= fLo && pos <= fHi && fl.status === "confirmed") {
        return { isConfirmed: true, kind: "verified_flag", label: _t("aa.status_verified_flag"), cls: "badge-plus" };
      }
    }
    if (dec && dec.swipe === "right" && dec.confirm !== "rejected_artifact") {
      return { isConfirmed: false, kind: "queued", label: _t("aa.status_queued"), cls: "badge-het" };
    }
    return { isConfirmed: false, kind: "candidate", label: _t("aa.status_candidate"), cls: "badge-ref" };
  }

  function computeAaPanelData(filteredRows) {
    if (typeof window === "undefined" || !window.AB1_ANNOTATION || typeof window.AB1_ANNOTATION.translateSequence !== "function") {
      return null;
    }
    var refSeq = ((state.payload && state.payload.reference && state.payload.reference.sequence) || "").toUpperCase();
    var target = getAaPanelTarget();
    if (!refSeq || !target) return null;

    var tr = window.AB1_ANNOTATION.translateSequence(refSeq, target.start, target.end, target.frame, target.strand);
    var orfScan = window.AB1_ANNOTATION.detectBestOrf(refSeq, target.start, target.end);
    var rows = Array.isArray(filteredRows) ? filteredRows : getFilteredRows();
    var sampleNames = getFilteredSampleNames();
    var synthRegion = [{
      id: target.id,
      name: target.name,
      type: "CDS",
      start: target.start,
      end: target.end,
      frame: target.frame,
      strand: target.strand
    }];

    var impactRows = [];
    var codonVarMap = {};
    var confirmedCount = 0;

    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (r.ref_pos < target.start || r.ref_pos > target.end) continue;
      var conf = getConfirmationInfoForPos(r.ref_pos);
      if (conf.isConfirmed) confirmedCount++;
      if (state.aaVariantScope === "confirmed" && !conf.isConfirmed) continue;

      var ann = window.AB1_ANNOTATION.annotateMatrixRow(refSeq, r, sampleNames, synthRegion);
      if (!ann) continue;

      // Collect affected samples (HOM_ALT / HET / INDEL)
      var callsMap = r.evalCalls || r.calls || {};
      var affSamples = [];
      for (var s = 0; s < sampleNames.length; s++) {
        var sn = sampleNames[s];
        var item = callsMap[sn];
        if (!item) continue;
        var eff = item.eff || item;
        if (eff.genotype_class === "HOM_ALT" || eff.genotype_class === "HET" || eff.genotype_class === "INDEL") {
          affSamples.push(sn + " (" + eff.call + ")");
        }
      }

      var dnaRef = target.strand === "-" ? compBase(r.ref_base) : r.ref_base;
      var dnaChange = (ann.ref_codon && ann.alt_codon)
        ? ("c." + ((ann.aa_pos - 1) * 3 + (ann.pos_in_codon || 1)) + dnaRef + ">" + (ann.alt_codon.charAt((ann.pos_in_codon || 1) - 1) || "?"))
        : ("Pos " + r.ref_pos);

      var entry = {
        ref_pos: r.ref_pos,
        ref_base: r.ref_base,
        conf: conf,
        ann: ann,
        dna_change: dnaChange,
        affected_samples: affSamples
      };
      impactRows.push(entry);

      if (ann.aa_pos != null) {
        var cKey = String(ann.aa_pos);
        if (!codonVarMap[cKey]) codonVarMap[cKey] = [];
        codonVarMap[cKey].push(entry);
      }
    }

    // Build mutant protein sequence (applying active/confirmed SNV amino acid changes)
    var mutP1 = [];
    for (var ci = 0; ci < tr.codons.length; ci++) {
      var cd = tr.codons[ci];
      var vars = codonVarMap[String(cd.codonNumber)];
      if (vars && vars.length > 0 && vars[0].ann && vars[0].ann.alt_aa1) {
        mutP1.push(vars[0].ann.alt_aa1);
      } else {
        mutP1.push(cd.aa1);
      }
    }

    return {
      target: target,
      translation: tr,
      orfScan: orfScan,
      impactRows: impactRows,
      codonVarMap: codonVarMap,
      confirmedCount: confirmedCount,
      mutProtein1: mutP1.join("")
    };
  }

  function renderAaPanel(filteredRows) {
    if (!el("aaPanel")) return;
    var data = computeAaPanelData(filteredRows);

    // Populate target region dropdown
    var regSel = el("aaRegionSelect");
    if (regSel) {
      var codingRegs = getCodingRegionsList();
      var optHtml = '<option value="__FULL__"' + (state.aaRegionId === "__FULL__" || !codingRegs.length ? " selected" : "") + '>' + escapeHtml(_t("aa.full_ref")) + '</option>';
      for (var ri = 0; ri < codingRegs.length; ri++) {
        var cg = codingRegs[ri];
        var selAttr = (data && data.target.id === cg.id) ? " selected" : "";
        optHtml += '<option value="' + escapeHtml(cg.id) + '"' + selAttr + '>'
          + escapeHtml(cg.name) + ' (' + cg.start + '\u2013' + cg.end + ', +' + ((cg.frame === 2 || cg.frame === 3) ? cg.frame : 1) + '/' + (cg.strand === "-" ? "-" : "+") + ')'
          + '</option>';
      }
      regSel.innerHTML = optHtml;
    }

    if (!data) {
      if (el("aaCodonGrid")) el("aaCodonGrid").innerHTML = "";
      if (el("aaImpactTableBody")) el("aaImpactTableBody").innerHTML = "";
      if (el("aaOrfStrip")) el("aaOrfStrip").innerHTML = "";
      return;
    }

    var target = data.target;
    var tr = data.translation;
    if (el("aaStrandSelect")) el("aaStrandSelect").value = target.strand;
    if (el("aaFrameSelect")) el("aaFrameSelect").value = String(target.frame);
    if (el("aaScopeAllBtn")) el("aaScopeAllBtn").classList.toggle("active", state.aaVariantScope !== "confirmed");
    if (el("aaScopeConfirmedBtn")) {
      el("aaScopeConfirmedBtn").classList.toggle("active", state.aaVariantScope === "confirmed");
      el("aaScopeConfirmedBtn").textContent = _t("aa.scope_confirmed") + " (" + data.confirmedCount + ")";
    }

    if (el("aaOrientationBadge")) {
      var isRev = target.strand === "-";
      el("aaOrientationBadge").className = "badge " + (isRev ? "badge-minus" : "badge-plus");
      el("aaOrientationBadge").textContent = (isRev ? "- RC (5'\u21923')" : "+ FWD (5'\u21923')") + " \u00B7 +" + target.frame + " \u00B7 " + tr.codons.length + " aa";
    }
    if (el("aaStopWarningBadge")) {
      if (tr.internalStopCount > 0) {
        el("aaStopWarningBadge").classList.remove("hidden");
        el("aaStopWarningBadge").textContent = "\u26A0 " + tr.internalStopCount + " internal stop (*)";
      } else {
        el("aaStopWarningBadge").classList.add("hidden");
      }
    }

    // 6-Frame ORF summary pills (transparent forward vs reverse comparison)
    var orfStrip = el("aaOrfStrip");
    if (orfStrip && data.orfScan && data.orfScan.allFrames) {
      var frames = data.orfScan.allFrames;
      var bestLbl = data.orfScan.best ? data.orfScan.best.label : "";
      var stripHtml = '<span>6-Frame ORF:</span>';
      for (var fi = 0; fi < frames.length; fi++) {
        var f = frames[fi];
        var isAct = (f.strand === target.strand && f.frame === target.frame);
        var isClean = f.internalStopCount === 0 && f.totalCodons > 0;
        var starMark = (f.label === bestLbl && f.totalCodons > 0) ? "\u2605 " : "";
        stripHtml += '<button type="button" class="aa-frame-pill' + (isAct ? " active" : "") + (isClean ? " clean-orf" : "") + '"'
          + ' data-aa-strand="' + escapeHtml(f.strand) + '" data-aa-frame="' + f.frame + '"'
          + ' title="Strand ' + escapeHtml(f.strand) + ', Frame +' + f.frame + ': ' + f.totalCodons + ' aa, ' + f.internalStopCount + ' internal stops, max ORF ' + f.maxOrfAa + ' aa">'
          + starMark + escapeHtml(f.label) + ' (' + f.internalStopCount + '*)'
          + '</button>';
      }
      orfStrip.innerHTML = stripHtml;
      var fBtns = orfStrip.querySelectorAll(".aa-frame-pill");
      for (var fb = 0; fb < fBtns.length; fb++) {
        fBtns[fb].onclick = function (ev) {
          var stVal = ev.currentTarget.getAttribute("data-aa-strand") === "-" ? "-" : "+";
          var frVal = Number(ev.currentTarget.getAttribute("data-aa-frame")) || 1;
          applyAaOrientationChange(stVal, frVal);
        };
      }
    }

    // Visual clickable codon & amino acid strip (cap visual tiles at 400 codons for fast DOM)
    var grid = el("aaCodonGrid");
    if (grid) {
      var maxTiles = Math.min(tr.codons.length, 400);
      var tilesHtml = "";
      for (var ci = 0; ci < maxTiles; ci++) {
        var cd = tr.codons[ci];
        var vars = data.codonVarMap[String(cd.codonNumber)] || null;
        var cls = "aa-tile";
        var altLine = "";
        var tip = "Codon #" + cd.codonNumber + " (" + cd.codon + " -> " + cd.aa3 + " / " + cd.aa1 + ") | Ref #" + cd.genomicPositions.join(",");
        if (vars && vars.length > 0) {
          var v0 = vars[0];
          var cons = v0.ann.consequence || "";
          if (cons === "Synonymous") cls += " aa-tile-syn";
          else if (cons === "Missense") cls += " aa-tile-mis";
          else if (cons === "Nonsense") cls += " aa-tile-non";
          else if (cons === "Frameshift") cls += " aa-tile-fs";
          else cls += " aa-tile-mis";
          if (v0.conf.isConfirmed) cls += " aa-tile-confirmed";
          altLine = '<span class="aa-tile-alt">' + (v0.conf.isConfirmed ? "\u2713 " : "") + escapeHtml(v0.ann.alt_aa || v0.ann.consequence) + '</span>';
          tip += " | " + v0.ann.hgvs_p + " (" + cons + ") [" + v0.conf.label + "]";
        } else if (cd.isStart) {
          cls += " aa-tile-start";
        } else if (cd.isStop) {
          cls += " aa-tile-stop";
        }
        var jumpPos = (vars && vars.length > 0) ? vars[0].ref_pos : cd.genomicPositions[0];
        tilesHtml += '<button type="button" class="' + cls + '" data-aa-jump="' + jumpPos + '" title="' + escapeHtml(tip) + '">'
          + '<span class="aa-tile-num">' + cd.codonNumber + '</span>'
          + '<span class="aa-tile-aa">' + escapeHtml(cd.aa3) + '</span>'
          + '<span class="aa-tile-codon">' + escapeHtml(cd.codon) + '</span>'
          + altLine
          + '</button>';
      }
      if (tr.codons.length > maxTiles) {
        tilesHtml += '<span class="track-count-pill">+' + (tr.codons.length - maxTiles) + ' aa</span>';
      }
      grid.innerHTML = tilesHtml;
      var tileEls = grid.querySelectorAll("[data-aa-jump]");
      for (var ti = 0; ti < tileEls.length; ti++) {
        tileEls[ti].onclick = function (ev) {
          var jp = Number(ev.currentTarget.getAttribute("data-aa-jump"));
          if (!isNaN(jp) && jp > 0) navigateToPos(jp, true);
        };
      }
    }

    // Bottom Impact Table (Confirmed / Active SNPs vs Reference)
    if (el("aaImpactCountBadge")) {
      el("aaImpactCountBadge").textContent = String(data.impactRows.length);
    }
    var tbody = el("aaImpactTableBody");
    if (tbody) {
      if (data.impactRows.length === 0) {
        var emptyTxt = state.aaVariantScope === "confirmed" ? _t("aa.empty_confirmed") : _t("aa.empty_all");
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--text-faint);padding:14px;">' + escapeHtml(emptyTxt) + '</td></tr>';
      } else {
        var tbHtml = "";
        for (var rIdx = 0; rIdx < data.impactRows.length; rIdx++) {
          var ir = data.impactRows[rIdx];
          var an = ir.ann;
          var codonArrow = (an.ref_codon && an.alt_codon)
            ? (escapeHtml(an.ref_codon) + " &rarr; " + escapeHtml(an.alt_codon))
            : "\u2014";
          var aaArrow = (an.ref_aa && an.alt_aa)
            ? (escapeHtml(an.ref_aa) + (an.aa_pos || "") + " &rarr; " + escapeHtml(an.alt_aa) + " (<strong>" + escapeHtml(an.hgvs_p) + "</strong>)")
            : ("<strong>" + escapeHtml(an.hgvs_p || "\u2014") + "</strong>");
          var samplePreview = ir.affected_samples.slice(0, 4).join(", ")
            + (ir.affected_samples.length > 4 ? (" +" + (ir.affected_samples.length - 4)) : "");
          tbHtml += '<tr>'
            + '<td><button type="button" class="aa-pos-link" data-aa-jump="' + ir.ref_pos + '">#' + ir.ref_pos + '</button></td>'
            + '<td><span class="badge ' + escapeHtml(ir.conf.cls) + '">' + escapeHtml(ir.conf.label) + '</span></td>'
            + '<td style="font-family:var(--font-mono);">' + escapeHtml(ir.dna_change) + '</td>'
            + '<td style="font-family:var(--font-mono);">' + codonArrow + '</td>'
            + '<td style="font-family:var(--font-mono);">' + aaArrow + '</td>'
            + '<td>' + renderAaBadgeHtml(an) + '</td>'
            + '<td style="font-size:11.5px;color:var(--text-muted);">' + escapeHtml(samplePreview || "\u2014") + '</td>'
            + '</tr>';
        }
        tbody.innerHTML = tbHtml;
        var jumpBtns = tbody.querySelectorAll("[data-aa-jump]");
        for (var ji = 0; ji < jumpBtns.length; ji++) {
          jumpBtns[ji].onclick = function (ev) {
            var jp2 = Number(ev.currentTarget.getAttribute("data-aa-jump"));
            if (!isNaN(jp2) && jp2 > 0) navigateToPos(jp2, true);
          };
        }
      }
    }
  }

  function applyAaOrientationChange(strandVal, frameVal) {
    state.aaStrand = strandVal === "-" ? "-" : "+";
    state.aaFrame = (Number(frameVal) === 2 || Number(frameVal) === 3) ? Number(frameVal) : 1;
    // If a defined Exon/CDS region is currently selected in the AA panel, keep it synced!
    if (state.aaRegionId && state.aaRegionId !== "__FULL__") {
      for (var i = 0; i < state.regions.length; i++) {
        if (state.regions[i].id === state.aaRegionId) {
          state.regions[i].strand = state.aaStrand;
          state.regions[i].frame = state.aaFrame;
          markDirty();
          renderRegionBar();
          break;
        }
      }
    }
    renderMatrix();
    renderChromatogram();
  }

  function autoDetectAaOrf() {
    var data = computeAaPanelData();
    if (!data || !data.orfScan || !data.orfScan.best) return null;
    var best = data.orfScan.best;
    applyAaOrientationChange(best.strand, best.frame);
    showToast("Auto ORF: " + best.label + " (" + best.internalStopCount + " internal stops, max " + best.maxOrfAa + " aa)", "ok");
    return best;
  }

  function wireAaPanelEvents() {
    if (el("toggleAaPanelBtn") && el("aaPanelBody")) {
      el("toggleAaPanelBtn").onclick = function () {
        var b = el("aaPanelBody");
        b.classList.toggle("hidden");
        el("toggleAaPanelBtn").textContent = b.classList.contains("hidden") ? _t("btn.expand") : _t("btn.collapse");
      };
    }
    if (el("aaRegionSelect")) {
      el("aaRegionSelect").onchange = function () {
        state.aaRegionId = el("aaRegionSelect").value || "__FULL__";
        var regs = getCodingRegionsList();
        for (var i = 0; i < regs.length; i++) {
          if (regs[i].id === state.aaRegionId) {
            state.aaStrand = regs[i].strand === "-" ? "-" : "+";
            state.aaFrame = (regs[i].frame === 2 || regs[i].frame === 3) ? regs[i].frame : 1;
            break;
          }
        }
        renderAaPanel();
      };
    }
    if (el("aaStrandSelect")) {
      el("aaStrandSelect").onchange = function () {
        applyAaOrientationChange(el("aaStrandSelect").value, state.aaFrame);
      };
    }
    if (el("aaFrameSelect")) {
      el("aaFrameSelect").onchange = function () {
        applyAaOrientationChange(state.aaStrand, Number(el("aaFrameSelect").value));
      };
    }
    if (el("aaAutoOrfBtn")) {
      el("aaAutoOrfBtn").onclick = autoDetectAaOrf;
    }
    if (el("aaScopeAllBtn")) {
      el("aaScopeAllBtn").onclick = function () {
        state.aaVariantScope = "all";
        renderAaPanel();
      };
    }
    if (el("aaScopeConfirmedBtn")) {
      el("aaScopeConfirmedBtn").onclick = function () {
        state.aaVariantScope = "confirmed";
        renderAaPanel();
      };
    }
    if (el("aaCopyRefBtn")) {
      el("aaCopyRefBtn").onclick = function () {
        var data = computeAaPanelData();
        if (!data || !data.translation.protein1) return;
        var fasta = ">" + data.target.name + "_Ref_" + data.target.strand + data.target.frame + "\n" + data.translation.protein1 + "\n";
        copyTextWithFlash(fasta, el("aaCopyRefBtn"));
      };
    }
    if (el("aaCopyMutBtn")) {
      el("aaCopyMutBtn").onclick = function () {
        var data = computeAaPanelData();
        if (!data || !data.mutProtein1) return;
        var tag = state.aaVariantScope === "confirmed" ? "ConfirmedMut" : "Mut";
        var fasta = ">" + data.target.name + "_" + tag + "_" + data.target.strand + data.target.frame + "\n" + data.mutProtein1 + "\n";
        copyTextWithFlash(fasta, el("aaCopyMutBtn"));
      };
    }
    if (el("aaExportCsvBtn")) {
      el("aaExportCsvBtn").onclick = function () {
        var data = computeAaPanelData();
        if (!data) return;
        var headers = ["Ref_Pos", "Status", "Region", "Strand", "Frame", "DNA_Change", "Ref_Codon", "Alt_Codon", "Ref_AA", "Alt_AA", "HGVS_p", "Consequence", "Affected_Samples"];
        var lines = [headers.join(",")];
        for (var i = 0; i < data.impactRows.length; i++) {
          var r = data.impactRows[i];
          var a = r.ann;
          var vals = [
            r.ref_pos, r.conf.kind, data.target.name, data.target.strand, data.target.frame,
            r.dna_change, a.ref_codon || "", a.alt_codon || "", a.ref_aa || "", a.alt_aa || "",
            a.hgvs_p || "", a.consequence || "", r.affected_samples.join("; ")
          ];
          lines.push(vals.map(function (v) {
            var s = String(v == null ? "" : v);
            return (s.indexOf(",") >= 0 || s.indexOf('"') >= 0 || s.indexOf("\n") >= 0)
              ? ('"' + s.replace(/"/g, '""') + '"')
              : s;
          }).join(","));
        }
        downloadBlob(lines.join("\n") + "\n", "amino_acid_impact.csv", "text/csv;charset=utf-8");
      };
    }
  }

  function init() {
    var rawJson = el("reportDataJson").textContent || "{}";
    var initial = {};
    try {
      initial = JSON.parse(rawJson);
    } catch (err) {
      initial = {};
    }
    var metaEl = el("initialProjectMetaJson");
    if (metaEl && metaEl.textContent) {
      try {
        var parsedMeta = JSON.parse(metaEl.textContent);
        if (parsedMeta && typeof parsedMeta === "object" && (parsedMeta.id || parsedMeta.name)) {
          state.activeProjectMeta = parsedMeta;
        }
      } catch (err2) {
        state.activeProjectMeta = null;
      }
    }
    var projsEl = el("initialProjectsJson");
    if (projsEl && projsEl.textContent) {
      try {
        var parsedProjs = JSON.parse(projsEl.textContent);
        if (Array.isArray(parsedProjs)) {
          state.projectsList = parsedProjs;
        }
      } catch (err3) {
        state.projectsList = [];
      }
    }
    wireEvents();
    loadPayload(initial);
    if (state.activeProjectMeta && state.activeProjectMeta.ui_state) {
      applyUiState(state.activeProjectMeta.ui_state);
    }
    setDirty(false);
    setupUploadPanel();
    setupStudyWorkspace();
    setupTriageAndConfirmUi();
    wireAaPanelEvents();
    renderAaPanel();
    updateNavBadges();
    var hasLoadedStudy = !!(
      (state.activeProjectMeta && state.activeProjectMeta.id)
      || (initial && Array.isArray(initial.sample_names) && initial.sample_names.length > 0)
    );
    if (SERVER_MODE && PROJECTS_ENABLED && !hasLoadedStudy) {
      switchView("home");
    } else {
      switchView("workspace");
      renderStudyBar();
      refreshProjectsList();
    }
    if (typeof window !== "undefined" && window.AB1_I18N && typeof window.AB1_I18N.applyDOM === "function") {
      window.AB1_I18N.applyDOM(document);
    }
    if (typeof window !== "undefined" && window.AB1_CITATION && typeof window.AB1_CITATION.wireCiteUi === "function") {
      window.AB1_CITATION.wireCiteUi(showToast);
    }
    if (typeof window !== "undefined" && window.AB1_HELP && typeof window.AB1_HELP.wireHelpUi === "function") {
      window.AB1_HELP.wireHelpUi();
    }
    if (typeof window !== "undefined") {
      window.__ab1Suite = {
        extractSelectedSequence: extractSelectedSequence,
        formatSelectionFasta: formatSelectionFasta,
        buildClientXlsxBytes: buildClientXlsxBytes,
        buildChromatogramSvg: buildChromatogramSvg,
        getEffectiveHalfBp: getEffectiveHalfBp,
        formatPositionLabel: formatPositionLabel,
        getRegionForPos: getRegionForPos,
        getSampleRawAb1Pos: getSampleRawAb1Pos,
        collectUiState: collectUiState,
        applyUiState: applyUiState,
        switchView: switchView,
        setDirty: setDirty,
        markDirty: markDirty,
        renderHomeGrid: renderHomeGrid,
        setFocusRange: setFocusRange,
        clearFocusRange: clearFocusRange,
        getActiveBounds: getActiveBounds,
        addFlag: addFlag,
        updateFlag: updateFlag,
        removeFlag: removeFlag,
        jumpToFlag: jumpToFlag,
        getFlags: getFlags,
        getTriageQueue: getTriageQueue,
        getTriageSamples: getTriageSamples,
        swipeTriage: swipeTriage,
        undoTriage: undoTriage,
        confirmTriage: confirmTriage,
        getTriageState: getTriageState,
        buildConfirmedSnpsXlsxBytes: buildConfirmedSnpsXlsxBytes,
        setLang: function (lang, opts) { return window.AB1_I18N ? window.AB1_I18N.setLang(lang, opts) : "en"; },
        getLang: function () { return window.AB1_I18N ? window.AB1_I18N.getLang() : "en"; },
        openCiteModal: function (tab) { if (window.AB1_CITATION) window.AB1_CITATION.openCiteModal(tab); },
        openHelpModal: function (tab) { if (window.AB1_HELP) window.AB1_HELP.openHelpModal(tab); },
        formatBibtex: function () { return window.AB1_CITATION ? window.AB1_CITATION.formatBibtex() : ""; },
        formatApa: function () { return window.AB1_CITATION ? window.AB1_CITATION.formatApa() : ""; },
        formatRis: function () { return window.AB1_CITATION ? window.AB1_CITATION.formatRis() : ""; },
        annotateVariant: function (refSeq, refPos, refBase, altCall, regs) {
          return window.AB1_ANNOTATION
            ? window.AB1_ANNOTATION.annotateVariant(refSeq, refPos, refBase, altCall, regs || state.regions)
            : null;
        },
        renderAaPanel: renderAaPanel,
        autoDetectAaOrf: autoDetectAaOrf,
        getFrStatusForPos: getFrStatusForPos,
        getState: function () { return state; }
      };
      window.__AB1_DEBUG_API__ = window.__ab1Suite;
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
