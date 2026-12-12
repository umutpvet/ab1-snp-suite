"""Comprehensive unit and integration tests for F/R pairing and CDS/AA annotation."""

from __future__ import annotations

import io
import json
import tempfile
import unittest
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Dict, List, Optional

from ab1_snp_suite.abif import reverse_complement
from ab1_snp_suite.annotation import (
    CODON_TABLE,
    annotate_matrix,
    annotate_variant,
    build_coding_annotations_table,
    parse_cds_spec,
    translate_codon,
)
from ab1_snp_suite.demo import create_demo_dataset_bytes
from ab1_snp_suite.exporter import (
    build_report_payload,
    build_xlsx_bytes,
    format_fr_concordance_csv_text,
)
from ab1_snp_suite.models import AlignedSample, SNPMatrix, TraceData, VariantCall
from ab1_snp_suite.pairing import build_fr_concordance_table, pair_forward_reverse
from ab1_snp_suite.snp_caller import run_analysis
from tests.abif_factory import create_synthetic_ab1
from tests.test_alignment_and_snps import build_test_reference


def _make_dummy_sample(sample_name: str, strand: str = "+", ref_len: int = 100) -> AlignedSample:
    trace = TraceData(
        sample_name=sample_name,
        file_path=f"{sample_name}.ab1",
        sequence="A" * ref_len,
        qualities=[40] * ref_len,
        peak_locations=[i * 10 for i in range(ref_len)],
        channels={"A": [100] * (ref_len * 10), "C": [0], "G": [0], "T": [0]},
        trim_start=0,
        trim_end=ref_len,
    )
    return AlignedSample(
        sample_name=sample_name,
        file_path=f"{sample_name}.ab1",
        strand=strand,
        ref_name="TestRef",
        ref_start=1,
        ref_end=ref_len,
        identity=1.0,
        aligned_ref="A" * ref_len,
        aligned_query="A" * ref_len,
        ref_to_query_idx={i: i - 1 for i in range(1, ref_len + 1)},
        oriented_trace=trace,
        mean_quality=40.0,
        trimmed_length=ref_len,
    )


def _vc(
    sample_name: str,
    ref_pos: int,
    ref_base: str,
    call: str,
    genotype_class: str,
    phred: int = 40,
    strand: str = "+",
) -> VariantCall:
    return VariantCall(
        sample_name=sample_name,
        ref_pos=ref_pos,
        ref_base=ref_base,
        call=call,
        genotype_class=genotype_class,
        primary_base=call if len(call) == 1 and call in "ACGT" else "",
        primary_height=1000 if genotype_class not in ("NO_COV", "LOW_QUAL") else 0,
        secondary_base=None,
        secondary_height=0,
        secondary_ratio=0.0,
        phred=phred,
        strand=strand,
    )


def _build_matrix(
    ref_seq: str,
    samples: List[AlignedSample],
    calls: Dict[int, Dict[str, VariantCall]],
) -> SNPMatrix:
    positions = sorted(calls.keys())
    return SNPMatrix(
        ref_name="TestRef",
        ref_sequence=ref_seq,
        sample_names=[s.sample_name for s in samples],
        positions=positions,
        ref_bases={p: ref_seq[p - 1] for p in positions},
        calls=calls,
        samples=samples,
    )


