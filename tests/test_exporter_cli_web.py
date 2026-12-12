"""End-to-end tests for exporter (CSV/TSV/XLSX/JSON), HTML5 report, CLI, and live web server."""

from __future__ import annotations

import base64
import csv
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from ab1_snp_suite.cli import main as cli_main
from ab1_snp_suite.exporter import build_report_payload
from ab1_snp_suite.snp_caller import run_analysis
from ab1_snp_suite.viewer import serve_webapp
from tests.abif_factory import create_synthetic_ab1, revcomp
from tests.test_alignment_and_snps import build_test_reference

_XLSX_NS = {"main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def _read_xlsx_sheets(xlsx_bytes: bytes) -> Dict[str, List[List[str]]]:
    """Parse an .xlsx archive using stdlib zipfile + ElementTree and validate every XML part."""
    sheets: Dict[str, List[List[str]]] = {}
    with zipfile.ZipFile(io.BytesIO(xlsx_bytes), "r") as zf:
        names = zf.namelist()
        # Validate every XML and .rels file is well-formed XML
        for member in names:
            if member.endswith(".xml") or member.endswith(".rels"):
                ET.fromstring(zf.read(member))

        # Load sharedStrings if present
        shared_strings: List[str] = []
        if "xl/sharedStrings.xml" in names:
            ss_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in ss_root.findall("main:si", _XLSX_NS):
                text_parts = [t.text or "" for t in si.findall(".//main:t", _XLSX_NS)]
                shared_strings.append("".join(text_parts))

        wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
        wb_rels_root = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
        rel_ns = {"rel": "http://schemas.openxmlformats.org/package/2006/relationships"}
        rel_targets: Dict[str, str] = {}
        for rel in wb_rels_root.findall("rel:Relationship", rel_ns):
            rel_targets[rel.attrib["Id"]] = rel.attrib["Target"]

        sheet_elems = wb_root.findall(".//main:sheets/main:sheet", _XLSX_NS)
        for sh in sheet_elems:
            sh_name = sh.attrib["name"]
            r_id = sh.attrib.get(
                "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id",
                "",
            )
            target = rel_targets[r_id].lstrip("/")
            if not target.startswith("xl/"):
                target = "xl/" + target

            sh_root = ET.fromstring(zf.read(target))
            rows_out: List[List[str]] = []
            for row_el in sh_root.findall(".//main:sheetData/main:row", _XLSX_NS):
                row_vals: List[str] = []
                for cell in row_el.findall("main:c", _XLSX_NS):
                    ctype = cell.attrib.get("t", "")
                    if ctype == "inlineStr":
                        t_el = cell.find("main:is/main:t", _XLSX_NS)
                        row_vals.append(t_el.text if (t_el is not None and t_el.text) else "")
                    elif ctype == "s":
                        v_el = cell.find("main:v", _XLSX_NS)
                        idx = int(v_el.text) if (v_el is not None and v_el.text) else 0
                        row_vals.append(shared_strings[idx])
                    else:
                        v_el = cell.find("main:v", _XLSX_NS)
                        row_vals.append(v_el.text if (v_el is not None and v_el.text) else "")
                rows_out.append(row_vals)
            sheets[sh_name] = rows_out
    return sheets


def _build_multipart(
    files: List[Tuple[str, str, bytes, str]],
    fields: Dict[str, str],
) -> Tuple[str, bytes]:
    boundary = "----AB1SNPSuiteTestBoundary7MA4YWxkTrZu0gW"
    chunks: List[bytes] = []
    for k, v in fields.items():
        chunks.append(
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{k}"\r\n\r\n'
            f"{v}\r\n".encode("utf-8")
        )
    for field_name, filename, content, ctype in files:
        chunks.append(
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{field_name}"; filename="{filename}"\r\n'
            f"Content-Type: {ctype}\r\n\r\n".encode("utf-8")
            + content
            + b"\r\n"
        )
    chunks.append(f"--{boundary}--\r\n".encode("utf-8"))
    return f"multipart/form-data; boundary={boundary}", b"".join(chunks)


class TestExporterCLIAndWeb(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self.tmpdir = Path(self._tmpdir.name)
        self.ref_seq = build_test_reference(300)
        self.ref_fasta = self.tmpdir / "ref.fasta"
        self.ref_fasta.write_text(f">BRCA_TestRef\n{self.ref_seq}\n", encoding="utf-8")

        self.ab1_dir = self.tmpdir / "traces"
        self.ab1_dir.mkdir()

        # Include tricky non-ASCII + XML/HTML-special characters + </script> breakout test in a sample name
        self.special_sample_name = "Örnek_<A&B>_'1'</script>"
        self.p_wt = create_synthetic_ab1(
            self.ab1_dir / "01_wt.ab1",
            self.ref_seq,
            sample_name=self.special_sample_name,
        )
        self.p_hom = create_synthetic_ab1(
            self.ab1_dir / "02_hom.ab1",
            self.ref_seq,
            sample_name="Sample_Hom",
            hom_snps={80: "G", 150: "T"},
            low_qual_5p=12,
            low_qual_3p=14,
        )
        self.p_het = create_synthetic_ab1(
            self.ab1_dir / "03_het_rev.ab1",
            self.ref_seq,
            sample_name="Sample_RevHet",
            het_snps={80: ("A", "G", 0.46), 120: ("T", "C", 0.44)},
            reverse_complement=True,
            fwo="ACGT",
        )
        self.p_del = create_synthetic_ab1(
            self.ab1_dir / "04_del.ab1",
            self.ref_seq,
            sample_name="Sample_Del",
            deletions=[200],
        )

    def tearDown(self) -> None:
        self._tmpdir.cleanup()

    def test_cli_analyze_end_to_end_all_artifacts(self) -> None:
        out_dir = self.tmpdir / "report_out"
        rc = cli_main(
            [
                "analyze",
                "--ref",
                str(self.ref_fasta),
                "--ab1-dir",
                str(self.ab1_dir),
                "--out",
                str(out_dir),
                "--min-phred",
                "20",
                "--min-het-ratio",
                "0.25",
                "--trim-error",
                "0.05",
                "--window",
                "12",
            ]
        )
        self.assertEqual(rc, 0)

        expected_files = [
            "snp_matrix.csv",
            "snp_matrix.tsv",
            "snp_matrix_diploid.csv",
            "variants_detailed.csv",
            "snp_matrix.xlsx",
            "report_data.json",
            "chromatogram_report.html",
        ]
        for fname in expected_files:
            fpath = out_dir / fname
            self.assertTrue(fpath.is_file(), f"Missing output artifact: {fname}")
            self.assertGreater(fpath.stat().st_size, 0, f"Empty output artifact: {fname}")

        # 1. Verify snp_matrix.csv
        with (out_dir / "snp_matrix.csv").open("r", encoding="utf-8", newline="") as f:
            csv_rows = list(csv.reader(f))
        csv_header = csv_rows[0]
        self.assertIn(self.special_sample_name, csv_header)
        self.assertIn("Sample_Hom", csv_header)
        self.assertIn("Sample_RevHet", csv_header)
        self.assertIn("Sample_Del", csv_header)

        pos_col = 0
        hom_col = csv_header.index("Sample_Hom")
        rev_col = csv_header.index("Sample_RevHet")
        del_col = csv_header.index("Sample_Del")
        rows_by_pos = {int(r[pos_col]): r for r in csv_rows[1:]}
        self.assertIn(80, rows_by_pos)
        self.assertIn(120, rows_by_pos)
        self.assertIn(150, rows_by_pos)
        self.assertIn(200, rows_by_pos)
        self.assertEqual(rows_by_pos[80][hom_col], "G")
        self.assertEqual(rows_by_pos[80][rev_col], "R")
        self.assertEqual(rows_by_pos[120][rev_col], "Y")
        self.assertEqual(rows_by_pos[150][hom_col], "T")
        self.assertEqual(rows_by_pos[200][del_col], "-")

        # 2. Verify snp_matrix.tsv matches CSV dimensions and values
        with (out_dir / "snp_matrix.tsv").open("r", encoding="utf-8", newline="") as f:
            tsv_rows = list(csv.reader(f, delimiter="\t"))
        self.assertEqual(tsv_rows, csv_rows)

        # 3. Verify variants_detailed.csv
        with (out_dir / "variants_detailed.csv").open("r", encoding="utf-8", newline="") as f:
            det_rows = list(csv.DictReader(f))
        self.assertGreaterEqual(len(det_rows), 4 * 4)
        rev_80 = [
            r
            for r in det_rows
            if int(r["Ref_Pos"]) == 80 and r["Sample"] == "Sample_RevHet"
        ]
        self.assertEqual(len(rev_80), 1)
        self.assertEqual(rev_80[0]["Call"], "R")
        self.assertEqual(rev_80[0]["Genotype_Class"], "HET")
        self.assertEqual(rev_80[0]["Strand"], "-")
        self.assertGreaterEqual(float(rev_80[0]["Secondary_Ratio"]), 0.35)
        self.assertEqual(int(rev_80[0]["Sample_AB1_Pos"]), 221)  # 300 - (80 - 1) on '-' strand
        hom_80 = [r for r in det_rows if int(r["Ref_Pos"]) == 80 and r["Sample"] == "Sample_Hom"]
        self.assertEqual(int(hom_80[0]["Sample_AB1_Pos"]), 92)   # 12 low_qual_5p + 80 on '+' strand

        # 4. Verify snp_matrix_diploid.csv
        with (out_dir / "snp_matrix_diploid.csv").open("r", encoding="utf-8", newline="") as f:
            dip_rows = list(csv.reader(f))
        dip_header = dip_rows[0]
        self.assertEqual(dip_header[0], "Sample")
        self.assertIn("Pos_80_A", dip_header)
        self.assertIn("Pos_200_G", dip_header)
        dip_by_sample = {r[0]: r for r in dip_rows[1:]}
        p80_idx = dip_header.index("Pos_80_A")
        p200_idx = dip_header.index("Pos_200_G")
        self.assertEqual(dip_by_sample[self.special_sample_name][p80_idx], "A/A")
        self.assertEqual(dip_by_sample["Sample_Hom"][p80_idx], "G/G")
        self.assertEqual(dip_by_sample["Sample_RevHet"][p80_idx], "A/G")
        self.assertEqual(dip_by_sample["Sample_Del"][p200_idx], "NA")

        # 5. Verify snp_matrix.xlsx (well-formed 6-sheet SpreadsheetML XML + non-ASCII/XML-escaped sample name)
        xlsx_sheets = _read_xlsx_sheets((out_dir / "snp_matrix.xlsx").read_bytes())
        self.assertEqual(
            list(xlsx_sheets.keys()),
            [
                "SNP_Matrix",
                "Variant_Details",
                "Sample_QC",
                "Diploid_Matrix",
                "SNP_Summary",
                "Indel_Summary",
            ],
        )
        snp_sheet = xlsx_sheets["SNP_Matrix"]
        self.assertIn(self.special_sample_name, snp_sheet[0])
        xlsx_pos_rows = {int(r[0]): r for r in snp_sheet[1:]}
        xlsx_rev_col = snp_sheet[0].index("Sample_RevHet")
        self.assertEqual(xlsx_pos_rows[80][xlsx_rev_col], "R")

        qc_sheet = xlsx_sheets["Sample_QC"]
        qc_sample_names = [r[0] for r in qc_sheet[1:]]
        self.assertIn(self.special_sample_name, qc_sample_names)
        self.assertIn("Sample_RevHet", qc_sample_names)

        dip_sheet = xlsx_sheets["Diploid_Matrix"]
        self.assertEqual(dip_sheet, dip_rows)

        sum_sheet = xlsx_sheets["SNP_Summary"]
        self.assertEqual(
            sum_sheet[0],
            [
                "Ref_Pos",
                "Ref_Base",
                "Column_Name",
                "Valid_Samples",
                "Missing_NA",
                "Genotype_Distribution",
                "Minor_Allele",
                "MAF_Percent",
                "Ref_Hom_Count",
                "Het_Count",
                "Alt_Hom_Count",
                "Segregation_Status",
                "Expected_Alt_Hom",
                "Validation_Flag",
                "Del_Count",
                "Ins_Count",
                "Covered_Samples",
                "Indel_Freq_Percent",
                "Indel_Type",
                "Indel_Alleles",
                "Homopolymer_Run",
                "Meaningful_Indel",
            ],
        )
        sum_by_pos = {int(r[0]): r for r in sum_sheet[1:]}
        self.assertIn(80, sum_by_pos)
        # At pos 80 across 4 samples: 2 A/A, 1 A/G, 1 G/G -> 5 A alleles, 3 G alleles -> MAF = 37.5%
        self.assertEqual(int(sum_by_pos[80][3]), 4)
        self.assertEqual(sum_by_pos[80][6], "G")
        self.assertAlmostEqual(float(sum_by_pos[80][7]), 37.5, places=1)
        self.assertEqual(int(sum_by_pos[80][8]), 2)   # Ref_Hom_Count
        self.assertEqual(int(sum_by_pos[80][9]), 1)   # Het_Count
        self.assertEqual(int(sum_by_pos[80][10]), 1)  # Alt_Hom_Count
        self.assertEqual(sum_by_pos[80][11], "ALL_3_GENOTYPES")
        self.assertAlmostEqual(float(sum_by_pos[80][12]), 0.56, places=2)
        self.assertEqual(sum_by_pos[80][13], "CONFIRMED_3GENO")

        # At pos 120 (3 T/T, 1 C/T): HET_ONLY + OK
        self.assertEqual(sum_by_pos[120][11], "HET_ONLY")
        self.assertEqual(sum_by_pos[120][13], "OK")
        # At pos 150 (3 C/C, 1 T/T): HOM_ALT_CONFIRMED + OK
        self.assertEqual(sum_by_pos[150][11], "HOM_ALT_CONFIRMED")
        self.assertEqual(sum_by_pos[150][13], "OK")
        # At pos 200 (3 G/G, 1 del): INDEL + OK + Indel metrics
        self.assertEqual(sum_by_pos[200][11], "INDEL")
        self.assertEqual(sum_by_pos[200][13], "OK")
        self.assertEqual(int(sum_by_pos[200][14]), 1)  # Del_Count
        self.assertEqual(int(sum_by_pos[200][15]), 0)  # Ins_Count
        self.assertEqual(sum_by_pos[200][18], "DEL")
        self.assertEqual(sum_by_pos[200][21], "LOW_FREQ")

        # Verify Indel_Summary sheet (only indel loci -> pos 200)
        indel_sheet = xlsx_sheets["Indel_Summary"]
        self.assertEqual(
            indel_sheet[0],
            [
                "Ref_Pos",
                "Ref_Base",
                "Indel_Type",
                "Del_Count",
                "Ins_Count",
                "Covered_Samples",
                "Indel_Freq_Percent",
                "Indel_Alleles",
                "Homopolymer_Run",
                "Meaningful_Indel",
            ],
        )
        self.assertEqual([int(r[0]) for r in indel_sheet[1:]], [200])
        self.assertEqual(indel_sheet[1][2], "DEL")
        self.assertEqual(int(indel_sheet[1][3]), 1)
        self.assertEqual(indel_sheet[1][9], "LOW_FREQ")

        # 5. Verify report_data.json (including locus_summary map)
        report_data = json.loads((out_dir / "report_data.json").read_text(encoding="utf-8"))
        self.assertEqual(report_data["reference"]["name"], "BRCA_TestRef")
        self.assertEqual(report_data["reference"]["length"], 300)
        self.assertIn("80", report_data["chromatograms"])
        self.assertIn("Sample_RevHet", report_data["chromatograms"]["80"])
        self.assertTrue(report_data["chromatograms"]["80"]["Sample_RevHet"]["covered"])
        self.assertIn("locus_summary", report_data)
        ls80 = report_data["locus_summary"]["80"]
        self.assertEqual(ls80["segregation_status"], "ALL_3_GENOTYPES")
        self.assertEqual(ls80["validation_flag"], "CONFIRMED_3GENO")
        self.assertAlmostEqual(float(ls80["expected_alt_hom"]), 0.56, places=2)

        # 6. Verify chromatogram_report.html is 100% offline, has valid embedded JSON, and valid JS syntax
        html_text = (out_dir / "chromatogram_report.html").read_text(encoding="utf-8")
        self.assertNotIn("http://", html_text.lower())
        self.assertNotIn("https://", html_text.lower())

        # Extract embedded JSON
        m_json = re.search(
            r'<script\s+id="reportDataJson"\s+type="application/json">(.*?)</script>',
            html_text,
            flags=re.DOTALL,
        )
        self.assertIsNotNone(m_json, "Embedded reportDataJson script tag not found in HTML")
        embedded = json.loads(m_json.group(1))
        self.assertEqual(embedded["positions"], report_data["positions"])
        self.assertIn(self.special_sample_name, embedded["sample_names"])

        # Extract main JS <script> block and validate JS syntax using jsc or node if available
        js_blocks = re.findall(r"<script>(.*?)</script>", html_text, flags=re.DOTALL)
        self.assertGreaterEqual(len(js_blocks), 1, "No inline <script> block found in HTML")
        js_code = js_blocks[-1]
        self._check_js_syntax(js_code)

    def _check_js_syntax(self, js_code: str) -> None:
        js_file = self.tmpdir / "report_check.js"
        js_file.write_text(js_code, encoding="utf-8")

        node_bin = shutil.which("node")
        jsc_bin = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc"
        if node_bin:
            proc = subprocess.run(
                [node_bin, "--check", str(js_file)],
                capture_output=True,
                text=True,
            )
            self.assertEqual(proc.returncode, 0, f"JS syntax error (node): {proc.stderr}")
        elif os.path.isfile(jsc_bin):
            # Parse without executing via `new Function(read(path))`
            proc = subprocess.run(
                [jsc_bin, "-e", f"new Function(read({json.dumps(str(js_file))}));"],
                capture_output=True,
                text=True,
            )
            self.assertEqual(proc.returncode, 0, f"JS syntax error (jsc): {proc.stderr}\n{proc.stdout}")

    def test_zero_variant_and_unaligned_and_duplicate_names_edge_cases(self) -> None:
        # 1. Zero-variant run (2 identical WT samples sharing the SAME SMPL name -> deduplication + 0 variants)
        edge_dir = self.tmpdir / "edge_zero"
        edge_dir.mkdir()
        create_synthetic_ab1(edge_dir / "dup1.ab1", self.ref_seq, sample_name="DupSample")
        create_synthetic_ab1(edge_dir / "dup2.ab1", self.ref_seq, sample_name="DupSample")
        out_zero = self.tmpdir / "out_zero"
        rc = cli_main(
            [
                "analyze",
                "--ref",
                str(self.ref_fasta),
                "--ab1-dir",
                str(edge_dir),
                "--out",
                str(out_zero),
            ]
        )
        self.assertEqual(rc, 0)
        data_zero = json.loads((out_zero / "report_data.json").read_text(encoding="utf-8"))
        self.assertEqual(data_zero["positions"], [])
        self.assertEqual(len(set(data_zero["sample_names"])), 2)
        self.assertEqual(data_zero["sample_names"][0], "DupSample")
        self.assertNotEqual(data_zero["sample_names"][1], "DupSample")
        # Valid 6-sheet XLSX & HTML even when there are 0 variants
        sheets_zero = _read_xlsx_sheets((out_zero / "snp_matrix.xlsx").read_bytes())
        self.assertEqual(
            list(sheets_zero.keys()),
            [
                "SNP_Matrix",
                "Variant_Details",
                "Sample_QC",
                "Diploid_Matrix",
                "SNP_Summary",
                "Indel_Summary",
            ],
        )
        self.assertEqual(len(sheets_zero["Sample_QC"]) - 1, 2)
        html_zero = (out_zero / "chromatogram_report.html").read_text(encoding="utf-8")
        self.assertNotIn("https://", html_zero.lower())

        # 2. Mixed aligned + unaligned + all-low-qual cohort
        mix_dir = self.tmpdir / "edge_mix"
        mix_dir.mkdir()
        create_synthetic_ab1(
            mix_dir / "a_hom.ab1",
            self.ref_seq,
            sample_name="Good_Hom",
            hom_snps={80: "G"},
        )
        create_synthetic_ab1(
            mix_dir / "b_unaligned.ab1",
            "A" * 100,
            sample_name="Unaligned_PolyA",
        )
        create_synthetic_ab1(
            mix_dir / "c_lowqual.ab1",
            self.ref_seq[:100],
            sample_name="All_LowQual",
            base_phred=3,
        )
        out_mix = self.tmpdir / "out_mix"
        rc2 = cli_main(
            [
                "analyze",
                "--ref",
                str(self.ref_fasta),
                "--ab1-dir",
                str(mix_dir),
                "--out",
                str(out_mix),
            ]
        )
        self.assertEqual(rc2, 0)
        data_mix = json.loads((out_mix / "report_data.json").read_text(encoding="utf-8"))
        self.assertIn(80, data_mix["positions"])
        row80 = next(r for r in data_mix["matrix"] if r["ref_pos"] == 80)
        self.assertEqual(row80["calls"]["Good_Hom"]["genotype_class"], "HOM_ALT")
        self.assertEqual(row80["calls"]["Unaligned_PolyA"]["genotype_class"], "NO_COV")
        self.assertEqual(row80["calls"]["All_LowQual"]["genotype_class"], "NO_COV")
        self.assertFalse(data_mix["chromatograms"]["80"]["Unaligned_PolyA"]["covered"])
        self.assertFalse(data_mix["chromatograms"]["80"]["All_LowQual"]["covered"])
        sheets_mix = _read_xlsx_sheets((out_mix / "snp_matrix.xlsx").read_bytes())
        self.assertEqual(len(sheets_mix["Sample_QC"]) - 1, 3)

    def test_rc_chromatogram_visual_alignment_in_report_json(self) -> None:
        out_dir = self.tmpdir / "rc_json_out"
        rc = cli_main(
            [
                "analyze",
                "--ref",
                str(self.ref_fasta),
                "--ab1",
                str(self.p_wt),
                str(self.p_het),
                "--out",
                str(out_dir),
            ]
        )
        self.assertEqual(rc, 0)
        data = json.loads((out_dir / "report_data.json").read_text(encoding="utf-8"))
        # At pos 80 (Ref A), WT is A (+), Sample_RevHet is R=A/G (-)
        win_wt = data["chromatograms"]["80"][self.special_sample_name]
        win_rc = data["chromatograms"]["80"]["Sample_RevHet"]
        self.assertEqual(win_wt["strand"], "+")
        self.assertEqual(win_rc["strand"], "-")
        # Both must align at normalized x == 0 with strong A signal (and strong G in RevHet)
        z_wt = int(round(0 - win_wt["x_start"]))
        z_rc = int(round(0 - win_rc["x_start"]))
        self.assertGreater(win_wt["traces"]["A"][z_wt], 1500)
        self.assertLess(win_wt["traces"]["G"][z_wt], 150)
        self.assertGreater(win_rc["traces"]["A"][z_rc], 1500)
        self.assertGreater(win_rc["traces"]["G"][z_rc], 700)
        self.assertLess(win_rc["traces"]["T"][z_rc], 150)

    def test_ab1_dir_non_recursive_default_and_recursive_opt_in(self) -> None:
        # Put a junk .ab1 inside a nested trash folder ("cöp/") under self.ab1_dir
        trash_dir = self.ab1_dir / "cöp"
        trash_dir.mkdir()
        create_synthetic_ab1(
            trash_dir / "trash_sample.ab1",
            self.ref_seq,
            sample_name="Trash_Subfolder_Sample",
            hom_snps={80: "G"},
        )

        # Default --ab1-dir must be NON-RECURSIVE (only the 4 top-level files)
        out_flat = self.tmpdir / "out_flat"
        rc_flat = cli_main(
            [
                "analyze",
                "--ref",
                str(self.ref_fasta),
                "--ab1-dir",
                str(self.ab1_dir),
                "--out",
                str(out_flat),
            ]
        )
        self.assertEqual(rc_flat, 0)
        data_flat = json.loads((out_flat / "report_data.json").read_text(encoding="utf-8"))
        self.assertEqual(len(data_flat["sample_names"]), 4)
        self.assertNotIn("Trash_Subfolder_Sample", data_flat["sample_names"])

        # With --recursive, nested .ab1 files ARE included (5 files)
        out_rec = self.tmpdir / "out_rec"
        rc_rec = cli_main(
            [
                "analyze",
                "--ref",
                str(self.ref_fasta),
                "--ab1-dir",
                str(self.ab1_dir),
                "--recursive",
                "--out",
                str(out_rec),
            ]
        )
        self.assertEqual(rc_rec, 0)
        data_rec = json.loads((out_rec / "report_data.json").read_text(encoding="utf-8"))
        self.assertEqual(len(data_rec["sample_names"]), 5)
        self.assertIn("Trash_Subfolder_Sample", data_rec["sample_names"])

    def test_mendelian_segregation_and_hwe_validation(self) -> None:
        # 10 synthetic samples covering:
        # - pos 80 (A): 10/10 HET (A/G) -> HET_ONLY + Expected_Alt_Hom=2.50 >= 2.0 -> SUSPECT_HET_EXCESS
        # - pos 120 (T): 10/10 HOM_ALT (C) -> FIXED_ALT + OK
        # - pos 150 (C): 6 C/C, 2 C/T, 2 T/T -> ALL_3_GENOTYPES + CONFIRMED_3GENO
        seg_dir = self.tmpdir / "seg_cohort"
        seg_dir.mkdir()
        for idx in range(10):
            hom = {120: "C"}
            het = {80: ("A", "G", 0.48)}
            if idx in (0, 1):
                hom[150] = "T"
            elif idx in (2, 3):
                het[150] = ("C", "T", 0.46)
            create_synthetic_ab1(
                seg_dir / f"s_{idx:02d}.ab1",
                self.ref_seq,
                sample_name=f"SegSample_{idx:02d}",
                hom_snps=hom,
                het_snps=het,
            )

        out_seg = self.tmpdir / "out_seg"
        rc = cli_main(
            [
                "analyze",
                "--ref",
                str(self.ref_fasta),
                "--ab1-dir",
                str(seg_dir),
                "--out",
                str(out_seg),
            ]
        )
        self.assertEqual(rc, 0)

        payload = json.loads((out_seg / "report_data.json").read_text(encoding="utf-8"))
        ls = payload["locus_summary"]

        # pos 80: 10 Het, 0 Alt/Alt -> alt_freq = 0.5, expected = 10 * 0.25 = 2.5 -> SUSPECT_HET_EXCESS
        self.assertEqual(ls["80"]["ref_hom_count"], 0)
        self.assertEqual(ls["80"]["het_count"], 10)
        self.assertEqual(ls["80"]["alt_hom_count"], 0)
        self.assertEqual(ls["80"]["segregation_status"], "HET_ONLY")
        self.assertAlmostEqual(float(ls["80"]["expected_alt_hom"]), 2.50, places=2)
        self.assertEqual(ls["80"]["validation_flag"], "SUSPECT_HET_EXCESS")

        # pos 120: 10 Alt/Alt -> FIXED_ALT + OK
        self.assertEqual(ls["120"]["ref_hom_count"], 0)
        self.assertEqual(ls["120"]["het_count"], 0)
        self.assertEqual(ls["120"]["alt_hom_count"], 10)
        self.assertEqual(ls["120"]["segregation_status"], "FIXED_ALT")
        self.assertAlmostEqual(float(ls["120"]["expected_alt_hom"]), 10.0, places=2)
        self.assertEqual(ls["120"]["validation_flag"], "OK")

        # pos 150: 6 Ref/Ref, 2 Het, 2 Alt/Alt -> ALL_3_GENOTYPES + CONFIRMED_3GENO
        self.assertEqual(ls["150"]["ref_hom_count"], 6)
        self.assertEqual(ls["150"]["het_count"], 2)
        self.assertEqual(ls["150"]["alt_hom_count"], 2)
        self.assertEqual(ls["150"]["segregation_status"], "ALL_3_GENOTYPES")
        self.assertAlmostEqual(float(ls["150"]["expected_alt_hom"]), 0.90, places=2)
        self.assertEqual(ls["150"]["validation_flag"], "CONFIRMED_3GENO")

        # Verify XLSX SNP_Summary matches
        sheets = _read_xlsx_sheets((out_seg / "snp_matrix.xlsx").read_bytes())
        sum_by_pos = {int(r[0]): r for r in sheets["SNP_Summary"][1:]}
        self.assertEqual(sum_by_pos[80][11], "HET_ONLY")
        self.assertEqual(sum_by_pos[80][13], "SUSPECT_HET_EXCESS")
        self.assertEqual(sum_by_pos[120][11], "FIXED_ALT")
        self.assertEqual(sum_by_pos[150][11], "ALL_3_GENOTYPES")
        self.assertEqual(sum_by_pos[150][13], "CONFIRMED_3GENO")

        # Verify HTML has Segregation Filter options & passes JS syntax check
        html_text = (out_seg / "chromatogram_report.html").read_text(encoding="utf-8")
        self.assertIn("All 3 Genotypes", html_text)
        self.assertIn("Suspect Het Excess", html_text)
        self.assertNotIn("http://", html_text.lower())
        self.assertNotIn("https://", html_text.lower())
        js_blocks = re.findall(r"<script>(.*?)</script>", html_text, flags=re.DOTALL)
        self._check_js_syntax(js_blocks[-1])

    def test_compact_html_full_traces_finchtv_and_client_xlsx(self) -> None:
        # 1. Verify build_report_payload flags (full_traces + optional windows)
        matrix = run_analysis(
            str(self.ref_fasta),
            [str(self.p_wt), str(self.p_hom), str(self.p_het), str(self.p_del)],
        )
        payload_both = build_report_payload(matrix, include_windows=True, include_full_traces=True)
        self.assertIn("full_traces", payload_both)
        self.assertIn("chromatograms", payload_both)
        self.assertEqual(len(payload_both["full_traces"]), 4)
        self.assertTrue(payload_both["full_traces"]["Sample_RevHet"]["covered"])

        payload_compact = build_report_payload(matrix, include_windows=False, include_full_traces=True)
        self.assertIn("full_traces", payload_compact)
        self.assertEqual(payload_compact.get("chromatograms", {}), {})

        # 2. Run CLI analyze and verify HTML embeds compact full_traces (omitting redundant chromatograms)
        out_dir = self.tmpdir / "finchtv_out"
        rc = cli_main(
            [
                "analyze",
                "--ref",
                str(self.ref_fasta),
                "--ab1",
                str(self.p_wt),
                str(self.p_hom),
                str(self.p_het),
                str(self.p_del),
                "--out",
                str(out_dir),
            ]
        )
        self.assertEqual(rc, 0)

        html_text = (out_dir / "chromatogram_report.html").read_text(encoding="utf-8")
        self.assertNotIn("http://", html_text.lower())
        self.assertNotIn("https://", html_text.lower())

        m_json = re.search(
            r'<script\s+id="reportDataJson"\s+type="application/json">(.*?)</script>',
            html_text,
            flags=re.DOTALL,
        )
        self.assertIsNotNone(m_json)
        embedded = json.loads(m_json.group(1))
        self.assertIn("full_traces", embedded)
        self.assertEqual(embedded.get("chromatograms", {}), {})
        self.assertEqual(len(embedded["full_traces"]), 4)

        # Verify FinchTV navigation, motif search, RC view, and matrix export UI hooks
        for marker in (
            "exportMatrixXlsxBtn",
            "exportDiploidCsvBtn",
            "exportIupacCsvBtn",
            "exportTsvBtn",
            "buildClientXlsxBytes",
            "buildZipStoreBytes",
        ):
            self.assertIn(marker, html_text, f"Expected UI/JS hook {marker!r} in HTML")

        js_blocks = re.findall(r"<script>(.*?)</script>", html_text, flags=re.DOTALL)
        self.assertGreaterEqual(len(js_blocks), 1)
        js_code = js_blocks[-1]
        self._check_js_syntax(js_code)

        # 3. Execute the pure-JS client-side XLSX builder inside macOS jsc (if available)
        #    and verify the generated .xlsx ZIP archive + CRC32 + XML parts with Python stdlib!
        jsc_bin = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc"
        if os.path.isfile(jsc_bin):
            # Expose buildClientXlsxBytes & state inside the IIFE before closing `})();`
            idx_close = js_code.rfind("})();")
            self.assertGreater(idx_close, 0)
            instrumented = (
                js_code[:idx_close]
                + "\nglobalThis.__TEST_EXPORTS = { state: state, buildClientXlsxBytes: buildClientXlsxBytes };\n"
                + js_code[idx_close:]
            )
            harness = (
                "var __rawPayload = " + json.dumps(embedded) + ";\n"
                "var __mkEl = function(id) {\n"
                "  return { id: id, value: '', textContent: id === 'reportDataJson' ? JSON.stringify(__rawPayload) : '',\n"
                "    innerHTML: '', checked: true, disabled: false, style: {}, clientWidth: 960, width: 960, height: 400,\n"
                "    classList: { add: function(){}, remove: function(){}, toggle: function(){}, contains: function(){ return false; } },\n"
                "    getContext: function(){ return { setTransform:function(){}, fillRect:function(){}, strokeRect:function(){},\n"
                "      beginPath:function(){}, closePath:function(){}, fill:function(){}, moveTo:function(){}, lineTo:function(){}, stroke:function(){}, save:function(){},\n"
                "      restore:function(){}, clip:function(){}, rect:function(){}, setLineDash:function(){}, fillText:function(){},\n"
                "      measureText:function(){ return { width: 40 }; } }; },\n"
                "    querySelectorAll: function(){ return []; }, addEventListener: function(){},\n"
                "    getBoundingClientRect: function(){ return { left: 0, top: 0, width: 960, height: 400 }; },\n"
                "    setAttribute: function(){}, getAttribute: function(){ return ''; } };\n"
                "};\n"
                "var __els = {};\n"
                "var document = { readyState: 'complete', documentElement: { setAttribute: function(){} },\n"
                "  getElementById: function(id){ if (!__els[id]) __els[id] = __mkEl(id); return __els[id]; },\n"
                "  querySelectorAll: function(){ return []; }, addEventListener: function(){} };\n"
                "var window = { devicePixelRatio: 1, addEventListener: function(){},\n"
                "  getComputedStyle: function(){ return { getPropertyValue: function(){ return ''; } }; } };\n"
                "var getComputedStyle = window.getComputedStyle;\n"
                + instrumented
                + "\nvar bytes = globalThis.__TEST_EXPORTS.buildClientXlsxBytes();\n"
                "var hex = [];\n"
                "for (var i = 0; i < bytes.length; i++) { hex.push((bytes[i] < 16 ? '0' : '') + bytes[i].toString(16)); }\n"
                "print(hex.join(''));\n"
            )
            harness_path = self.tmpdir / "test_client_xlsx.js"
            harness_path.write_text(harness, encoding="utf-8")
            proc = subprocess.run([jsc_bin, str(harness_path)], capture_output=True, text=True)
            self.assertEqual(proc.returncode, 0, f"jsc client XLSX execution failed: {proc.stderr}\n{proc.stdout}")
            xlsx_bytes = bytes.fromhex(proc.stdout.strip())
            # Verify ZIP CRC32 integrity!
            with zipfile.ZipFile(io.BytesIO(xlsx_bytes), "r") as zf:
                self.assertIsNone(zf.testzip(), "Client-generated XLSX ZIP failed CRC32 check")
            client_sheets = _read_xlsx_sheets(xlsx_bytes)
            self.assertEqual(
                list(client_sheets.keys()),
                ["SNP_Matrix", "Diploid_Matrix", "SNP_Summary", "Indel_Summary", "Flags", "Triage_Review"],
            )
            self.assertIn(self.special_sample_name, client_sheets["SNP_Matrix"][0])
            dip_by_sample = {r[0]: r for r in client_sheets["Diploid_Matrix"][1:]}
            self.assertIn(self.special_sample_name, dip_by_sample)
            p80_col = client_sheets["Diploid_Matrix"][0].index("Pos_80_A")
            self.assertEqual(dip_by_sample["Sample_RevHet"][p80_col], "A/G")
            self.assertEqual(dip_by_sample["Sample_Hom"][p80_col], "G/G")
            sum_hdr = client_sheets["SNP_Summary"][0]
            sum_by_pos = {int(r[0]): r for r in client_sheets["SNP_Summary"][1:]}
            self.assertEqual(len(sum_hdr), 24)
            self.assertIn("Region", sum_hdr)
            self.assertIn("Region_Pos", sum_hdr)
            self.assertEqual(sum_by_pos[80][sum_hdr.index("Segregation_Status")], "ALL_3_GENOTYPES")
            self.assertEqual(sum_by_pos[80][sum_hdr.index("Validation_Flag")], "CONFIRMED_3GENO")
            self.assertEqual(len(client_sheets["Indel_Summary"][0]), 10)
            self.assertEqual([int(r[0]) for r in client_sheets["Indel_Summary"][1:]], [200])

    def test_indel_summary_homopolymer_and_sticky_ref_track(self) -> None:
        # Reference containing an 8-bp poly-G homopolymer at positions 101..108
        ref_chars = list(self.ref_seq)
        ref_chars[99] = "A"
        for i in range(100, 108):
            ref_chars[i] = "G"
        ref_chars[108] = "C"
        hp_ref = "".join(ref_chars)
        hp_fasta = self.tmpdir / "hp_ref.fasta"
        hp_fasta.write_text(f">PolyG_Ref\n{hp_ref}\n", encoding="utf-8")

        # 6 samples:
        # - 3 samples with 1-bp deletion in the poly-G×8 run (meaningful DEL: 3/6 = 50% >= 5% & >= 2 -> YES!)
        # - 2 samples with insertion "G" after pos 230 (meaningful INS: 2/6 = 33.33% >= 5% & >= 2 -> YES!)
        # - 1 sample with singleton deletion at pos 200 (LOW_FREQ: 1/6, < 2 samples)
        ind_dir = self.tmpdir / "indel_cohort"
        ind_dir.mkdir()
        for idx in range(3):
            create_synthetic_ab1(
                ind_dir / f"del_hp_{idx}.ab1",
                hp_ref,
                sample_name=f"HP_Del_{idx}",
                deletions=[101],
            )
        for idx in range(2):
            create_synthetic_ab1(
                ind_dir / f"ins_{idx}.ab1",
                hp_ref,
                sample_name=f"Ins_{idx}",
                insertions={230: "G"},
            )
        create_synthetic_ab1(
            ind_dir / "singleton_del.ab1",
            hp_ref,
            sample_name="Single_Del",
            deletions=[200],
        )

        out_ind = self.tmpdir / "out_indel"
        rc = cli_main(
            [
                "analyze",
                "--ref",
                str(hp_fasta),
                "--ab1-dir",
                str(ind_dir),
                "--out",
                str(out_ind),
            ]
        )
        self.assertEqual(rc, 0)

        payload = json.loads((out_ind / "report_data.json").read_text(encoding="utf-8"))
        ls = payload["locus_summary"]

        # Find the poly-G deletion locus (within 101..108)
        hp_del_loci = [
            (int(p), info)
            for p, info in ls.items()
            if 101 <= int(p) <= 108 and info["del_count"] == 3
        ]
        self.assertEqual(len(hp_del_loci), 1, f"Expected 1 poly-G deletion locus, got {hp_del_loci}")
        hp_pos, hp_info = hp_del_loci[0]
        self.assertEqual(hp_info["indel_type"], "DEL")
        self.assertEqual(hp_info["del_count"], 3)
        self.assertEqual(hp_info["ins_count"], 0)
        self.assertEqual(hp_info["covered_samples"], 6)
        self.assertAlmostEqual(float(hp_info["indel_freq_percent"]), 50.0, places=2)
        self.assertEqual(int(hp_info["homopolymer_run"]), 8)
        self.assertEqual(hp_info["meaningful_indel"], "YES")

        # Insertion locus around pos 230
        ins_loci = [
            (int(p), info)
            for p, info in ls.items()
            if info["ins_count"] == 2
        ]
        self.assertEqual(len(ins_loci), 1)
        ins_pos, ins_info = ins_loci[0]
        self.assertEqual(ins_info["indel_type"], "INS")
        self.assertAlmostEqual(float(ins_info["indel_freq_percent"]), 33.33, places=2)
        self.assertEqual(ins_info["meaningful_indel"], "YES")

        # Singleton deletion at pos 200 -> LOW_FREQ
        self.assertEqual(ls["200"]["indel_type"], "DEL")
        self.assertEqual(ls["200"]["del_count"], 1)
        self.assertEqual(ls["200"]["meaningful_indel"], "LOW_FREQ")

        # Verify Indel_Summary XLSX sheet contains exactly these 3 indel loci
        sheets = _read_xlsx_sheets((out_ind / "snp_matrix.xlsx").read_bytes())
        indel_by_pos = {int(r[0]): r for r in sheets["Indel_Summary"][1:]}
        self.assertEqual(set(indel_by_pos.keys()), {hp_pos, 200, ins_pos})
        self.assertEqual(int(indel_by_pos[hp_pos][8]), 8)
        self.assertEqual(indel_by_pos[hp_pos][9], "YES")
        self.assertEqual(indel_by_pos[ins_pos][2], "INS")
        self.assertEqual(indel_by_pos[ins_pos][9], "YES")
        self.assertEqual(indel_by_pos[200][9], "LOW_FREQ")

        # Verify Sticky Top Reference Track & Indel Filter UI hooks in HTML
        html_text = (out_ind / "chromatogram_report.html").read_text(encoding="utf-8")
        for marker in (
            'id="stickyRefWrap"',
            'id="refHeaderCanvas"',
            'id="indelSummaryPill"',
            "All Indels",
            "Meaningful Indels",
            "Deletions Only",
            "Insertions Only",
        ):
            self.assertIn(marker, html_text, f"Missing expected sticky-ref/indel UI marker: {marker!r}")
        self.assertNotIn("http://", html_text.lower())
        self.assertNotIn("https://", html_text.lower())
        js_blocks = re.findall(r"<script>(.*?)</script>", html_text, flags=re.DOTALL)
        self._check_js_syntax(js_blocks[-1])

    def test_finchtv_selection_copy_minimap_svg_and_trace_info(self) -> None:
        out_dir = self.tmpdir / "finchtv_select_out"
        rc = cli_main(
            [
                "analyze",
                "--ref",
                str(self.ref_fasta),
                "--ab1",
                str(self.p_wt),
                str(self.p_hom),
                str(self.p_het),
                str(self.p_del),
                "--out",
                str(out_dir),
            ]
        )
        self.assertEqual(rc, 0)

        html_text = (out_dir / "chromatogram_report.html").read_text(encoding="utf-8")
        self.assertNotIn("http://", html_text.lower())
        self.assertNotIn("https://", html_text.lower())

        for marker in (
            'id="toolSelectBtn"',
            'id="toolPanBtn"',
            'id="selectionBar"',
            'id="minimapCanvas"',
            'id="autoScaleYBtn"',
            'id="traceInfoBtn"',
            'id="traceInfoModal"',
            'id="exportSvgBtn"',
            "__ab1Suite",
        ):
            self.assertIn(marker, html_text, f"Missing expected FinchTV UI marker: {marker!r}")

        m_json = re.search(
            r'<script\s+id="reportDataJson"\s+type="application/json">(.*?)</script>',
            html_text,
            flags=re.DOTALL,
        )
        self.assertIsNotNone(m_json)
        embedded = json.loads(m_json.group(1))
        js_blocks = re.findall(r"<script>(.*?)</script>", html_text, flags=re.DOTALL)
        js_code = js_blocks[-1]
        self._check_js_syntax(js_code)

        jsc_bin = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc"
        if os.path.isfile(jsc_bin):
            harness = (
                "var __rawPayload = " + json.dumps(embedded) + ";\n"
                "var __mkEl = function(id) {\n"
                "  return { id: id, value: '', textContent: id === 'reportDataJson' ? JSON.stringify(__rawPayload) : '',\n"
                "    innerHTML: '', checked: true, disabled: false, style: {}, clientWidth: 960, width: 960, height: 400,\n"
                "    classList: { add: function(){}, remove: function(){}, toggle: function(){}, contains: function(){ return false; } },\n"
                "    getContext: function(){ return { setTransform:function(){}, fillRect:function(){}, strokeRect:function(){},\n"
                "      beginPath:function(){}, closePath:function(){}, fill:function(){}, moveTo:function(){}, lineTo:function(){}, stroke:function(){}, save:function(){},\n"
                "      restore:function(){}, clip:function(){}, rect:function(){}, setLineDash:function(){}, fillText:function(){},\n"
                "      measureText:function(){ return { width: 40 }; } }; },\n"
                "    querySelectorAll: function(){ return []; }, addEventListener: function(){},\n"
                "    getBoundingClientRect: function(){ return { left: 0, top: 0, width: 960, height: 400 }; },\n"
                "    setAttribute: function(){}, getAttribute: function(){ return ''; } };\n"
                "};\n"
                "var __els = {};\n"
                "var document = { readyState: 'complete', documentElement: { setAttribute: function(){} },\n"
                "  getElementById: function(id){ if (!__els[id]) __els[id] = __mkEl(id); return __els[id]; },\n"
                "  querySelectorAll: function(){ return []; }, addEventListener: function(){} };\n"
                "var window = { devicePixelRatio: 1, addEventListener: function(){},\n"
                "  getComputedStyle: function(){ return { getPropertyValue: function(){ return ''; } }; } };\n"
                "var getComputedStyle = window.getComputedStyle;\n"
                + js_code
                + "\nvar api = window.__ab1Suite;\n"
                "var res = {\n"
                "  ref_fwd: api.extractSelectedSequence('Reference', 78, 82, { rcView: false }),\n"
                "  ref_rc: api.extractSelectedSequence('Reference', 78, 82, { rcView: true }),\n"
                "  het_iupac: api.extractSelectedSequence('Sample_RevHet', 78, 82, { includeIupac: true, rcView: false }),\n"
                "  het_primary: api.extractSelectedSequence('Sample_RevHet', 78, 82, { includeIupac: false, rcView: false }),\n"
                "  het_rc: api.extractSelectedSequence('Sample_RevHet', 78, 82, { includeIupac: true, rcView: true }),\n"
                "  hom_fasta: api.formatSelectionFasta('Sample_Hom', 78, 82, { includeIupac: true, rcView: false }),\n"
                "  multi_fasta: api.formatSelectionFasta('__ALL_VISIBLE__', 78, 82, { includeIupac: true, rcView: false }),\n"
                "  svg: api.buildChromatogramSvg()\n"
                "};\n"
                "print(JSON.stringify(res));\n"
            )
            harness_path = self.tmpdir / "test_finchtv_api.js"
            harness_path.write_text(harness, encoding="utf-8")
            proc = subprocess.run([jsc_bin, str(harness_path)], capture_output=True, text=True)
            self.assertEqual(proc.returncode, 0, f"jsc FinchTV API test failed: {proc.stderr}\n{proc.stdout}")
            res = json.loads(proc.stdout.strip())

            expected_ref_slice = self.ref_seq[77:82]  # 1-based 78..82 (pos 80 = 'A')
            self.assertEqual(res["ref_fwd"]["sequence"], expected_ref_slice)
            self.assertEqual(res["ref_fwd"]["length"], 5)
            self.assertEqual(res["ref_rc"]["sequence"], revcomp(expected_ref_slice))

            # Sample_RevHet has Het R (A/G) at pos 80 (index 2 of 78..82)
            expected_het_iupac = expected_ref_slice[:2] + "R" + expected_ref_slice[3:]
            self.assertEqual(res["het_iupac"]["sequence"], expected_het_iupac)
            self.assertEqual(res["het_primary"]["sequence"], expected_ref_slice)
            self.assertEqual(res["het_rc"]["sequence"], revcomp(expected_het_iupac))

            # Single-sample FASTA for Sample_Hom (G at pos 80)
            expected_hom_seq = expected_ref_slice[:2] + "G" + expected_ref_slice[3:]
            self.assertTrue(res["hom_fasta"].startswith(">Sample_Hom"))
            self.assertIn(expected_hom_seq, res["hom_fasta"])

            # Multi-FASTA for all 4 visible samples
            fasta_headers = [ln for ln in res["multi_fasta"].splitlines() if ln.startswith(">")]
            self.assertEqual(len(fasta_headers), 4)
            self.assertIn(expected_het_iupac, res["multi_fasta"])
            self.assertIn(expected_hom_seq, res["multi_fasta"])

            # Validate SVG XML well-formedness & content
            svg_root = ET.fromstring(res["svg"])
            self.assertTrue(svg_root.tag.endswith("svg"))
            self.assertIn("BRCA_TestRef", res["svg"])
            self.assertIn("Sample_RevHet", res["svg"])

    def test_native_ab1_numbering_and_exon_intron_regions_in_jsc(self) -> None:
        out_dir = self.tmpdir / "regions_out"
        rc = cli_main(
            [
                "analyze",
                "--ref",
                str(self.ref_fasta),
                "--ab1",
                str(self.p_wt),
                str(self.p_hom),
                str(self.p_het),
                str(self.p_del),
                "--out",
                str(out_dir),
            ]
        )
        self.assertEqual(rc, 0)

        # Verify Variant_Details XLSX sheet has 13 columns including Sample_AB1_Pos
        xlsx_sheets = _read_xlsx_sheets((out_dir / "snp_matrix.xlsx").read_bytes())
        vd_hdr = xlsx_sheets["Variant_Details"][0]
        self.assertEqual(len(vd_hdr), 13)
        self.assertEqual(vd_hdr[-1], "Sample_AB1_Pos")

        html_text = (out_dir / "chromatogram_report.html").read_text(encoding="utf-8")
        self.assertNotIn("http://", html_text.lower())
        self.assertNotIn("https://", html_text.lower())
        for marker in (
            'id="coordModeSelect"',
            'id="regionBar"',
            'id="regionNameInput"',
            'id="regionTypeSelect"',
            'id="regionStartInput"',
            'id="regionEndInput"',
            'id="regionOffsetInput"',
            'id="addRegionBtn"',
            'id="regionFromSelBtn"',
            'id="activeRegionSelect"',
            'id="filterByRegionChk"',
            "formatPositionLabel",
            "getRegionForPos",
            "getSampleRawAb1Pos",
        ):
            self.assertIn(marker, html_text, f"Missing expected coord/region UI marker: {marker!r}")

        jsc_bin = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc"
        if os.path.isfile(jsc_bin):
            m_json = re.search(
                r'<script\s+id="reportDataJson"\s+type="application/json">(.*?)</script>',
                html_text,
                flags=re.DOTALL,
            )
            embedded = json.loads(m_json.group(1))
            js_code = re.findall(r"<script>(.*?)</script>", html_text, flags=re.DOTALL)[-1]
            harness = (
                "var __rawPayload = " + json.dumps(embedded) + ";\n"
                "var __mkEl = function(id) {\n"
                "  return { id: id, value: '', textContent: id === 'reportDataJson' ? JSON.stringify(__rawPayload) : '',\n"
                "    innerHTML: '', checked: true, disabled: false, style: {}, clientWidth: 960, width: 960, height: 400,\n"
                "    classList: { add: function(){}, remove: function(){}, toggle: function(){}, contains: function(){ return false; } },\n"
                "    getContext: function(){ return { setTransform:function(){}, fillRect:function(){}, strokeRect:function(){},\n"
                "      beginPath:function(){}, closePath:function(){}, fill:function(){}, moveTo:function(){}, lineTo:function(){}, stroke:function(){}, save:function(){},\n"
                "      restore:function(){}, clip:function(){}, rect:function(){}, setLineDash:function(){}, fillText:function(){},\n"
                "      measureText:function(){ return { width: 40 }; } }; },\n"
                "    querySelectorAll: function(){ return []; }, addEventListener: function(){},\n"
                "    getBoundingClientRect: function(){ return { left: 0, top: 0, width: 960, height: 400 }; },\n"
                "    setAttribute: function(){}, getAttribute: function(){ return ''; } };\n"
                "};\n"
                "var __els = {};\n"
                "var document = { readyState: 'complete', documentElement: { setAttribute: function(){} },\n"
                "  getElementById: function(id){ if (!__els[id]) __els[id] = __mkEl(id); return __els[id]; },\n"
                "  querySelectorAll: function(){ return []; }, addEventListener: function(){} };\n"
                "var window = { devicePixelRatio: 1, addEventListener: function(){},\n"
                "  getComputedStyle: function(){ return { getPropertyValue: function(){ return ''; } }; } };\n"
                "var getComputedStyle = window.getComputedStyle;\n"
                + js_code
                + "\nvar api = window.__ab1Suite;\n"
                "var rawHom80 = api.getSampleRawAb1Pos('Sample_Hom', 80);\n"
                "var rawRev80 = api.getSampleRawAb1Pos('Sample_RevHet', 80);\n"
                "api.applyUiState({\n"
                "  coord_mode: 'region',\n"
                "  regions: [\n"
                "    { id: 'ex1', name: 'Exon 1', type: 'Exon', start: 70, end: 130, startNum: 10 },\n"
                "    { id: 'in1', name: 'Intron 1', type: 'Intron', start: 131, end: 220, startNum: 1 }\n"
                "  ],\n"
                "  active_region_id: 'ex1',\n"
                "  filter_by_region: true\n"
                "});\n"
                "var reg80 = api.getRegionForPos(80);\n"
                "var reg150 = api.getRegionForPos(150);\n"
                "var lblRef = api.formatPositionLabel(80, 'Sample_RevHet', 'ref');\n"
                "var lblSample = api.formatPositionLabel(80, 'Sample_RevHet', 'sample');\n"
                "var lblRegion = api.formatPositionLabel(80, 'Sample_RevHet', 'region');\n"
                "var ui = api.collectUiState();\n"
                "var bytes = api.buildClientXlsxBytes();\n"
                "var hex = [];\n"
                "for (var i = 0; i < bytes.length; i++) { hex.push((bytes[i] < 16 ? '0' : '') + bytes[i].toString(16)); }\n"
                "print(JSON.stringify({ rawHom80: rawHom80, rawRev80: rawRev80, reg80: reg80, reg150: reg150, lblRef: lblRef, lblSample: lblSample, lblRegion: lblRegion, ui: ui, xlsx_hex: hex.join('') }));\n"
            )
            hp = self.tmpdir / "test_regions_coords.js"
            hp.write_text(harness, encoding="utf-8")
            proc = subprocess.run([jsc_bin, str(hp)], capture_output=True, text=True)
            self.assertEqual(proc.returncode, 0, f"jsc regions/coords test failed: {proc.stderr}\n{proc.stdout}")
            out = json.loads(proc.stdout.strip())
            self.assertEqual(out["rawHom80"], 92)
            self.assertEqual(out["rawRev80"], 221)
            self.assertEqual(out["reg80"]["name"], "Exon 1")
            self.assertEqual(out["reg80"]["localPos"], 20)  # (80 - 70) + startNum(10) = 20
            self.assertEqual(out["reg150"]["name"], "Intron 1")
            self.assertEqual(out["reg150"]["localPos"], 20)  # (150 - 131) + 1 = 20
            self.assertIn("80", str(out["lblRef"]))
            self.assertIn("221", str(out["lblSample"]))
            self.assertIn("20", str(out["lblRegion"]))
            self.assertEqual(out["ui"]["coord_mode"], "region")
            self.assertEqual(len(out["ui"]["regions"]), 2)
            self.assertEqual(out["ui"]["active_region_id"], "ex1")
            self.assertTrue(out["ui"]["filter_by_region"])

            # Filtered client XLSX with active_region_id='ex1' (70..130) & filter_by_region=True
            # should contain ONLY pos 80 and pos 120 (not 150 or 200!) with Region='Exon 1'
            xlsx_bytes = bytes.fromhex(out["xlsx_hex"])
            with zipfile.ZipFile(io.BytesIO(xlsx_bytes), "r") as zf:
                self.assertIsNone(zf.testzip())
            cs = _read_xlsx_sheets(xlsx_bytes)
            sum_rows = cs["SNP_Summary"][1:]
            self.assertEqual([int(r[0]) for r in sum_rows], [80, 120])
            reg_col = cs["SNP_Summary"][0].index("Region")
            rpos_col = cs["SNP_Summary"][0].index("Region_Pos")
            self.assertEqual(sum_rows[0][reg_col], "Exon 1")
            self.assertEqual(int(sum_rows[0][rpos_col]), 20)

    def test_focus_range_bounds_motif_matrix_and_persistence_in_jsc(self) -> None:
        # Use a reference with a repeated 6-bp motif ("ACGTCA") placed at pos 40 (out), 135 (in), 250 (out)
        ref_chars = list(self.ref_seq)
        for p in (40, 135, 250):
            for idx, ch in enumerate("ACGTCA"):
                ref_chars[p - 1 + idx] = ch
        motif_ref = "".join(ref_chars)
        motif_fasta = self.tmpdir / "motif_ref.fasta"
        motif_fasta.write_text(f">FocusRef\n{motif_ref}\n", encoding="utf-8")

        f_dir = self.tmpdir / "focus_ab1"
        f_dir.mkdir()
        create_synthetic_ab1(f_dir / "01_wt.ab1", motif_ref, sample_name="F_WT")
        create_synthetic_ab1(
            f_dir / "02_hom.ab1",
            motif_ref,
            sample_name="F_Hom",
            hom_snps={80: "G", 150: "T"},
        )
        create_synthetic_ab1(
            f_dir / "03_het.ab1",
            motif_ref,
            sample_name="F_Het",
            het_snps={120: ("T", "C", 0.46)},
        )
        create_synthetic_ab1(
            f_dir / "04_del.ab1",
            motif_ref,
            sample_name="F_Del",
            deletions=[200],
        )

        out_dir = self.tmpdir / "focus_out"
        rc = cli_main(
            [
                "analyze",
                "--ref",
                str(motif_fasta),
                "--ab1-dir",
                str(f_dir),
                "--out",
                str(out_dir),
            ]
        )
        self.assertEqual(rc, 0)

        html_text = (out_dir / "chromatogram_report.html").read_text(encoding="utf-8")
        self.assertNotIn("http://", html_text.lower())
        self.assertNotIn("https://", html_text.lower())
        for marker in (
            'id="focusStartInput"',
            'id="focusEndInput"',
            'id="applyFocusBtn"',
            'id="focusFromSelBtn"',
            'id="clearFocusBtn"',
            'id="focusActiveBadge"',
            "setFocusRange",
            "clearFocusRange",
            "getActiveBounds",
        ):
            self.assertIn(marker, html_text, f"Missing Focus UI marker: {marker!r}")

        jsc_bin = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc"
        if os.path.isfile(jsc_bin):
            m_json = re.search(
                r'<script\s+id="reportDataJson"\s+type="application/json">(.*?)</script>',
                html_text,
                flags=re.DOTALL,
            )
            embedded = json.loads(m_json.group(1))
            js_code = re.findall(r"<script>(.*?)</script>", html_text, flags=re.DOTALL)[-1]
            harness = (
                "var __rawPayload = " + json.dumps(embedded) + ";\n"
                "var __mkEl = function(id) {\n"
                "  var _cls = {};\n"
                "  return { id: id, value: '', textContent: id === 'reportDataJson' ? JSON.stringify(__rawPayload) : '',\n"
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
                "    setAttribute: function(){}, getAttribute: function(){ return ''; } };\n"
                "};\n"
                "var __els = {};\n"
                "var document = { readyState: 'complete', documentElement: { setAttribute: function(){} },\n"
                "  getElementById: function(id){ if (!__els[id]) __els[id] = __mkEl(id); return __els[id]; },\n"
                "  querySelectorAll: function(){ return []; }, addEventListener: function(){} };\n"
                "var window = { devicePixelRatio: 1, addEventListener: function(){},\n"
                "  getComputedStyle: function(){ return { getPropertyValue: function(){ return ''; } }; } };\n"
                "var getComputedStyle = window.getComputedStyle;\n"
                + js_code
                + "\nvar api = window.__ab1Suite;\n"
                "var b0 = api.getActiveBounds();\n"
                "__els['motifSearchInput'].value = 'ACGTCA';\n"
                "if (__els['motifFindBtn'].onclick) __els['motifFindBtn'].onclick();\n"
                "var mBefore = (api.getState().motifMatches || []).length;\n"
                "api.setFocusRange(100, 170, 'Exon 2');\n"
                "var b1 = api.getActiveBounds();\n"
                "var mDuring = (api.getState().motifMatches || []).map(function(x){ return x.start; });\n"
                "__els['xZoomNum'].value = '0.15'; __els['xZoomNum'].oninput({ target: __els['xZoomNum'] });\n"
                "var hbFocused = api.getEffectiveHalfBp();\n"
                "var uiFocused = api.collectUiState();\n"
                "var bytesFocused = api.buildClientXlsxBytes();\n"
                "var hexF = []; for (var i = 0; i < bytesFocused.length; i++) hexF.push((bytesFocused[i] < 16 ? '0' : '') + bytesFocused[i].toString(16));\n"
                "api.clearFocusRange();\n"
                "var b2 = api.getActiveBounds();\n"
                "var mAfter = (api.getState().motifMatches || []).length;\n"
                "api.applyUiState(uiFocused);\n"
                "var bRestored = api.getActiveBounds();\n"
                "print(JSON.stringify({ b0: b0, b1: b1, b2: b2, bRestored: bRestored, mBefore: mBefore, mDuring: mDuring, mAfter: mAfter, hbFocused: hbFocused, focusUi: uiFocused.focus_range, hexF: hexF.join('') }));\n"
            )
            hp = self.tmpdir / "test_focus_range.js"
            hp.write_text(harness, encoding="utf-8")
            proc = subprocess.run([jsc_bin, str(hp)], capture_output=True, text=True)
            self.assertEqual(proc.returncode, 0, f"jsc focus range test failed: {proc.stderr}\n{proc.stdout}")
            res = json.loads(proc.stdout.strip())

            self.assertFalse(res["b0"]["focused"])
            self.assertEqual((res["b0"]["lo"], res["b0"]["hi"]), (1, 300))
            self.assertTrue(res["b1"]["focused"])
            self.assertEqual((res["b1"]["lo"], res["b1"]["hi"], res["b1"]["len"]), (100, 170, 71))
            self.assertEqual(res["b1"]["label"], "Exon 2")
            self.assertLessEqual(res["hbFocused"], 36)
            self.assertGreaterEqual(res["mBefore"], 3)
            self.assertTrue(all(100 <= pos <= 170 for pos in res["mDuring"]))
            self.assertIn(135, res["mDuring"])
            self.assertEqual(res["mAfter"], res["mBefore"])
            self.assertFalse(res["b2"]["focused"])
            self.assertTrue(res["bRestored"]["focused"])
            self.assertEqual((res["bRestored"]["lo"], res["bRestored"]["hi"]), (100, 170))
            self.assertEqual(res["focusUi"], {"start": 100, "end": 170, "label": "Exon 2"})

            # Client XLSX under Focus [100..170] must export ONLY pos 120 and 150 (not 80 or 200!)
            xlsx_bytes = bytes.fromhex(res["hexF"])
            with zipfile.ZipFile(io.BytesIO(xlsx_bytes), "r") as zf:
                self.assertIsNone(zf.testzip())
            cs = _read_xlsx_sheets(xlsx_bytes)
            self.assertEqual([int(r[0]) for r in cs["SNP_Summary"][1:]], [120, 150])

    def test_flags_bookmarks_crud_jump_autosave_and_xlsx_in_jsc(self) -> None:
        out_dir = self.tmpdir / "flags_out"
        rc = cli_main(
            [
                "analyze",
                "--ref",
                str(self.ref_fasta),
                "--ab1",
                str(self.p_wt),
                str(self.p_hom),
                str(self.p_het),
                str(self.p_del),
                "--out",
                str(out_dir),
            ]
        )
        self.assertEqual(rc, 0)

        html_text = (out_dir / "chromatogram_report.html").read_text(encoding="utf-8")
        self.assertNotIn("http://", html_text.lower())
        self.assertNotIn("https://", html_text.lower())
        for marker in (
            'id="addFlagBtn"',
            'id="flagFromSelBtn"',
            'id="flagModal"',
            'id="flagsPanel"',
            'id="flagsCountBadge"',
            'id="topFlagsBadge"',
            'id="prevFlagBtn"',
            'id="nextFlagBtn"',
            'id="exportFlagsCsvBtn"',
            'id="flagSearchInput"',
            'id="flagsList"',
            "addFlag",
            "updateFlag",
            "removeFlag",
            "jumpToFlag",
            "getFlags",
        ):
            self.assertIn(marker, html_text, f"Missing Flag UI marker: {marker!r}")

        jsc_bin = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc"
        if os.path.isfile(jsc_bin):
            m_json = re.search(
                r'<script\s+id="reportDataJson"\s+type="application/json">(.*?)</script>',
                html_text,
                flags=re.DOTALL,
            )
            embedded = json.loads(m_json.group(1))
            js_code = re.findall(r"<script>(.*?)</script>", html_text, flags=re.DOTALL)[-1]
            harness = (
                "var __rawPayload = " + json.dumps(embedded) + ";\n"
                "var __mkEl = function(id) {\n"
                "  var _cls = {};\n"
                "  return { id: id, value: '', textContent: id === 'reportDataJson' ? JSON.stringify(__rawPayload) : '',\n"
                "    innerHTML: '', checked: true, disabled: false, style: {}, clientWidth: 960, width: 960, height: 400,\n"
                "    classList: {\n"
                "      add: function(c){ _cls[c] = true; },\n"
                "      remove: function(c){ delete _cls[c]; },\n"
                "      toggle: function(c, f){ if (f === undefined) { if (_cls[c]) delete _cls[c]; else _cls[c] = true; } else if (f) _cls[c] = true; else delete _cls[c]; },\n"
                "      contains: function(c){ return !!_cls[c]; }\n"
                "    },\n"
                "    scrollIntoView: function(){},\n"
                "    getContext: function(){ return { setTransform:function(){}, fillRect:function(){}, strokeRect:function(){},\n"
                "      beginPath:function(){}, closePath:function(){}, fill:function(){}, moveTo:function(){}, lineTo:function(){}, stroke:function(){}, save:function(){},\n"
                "      restore:function(){}, clip:function(){}, rect:function(){}, setLineDash:function(){}, fillText:function(){},\n"
                "      measureText:function(){ return { width: 40 }; } }; },\n"
                "    querySelectorAll: function(){ return []; }, addEventListener: function(){},\n"
                "    getBoundingClientRect: function(){ return { left: 0, top: 0, width: 960, height: 400 }; },\n"
                "    setAttribute: function(){}, getAttribute: function(){ return ''; } };\n"
                "};\n"
                "var __els = {};\n"
                "var document = { readyState: 'complete', documentElement: { setAttribute: function(){} },\n"
                "  getElementById: function(id){ if (!__els[id]) __els[id] = __mkEl(id); return __els[id]; },\n"
                "  querySelectorAll: function(){ return []; }, addEventListener: function(){} };\n"
                "var window = { devicePixelRatio: 1, addEventListener: function(){},\n"
                "  getComputedStyle: function(){ return { getPropertyValue: function(){ return ''; } }; } };\n"
                "var getComputedStyle = window.getComputedStyle;\n"
                + js_code
                + "\nvar api = window.__ab1Suite;\n"
                "var f1 = api.addFlag({ pos: 80, status: 'confirmed', label: 'Key SNP', sample: 'Sample_Hom', note: 'Clean Hom-Alt' });\n"
                "var f2 = api.addFlag({ pos: 115, end_pos: 125, status: 'review', label: 'Het Window', sample: 'Sample_RevHet', note: 'Verify peak' });\n"
                "api.updateFlag(f1.id, { note: 'Confirmed by 3-geno' });\n"
                "var count2 = api.getFlags().length;\n"
                # Set Focus [150..220] (excluding f2 at 115..125), disable Sample_RevHet, then jumpToFlag(f2.id)
                "api.setFocusRange(150, 220, 'Far Focus');\n"
                "api.getState().enabledSamples['Sample_RevHet'] = false;\n"
                "api.jumpToFlag(f2.id);\n"
                "var stAfterJump = {\n"
                "  focused: api.getActiveBounds().focused,\n"
                "  selectedPos: api.getState().selectedPos,\n"
                "  selStart: api.getState().selStart,\n"
                "  selEnd: api.getState().selEnd,\n"
                "  sampleEnabled: !!api.getState().enabledSamples['Sample_RevHet']\n"
                "};\n"
                "var uiSaved = api.collectUiState();\n"
                "var bytes = api.buildClientXlsxBytes();\n"
                "var hex = []; for (var i = 0; i < bytes.length; i++) hex.push((bytes[i] < 16 ? '0' : '') + bytes[i].toString(16));\n"
                "api.removeFlag(f1.id);\n"
                "var count1 = api.getFlags().length;\n"
                "api.applyUiState(uiSaved);\n"
                "var countRestored = api.getFlags().length;\n"
                "print(JSON.stringify({ count2: count2, count1: count1, countRestored: countRestored, stAfterJump: stAfterJump, hex: hex.join('') }));\n"
            )
            hp = self.tmpdir / "test_flags.js"
            hp.write_text(harness, encoding="utf-8")
            proc = subprocess.run([jsc_bin, str(hp)], capture_output=True, text=True)
            self.assertEqual(proc.returncode, 0, f"jsc flags test failed: {proc.stderr}\n{proc.stdout}")
            res = json.loads(proc.stdout.strip())

            self.assertEqual(res["count2"], 2)
            self.assertEqual(res["count1"], 1)
            self.assertEqual(res["countRestored"], 2)
            # jumpToFlag auto-cleared out-of-range Focus, moved to 115, restored [115..125] selection, enabled Sample_RevHet
            self.assertFalse(res["stAfterJump"]["focused"])
            self.assertEqual(res["stAfterJump"]["selectedPos"], 115)
            self.assertEqual((res["stAfterJump"]["selStart"], res["stAfterJump"]["selEnd"]), (115, 125))
            self.assertTrue(res["stAfterJump"]["sampleEnabled"])

            # Verify 6-sheet client XLSX includes 'Flags' and 'Triage_Review' sheets
            xlsx_bytes = bytes.fromhex(res["hex"])
            with zipfile.ZipFile(io.BytesIO(xlsx_bytes), "r") as zf:
                self.assertIsNone(zf.testzip())
            cs = _read_xlsx_sheets(xlsx_bytes)
            self.assertEqual(
                list(cs.keys()),
                ["SNP_Matrix", "Diploid_Matrix", "SNP_Summary", "Indel_Summary", "Flags", "Triage_Review"],
            )
            flags_hdr = cs["Flags"][0]
            self.assertEqual(
                flags_hdr,
                ["Pos", "End_Pos", "Region", "Status", "Label", "Sample", "Note", "Ref_Base", "Created_At"],
            )
            flags_rows = cs["Flags"][1:]
            self.assertEqual(len(flags_rows), 2)
            by_pos = {int(r[0]): r for r in flags_rows}
            self.assertEqual(by_pos[80][3], "confirmed")
            self.assertEqual(by_pos[80][6], "Confirmed by 3-geno")
            self.assertEqual(int(by_pos[115][1]), 125)
            self.assertEqual(by_pos[115][5], "Sample_RevHet")

    def test_triage_swipe_confirmation_and_confirmed_xlsx_in_jsc(self) -> None:
        out_dir = self.tmpdir / "triage_out"
        rc = cli_main(
            [
                "analyze",
                "--ref",
                str(self.ref_fasta),
                "--ab1",
                str(self.p_wt),
                str(self.p_hom),
                str(self.p_het),
                str(self.p_del),
                "--out",
                str(out_dir),
            ]
        )
        self.assertEqual(rc, 0)

        html_text = (out_dir / "chromatogram_report.html").read_text(encoding="utf-8")
        self.assertNotIn("http://", html_text.lower())
        self.assertNotIn("https://", html_text.lower())
        for marker in (
            'id="navWorkspaceBtn"',
            'id="navTriageBtn"',
            'id="navConfirmBtn"',
            'id="triagePendingBadge"',
            'id="confirmCountBadge"',
            'id="triageView"',
            'id="confirmView"',
            'id="triageCard"',
            'id="triageRefCanvas"',
            'id="triageChromCanvas"',
            'id="swipeLeftBtn"',
            'id="swipeRightBtn"',
            'id="swipeUndoBtn"',
            'id="swipeSkipBtn"',
            'id="triageUseMotifChk"',
            'id="triageSampleScope"',
            'id="triageSampleCountLabel"',
            'id="triageChromScroll"',
            'triage-sticky-ref',
            'id="confirmList"',
            'id="exportConfirmedXlsxBtn"',
            'id="exportConfirmedCsvBtn"',
            "getTriageQueue",
            "getTriageSamples",
            "swipeTriage",
            "undoTriage",
            "confirmTriage",
            "getTriageState",
            "buildConfirmedSnpsXlsxBytes",
        ):
            self.assertIn(marker, html_text, f"Missing Triage/Confirm UI marker: {marker!r}")

        jsc_bin = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc"
        if os.path.isfile(jsc_bin):
            m_json = re.search(
                r'<script\s+id="reportDataJson"\s+type="application/json">(.*?)</script>',
                html_text,
                flags=re.DOTALL,
            )
            embedded = json.loads(m_json.group(1))
            js_code = re.findall(r"<script>(.*?)</script>", html_text, flags=re.DOTALL)[-1]
            harness = (
                "var __rawPayload = " + json.dumps(embedded) + ";\n"
                "var __mkEl = function(id) {\n"
                "  var _cls = {};\n"
                "  return { id: id, value: '', textContent: id === 'reportDataJson' ? JSON.stringify(__rawPayload) : '',\n"
                "    innerHTML: '', checked: false, disabled: false, style: {}, clientWidth: 960, width: 960, height: 400,\n"
                "    classList: {\n"
                "      add: function(c){ _cls[c] = true; },\n"
                "      remove: function(c){ delete _cls[c]; },\n"
                "      toggle: function(c, f){ if (f === undefined) { if (_cls[c]) delete _cls[c]; else _cls[c] = true; } else if (f) _cls[c] = true; else delete _cls[c]; },\n"
                "      contains: function(c){ return !!_cls[c]; }\n"
                "    },\n"
                "    scrollIntoView: function(){},\n"
                "    getContext: function(){ return { setTransform:function(){}, fillRect:function(){}, strokeRect:function(){},\n"
                "      beginPath:function(){}, closePath:function(){}, fill:function(){}, moveTo:function(){}, lineTo:function(){}, stroke:function(){}, save:function(){},\n"
                "      restore:function(){}, clip:function(){}, rect:function(){}, setLineDash:function(){}, fillText:function(){},\n"
                "      measureText:function(){ return { width: 40 }; } }; },\n"
                "    querySelectorAll: function(){ return []; }, addEventListener: function(){},\n"
                "    getBoundingClientRect: function(){ return { left: 0, top: 0, width: 960, height: 400 }; },\n"
                "    setAttribute: function(){}, getAttribute: function(){ return ''; } };\n"
                "};\n"
                "var __els = {};\n"
                "var document = { readyState: 'complete', documentElement: { setAttribute: function(){} },\n"
                "  getElementById: function(id){ if (!__els[id]) __els[id] = __mkEl(id); return __els[id]; },\n"
                "  querySelectorAll: function(){ return []; }, addEventListener: function(){} };\n"
                "var window = { devicePixelRatio: 1, addEventListener: function(){},\n"
                "  getComputedStyle: function(){ return { getPropertyValue: function(){ return ''; } }; } };\n"
                "var getComputedStyle = window.getComputedStyle;\n"
                + js_code
                + "\nvar api = window.__ab1Suite;\n"
                # 1. Queue inherits Focus Range filter
                "api.setFocusRange(75, 160, 'TriageFocus');\n"
                "var qFocused = api.getTriageQueue().map(function(r){ return r.ref_pos; });\n"
                "api.clearFocusRange();\n"
                "var qAll = api.getTriageQueue().map(function(r){ return r.ref_pos; });\n"
                # 2. Switch to triage, swipe right (80), left (120), right (150), undo (150), right (150)
                "api.switchView('triage');\n"
                "var triageVisible = !__els['triageView'].classList.contains('hidden');\n"
                "api.swipeTriage('right');\n"
                "api.swipeTriage('left');\n"
                "api.swipeTriage('right');\n"
                "api.undoTriage();\n"
                "var afterUndo150 = api.getTriageState().decisions['150'] || null;\n"
                "api.swipeTriage('right');\n"
                # 3. Switch to confirm, confirm 80 as real SNP, reject 150 as artifact
                "api.switchView('confirm');\n"
                "var confirmVisible = !__els['confirmView'].classList.contains('hidden');\n"
                "api.confirmTriage(80, 'confirmed_snp', 'Real 3-genotype SNP');\n"
                "api.confirmTriage(150, 'rejected_artifact', 'Low-priority');\n"
                "var flagAt80 = api.getFlags().filter(function(f){ return f.pos === 80 && f.status === 'confirmed'; });\n"
                "var uiSaved = api.collectUiState();\n"
                "var allBytes = api.buildClientXlsxBytes();\n"
                "var confBytes = api.buildConfirmedSnpsXlsxBytes();\n"
                "var hexAll = []; for (var i = 0; i < allBytes.length; i++) hexAll.push((allBytes[i] < 16 ? '0' : '') + allBytes[i].toString(16));\n"
                "var hexConf = []; for (var j = 0; j < confBytes.length; j++) hexConf.push((confBytes[j] < 16 ? '0' : '') + confBytes[j].toString(16));\n"
                # 4. Round-trip persistence check
                "api.applyUiState({ triage: { decisions: {}, history: [] } });\n"
                "var emptyDecCount = Object.keys(api.getTriageState().decisions).length;\n"
                "api.applyUiState(uiSaved);\n"
                "var restoredDecCount = Object.keys(api.getTriageState().decisions).length;\n"
                "var tSamplesAll = api.getTriageSamples(80);\n"
                "var tSamplesVar = api.getTriageSamples(80, 'variants');\n"
                "print(JSON.stringify({ qFocused: qFocused, qAll: qAll, triageVisible: triageVisible, confirmVisible: confirmVisible, afterUndo150: afterUndo150, flagAt80Count: flagAt80.length, emptyDecCount: emptyDecCount, restoredDecCount: restoredDecCount, tSamplesAll: tSamplesAll, tSamplesVar: tSamplesVar, hexAll: hexAll.join(''), hexConf: hexConf.join('') }));\n"
            )
            hp = self.tmpdir / "test_triage_confirm.js"
            hp.write_text(harness, encoding="utf-8")
            proc = subprocess.run([jsc_bin, str(hp)], capture_output=True, text=True)
            self.assertEqual(proc.returncode, 0, f"jsc triage test failed: {proc.stderr}\n{proc.stdout}")
            res = json.loads(proc.stdout.strip())

            self.assertEqual(res["qFocused"], [80, 120, 150])
            self.assertEqual(res["qAll"], [80, 120, 150, 200])
            self.assertTrue(res["triageVisible"])
            self.assertTrue(res["confirmVisible"])
            self.assertIsNone(res["afterUndo150"])
            self.assertGreaterEqual(res["flagAt80Count"], 1)
            self.assertEqual(res["emptyDecCount"], 0)
            self.assertEqual(res["restoredDecCount"], 3)
            # Default triage scope='all' returns ALL 4 covered samples sorted HOM_ALT -> HET -> REF
            self.assertEqual(len(res["tSamplesAll"]), 4)
            self.assertEqual(res["tSamplesAll"][0], "Sample_Hom")
            self.assertEqual(res["tSamplesAll"][1], "Sample_RevHet")
            self.assertEqual(res["tSamplesVar"], ["Sample_Hom", "Sample_RevHet"])

            # Verify 6-sheet main client XLSX has Triage_Review sheet with all 3 decisions
            all_xlsx = bytes.fromhex(res["hexAll"])
            with zipfile.ZipFile(io.BytesIO(all_xlsx), "r") as zf:
                self.assertIsNone(zf.testzip())
            cs_all = _read_xlsx_sheets(all_xlsx)
            self.assertEqual(
                list(cs_all.keys()),
                ["SNP_Matrix", "Diploid_Matrix", "SNP_Summary", "Indel_Summary", "Flags", "Triage_Review"],
            )
            tr_hdr = cs_all["Triage_Review"][0]
            tr_by_pos = {int(r[0]): r for r in cs_all["Triage_Review"][1:]}
            self.assertEqual(set(tr_by_pos.keys()), {80, 120, 150})
            self.assertEqual(tr_by_pos[80][tr_hdr.index("Swipe")], "right")
            self.assertEqual(tr_by_pos[80][tr_hdr.index("Final_Confirmation")], "confirmed_snp")
            self.assertEqual(tr_by_pos[120][tr_hdr.index("Swipe")], "left")
            self.assertEqual(tr_by_pos[150][tr_hdr.index("Final_Confirmation")], "rejected_artifact")

            # Verify 3-sheet Confirmed-Only XLSX contains STRICTLY ONLY pos 80 + Triage_Note!
            conf_xlsx = bytes.fromhex(res["hexConf"])
            with zipfile.ZipFile(io.BytesIO(conf_xlsx), "r") as zf:
                self.assertIsNone(zf.testzip())
            cs_conf = _read_xlsx_sheets(conf_xlsx)
            self.assertEqual(
                list(cs_conf.keys()),
                ["Confirmed_SNP_Matrix", "Confirmed_Diploid_Matrix", "Confirmed_SNP_Summary"],
            )
            self.assertEqual([int(r[0]) for r in cs_conf["Confirmed_SNP_Matrix"][1:]], [80])
            csum_hdr = cs_conf["Confirmed_SNP_Summary"][0]
            csum_rows = cs_conf["Confirmed_SNP_Summary"][1:]
            self.assertEqual([int(r[0]) for r in csum_rows], [80])
            self.assertEqual(csum_rows[0][csum_hdr.index("Triage_Note")], "Real 3-genotype SNP")

    def test_python_m_entrypoint_help(self) -> None:
        env = dict(os.environ)
        src_dir = str(Path(__file__).resolve().parent.parent / "src")
        env["PYTHONPATH"] = src_dir + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
        proc = subprocess.run(
            [sys.executable, "-m", "ab1_snp_suite", "--help"],
            capture_output=True,
            text=True,
            env=env,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("analyze", proc.stdout)
        self.assertIn("serve", proc.stdout)

    def test_live_serve_webapp_http_endpoints(self) -> None:
        ready_evt = threading.Event()
        holder: Dict[str, object] = {}

        def _on_ready(srv: object) -> None:
            holder["server"] = srv
            ready_evt.set()

        thread = threading.Thread(
            target=serve_webapp,
            kwargs={"host": "127.0.0.1", "port": 0, "on_ready": _on_ready},
            daemon=True,
        )
        thread.start()
        self.assertTrue(ready_evt.wait(timeout=5.0), "serve_webapp did not become ready in time")
        server = holder["server"]
        host, port = server.server_address[:2]  # type: ignore[attr-defined]
        base_url = f"http://{host}:{port}"

        try:
            # 1. GET /api/health
            with urllib.request.urlopen(f"{base_url}/api/health", timeout=5) as resp:
                self.assertEqual(resp.status, 200)
                health = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(health.get("status"), "ok")

            # 2. GET /
            with urllib.request.urlopen(f"{base_url}/", timeout=5) as resp:
                self.assertEqual(resp.status, 200)
                html = resp.read().decode("utf-8")
                self.assertIn("reportDataJson", html)
                self.assertIn("SERVER_MODE = true", html)
                self.assertNotIn("https://", html.lower())

            # 3. POST /api/analyze via JSON/base64
            json_body = json.dumps(
                {
                    "ref_filename": "ref.fasta",
                    "ref_fasta": self.ref_fasta.read_text(encoding="utf-8"),
                    "ab1_files": [
                        {
                            "filename": "wt.ab1",
                            "content_b64": base64.b64encode(self.p_wt.read_bytes()).decode("ascii"),
                        },
                        {
                            "filename": "het_rev.ab1",
                            "content_b64": base64.b64encode(self.p_het.read_bytes()).decode("ascii"),
                        },
                    ],
                    "min_phred": 20,
                    "min_secondary_ratio": 0.25,
                    "window_bp": 10,
                }
            ).encode("utf-8")
            req_json = urllib.request.Request(
                f"{base_url}/api/analyze",
                data=json_body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req_json, timeout=10) as resp:
                self.assertEqual(resp.status, 200)
                payload_json = json.loads(resp.read().decode("utf-8"))
            self.assertIn(80, payload_json["positions"])
            self.assertIn(120, payload_json["positions"])
            row80 = next(r for r in payload_json["matrix"] if r["ref_pos"] == 80)
            self.assertEqual(row80["calls"]["Sample_RevHet"]["call"], "R")

            # 4. POST /api/analyze via multipart/form-data
            ctype, mp_body = _build_multipart(
                files=[
                    ("ref", "ref.fasta", self.ref_fasta.read_bytes(), "text/plain"),
                    ("ab1", "wt.ab1", self.p_wt.read_bytes(), "application/octet-stream"),
                    ("ab1", "hom.ab1", self.p_hom.read_bytes(), "application/octet-stream"),
                    ("ab1", "het_rev.ab1", self.p_het.read_bytes(), "application/octet-stream"),
                ],
                fields={
                    "min_phred": "20",
                    "min_secondary_ratio": "0.25",
                    "trim_error_prob": "0.05",
                    "window_bp": "12",
                },
            )
            req_mp = urllib.request.Request(
                f"{base_url}/api/analyze",
                data=mp_body,
                headers={"Content-Type": ctype},
                method="POST",
            )
            with urllib.request.urlopen(req_mp, timeout=10) as resp:
                self.assertEqual(resp.status, 200)
                payload_mp = json.loads(resp.read().decode("utf-8"))
            self.assertEqual(len(payload_mp["samples"]), 3)
            self.assertIn(80, payload_mp["positions"])
            self.assertIn(150, payload_mp["positions"])

            # 5. Live download endpoints: /api/export/csv, /api/export/diploid.csv, /api/export/detailed.csv, /api/export/xlsx
            with urllib.request.urlopen(f"{base_url}/api/export/csv", timeout=5) as resp:
                self.assertEqual(resp.status, 200)
                csv_text = resp.read().decode("utf-8")
                self.assertIn(self.special_sample_name, csv_text)
                self.assertIn("Sample_Hom", csv_text)

            with urllib.request.urlopen(f"{base_url}/api/export/diploid.csv", timeout=5) as resp:
                self.assertEqual(resp.status, 200)
                dip_text = resp.read().decode("utf-8")
                self.assertIn("Pos_80_A", dip_text)
                self.assertIn("A/G", dip_text)

            with urllib.request.urlopen(f"{base_url}/api/export/detailed.csv", timeout=5) as resp:
                self.assertEqual(resp.status, 200)
                det_text = resp.read().decode("utf-8")
                self.assertIn("Secondary_Ratio", det_text)

            with urllib.request.urlopen(f"{base_url}/api/export/xlsx", timeout=5) as resp:
                self.assertEqual(resp.status, 200)
                xlsx_bytes = resp.read()
                live_sheets = _read_xlsx_sheets(xlsx_bytes)
                self.assertEqual(
                    list(live_sheets.keys()),
                    [
                        "SNP_Matrix",
                        "Variant_Details",
                        "Sample_QC",
                        "Diploid_Matrix",
                        "SNP_Summary",
                        "Indel_Summary",
                    ],
                )
                self.assertIn(self.special_sample_name, live_sheets["SNP_Matrix"][0])

            # 6. Error handling: bad request missing ab1 files -> 400
            bad_req = urllib.request.Request(
                f"{base_url}/api/analyze",
                data=json.dumps({"ref_fasta": ">r\nACGT\n", "ab1_files": []}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(bad_req, timeout=5)
            self.assertEqual(ctx.exception.code, 400)
        finally:
            server.shutdown()  # type: ignore[attr-defined]
            thread.join(timeout=5.0)
            self.assertFalse(thread.is_alive(), "Web server thread did not exit cleanly")


if __name__ == "__main__":
    unittest.main()
