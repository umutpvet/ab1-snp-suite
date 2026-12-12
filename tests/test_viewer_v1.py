"""Tests for v1.0.0 modular web assets, EN/TR i18n, Cite UI, AA translation, and F/R UI."""

from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
import unittest
from importlib import resources
from pathlib import Path

from ab1_snp_suite import viewer
from ab1_snp_suite.exporter import build_report_payload
from ab1_snp_suite.snp_caller import run_analysis
from tests.abif_factory import create_synthetic_ab1
from tests.test_alignment_and_snps import build_test_reference

_JSC_BIN = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc"


def _make_jsc_harness(html: str, payload: dict, extra_js: str) -> str:
    """Build a self-contained JavaScriptCore harness that mocks enough DOM for v1.0.0 tests."""
    m_cite = re.search(
        r'<script\s+id="citationMetaJson"\s+type="application/json">(.*?)</script>',
        html,
        flags=re.DOTALL,
    )
    cite_meta_str = m_cite.group(1) if m_cite else "{}"
    js_blocks = re.findall(r"<script>(.*?)</script>", html, flags=re.DOTALL)
    assert js_blocks, "Expected inline <script> block in HTML"
    js_code = js_blocks[-1]

    return (
        "var __rawPayload = " + json.dumps(payload) + ";\n"
        "var __rawCite = " + json.dumps(cite_meta_str) + ";\n"
        "var __mkEl = function(id, attrs) {\n"
        "  var _cls = {};\n"
        "  var _attrs = attrs || {};\n"
        "  return {\n"
        "    id: id, value: '',\n"
        "    textContent: id === 'reportDataJson' ? JSON.stringify(__rawPayload) : (id === 'citationMetaJson' ? __rawCite : ''),\n"
        "    innerHTML: '', checked: true, disabled: false, style: {}, clientWidth: 960, width: 960, height: 400,\n"
        "    classList: {\n"
        "      add: function(c){ _cls[c] = true; },\n"
        "      remove: function(c){ delete _cls[c]; },\n"
        "      toggle: function(c, f){ if (f === undefined) { if (_cls[c]) delete _cls[c]; else _cls[c] = true; } else if (f) _cls[c] = true; else delete _cls[c]; },\n"
        "      contains: function(c){ return !!_cls[c]; }\n"
        "    },\n"
        "    getContext: function(){ return { setTransform:function(){}, fillRect:function(){}, strokeRect:function(){},\n"
        "      beginPath:function(){}, closePath:function(){}, fill:function(){}, moveTo:function(){}, lineTo:function(){}, stroke:function(){}, save:function(){},\n"
        "      restore:function(){}, clip:function(){}, rect:function(){}, setLineDash:function(){}, fillText:function(){},\n"
        "      measureText:function(){ return { width: 40 }; } }; },\n"
        "    querySelectorAll: function(){ return []; }, addEventListener: function(){},\n"
        "    getBoundingClientRect: function(){ return { left: 0, top: 0, width: 960, height: 400 }; },\n"
        "    setAttribute: function(k, v){ _attrs[k] = String(v); },\n"
        "    getAttribute: function(k){ return _attrs[k] != null ? _attrs[k] : ''; }\n"
        "  };\n"
        "};\n"
        "var __els = {};\n"
        "__els['homeNewStudyBtn'] = __mkEl('homeNewStudyBtn', { 'data-i18n': 'home.new_study' });\n"
        "__els['citeBtn'] = __mkEl('citeBtn', { 'data-i18n': 'btn.cite' });\n"
        "__els['navWorkspaceBtn'] = __mkEl('navWorkspaceBtn', { 'data-i18n': 'nav.workspace' });\n"
        "__els['homeSearchInput'] = __mkEl('homeSearchInput', { 'data-i18n-placeholder': 'home.search_placeholder' });\n"
        "var __docAttrs = {};\n"
        "var document = {\n"
        "  readyState: 'complete',\n"
        "  documentElement: {\n"
        "    setAttribute: function(k, v){ __docAttrs[k] = String(v); },\n"
        "    getAttribute: function(k){ return __docAttrs[k] || ''; }\n"
        "  },\n"
        "  getElementById: function(id){ if (!__els[id]) __els[id] = __mkEl(id); return __els[id]; },\n"
        "  querySelectorAll: function(sel){\n"
        "    if (sel === '[data-i18n]') return [__els['homeNewStudyBtn'], __els['citeBtn'], __els['navWorkspaceBtn']];\n"
        "    if (sel === '[data-i18n-placeholder]') return [__els['homeSearchInput']];\n"
        "    return [];\n"
        "  },\n"
        "  addEventListener: function(){}\n"
        "};\n"
        "var window = {\n"
        "  devicePixelRatio: 1, addEventListener: function(){},\n"
        "  getComputedStyle: function(){ return { getPropertyValue: function(){ return ''; } }; }\n"
        "};\n"
        "var getComputedStyle = window.getComputedStyle;\n"
        + js_code
        + "\n"
        + extra_js
    )