def _read_xlsx_sheet_names(xlsx_bytes: bytes) -> List[str]:
    ns = {"main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(io.BytesIO(xlsx_bytes), "r") as zf:
        self_test = zf.testzip()
        if self_test is not None:
            raise AssertionError(f"Corrupt XLSX zip member: {self_test}")
        for member in zf.namelist():
            if member.endswith(".xml") or member.endswith(".rels"):
                ET.fromstring(zf.read(member))
        wb = ET.fromstring(zf.read("xl/workbook.xml"))
        return [el.attrib["name"] for el in wb.findall(".//main:sheets/main:sheet", ns)]


class TestForwardReversePairing(unittest.TestCase):
    def test_naming_conventions_all_common_suffixes(self) -> None:
        ref = "ACGT" * 25
        samples = [
            _make_dummy_sample("P1_F", "+"),
            _make_dummy_sample("P1_R", "-"),
            _make_dummy_sample("P2-F", "+"),
            _make_dummy_sample("P2-R", "-"),
            _make_dummy_sample("P3_FWD", "+"),
            _make_dummy_sample("P3_REV", "-"),
            _make_dummy_sample("P4-fwd", "+"),
            _make_dummy_sample("p4-REV", "-"),
            _make_dummy_sample("P5_Forward", "+"),
            _make_dummy_sample("P5_Reverse", "-"),
            _make_dummy_sample("P6.F", "+"),
            _make_dummy_sample("P6.R", "-"),
            _make_dummy_sample("P7_1F", "+"),
            _make_dummy_sample("P7_1R", "-"),
            _make_dummy_sample("P8 F", "+"),
            _make_dummy_sample("P8 R", "-"),
            _make_dummy_sample("SoloSample_F", "+"),
            _make_dummy_sample("Unmatched_WT", "+"),
        ]
        calls = {
            10: {s.sample_name: _vc(s.sample_name, 10, ref[9], "G", "HOM_ALT", 42, s.strand) for s in samples}
        }
        matrix = _build_matrix(ref, samples, calls)
        res = pair_forward_reverse(matrix)

        self.assertEqual(res["pair_count"], 8)
        self.assertEqual(res["unpaired_samples"], ["SoloSample_F", "Unmatched_WT"])
        pair_ids = [p["pair_id"] for p in res["pairs"]]
        self.assertEqual(pair_ids, ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"])
        for p in res["pairs"]:
            self.assertEqual(p["concordant_count"], 1)
            self.assertEqual(p["discordant_count"], 0)
            self.assertEqual(p["concordance_pct"], 100.0)
            self.assertEqual(p["forward_strand"], "+")
            self.assertEqual(p["reverse_strand"], "-")
        # Verify JSON serializable
        json.dumps(res)

    def test_all_concordance_classifications_and_consensus(self) -> None:
        ref = "ACGT" * 25
        samples = [
            _make_dummy_sample("S1_F", "+"),
            _make_dummy_sample("S1_R", "-"),
            _make_dummy_sample("S2_F", "+"),
            _make_dummy_sample("S2_R", "-"),
        ]
        calls = {
            # Pos 10: S1 CONCORDANT (HET R==R), S2 CONCORDANT (INDEL -==-)
            10: {
                "S1_F": _vc("S1_F", 10, "C", "R", "HET", 35, "+"),
                "S1_R": _vc("S1_R", 10, "C", "R", "HET", 38, "-"),
                "S2_F": _vc("S2_F", 10, "C", "-", "INDEL", 30, "+"),
                "S2_R": _vc("S2_R", 10, "C", "-", "INDEL", 32, "-"),
            },
            # Pos 20: S1 DISCORDANT (R higher phred -> G), S2 DISCORDANT (tie phred -> F call A)
            20: {
                "S1_F": _vc("S1_F", 20, "T", "A", "HOM_ALT", 28, "+"),
                "S1_R": _vc("S1_R", 20, "T", "G", "HOM_ALT", 44, "-"),
                "S2_F": _vc("S2_F", 20, "T", "A", "HOM_ALT", 35, "+"),
                "S2_R": _vc("S2_R", 20, "T", "C", "HOM_ALT", 35, "-"),
            },
            # Pos 30: S1 SINGLE_STRAND_F, S2 SINGLE_STRAND_R
            30: {
                "S1_F": _vc("S1_F", 30, "C", "T", "HOM_ALT", 40, "+"),
                "S1_R": _vc("S1_R", 30, "C", ".", "NO_COV", 0, "-"),
                "S2_F": _vc("S2_F", 30, "C", ".", "NO_COV", 0, "+"),
                "S2_R": _vc("S2_R", 30, "C", "G", "HOM_ALT", 39, "-"),
            },
            # Pos 40: S1 LOW_QUAL_ONE_STRAND (F informative, R LOW_QUAL), S2 NO_COV
            40: {
                "S1_F": _vc("S1_F", 40, "T", "+AC", "INDEL", 36, "+"),
                "S1_R": _vc("S1_R", 40, "T", "N", "LOW_QUAL", 10, "-"),
                "S2_F": _vc("S2_F", 40, "T", ".", "NO_COV", 0, "+"),
                "S2_R": _vc("S2_R", 40, "T", "N", "LOW_QUAL", 8, "-"),
            },
            # Pos 50: Both pairs NO_COV
            50: {
                "S1_F": _vc("S1_F", 50, "C", ".", "NO_COV", 0, "+"),
                "S1_R": _vc("S1_R", 50, "C", ".", "NO_COV", 0, "-"),
                "S2_F": _vc("S2_F", 50, "C", ".", "NO_COV", 0, "+"),
                "S2_R": _vc("S2_R", 50, "C", ".", "NO_COV", 0, "-"),
            },
        }
        matrix = _build_matrix(ref, samples, calls)
        res = pair_forward_reverse(matrix)

        self.assertEqual(res["pair_count"], 2)
        p_map = {p["pair_id"]: p for p in res["pairs"]}
        self.assertEqual(p_map["S1"]["concordant_count"], 1)
        self.assertEqual(p_map["S1"]["discordant_count"], 1)
        self.assertEqual(p_map["S1"]["single_strand_count"], 1)
        self.assertEqual(p_map["S1"]["low_qual_one_strand_count"], 1)
        self.assertAlmostEqual(p_map["S1"]["concordance_pct"], 50.0, places=2)

        bp = res["by_position"]
        self.assertEqual(bp["10"]["status"], "CONCORDANT")
        self.assertEqual(bp["10"]["concordant"], 2)
        self.assertEqual(bp["10"]["pair_calls"]["S1"]["consensus_call"], "R")
        self.assertEqual(bp["10"]["pair_calls"]["S2"]["consensus_call"], "-")

        self.assertEqual(bp["20"]["status"], "DISCORDANT")
        self.assertEqual(bp["20"]["discordant"], 2)
        self.assertEqual(bp["20"]["pair_calls"]["S1"]["consensus_call"], "G")  # higher Phred 44 > 28
        self.assertEqual(bp["20"]["pair_calls"]["S2"]["consensus_call"], "A")  # tie -> F

        self.assertEqual(bp["30"]["status"], "SINGLE_STRAND")
        self.assertEqual(bp["30"]["single_strand"], 2)
        self.assertEqual(bp["30"]["pair_calls"]["S1"]["status"], "SINGLE_STRAND_F")
        self.assertEqual(bp["30"]["pair_calls"]["S1"]["consensus_call"], "T")
        self.assertEqual(bp["30"]["pair_calls"]["S2"]["status"], "SINGLE_STRAND_R")
        self.assertEqual(bp["30"]["pair_calls"]["S2"]["consensus_call"], "G")

        self.assertEqual(bp["40"]["status"], "SINGLE_STRAND")
        self.assertEqual(bp["40"]["low_qual_one_strand"], 1)
        self.assertEqual(bp["40"]["pair_calls"]["S1"]["status"], "LOW_QUAL_ONE_STRAND")
        self.assertEqual(bp["40"]["pair_calls"]["S1"]["consensus_call"], "+AC")
        self.assertEqual(bp["40"]["pair_calls"]["S2"]["status"], "NO_COV")

        self.assertEqual(bp["50"]["status"], "NO_COV")

        # Table helper
        headers, rows = build_fr_concordance_table(res, matrix)
        self.assertIn("Pair_ID", headers)
        self.assertIn("Status", headers)
        self.assertIn("Consensus_Call", headers)
        self.assertEqual(len(rows), 5 * 2)

    def test_custom_regex_and_opposite_strand_pairing(self) -> None:
        ref = "ACGT" * 25
        # Custom pattern with named groups (?P<id>...) and (?P<dir>...)
        samples = [
            _make_dummy_sample("SENSE_Case01", "+"),
            _make_dummy_sample("ANTISENSE_Case01", "-"),
            _make_dummy_sample("OtherSample", "+"),
        ]
        calls = {
            5: {s.sample_name: _vc(s.sample_name, 5, "A", "G", "HOM_ALT", 40, s.strand) for s in samples}
        }
        matrix = _build_matrix(ref, samples, calls)
        res = pair_forward_reverse(
            matrix,
            pair_pattern=r"^(?P<dir>SENSE|ANTISENSE)_(?P<id>.+)$",
        )
        self.assertEqual(res["pair_count"], 1)
        self.assertEqual(res["pairs"][0]["pair_id"], "Case01")
        self.assertEqual(res["pairs"][0]["forward_sample"], "SENSE_Case01")
        self.assertEqual(res["pairs"][0]["reverse_sample"], "ANTISENSE_Case01")
        self.assertEqual(res["unpaired_samples"], ["OtherSample"])

        # Custom pattern with ambiguous dir -> uses opposite strands ("+" -> forward, "-" -> reverse)
        ambig_samples = [
            _make_dummy_sample("GeneX_primerB", "-"),
            _make_dummy_sample("GeneX_primerA", "+"),
        ]
        ambig_matrix = _build_matrix(
            ref,
            ambig_samples,
            {5: {s.sample_name: _vc(s.sample_name, 5, "A", "T", "HOM_ALT", 40, s.strand) for s in ambig_samples}},
        )
        res_ambig = pair_forward_reverse(
            ambig_matrix,
            pair_pattern=r"^(?P<id>[^_]+)_(?P<dir>primer[AB])$",
        )
        self.assertEqual(res_ambig["pair_count"], 1)
        self.assertEqual(res_ambig["pairs"][0]["pair_id"], "GeneX")
        self.assertEqual(res_ambig["pairs"][0]["forward_sample"], "GeneX_primerA")
        self.assertEqual(res_ambig["pairs"][0]["reverse_sample"], "GeneX_primerB")

        # Deduplicated identical names with opposite strands pair, while same-strand duplicates do NOT
        dup_samples = [
            _make_dummy_sample("Patient9", "-"),
            _make_dummy_sample("Patient9_2", "+"),
            _make_dummy_sample("SameStrand", "+"),
            _make_dummy_sample("SameStrand_2", "+"),
        ]
        dup_matrix = _build_matrix(ref, dup_samples, {})
        res_dup = pair_forward_reverse(dup_matrix)
        self.assertEqual(res_dup["pair_count"], 1)
        self.assertEqual(res_dup["pairs"][0]["pair_id"], "Patient9")
        self.assertEqual(res_dup["pairs"][0]["forward_sample"], "Patient9_2")
        self.assertEqual(res_dup["pairs"][0]["reverse_sample"], "Patient9")
        self.assertEqual(res_dup["pairs"][0]["concordance_pct"], 100.0)
        self.assertEqual(res_dup["unpaired_samples"], ["SameStrand", "SameStrand_2"])

        # Invalid regex raises ValueError
        with self.assertRaises(ValueError):
            pair_forward_reverse(matrix, pair_pattern="[unclosed")


class TestCodonAndAminoAcidAnnotation(unittest.TestCase):
    def test_standard_genetic_code_table_completeness(self) -> None:
        self.assertEqual(len(CODON_TABLE), 64)
        stops = [c for c, (aa3, aa1) in CODON_TABLE.items() if aa1 == "*"]
        self.assertEqual(sorted(stops), ["TAA", "TAG", "TGA"])
        self.assertEqual(translate_codon("ATG"), ("Met", "M"))
        self.assertEqual(translate_codon("TGG"), ("Trp", "W"))
        self.assertEqual(translate_codon("CAA"), ("Gln", "Q"))
        self.assertEqual(translate_codon("CGT"), ("Arg", "R"))
        self.assertEqual(translate_codon("CAT"), ("His", "H"))

    def test_parse_cds_spec(self) -> None:
        r1 = parse_cds_spec("1-110")
        self.assertEqual((r1["start"], r1["end"], r1["frame"], r1["strand"]), (1, 110, 1, "+"))
        self.assertTrue(r1["isCoding"])

        r2 = parse_cds_spec("1-110:2:-:Exon 1")
        self.assertEqual(r2["start"], 1)
        self.assertEqual(r2["end"], 110)
        self.assertEqual(r2["frame"], 2)
        self.assertEqual(r2["strand"], "-")
        self.assertEqual(r2["name"], "Exon 1")
        self.assertEqual(r2["type"], "Exon")
        self.assertTrue(r2["isCoding"])

        for bad in ("", "abc", "50-10", "0-10", "1-10:4", "1-10:1:x"):
            with self.assertRaises(ValueError):
                parse_cds_spec(bad)

    def test_all_consequence_types_forward_strand(self) -> None:
        # Construct known CDS at positions 11..40 (30 bp = 10 codons):
        # Codon 1 (11-13): ATG (Met)  -> Start_Lost test
        # Codon 2 (14-16): CAA (Gln)  -> Synonymous (CAG) & Nonsense (TAA)
        # Codon 3 (17-19): CGT (Arg)  -> Missense (CAT -> His)
        # Codon 4 (20-22): GCT (Ala)  -> Frameshift & Inframe_Del & Inframe_Ins
        # Codon 5..9:      AAA * 5 (Lys)
        # Codon 10 (38-40): TAA (Ter) -> Stop_Lost (CAA -> Gln) & Stop-to-Stop Synonymous (TAG)
        cds_seq = "ATG" + "CAA" + "CGT" + "GCT" + ("AAA" * 5) + "TAA"
        ref_seq = ("C" * 10) + cds_seq + ("G" * 10) + ("T" * 10)  # len 60
        regions = [
            {"id": "utr5", "name": "5'UTR", "type": "UTR", "start": 1, "end": 10},
            {"id": "cds1", "name": "Exon 1", "type": "Exon", "start": 11, "end": 40, "frame": 1, "strand": "+"},
            {"id": "int1", "name": "Intron 1", "type": "Intron", "start": 41, "end": 50},
        ]

        # 1. Start_Lost (pos 11: A -> G => ATG -> GTG)
        a_start = annotate_variant(ref_seq, 11, "A", "G", regions)
        self.assertEqual(a_start["consequence"], "Start_Lost")
        self.assertEqual(a_start["codon_number"], 1)
        self.assertEqual(a_start["codon_position"], 1)
        self.assertEqual(a_start["ref_codon"], "ATG")
        self.assertEqual(a_start["alt_codon"], "GTG")
        self.assertEqual(a_start["hgvs_c"], "c.1A>G")
        self.assertEqual(a_start["hgvs_p"], "p.Met1?")

        # 2. Synonymous (pos 16: A -> G => CAA -> CAG, Gln -> Gln)
        a_syn = annotate_variant(ref_seq, 16, "A", "G", regions)
        self.assertEqual(a_syn["consequence"], "Synonymous")
        self.assertEqual(a_syn["codon_number"], 2)
        self.assertEqual(a_syn["codon_position"], 3)
        self.assertEqual(a_syn["hgvs_c"], "c.6A>G")
        self.assertEqual(a_syn["hgvs_p"], "p.Gln2=")

        # 3. Nonsense (pos 14: C -> T => CAA -> TAA, Gln -> *)
        a_non = annotate_variant(ref_seq, 14, "C", "T", regions)
        self.assertEqual(a_non["consequence"], "Nonsense")
        self.assertEqual(a_non["ref_aa"], "Gln")
        self.assertEqual(a_non["alt_aa"], "Ter")
        self.assertEqual(a_non["alt_aa1"], "*")
        self.assertEqual(a_non["hgvs_c"], "c.4C>T")
        self.assertEqual(a_non["hgvs_p"], "p.Gln2*")

        # 4. Missense via HET IUPAC code (pos 18: G -> R (A/G) resolves alt=A => CGT -> CAT, Arg -> His)
        a_mis = annotate_variant(ref_seq, 18, "G", "R", regions)
        self.assertEqual(a_mis["consequence"], "Missense")
        self.assertEqual(a_mis["ref_codon"], "CGT")
        self.assertEqual(a_mis["alt_codon"], "CAT")
        self.assertEqual(a_mis["hgvs_c"], "c.8G>A")
        self.assertEqual(a_mis["hgvs_p"], "p.Arg3His")

        # 5. Stop_Lost (pos 38: T -> C => TAA -> CAA, Ter -> Gln)
        a_stop = annotate_variant(ref_seq, 38, "T", "C", regions)
        self.assertEqual(a_stop["consequence"], "Stop_Lost")
        self.assertEqual(a_stop["codon_number"], 10)
        self.assertEqual(a_stop["hgvs_c"], "c.28T>C")
        self.assertEqual(a_stop["hgvs_p"], "p.Ter10Glnext*?")

        # 5b. Stop-to-stop (pos 40: A -> G => TAA -> TAG) -> Synonymous
        a_stop_syn = annotate_variant(ref_seq, 40, "A", "G", regions)
        self.assertEqual(a_stop_syn["consequence"], "Synonymous")
        self.assertEqual(a_stop_syn["hgvs_p"], "p.Ter10=")

        # 6. Frameshift (1-bp deletion at pos 20)
        a_fs_del = annotate_variant(ref_seq, 20, "G", "-", regions)
        self.assertEqual(a_fs_del["consequence"], "Frameshift")
        self.assertEqual(a_fs_del["hgvs_c"], "c.10del")
        self.assertEqual(a_fs_del["hgvs_p"], "p.Ala4fs")

        # 7. Frameshift (2-bp insertion at pos 20: G+AC)
        a_fs_ins = annotate_variant(ref_seq, 20, "G", "G+AC", regions)
        self.assertEqual(a_fs_ins["consequence"], "Frameshift")
        self.assertEqual(a_fs_ins["hgvs_c"], "c.10_11insAC")
        self.assertEqual(a_fs_ins["hgvs_p"], "p.Ala4fs")

        # 8. Inframe_Del (3-bp deletion "---" and "-GCT")
        a_if_del = annotate_variant(ref_seq, 20, "G", "---", regions)
        self.assertEqual(a_if_del["consequence"], "Inframe_Del")
        self.assertEqual(a_if_del["hgvs_c"], "c.10_12del")
        self.assertEqual(a_if_del["hgvs_p"], "p.Ala4del")

        a_if_del2 = annotate_variant(ref_seq, 20, "G", "-GCT", regions)
        self.assertEqual(a_if_del2["consequence"], "Inframe_Del")

        # 9. Inframe_Ins (3-bp insertion "+TTT" and "G+TTT")
        a_if_ins = annotate_variant(ref_seq, 20, "G", "G+TTT", regions)
        self.assertEqual(a_if_ins["consequence"], "Inframe_Ins")
        self.assertEqual(a_if_ins["hgvs_c"], "c.10_11insTTT")
        self.assertEqual(a_if_ins["hgvs_p"], "p.Ala4insPhe")

        # 10. UTR, Intronic, and Non_Coding
        self.assertEqual(annotate_variant(ref_seq, 5, "C", "T", regions)["consequence"], "UTR")
        self.assertEqual(annotate_variant(ref_seq, 45, "G", "A", regions)["consequence"], "Intronic")
        self.assertEqual(annotate_variant(ref_seq, 55, "T", "C", regions)["consequence"], "Non_Coding")

    def test_frames_1_2_3_and_reverse_strand_and_cds_offset(self) -> None:
        # Frame +2 and +3 tests
        # ref: A | ATG | CAA | CGT (len 10)
        # frame 2 skips pos 1 ('A'), so codon 1 = ATG (pos 2..4), codon 2 = CAA (pos 5..7)
        ref_f2 = "AATGCAACGT"
        reg_f2 = [{"id": "e1", "name": "Exon1", "type": "CDS", "start": 1, "end": 10, "frame": 2, "strand": "+"}]
        # pos 1 is before frame start -> Non_Coding
        self.assertEqual(annotate_variant(ref_f2, 1, "A", "G", reg_f2)["consequence"], "Non_Coding")
        # pos 5 (C -> T) is codon 2 pos 1 (CAA -> TAA) -> Nonsense
        ann_f2 = annotate_variant(ref_f2, 5, "C", "T", reg_f2)
        self.assertEqual(ann_f2["consequence"], "Nonsense")
        self.assertEqual(ann_f2["coding_pos"], 4)
        self.assertEqual(ann_f2["codon_number"], 2)
        self.assertEqual(ann_f2["hgvs_p"], "p.Gln2*")

        # Frame +3 skips 2 bases ("GG"), codon 1 = CGT (pos 3..5, not ATG!), codon 2 = CAA (pos 6..8)
        ref_f3 = "GGCGTCAAAA"
        reg_f3 = [{"id": "e1", "name": "Exon1", "type": "CDS", "start": 1, "end": 10, "frame": 3, "strand": "+"}]
        ann_f3 = annotate_variant(ref_f3, 4, "G", "A", reg_f3)  # CGT -> CAT (Arg1His, NOT Start_Lost)
        self.assertEqual(ann_f3["consequence"], "Missense")
        self.assertEqual(ann_f3["hgvs_p"], "p.Arg1His")

        # Multi-exon cds_offset test (Exon 2 starts after 72 coding nt = 24 codons -> codon 25)
        reg_off = [
            {
                "id": "e2",
                "name": "Exon 2",
                "type": "Exon",
                "start": 3,
                "end": 10,
                "frame": 1,
                "strand": "+",
                "cds_offset": 72,
            }
        ]
        ann_off = annotate_variant(ref_f3, 4, "G", "A", reg_off)
        self.assertEqual(ann_off["coding_pos"], 74)
        self.assertEqual(ann_off["codon_number"], 25)
        self.assertEqual(ann_off["hgvs_p"], "p.Arg25His")

        # Reverse ('-') strand test:
        # Coding sequence 5'->3' = ATG (Met1) + CGT (Arg2) + CAA (Gln3) + TAA (Ter4) = 12 bp
        coding_5to3 = "ATGCGTCAA" + "TAA"
        genomic_rev = "GGGG" + reverse_complement(coding_5to3) + "CCCC"  # coding sits at 1-based pos 5..16
        reg_minus = [
            {"id": "rev1", "name": "RevExon", "type": "CDS", "start": 5, "end": 16, "frame": 1, "strand": "-"}
        ]
        # Pos 16 (genomic 'T') is coding pos 1 ('A' of ATG)
        ann_m_start = annotate_variant(genomic_rev, 16, genomic_rev[15], "C", reg_minus)
        self.assertEqual(ann_m_start["strand"], "-")
        self.assertEqual(ann_m_start["coding_pos"], 1)
        self.assertEqual(ann_m_start["codon_number"], 1)
        self.assertEqual(ann_m_start["ref_codon"], "ATG")
        self.assertEqual(ann_m_start["alt_codon"], "GTG")
        self.assertEqual(ann_m_start["consequence"], "Start_Lost")
        self.assertEqual(ann_m_start["hgvs_c"], "c.1A>G")
        self.assertEqual(ann_m_start["hgvs_p"], "p.Met1?")

        # Coding pos 5 ('G' of CGT, codon 2 pos 2) -> genomic pos = 16 - 4 = 12 (genomic 'C')
        # Genomic C -> Y (C/T) resolves alt=T -> coding complement 'A' => CGT -> CAT (Arg2His)
        ann_m_het = annotate_variant(genomic_rev, 12, genomic_rev[11], "Y", reg_minus)
        self.assertEqual(ann_m_het["coding_pos"], 5)
        self.assertEqual(ann_m_het["codon_number"], 2)
        self.assertEqual(ann_m_het["ref_codon"], "CGT")
        self.assertEqual(ann_m_het["alt_codon"], "CAT")
        self.assertEqual(ann_m_het["consequence"], "Missense")
        self.assertEqual(ann_m_het["hgvs_c"], "c.5G>A")
        self.assertEqual(ann_m_het["hgvs_p"], "p.Arg2His")

        # Coding pos 7 ('C' of CAA, codon 3 pos 1) -> genomic pos = 16 - 6 = 10 (genomic 'G')
        # Genomic G -> A -> coding complement 'T' => CAA -> TAA (Nonsense)
        ann_m_non = annotate_variant(genomic_rev, 10, genomic_rev[9], "A", reg_minus)
        self.assertEqual(ann_m_non["consequence"], "Nonsense")
        self.assertEqual(ann_m_non["hgvs_p"], "p.Gln3*")


class TestIntegrationPayloadXlsxAndDemo(unittest.TestCase):
    def test_end_to_end_fr_pairs_coding_annotations_and_xlsx(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            tmpdir = Path(td)
            ref_seq = build_test_reference(240)
            # Pin known codons at pos 61..63 (CAA -> Gln) and pos 121..123 (CGT -> Arg)
            ref_list = list(ref_seq)
            ref_list[60:63] = list("CAA")
            ref_list[120:123] = list("CGT")
            ref_seq = "".join(ref_list)
            ref_fasta = tmpdir / "ref.fasta"
            ref_fasta.write_text(f">TestGene\n{ref_seq}\n", encoding="utf-8")

            # Patient1_F (+) and Patient1_R (-): concordant Nonsense at pos 61 (C->T),
            # discordant at pos 122 (F=A -> CAT His, R=G ref)
            p1_f = create_synthetic_ab1(
                tmpdir / "Patient1_F.ab1",
                ref_seq,
                sample_name="Patient1_F",
                hom_snps={61: "T", 122: "A"},
                base_phred=42,
            )
            p1_r = create_synthetic_ab1(
                tmpdir / "Patient1_R.ab1",
                ref_seq,
                sample_name="Patient1_R",
                hom_snps={61: "T"},
                reverse_complement=True,
                base_phred=30,
            )

            matrix = run_analysis(str(ref_fasta), [str(p1_f), str(p1_r)])
            regions = [parse_cds_spec("1-180:1:+:Exon 1")]

            # 1. Default payload without regions -> fr_pairs present, coding_annotations == {}
            payload_no_reg = build_report_payload(matrix)
            self.assertIn("fr_pairs", payload_no_reg)
            self.assertEqual(payload_no_reg["fr_pairs"]["pair_count"], 1)
            self.assertEqual(payload_no_reg["coding_annotations"], {})

            # 2. Payload with regions -> both fr_pairs and coding_annotations populated
            payload = build_report_payload(matrix, regions=regions)
            fr = payload["fr_pairs"]
            self.assertEqual(fr["pair_count"], 1)
            self.assertEqual(fr["pairs"][0]["pair_id"], "Patient1")
            self.assertEqual(fr["by_position"]["61"]["status"], "CONCORDANT")
            self.assertEqual(fr["by_position"]["122"]["status"], "DISCORDANT")
            self.assertEqual(fr["by_position"]["122"]["pair_calls"]["Patient1"]["consensus_call"], "A")

            ca = payload["coding_annotations"]
            self.assertEqual(ca["61"]["consequence"], "Nonsense")
            self.assertEqual(ca["61"]["hgvs_p"], "p.Gln21*")
            self.assertEqual(ca["122"]["consequence"], "Missense")
            self.assertEqual(ca["122"]["hgvs_p"], "p.Arg41His")

            # 3. XLSX with F/R pairs & regions includes 8 valid sheets
            xlsx_bytes = build_xlsx_bytes(matrix, regions=regions)
            sheet_names = _read_xlsx_sheet_names(xlsx_bytes)
            self.assertEqual(
                sheet_names,
                [
                    "SNP_Matrix",
                    "Variant_Details",
                    "Sample_QC",
                    "Diploid_Matrix",
                    "SNP_Summary",
                    "Indel_Summary",
                    "FR_Concordance",
                    "Coding_Annotations",
                ],
            )

            # 4. CSV helper for F/R concordance
            csv_txt = format_fr_concordance_csv_text(matrix)
            self.assertIn("Pair_ID", csv_txt)
            self.assertIn("Patient1", csv_txt)
            self.assertIn("CONCORDANT", csv_txt)
            self.assertIn("DISCORDANT", csv_txt)

            # 5. Table helper for coding annotations
            ann_hdr, ann_rows = build_coding_annotations_table(ca, matrix)
            self.assertIn("HGVS_p", ann_hdr)
            self.assertEqual(len(ann_rows), len(matrix.positions))

    def test_demo_dataset_regions_have_frame_and_annotate_cleanly(self) -> None:
        demo = create_demo_dataset_bytes()
        self.assertEqual(len(demo["ab1_files"]), 6)
        regions = demo["ui_state"]["regions"]
        self.assertEqual(len(regions), 3)
        self.assertEqual(regions[0]["frame"], 1)
        self.assertEqual(regions[0]["strand"], "+")
        self.assertEqual(regions[2]["frame"], 1)
        self.assertEqual(regions[2]["strand"], "+")

        with tempfile.TemporaryDirectory() as td:
            tmpdir = Path(td)
            ref_p = tmpdir / "demo.fasta"
            ref_p.write_bytes(demo["ref_fasta_bytes"])
            ab1_paths = []
            for fname, raw in demo["ab1_files"]:
                p = tmpdir / fname
                p.write_bytes(raw)
                ab1_paths.append(str(p))

            matrix = run_analysis(str(ref_p), ab1_paths)
            anns = annotate_matrix(matrix, regions=regions)
            self.assertEqual(anns["75"]["region_name"], "Exon 1")
            self.assertEqual(anns["75"]["consequence"], "Synonymous")
            self.assertEqual(anns["75"]["hgvs_p"], "p.Gly25=")
            self.assertEqual(anns["155"]["region_name"], "Intron 1")
            self.assertEqual(anns["155"]["consequence"], "Intronic")
            self.assertEqual(anns["241"]["region_name"], "Exon 2")
            self.assertEqual(anns["241"]["consequence"], "Frameshift")
            self.assertEqual(anns["241"]["hgvs_p"], "p.Gly16fs")


if __name__ == "__main__":
    unittest.main()
