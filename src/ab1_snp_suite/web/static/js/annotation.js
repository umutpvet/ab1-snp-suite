(function () {
  "use strict";

  // NCBI Translation Table 1 (Standard Genetic Code)
  var CODON_TABLE = {
    TTT: ["Phe", "F"], TTC: ["Phe", "F"], TTA: ["Leu", "L"], TTG: ["Leu", "L"],
    CTT: ["Leu", "L"], CTC: ["Leu", "L"], CTA: ["Leu", "L"], CTG: ["Leu", "L"],
    ATT: ["Ile", "I"], ATC: ["Ile", "I"], ATA: ["Ile", "I"], ATG: ["Met", "M"],
    GTT: ["Val", "V"], GTC: ["Val", "V"], GTA: ["Val", "V"], GTG: ["Val", "V"],
    TCT: ["Ser", "S"], TCC: ["Ser", "S"], TCA: ["Ser", "S"], TCG: ["Ser", "S"],
    CCT: ["Pro", "P"], CCC: ["Pro", "P"], CCA: ["Pro", "P"], CCG: ["Pro", "P"],
    ACT: ["Thr", "T"], ACC: ["Thr", "T"], ACA: ["Thr", "T"], ACG: ["Thr", "T"],
    GCT: ["Ala", "A"], GCC: ["Ala", "A"], GCA: ["Ala", "A"], GCG: ["Ala", "A"],
    TAT: ["Tyr", "Y"], TAC: ["Tyr", "Y"], TAA: ["*", "*"],   TAG: ["*", "*"],
    CAT: ["His", "H"], CAC: ["His", "H"], CAA: ["Gln", "Q"], CAG: ["Gln", "Q"],
    AAT: ["Asn", "N"], AAC: ["Asn", "N"], AAA: ["Lys", "K"], AAG: ["Lys", "K"],
    GAT: ["Asp", "D"], GAC: ["Asp", "D"], GAA: ["Glu", "E"], GAG: ["Glu", "E"],
    TGT: ["Cys", "C"], TGC: ["Cys", "C"], TGA: ["*", "*"],   TGG: ["Trp", "W"],
    CGT: ["Arg", "R"], CGC: ["Arg", "R"], CGA: ["Arg", "R"], CGG: ["Arg", "R"],
    AGT: ["Ser", "S"], AGC: ["Ser", "S"], AGA: ["Arg", "R"], AGG: ["Arg", "R"],
    GGT: ["Gly", "G"], GGC: ["Gly", "G"], GGA: ["Gly", "G"], GGG: ["Gly", "G"]
  };

  var COMP = { A: "T", T: "A", C: "G", G: "C", N: "N" };

  var IUPAC_BASES = {
    R: ["A", "G"],
    Y: ["C", "T"],
    S: ["G", "C"],
    W: ["A", "T"],
    K: ["G", "T"],
    M: ["A", "C"]
  };

  function compBase(ch) {
    var u = String(ch || "").toUpperCase();
    return COMP[u] || "N";
  }

  function revComp(seq) {
    var s = String(seq || "").toUpperCase();
    var out = "";
    for (var i = s.length - 1; i >= 0; i--) {
      out += compBase(s.charAt(i));
    }
    return out;
  }

  function translateCodon(codon) {
    var c = String(codon || "").toUpperCase().replace(/U/g, "T");
    var entry = CODON_TABLE[c];
    if (!entry) return null;
    return { aa3: entry[0], aa1: entry[1] };
  }

  function isCodingRegion(region) {
    if (!region || typeof region !== "object") return false;
    var t = String(region.type || "").toLowerCase();
    return t === "exon" || t === "cds";
  }

  function findCodingRegion(refPos, regions) {
    if (!regions || refPos == null) return null;
    var p = Number(refPos);
    if (isNaN(p)) return null;
    if (!Array.isArray(regions)) {
      if (isCodingRegion(regions) && p >= Number(regions.start) && p <= Number(regions.end)) {
        return regions;
      }
      return null;
    }
    for (var i = 0; i < regions.length; i++) {
      var r = regions[i];
      if (isCodingRegion(r) && p >= Number(r.start) && p <= Number(r.end)) {
        return r;
      }
    }
    return null;
  }

  function resolveAltAllele(refBase, altCall) {
    var rb = String(refBase || "").trim().toUpperCase();
    var ac = String(altCall || "").trim().toUpperCase();
    if (!ac || ac === "." || ac === "N") return null;

    if (ac === "-" || ac.indexOf("DEL") === 0) {
      var delLen = 1;
      var mDel = ac.match(/^DEL[:_]?(\d+)$/);
      if (mDel) delLen = Math.max(1, parseInt(mDel[1], 10));
      else if (/^-+$/.test(ac)) delLen = ac.length;
      return { kind: "indel", deltaLen: -delLen, altBase: ac };
    }
    if (ac.indexOf("INS") === 0) {
      var insSeq = "";
      var mIns = ac.match(/^INS[:_]?([ACGTN]+)$/i);
      if (mIns) insSeq = mIns[1];
      else {
        var mInsN = ac.match(/^INS[:_]?(\d+)$/);
        insSeq = mInsN ? new Array(parseInt(mInsN[1], 10) + 1).join("N") : "N";
      }
      return { kind: "indel", deltaLen: insSeq.length, altBase: ac };
    }
    if (IUPAC_BASES[ac]) {
      var pair = IUPAC_BASES[ac];
      var chosen = pair[0] === rb ? pair[1] : pair[0];
      return { kind: "snv", altBase: chosen, isHet: true };
    }
    if (ac.length === 1 && COMP[ac] && ac !== "N") {
      return { kind: "snv", altBase: ac, isHet: false };
    }
    if (/^[ACGT]+$/.test(ac) && rb.length >= 1 && ac.length !== rb.length) {
      return { kind: "indel", deltaLen: ac.length - rb.length, altBase: ac };
    }
    return null;
  }

  function annotateVariant(refSeq, refPos, refBase, altCall, regions) {
    var seq = String(refSeq || "").toUpperCase();
    var pos = Math.round(Number(refPos));
    if (!seq || isNaN(pos) || pos < 1 || pos > seq.length) return null;

    var region = findCodingRegion(pos, regions);
    if (!region) return null;

    var rStart = Math.max(1, Math.round(Number(region.start)));
    var rEnd = Math.min(seq.length, Math.round(Number(region.end)));
    if (rStart > rEnd || pos < rStart || pos > rEnd) return null;

    var frameRaw = Number(region.frame);
    var frame = (frameRaw === 2 || frameRaw === 3) ? frameRaw : 1;
    var strand = String(region.strand || "+").trim() === "-" ? "-" : "+";

    var offset = strand === "+"
      ? ((pos - rStart) - (frame - 1))
      : ((rEnd - pos) - (frame - 1));
    if (offset < 0) return null;

    var codonIdx = Math.floor(offset / 3);
    var posInCodon = offset % 3;
    var aaPos = codonIdx + 1;

    var refCodon = "";
    if (strand === "+") {
      var cStart0 = (rStart - 1) + (frame - 1) + codonIdx * 3;
      if (cStart0 < 0 || cStart0 + 3 > rEnd || cStart0 + 3 > seq.length) return null;
      refCodon = seq.slice(cStart0, cStart0 + 3);
    } else {
      var g0 = rEnd - (frame - 1) - codonIdx * 3; // 1-based first base of codon on coding strand
      var g2 = g0 - 2;
      if (g2 < rStart || g2 < 1 || g0 > seq.length) return null;
      refCodon = compBase(seq.charAt(g0 - 1))
        + compBase(seq.charAt(g0 - 2))
        + compBase(seq.charAt(g0 - 3));
    }

    var refAA = translateCodon(refCodon);
    if (!refAA) return null;

    var actualRefBase = String(refBase || seq.charAt(pos - 1)).toUpperCase();
    var resolved = resolveAltAllele(actualRefBase, altCall);
    if (!resolved) return null;

    if (resolved.kind === "indel") {
      var isFrameshift = Math.abs(resolved.deltaLen) % 3 !== 0;
      var indelConseq = isFrameshift ? "Frameshift" : "In-frame Indel";
      var indelHgvs = isFrameshift
        ? ("p." + refAA.aa3 + aaPos + "fs")
        : ("p." + refAA.aa3 + aaPos + (resolved.deltaLen > 0 ? "ins" : "del"));
      var indelCls = isFrameshift ? "aa-fs" : "aa-inframe";
      return {
        region_id: region.id || "",
        region_name: region.name || "",
        region_type: region.type || "Exon",
        frame: frame,
        strand: strand,
        codon_index: aaPos,
        codon_pos: posInCodon + 1,
        ref_codon: refCodon,
        alt_codon: resolved.altBase,
        ref_aa: refAA.aa3,
        alt_aa: isFrameshift ? "fs" : refAA.aa3,
        ref_aa1: refAA.aa1,
        alt_aa1: isFrameshift ? "fs" : refAA.aa1,
        hgvs_p: indelHgvs,
        consequence: indelConseq,
        css_class: indelCls,
        badge_text: indelHgvs + " (" + indelConseq + ")"
      };
    }

    var altBase = resolved.altBase;
    if (altBase === actualRefBase) {
      return {
        region_id: region.id || "",
        region_name: region.name || "",
        region_type: region.type || "Exon",
        frame: frame,
        strand: strand,
        codon_index: aaPos,
        codon_pos: posInCodon + 1,
        ref_codon: refCodon,
        alt_codon: refCodon,
        ref_aa: refAA.aa3,
        alt_aa: refAA.aa3,
        ref_aa1: refAA.aa1,
        alt_aa1: refAA.aa1,
        hgvs_p: "p." + refAA.aa3 + aaPos + "=",
        consequence: "Reference",
        css_class: "aa-syn",
        badge_text: "p." + refAA.aa3 + aaPos + " (Ref)"
      };
    }

    var altCodingBase = strand === "+" ? altBase : compBase(altBase);
    var altCodon = refCodon.slice(0, posInCodon) + altCodingBase + refCodon.slice(posInCodon + 1);
    var altAA = translateCodon(altCodon);
    if (!altAA) return null;

    var consequence = "Missense";
    var hgvsP = "p." + refAA.aa3 + aaPos + altAA.aa3;
    var cssClass = "aa-mis";

    if (refAA.aa1 === altAA.aa1) {
      consequence = "Synonymous";
      hgvsP = "p." + refAA.aa3 + aaPos + "=";
      cssClass = "aa-syn";
    } else if (refAA.aa1 !== "*" && altAA.aa1 === "*") {
      consequence = "Nonsense";
      hgvsP = "p." + refAA.aa3 + aaPos + "*";
      cssClass = "aa-non";
    } else if (refAA.aa1 === "*" && altAA.aa1 !== "*") {
      consequence = "Stop-loss";
      hgvsP = "p.*" + aaPos + altAA.aa3 + "ext";
      cssClass = "aa-stop-loss";
    }

    return {
      region_id: region.id || "",
      region_name: region.name || "",
      region_type: region.type || "Exon",
      frame: frame,
      strand: strand,
      codon_index: aaPos,
      codon_pos: posInCodon + 1,
      ref_codon: refCodon,
      alt_codon: altCodon,
      ref_aa: refAA.aa3,
      alt_aa: altAA.aa3,
      ref_aa1: refAA.aa1,
      alt_aa1: altAA.aa1,
      hgvs_p: hgvsP,
      consequence: consequence,
      css_class: cssClass,
      badge_text: hgvsP + " (" + consequence + ")"
    };
  }

  function annotateMatrixRow(refSeq, row, sampleNames, regions) {
    if (!row || !regions || !regions.length) return null;
    var callsMap = row.evalCalls || row.calls || {};
    var names = Array.isArray(sampleNames) ? sampleNames : Object.keys(callsMap);
    var counts = {};
    var bestCall = "";
    var bestCount = 0;

    for (var i = 0; i < names.length; i++) {
      var entry = callsMap[names[i]];
      if (!entry) continue;
      var eff = entry.eff || entry;
      var gcls = eff.genotype_class;
      if (gcls !== "HOM_ALT" && gcls !== "HET" && gcls !== "INDEL") continue;
      var cStr = String(eff.call || "").trim().toUpperCase();
      if (!cStr || cStr === ".") continue;
      counts[cStr] = (counts[cStr] || 0) + 1;
      if (counts[cStr] > bestCount) {
        bestCount = counts[cStr];
        bestCall = cStr;
      }
    }
    if (!bestCall) return null;
    return annotateVariant(refSeq, row.ref_pos, row.ref_base, bestCall, regions);
  }

  function translateSequence(refSeq, startPos, endPos, frame, strand) {
    var seq = String(refSeq || "").toUpperCase();
    var len = seq.length;
    if (!len) {
      return {
        strand: "+", frame: 1, startPos: 1, endPos: 0,
        codingSeq: "", codons: [], protein1: "", protein3: "",
        stopCount: 0, internalStopCount: 0, maxOrfAa: 0, hasStartMet: false
      };
    }
    var sPos = Math.max(1, Math.min(len, Math.round(Number(startPos || 1))));
    var ePos = Math.max(sPos, Math.min(len, Math.round(Number(endPos || len))));
    var fr = (Number(frame) === 2 || Number(frame) === 3) ? Number(frame) : 1;
    var st = String(strand || "+").trim() === "-" ? "-" : "+";

    var rawSlice = seq.slice(sPos - 1, ePos);
    var codingFull = st === "-" ? revComp(rawSlice) : rawSlice;
    var codingSeq = codingFull.slice(fr - 1);
    var nCodons = Math.floor(codingSeq.length / 3);
    var codons = [];
    var p1 = [];
    var p3 = [];
    var stopCount = 0;
    var internalStopCount = 0;
    var curRun = 0;
    var maxOrf = 0;

    for (var i = 0; i < nCodons; i++) {
      var offset = (fr - 1) + i * 3;
      var trip = codingSeq.slice(i * 3, i * 3 + 3);
      var aa = translateCodon(trip) || { aa3: "Xaa", aa1: "X" };
      var g1 = st === "+" ? (sPos + offset) : (ePos - offset);
      var g2 = st === "+" ? (g1 + 1) : (g1 - 1);
      var g3 = st === "+" ? (g1 + 2) : (g1 - 2);
      var isStop = aa.aa1 === "*";
      if (isStop) {
        stopCount++;
        if (i < nCodons - 1) internalStopCount++;
        if (curRun > maxOrf) maxOrf = curRun;
        curRun = 0;
      } else {
        curRun++;
      }
      codons.push({
        codonNumber: i + 1,
        codon: trip,
        aa3: aa.aa3,
        aa1: aa.aa1,
        isStop: isStop,
        isStart: trip === "ATG",
        genomicPositions: [g1, g2, g3],
        genomicStart: Math.min(g1, g3),
        genomicEnd: Math.max(g1, g3)
      });
      p1.push(aa.aa1);
      p3.push(aa.aa3);
    }
    if (curRun > maxOrf) maxOrf = curRun;

    return {
      strand: st,
      frame: fr,
      startPos: sPos,
      endPos: ePos,
      codingSeq: codingSeq,
      codons: codons,
      protein1: p1.join(""),
      protein3: p3.join("-"),
      stopCount: stopCount,
      internalStopCount: internalStopCount,
      maxOrfAa: maxOrf,
      hasStartMet: codons.length > 0 && codons[0].codon === "ATG"
    };
  }

  function detectBestOrf(refSeq, startPos, endPos) {
    var candidates = [];
    var strands = ["+", "-"];
    var frames = [1, 2, 3];
    for (var si = 0; si < strands.length; si++) {
      for (var fi = 0; fi < frames.length; fi++) {
        var tr = translateSequence(refSeq, startPos, endPos, frames[fi], strands[si]);
        var hasTerminalStop = tr.codons.length > 0 && tr.codons[tr.codons.length - 1].isStop;
        // Score strongly prefers zero/fewest internal stop codons, then longest uninterrupted ORF,
        // with biological bonuses for a canonical ATG start codon and terminal stop codon.
        var score = (tr.maxOrfAa * 10)
          - (tr.internalStopCount * 1000)
          + (tr.hasStartMet ? 25 : 0)
          + (hasTerminalStop && tr.internalStopCount === 0 ? 15 : 0);
        candidates.push({
          strand: tr.strand,
          frame: tr.frame,
          label: tr.strand + String(tr.frame),
          totalCodons: tr.codons.length,
          stopCount: tr.stopCount,
          internalStopCount: tr.internalStopCount,
          maxOrfAa: tr.maxOrfAa,
          hasStartMet: tr.hasStartMet,
          hasTerminalStop: hasTerminalStop,
          score: score
        });
      }
    }
    var sorted = candidates.slice().sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      if (a.internalStopCount !== b.internalStopCount) return a.internalStopCount - b.internalStopCount;
      if (b.maxOrfAa !== a.maxOrfAa) return b.maxOrfAa - a.maxOrfAa;
      return (a.strand === "+" ? 0 : 1) - (b.strand === "+" ? 0 : 1);
    });
    return {
      best: sorted[0] || { strand: "+", frame: 1, label: "+1", internalStopCount: 0, maxOrfAa: 0, totalCodons: 0, hasStartMet: false },
      allFrames: candidates
    };
  }

  if (typeof window !== "undefined") {
    window.AB1_ANNOTATION = {
      CODON_TABLE: CODON_TABLE,
      compBase: compBase,
      revComp: revComp,
      translateCodon: translateCodon,
      isCodingRegion: isCodingRegion,
      findCodingRegion: findCodingRegion,
      annotateVariant: annotateVariant,
      annotateMatrixRow: annotateMatrixRow,
      translateSequence: translateSequence,
      detectBestOrf: detectBestOrf
    };
  }
})();