class TestViewerV1ModularAndUI(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self.tmpdir = Path(self._tmpdir.name)
        self.ref_seq = build_test_reference(300)
        self.ref_fasta = self.tmpdir / "ref.fasta"
        self.ref_fasta.write_text(f">TestGeneV1\n{self.ref_seq}\n", encoding="utf-8")

        self.p_f = create_synthetic_ab1(
            self.tmpdir / "S1_F.ab1",
            self.ref_seq,
            sample_name="S1_F",
            hom_snps={80: "G", 150: "T"},
        )
        self.p_r = create_synthetic_ab1(
            self.tmpdir / "S1_R.ab1",
            self.ref_seq,
            sample_name="S1_R",
            hom_snps={80: "G"},  # concordant at 80, discordant at 150 (WT in R, T in F)
            reverse_complement=True,
        )
        self.p_het = create_synthetic_ab1(
            self.tmpdir / "S2_F.ab1",
            self.ref_seq,
            sample_name="S2_F",
            het_snps={120: ("T", "C", 0.46)},
        )

    def tearDown(self) -> None:
        self._tmpdir.cleanup()

    def test_modular_web_assets_and_thin_viewer_facade(self) -> None:
        viewer_path = Path(viewer.__file__).resolve()
        viewer_lines = viewer_path.read_text(encoding="utf-8").splitlines()
        self.assertLess(
            len(viewer_lines),
            250,
            f"viewer.py should be a thin facade (<250 lines), got {len(viewer_lines)}",
        )

        web_root = resources.files("ab1_snp_suite.web")
        expected_assets = [
            "templates/index.html",
            "static/css/styles.css",
            "static/js/i18n.js",
            "static/js/citation.js",
            "static/js/annotation.js",
            "static/js/app.js",
        ]
        for rel in expected_assets:
            asset = web_root
            for part in rel.split("/"):
                asset = asset / part
            self.assertTrue(asset.is_file(), f"Missing modular web asset: {rel}")
            text = asset.read_text(encoding="utf-8")
            self.assertGreater(len(text), 0, f"Empty modular web asset: {rel}")
            self.assertNotIn("http://", text.lower(), f"Literal http:// found in {rel}")
            self.assertNotIn("https://", text.lower(), f"Literal https:// found in {rel}")

        # Verify backward-compatible re-exports from viewer.py
        for attr in (
            "build_html_report",
            "render_html_report",
            "create_webapp_server",
            "serve_webapp",
            "_AppState",
            "_sanitize_filename",
            "_parse_multipart_form",
            "_parse_json_analyze",
            "_extract_project_ref_bytes",
        ):
            self.assertTrue(hasattr(viewer, attr), f"Missing viewer re-export: {attr}")

    def test_build_html_report_offline_and_v1_markers(self) -> None:
        matrix = run_analysis(str(self.ref_fasta), [str(self.p_f), str(self.p_r), str(self.p_het)])
        payload = build_report_payload(matrix, include_windows=False, include_full_traces=True)
        html = viewer.build_html_report(payload, server_mode=False)

        # 100% offline guarantee: zero literal URL schemes anywhere in HTML
        self.assertNotIn("http://", html.lower())
        self.assertNotIn("https://", html.lower())

        for marker in (
            "v1.0.0",
            'id="citationMetaJson"',
            'id="citeModal"',
            'id="citeBtn"',
            'id="homeCiteBtn"',
            'id="footerCiteBtn"',
            'id="reportFooter"',
            'id="langEnBtn"',
            'id="langTrBtn"',
            'id="homeLangEnBtn"',
            'id="homeLangTrBtn"',
            'id="regionFrameSelect"',
            'id="regionStrandSelect"',
            'id="frSummaryPill"',
            "AB1_I18N",
            "AB1_CITATION",
            "AB1_ANNOTATION",
            "__AB1_DEBUG_API__",
        ):
            self.assertIn(marker, html, f"Missing v1.0.0 HTML/JS marker: {marker!r}")

    def test_i18n_citation_annotation_and_fr_concordance_in_jsc(self) -> None:
        if not os.path.isfile(_JSC_BIN):
            self.skipTest("macOS JavaScriptCore (jsc) not available")

        matrix = run_analysis(str(self.ref_fasta), [str(self.p_f), str(self.p_r), str(self.p_het)])
        payload = build_report_payload(matrix, include_windows=False, include_full_traces=True)
        # Verify real backend auto-detected S1_F / S1_R pair cleanly
        self.assertGreaterEqual(payload["fr_pairs"]["pair_count"], 1)
        html = viewer.build_html_report(payload, server_mode=False)

        extra_js = r"""
var api = window.__AB1_DEBUG_API__;

// 1. i18n default EN -> TR -> EN
var lang0 = api.getLang();
var enNewBtn = __els['homeNewStudyBtn'].textContent;
var enCiteBtn = __els['citeBtn'].textContent;
var enSaved = __els['saveStateBadge'].textContent;
api.setLang('tr');
var lang1 = api.getLang();
var trNewBtn = __els['homeNewStudyBtn'].textContent;
var trCiteBtn = __els['citeBtn'].textContent;
var trSaved = __els['saveStateBadge'].textContent;
var trHtmlLang = document.documentElement.getAttribute('lang');
api.setLang('en');
var lang2 = api.getLang();
var enNewBtnBack = __els['homeNewStudyBtn'].textContent;

// 2. Citation formatting & modal
var bib = window.AB1_CITATION.formatBibtex();
var apa = window.AB1_CITATION.formatApa();
var ris = window.AB1_CITATION.formatRis();
var meta = window.AB1_CITATION.getMeta();
api.openCiteModal('bibtex');
var citeModalOpen = !__els['citeModal'].classList.contains('hidden');
var citeAuthorHtml = __els['citeAuthorBox'].innerHTML;
var citeCodeText = __els['citeCodeBlock'].textContent;

// 3. NCBI Table 1 Codon / AA Annotation
// Synthetic coding sequence: ATG (Met1) CAA (Gln2) CGT (Arg3) GAA (Glu4) TGG (Trp5) TAA (Stop6)
var cdsSeq = "ATGCAACGTGAATGGTAA";
var regPlusF1 = [{ id: "e1", name: "Exon 1", type: "Exon", start: 1, end: 18, frame: 1, strand: "+" }];
// Synonymous: pos 6 (CAA -> CAG = Gln2=)
var annSyn = window.AB1_ANNOTATION.annotateVariant(cdsSeq, 6, "A", "G", regPlusF1);
// Missense: pos 8 (CGT -> CAT = Arg3His)
var annMis = window.AB1_ANNOTATION.annotateVariant(cdsSeq, 8, "G", "A", regPlusF1);
// Missense via IUPAC Het 'R' (A/G) at pos 8 (ref G -> alt A -> Arg3His)
var annHetMis = window.AB1_ANNOTATION.annotateVariant(cdsSeq, 8, "G", "R", regPlusF1);
// Nonsense: pos 10 (GAA -> TAA = Glu4*)
var annNon = window.AB1_ANNOTATION.annotateVariant(cdsSeq, 10, "G", "T", regPlusF1);
// Frameshift: 1-bp deletion '-' at pos 10
var annFs = window.AB1_ANNOTATION.annotateVariant(cdsSeq, 10, "G", "-", regPlusF1);
// In-frame 3-bp insertion: INS:ATG at pos 10
var annInframe = window.AB1_ANNOTATION.annotateVariant(cdsSeq, 10, "G", "INS:ATG", regPlusF1);

// Frame +2 test: prepend 1 base 'C' before ATGCAACGT...
var seqF2 = "C" + cdsSeq;
var regPlusF2 = [{ id: "e2", name: "Exon 2", type: "CDS", start: 1, end: 19, frame: 2, strand: "+" }];
// Pos 11 in seqF2 corresponds to pos 10 in cdsSeq (GAA -> TAA = Glu4*)
var annFrame2 = window.AB1_ANNOTATION.annotateVariant(seqF2, 11, "G", "T", regPlusF2);

// Frame +3 test: prepend 2 bases 'CC' before ATGCAACGT...
var seqF3 = "CC" + cdsSeq;
var regPlusF3 = [{ id: "e3", name: "Exon 3", type: "CDS", start: 1, end: 20, frame: 3, strand: "+" }];
// Pos 12 in seqF3 corresponds to pos 10 in cdsSeq (GAA -> TAA = Glu4*)
var annFrame3 = window.AB1_ANNOTATION.annotateVariant(seqF3, 12, "G", "T", regPlusF3);

// Minus strand test: reverse complement of cdsSeq = TTACCATTCACGTTGCAT
// On '-' strand, codon 1 (ATG) is at genomic 18,17,16; codon 2 (CAA) at 15,14,13; codon 3 (CGT) at 12,11,10; codon 4 (GAA) at 9,8,7
// Genomic pos 9 is complement of codon 4 pos 1 ('G' -> genomic 'C'). Changing genomic 'C' -> 'A' gives coding 'T' -> TAA (Glu4* Nonsense)!
var rcSeq = window.AB1_ANNOTATION.revComp(cdsSeq);
var regMinus = [{ id: "em", name: "Exon Minus", type: "Exon", start: 1, end: 18, frame: 1, strand: "-" }];
var annMinusNon = window.AB1_ANNOTATION.annotateVariant(rcSeq, 9, "C", "A", regMinus);

// 4. F/R concordance UI rendering check
var matrixHeadHtml = __els['snpTableHead'].innerHTML;
var matrixBodyHtml = __els['snpTableBody'].innerHTML;
var kpiHtml = __els['kpiGrid'].innerHTML;
var frPillText = __els['frSummaryPill'].textContent;

// 5. Interactive Help & User Guide (EN + TR + DE + FR + Tab Jump + Live Search)
api.openHelpModal('coding');
var helpOpenEn = !__els['helpModal'].classList.contains('hidden');
var helpTabEn = window.AB1_HELP.getActiveTab();
var helpHtmlEn = __els['helpContentPane'].innerHTML;
api.setLang('tr');
var helpHtmlTr = __els['helpContentPane'].innerHTML;
window.AB1_HELP.setSearchQuery('phred');
var helpSearchHtmlTr = __els['helpContentPane'].innerHTML;
var helpSearchStatusTr = __els['helpSearchStatus'].textContent;
api.setLang('de');
var langDe = api.getLang();
var deHtmlLang = document.documentElement.getAttribute('lang');
var deCiteBtn = __els['citeBtn'].textContent;
var deNewBtn = __els['homeNewStudyBtn'].textContent;
window.AB1_HELP.setSearchQuery('');
var helpHtmlDe = __els['helpContentPane'].innerHTML;
window.AB1_HELP.setSearchQuery('phred');
var helpSearchStatusDe = __els['helpSearchStatus'].textContent;
api.setLang('fr');
var langFr = api.getLang();
var frHtmlLang = document.documentElement.getAttribute('lang');
var frCiteBtn = __els['citeBtn'].textContent;
var frNewBtn = __els['homeNewStudyBtn'].textContent;
window.AB1_HELP.setSearchQuery('');
var helpHtmlFr = __els['helpContentPane'].innerHTML;
window.AB1_HELP.setSearchQuery('phred');
var helpSearchStatusFr = __els['helpSearchStatus'].textContent;
window.AB1_HELP.closeHelpModal();
var helpClosed = __els['helpModal'].classList.contains('hidden');
api.setLang('en');

// 6. Amino Acid Panel (Forward + Reverse strand translation, 6-Frame Auto ORF, Confirmed SNPs filter)
var trFwd = window.AB1_ANNOTATION.translateSequence("ATGCAACGTGAATGGTAA", 1, 18, 1, "+");
var trRev = window.AB1_ANNOTATION.translateSequence(window.AB1_ANNOTATION.revComp("ATGCAACGTGAATGGTAA"), 1, 18, 1, "-");
var orfOnRev = window.AB1_ANNOTATION.detectBestOrf(window.AB1_ANNOTATION.revComp("ATGCAACGTGAATGGATGCAACGTGAATGGTAA"), 1, 33);
api.swipeTriage(80, 'right');
api.confirmTriage(80, 'confirmed_snp', 'Real SNP verified');
api.renderAaPanel();
var aaAllBody = __els['aaImpactTableBody'].innerHTML;
var aaOrfHtml = __els['aaOrfStrip'].innerHTML;
var aaCodonHtml = __els['aaCodonGrid'].innerHTML;
api.getState().aaVariantScope = 'confirmed';
api.renderAaPanel();
var aaConfBody = __els['aaImpactTableBody'].innerHTML;
var aaConfBadge = __els['aaImpactCountBadge'].textContent;

print(JSON.stringify({
  lang0: lang0, lang1: lang1, lang2: lang2,
  enNewBtn: enNewBtn, trNewBtn: trNewBtn, enNewBtnBack: enNewBtnBack,
  enCiteBtn: enCiteBtn, trCiteBtn: trCiteBtn,
  enSaved: enSaved, trSaved: trSaved, trHtmlLang: trHtmlLang,
  bib: bib, apa: apa, ris: ris, metaAuthor: meta.authors[0].name,
  citeModalOpen: citeModalOpen, citeAuthorHtml: citeAuthorHtml, citeCodeText: citeCodeText,
  annSyn: annSyn, annMis: annMis, annHetMis: annHetMis, annNon: annNon,
  annFs: annFs, annInframe: annInframe, annFrame2: annFrame2, annFrame3: annFrame3,
  annMinusNon: annMinusNon,
  matrixHeadHtml: matrixHeadHtml, matrixBodyHtml: matrixBodyHtml,
  kpiHtml: kpiHtml, frPillText: frPillText,
  helpOpenEn: helpOpenEn, helpTabEn: helpTabEn, helpHtmlEn: helpHtmlEn,
  helpHtmlTr: helpHtmlTr, helpSearchHtmlTr: helpSearchHtmlTr,
  helpSearchStatusTr: helpSearchStatusTr, helpClosed: helpClosed,
  langDe: langDe, deHtmlLang: deHtmlLang, deCiteBtn: deCiteBtn, deNewBtn: deNewBtn,
  helpHtmlDe: helpHtmlDe, helpSearchStatusDe: helpSearchStatusDe,
  langFr: langFr, frHtmlLang: frHtmlLang, frCiteBtn: frCiteBtn, frNewBtn: frNewBtn,
  helpHtmlFr: helpHtmlFr, helpSearchStatusFr: helpSearchStatusFr,
  supportedLangs: window.AB1_I18N.SUPPORTED_LANGS,
  trFwdP1: trFwd.protein1, trRevP1: trRev.protein1,
  orfBestStrand: orfOnRev.best.strand, orfBestFrame: orfOnRev.best.frame,
  aaAllBody: aaAllBody, aaOrfHtml: aaOrfHtml, aaCodonHtml: aaCodonHtml,
  aaConfBody: aaConfBody, aaConfBadge: aaConfBadge
}));
"""
        harness = _make_jsc_harness(html, payload, extra_js)
        hp = self.tmpdir / "test_v1_ui.js"
        hp.write_text(harness, encoding="utf-8")
        proc = subprocess.run([_JSC_BIN, str(hp)], capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, f"jsc v1 UI test failed: {proc.stderr}\n{proc.stdout}")
        res = json.loads(proc.stdout.strip())

        # 1. Verify EN/TR i18n
        self.assertEqual(res["lang0"], "en")
        self.assertEqual(res["lang1"], "tr")
        self.assertEqual(res["lang2"], "en")
        self.assertEqual(res["trHtmlLang"], "tr")
        self.assertIn("Start New Study", res["enNewBtn"])
        self.assertIn("Yeni", res["trNewBtn"])
        self.assertEqual(res["enNewBtnBack"], res["enNewBtn"])
        self.assertIn("Cite", res["enCiteBtn"])
        self.assertIn("Atıf", res["trCiteBtn"])
        self.assertNotEqual(res["enSaved"], res["trSaved"])

        # 2. Verify Citation metadata & formatters (runtime URL construction)
        self.assertEqual(res["metaAuthor"], "Umut Polat")
        self.assertIn("Polat, Umut", res["bib"])
        self.assertIn("1.0.0", res["bib"])
        self.assertIn("https://github.com/umutpvet/ab1-snp-suite", res["bib"])
        self.assertIn("10.5281/zenodo.25136490", res["bib"])
        self.assertIn("Polat, U.", res["apa"])
        self.assertIn("1.0.0", res["apa"])
        self.assertIn("https://doi.org/10.5281/zenodo.25136490", res["apa"])
        self.assertIn("AU  - Polat, Umut", res["ris"])
        self.assertIn("DO  - 10.5281/zenodo.25136490", res["ris"])
        self.assertTrue(res["citeModalOpen"])
        self.assertIn("Umut Polat", res["citeAuthorHtml"])
        self.assertIn("Istanbul University-Cerrahpasa", res["citeAuthorHtml"])
        self.assertIn("@software{", res["citeCodeText"])

        # 3. Verify NCBI Table 1 AA translation
        self.assertEqual(res["annSyn"]["consequence"], "Synonymous")
        self.assertEqual(res["annSyn"]["hgvs_p"], "p.Gln2=")
        self.assertEqual(res["annMis"]["consequence"], "Missense")
        self.assertEqual(res["annMis"]["hgvs_p"], "p.Arg3His")
        self.assertEqual(res["annHetMis"]["consequence"], "Missense")
        self.assertEqual(res["annHetMis"]["hgvs_p"], "p.Arg3His")
        self.assertEqual(res["annNon"]["consequence"], "Nonsense")
        self.assertEqual(res["annNon"]["hgvs_p"], "p.Glu4*")
        self.assertEqual(res["annFs"]["consequence"], "Frameshift")
        self.assertEqual(res["annFs"]["hgvs_p"], "p.Glu4fs")
        self.assertEqual(res["annInframe"]["consequence"], "In-frame Indel")
        self.assertEqual(res["annFrame2"]["consequence"], "Nonsense")
        self.assertEqual(res["annFrame2"]["hgvs_p"], "p.Glu4*")
        self.assertEqual(res["annFrame3"]["consequence"], "Nonsense")
        self.assertEqual(res["annFrame3"]["hgvs_p"], "p.Glu4*")
        self.assertEqual(res["annMinusNon"]["consequence"], "Nonsense")
        self.assertEqual(res["annMinusNon"]["hgvs_p"], "p.Glu4*")

        # 4. Verify F/R Concordance UI rendering
        self.assertIn("Codon / AA", res["matrixHeadHtml"])
        self.assertIn(">F/R<", res["matrixHeadHtml"])
        self.assertIn("F/R Concordance", res["kpiHtml"])
        self.assertIn("1 pairs", res["frPillText"])
        self.assertIn("fr-concordant", res["matrixBodyHtml"])
        self.assertIn("fr-discordant", res["matrixBodyHtml"])

        # 5. Verify Interactive Help & User Guide (EN + TR + DE + FR + Tab Jump + Live Search)
        self.assertEqual(res["supportedLangs"], ["en", "tr", "de", "fr"])
        self.assertTrue(res["helpOpenEn"])
        self.assertEqual(res["helpTabEn"], "coding")
        self.assertIn("Reading Frame", res["helpHtmlEn"])
        self.assertIn("Okuma Çerçevesi", res["helpHtmlTr"])
        self.assertIn("Phred", res["helpSearchHtmlTr"])
        self.assertIn("konu bulundu", res["helpSearchStatusTr"])
        self.assertEqual(res["langDe"], "de")
        self.assertEqual(res["deHtmlLang"], "de")
        self.assertIn("Zitieren", res["deCiteBtn"])
        self.assertIn("Neue Studie", res["deNewBtn"])
        self.assertIn("Leserahmen", res["helpHtmlDe"])
        self.assertIn("gefunden", res["helpSearchStatusDe"])
        self.assertEqual(res["langFr"], "fr")
        self.assertEqual(res["frHtmlLang"], "fr")
        self.assertIn("Citer", res["frCiteBtn"])
        self.assertIn("Nouvelle", res["frNewBtn"])
        self.assertIn("cadre de lecture", res["helpHtmlFr"])
        self.assertIn("trouv", res["helpSearchStatusFr"])
        self.assertTrue(res["helpClosed"])

        # 6. Verify Amino Acid Panel (Forward + Reverse strand, Auto ORF, Confirmed SNPs filter)
        self.assertEqual(res["trFwdP1"], "MQREW*")
        self.assertEqual(res["trRevP1"], "MQREW*")
        self.assertEqual(res["orfBestStrand"], "-")
        self.assertEqual(res["orfBestFrame"], 1)
        self.assertIn("6-Frame ORF", res["aaOrfHtml"])
        self.assertIn("aa-tile", res["aaCodonHtml"])
        self.assertIn("#80", res["aaAllBody"])
        self.assertIn("#80", res["aaConfBody"])
        self.assertEqual(res["aaConfBadge"], "1")


if __name__ == "__main__":
    unittest.main()
