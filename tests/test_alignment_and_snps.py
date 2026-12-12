"""Unit and integration tests for FASTA loading, alignment, SNP calling, and chromatogram windows."""

from __future__ import annotations

import random
import tempfile
import unittest
from pathlib import Path

from ab1_snp_suite.abif import read_ab1, reverse_complement
from ab1_snp_suite.aligner import align_to_reference, read_fasta
from ab1_snp_suite.snp_caller import (
    extract_chromatogram_window,
    extract_full_aligned_trace,
    raw_ab1_pos_for_query_idx,
    run_analysis,
)
from tests.abif_factory import create_synthetic_ab1


def build_test_reference(length: int = 300) -> str:
    """Create a deterministic, high-complexity reference sequence with unambiguous test loci."""
    rng = random.Random(202604)
    bases = [rng.choice("ACGT") for _ in range(length)]
    # Pin non-homopolymer triplets at target loci (1-based coords converted to 0-based)
    pins = {
        79: "CAT",   # pos 80 = A
        119: "GTC",  # pos 120 = T
        149: "ACG",  # pos 150 = C
        199: "TGA",  # pos 200 = G (deletion target)
        229: "CTA",  # pos 230 = T (insertion "G" after pos 230)
    }
    for pos_1based, motif in pins.items():
        for offset, ch in enumerate(motif):
            bases[pos_1based - 1 + offset] = ch
    return "".join(bases)


class TestAlignmentAndSNPCalling(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self.tmpdir = Path(self._tmpdir.name)
        self.ref_seq = build_test_reference(300)
        self.ref_fasta = self.tmpdir / "ref.fasta"
        # Multi-line FASTA with mixed case & extra spaces to test normalization
        lines = [">TestGene_EX1 synthetic reference 300bp"]
        for i in range(0, len(self.ref_seq), 60):
            chunk = self.ref_seq[i : i + 60]
            if i == 60:
                chunk = chunk.lower() + "  "
            lines.append(chunk)
        self.ref_fasta.write_text("\n".join(lines) + "\n", encoding="utf-8")

    def tearDown(self) -> None:
        self._tmpdir.cleanup()

    def test_read_fasta(self) -> None:
        name, seq = read_fasta(str(self.ref_fasta))
        self.assertEqual(name, "TestGene_EX1")
        self.assertEqual(seq, self.ref_seq)

    def test_align_forward_and_reverse_subreads_with_trimming(self) -> None:
        fwd_path = create_synthetic_ab1(
            self.tmpdir / "fwd_sub.ab1",
            self.ref_seq,
            sample_name="FwdSub",
            read_start_1based=31,
            read_end_1based=260,
            low_qual_5p=15,
            low_qual_3p=20,
        )
        rev_path = create_synthetic_ab1(
            self.tmpdir / "rev_sub.ab1",
            self.ref_seq,
            sample_name="RevSub",
            read_start_1based=31,
            read_end_1based=260,
            low_qual_5p=12,
            low_qual_3p=16,
            reverse_complement=True,
        )

        fwd_aln = align_to_reference(read_ab1(str(fwd_path)), "TestGene_EX1", self.ref_seq)
        self.assertEqual(fwd_aln.strand, "+")
        self.assertEqual(fwd_aln.ref_start, 31)
        self.assertEqual(fwd_aln.ref_end, 260)
        self.assertGreaterEqual(fwd_aln.identity, 0.99)
        self.assertEqual(fwd_aln.trimmed_length, 230)
        self.assertIn(80, fwd_aln.ref_to_query_idx)
        q80 = fwd_aln.ref_to_query_idx[80]
        self.assertEqual(fwd_aln.oriented_trace.sequence[q80], "A")

        rev_aln = align_to_reference(read_ab1(str(rev_path)), "TestGene_EX1", self.ref_seq)
        self.assertEqual(rev_aln.strand, "-")
        self.assertEqual(rev_aln.ref_start, 31)
        self.assertEqual(rev_aln.ref_end, 260)
        self.assertGreaterEqual(rev_aln.identity, 0.99)
        self.assertEqual(rev_aln.trimmed_length, 230)
        self.assertIn(80, rev_aln.ref_to_query_idx)
        rq80 = rev_aln.ref_to_query_idx[80]
        self.assertEqual(rev_aln.oriented_trace.sequence[rq80], "A")

    def test_empty_and_unaligned_reads_do_not_crash(self) -> None:
        # All-low-quality read -> Mott trimming produces empty slice
        all_low_path = create_synthetic_ab1(
            self.tmpdir / "all_low.ab1",
            self.ref_seq[:80],
            sample_name="AllLowQual",
            base_phred=2,
        )
        low_trace = read_ab1(str(all_low_path))
        low_aln = align_to_reference(low_trace, "TestGene_EX1", self.ref_seq)
        self.assertEqual(low_aln.trimmed_length, 0)
        self.assertEqual(low_aln.ref_to_query_idx, {})

        # Unrelated sequence (very low similarity to ref)
        unrelated_seq = "A" * 100
        unrel_path = create_synthetic_ab1(
            self.tmpdir / "unrelated.ab1",
            unrelated_seq,
            sample_name="Unrelated",
        )
        unrel_aln = align_to_reference(read_ab1(str(unrel_path)), "TestGene_EX1", self.ref_seq)
        # Should complete cleanly without raising; either unaligned (ref_start==0) or low identity
        self.assertLess(unrel_aln.identity, 0.6)

    def test_multi_sample_snp_panel_and_chromatogram_windows(self) -> None:
        # Build a 7-sample synthetic cohort covering all variant & QC classes:
        # 1. S1_WT: WT forward + 0.10 sub-threshold noise peak at pos 120 (must remain REF!)
        # 2. S2_HomSNP: Hom SNPs at pos 80 (A->G) and pos 150 (C->T), with low-qual ends
        # 3. S3_HetSNP: Het SNPs at pos 80 (A/G, ratio 0.45 -> R) and pos 120 (T/C, ratio 0.50 -> Y)
        # 4. S4_RevHetSNP: Reverse-complement read (FWO=ACGT) with Het at pos 80 (A/G, ratio 0.48 -> R)
        #                  and Hom SNP at pos 150 (C->T)
        # 5. S5_Del: Single-base deletion at pos 200 (G deleted)
        # 6. S6_Ins: Single-base insertion ("G") after pos 230
        # 7. S7_LowQual_Partial: Low Phred (Q=10) at pos 80, partial coverage 1..140 (NO_COV at 150+)
        p_wt = create_synthetic_ab1(
            self.tmpdir / "01_wt.ab1",
            self.ref_seq,
            sample_name="S1_WT",
            het_snps={120: ("T", "C", 0.10)},  # 10% noise < 25% threshold -> must call T (REF)
            low_qual_5p=10,
            low_qual_3p=10,
        )
        p_hom = create_synthetic_ab1(
            self.tmpdir / "02_hom.ab1",
            self.ref_seq,
            sample_name="S2_HomSNP",
            hom_snps={80: "G", 150: "T"},
            low_qual_5p=15,
            low_qual_3p=18,
        )
        p_het = create_synthetic_ab1(
            self.tmpdir / "03_het.ab1",
            self.ref_seq,
            sample_name="S3_HetSNP",
            het_snps={80: ("A", "G", 0.45), 120: ("T", "C", 0.50)},
        )
        p_rev = create_synthetic_ab1(
            self.tmpdir / "04_rev_het.ab1",
            self.ref_seq,
            sample_name="S4_RevHetSNP",
            het_snps={80: ("A", "G", 0.48)},
            hom_snps={150: "T"},
            reverse_complement=True,
            fwo="ACGT",
            low_qual_5p=12,
            low_qual_3p=14,
        )
        p_del = create_synthetic_ab1(
            self.tmpdir / "05_del.ab1",
            self.ref_seq,
            sample_name="S5_Del",
            deletions=[200],
        )
        p_ins = create_synthetic_ab1(
            self.tmpdir / "06_ins.ab1",
            self.ref_seq,
            sample_name="S6_Ins",
            insertions={230: "G"},
        )
        p_lq = create_synthetic_ab1(
            self.tmpdir / "07_lq_partial.ab1",
            self.ref_seq,
            sample_name="S7_LowQual_Partial",
            read_start_1based=1,
            read_end_1based=140,
            low_qual_positions={80: 10},
        )

        matrix = run_analysis(
            str(self.ref_fasta),
            [str(p) for p in (p_wt, p_hom, p_het, p_rev, p_del, p_ins, p_lq)],
            min_phred=20,
            min_secondary_ratio=0.25,
            trim_error_prob=0.05,
        )

        self.assertEqual(matrix.ref_name, "TestGene_EX1")
        self.assertEqual(len(matrix.sample_names), 7)

        # Verify expected variant positions are present (80, 120, 150, 200, and insertion at 230 or 231)
        for pos in (80, 120, 150, 200):
            self.assertIn(pos, matrix.positions, f"Expected variant position {pos} in {matrix.positions}")
        self.assertTrue(
            230 in matrix.positions or 231 in matrix.positions,
            f"Expected insertion site around pos 230 in {matrix.positions}",
        )

        # --- Check position 80 (Ref = A) ---
        c80 = matrix.calls[80]
        self.assertEqual(c80["S1_WT"].genotype_class, "REF")
        self.assertEqual(c80["S1_WT"].call, "A")

        self.assertEqual(c80["S2_HomSNP"].genotype_class, "HOM_ALT")
        self.assertEqual(c80["S2_HomSNP"].call, "G")

        self.assertEqual(c80["S3_HetSNP"].genotype_class, "HET")
        self.assertEqual(c80["S3_HetSNP"].call, "R")
        self.assertAlmostEqual(c80["S3_HetSNP"].secondary_ratio, 0.45, delta=0.08)

        self.assertEqual(c80["S4_RevHetSNP"].genotype_class, "HET")
        self.assertEqual(c80["S4_RevHetSNP"].call, "R")
        self.assertEqual(c80["S4_RevHetSNP"].strand, "-")
        self.assertAlmostEqual(c80["S4_RevHetSNP"].secondary_ratio, 0.48, delta=0.08)

        self.assertEqual(c80["S7_LowQual_Partial"].genotype_class, "LOW_QUAL")

        # --- Check position 120 (Ref = T): S1_WT has 0.10 noise (REF), S3_HetSNP has 0.50 (HET Y) ---
        c120 = matrix.calls[120]
        self.assertEqual(c120["S1_WT"].genotype_class, "REF")
        self.assertEqual(c120["S1_WT"].call, "T")
        self.assertLess(c120["S1_WT"].secondary_ratio, 0.20)

        self.assertEqual(c120["S3_HetSNP"].genotype_class, "HET")
        self.assertEqual(c120["S3_HetSNP"].call, "Y")
        self.assertAlmostEqual(c120["S3_HetSNP"].secondary_ratio, 0.50, delta=0.08)

        # --- Check position 150 (Ref = C): Hom ALT T in S2 & S4, NO_COV in S7 ---
        c150 = matrix.calls[150]
        self.assertEqual(c150["S2_HomSNP"].genotype_class, "HOM_ALT")
        self.assertEqual(c150["S2_HomSNP"].call, "T")
        self.assertEqual(c150["S4_RevHetSNP"].genotype_class, "HOM_ALT")
        self.assertEqual(c150["S4_RevHetSNP"].call, "T")
        self.assertEqual(c150["S7_LowQual_Partial"].genotype_class, "NO_COV")

        # --- Check position 200 (Ref = G): Deletion in S5_Del ---
        c200 = matrix.calls[200]
        self.assertEqual(c200["S5_Del"].genotype_class, "INDEL")
        self.assertIn("-", c200["S5_Del"].call)
        self.assertEqual(c200["S1_WT"].genotype_class, "REF")

        # --- Check insertion in S6_Ins around pos 230 ---
        ins_pos = 230 if 230 in matrix.calls and matrix.calls[230]["S6_Ins"].genotype_class == "INDEL" else 231
        self.assertEqual(matrix.calls[ins_pos]["S6_Ins"].genotype_class, "INDEL")
        self.assertIn("+", matrix.calls[ins_pos]["S6_Ins"].call)

        # --- Check extract_chromatogram_window visual alignment for forward vs RC samples ---
        samples_by_name = {s.sample_name: s for s in matrix.samples}
        win_fwd = extract_chromatogram_window(samples_by_name["S3_HetSNP"], 80, window_bp=10)
        win_rev = extract_chromatogram_window(samples_by_name["S4_RevHetSNP"], 80, window_bp=10)
        win_nocov = extract_chromatogram_window(samples_by_name["S7_LowQual_Partial"], 150, window_bp=10)

        self.assertFalse(win_nocov["covered"])

        for label, win in (("fwd", win_fwd), ("rev", win_rev)):
            with self.subTest(window=label):
                self.assertTrue(win["covered"])
                self.assertEqual(win["ref_pos"], 80)
                self.assertLess(win["x_start"], 0)
                self.assertGreater(win["x_end"], 0)
                # Find the target base entry at ref_pos == 80 -> its normalized x must be 0
                target_bases = [b for b in win["bases"] if b.get("ref_pos") == 80]
                self.assertEqual(len(target_bases), 1)
                self.assertAlmostEqual(target_bases[0]["x"], 0, delta=1)

                # Index corresponding to x == 0 inside traces slice
                zero_idx = int(round(0 - win["x_start"]))
                self.assertGreaterEqual(zero_idx, 0)
                self.assertLess(zero_idx, len(win["traces"]["A"]))
                # Both forward AND reverse-complement samples must show A (primary) and G (secondary)
                # peaks at x == 0 in forward reference coordinates!
                a_sig = win["traces"]["A"][zero_idx]
                g_sig = win["traces"]["G"][zero_idx]
                c_sig = win["traces"]["C"][zero_idx]
                t_sig = win["traces"]["T"][zero_idx]
                self.assertGreater(a_sig, 1500, f"{label} expected strong A peak at x=0")
                self.assertGreater(g_sig, 700, f"{label} expected strong G secondary peak at x=0")
                self.assertLess(c_sig, 150, f"{label} expected low C baseline at x=0")
                self.assertLess(t_sig, 150, f"{label} expected low T baseline at x=0")

    def test_neighbor_peak_shoulder_bleed_does_not_call_false_hets(self) -> None:
        # Wide Sanger peaks (sigma=4.8, step=10) create >25% adjacent-base shoulder signal
        # at peak_x +/- 2 without any local secondary peak at peak_x.
        # Only the true co-centered het at pos 80 (A/G, ratio 0.45) should be called!
        p_wide_wt = create_synthetic_ab1(
            self.tmpdir / "wide_wt.ab1",
            self.ref_seq,
            sample_name="Wide_WT",
            step=10,
            sigma=4.8,
        )
        p_wide_het = create_synthetic_ab1(
            self.tmpdir / "wide_het.ab1",
            self.ref_seq,
            sample_name="Wide_Het",
            het_snps={80: ("A", "G", 0.45)},
            step=10,
            sigma=4.8,
        )
        matrix = run_analysis(
            str(self.ref_fasta),
            [str(p_wide_wt), str(p_wide_het)],
            min_phred=20,
            min_secondary_ratio=0.25,
        )
        self.assertEqual(
            matrix.positions,
            [80],
            f"Expected only true het pos 80, got false-positive shoulder calls: {matrix.positions[:15]}",
        )
        self.assertEqual(matrix.calls[80]["Wide_WT"].genotype_class, "REF")
        self.assertEqual(matrix.calls[80]["Wide_Het"].genotype_class, "HET")
        self.assertEqual(matrix.calls[80]["Wide_Het"].call, "R")

    def test_extract_full_aligned_trace_forward_rc_indel_and_unaligned(self) -> None:
        p_fwd = create_synthetic_ab1(
            self.tmpdir / "ft_fwd.ab1",
            self.ref_seq,
            sample_name="FT_FwdHet",
            read_start_1based=21,
            read_end_1based=280,
            het_snps={80: ("A", "G", 0.45)},
            low_qual_5p=10,
            low_qual_3p=10,
        )
        p_rc = create_synthetic_ab1(
            self.tmpdir / "ft_rc.ab1",
            self.ref_seq,
            sample_name="FT_RevHet",
            read_start_1based=21,
            read_end_1based=280,
            het_snps={80: ("A", "G", 0.48)},
            reverse_complement=True,
            fwo="ACGT",
        )
        p_ins = create_synthetic_ab1(
            self.tmpdir / "ft_ins.ab1",
            self.ref_seq,
            sample_name="FT_Ins",
            insertions={230: "G"},
        )
        p_un = create_synthetic_ab1(
            self.tmpdir / "ft_unaligned.ab1",
            "A" * 100,
            sample_name="FT_Unaligned",
        )

        matrix = run_analysis(
            str(self.ref_fasta),
            [str(p) for p in (p_fwd, p_rc, p_ins, p_un)],
        )
        by_name = {s.sample_name: s for s in matrix.samples}

        # 1. Unaligned sample
        ft_un = extract_full_aligned_trace(by_name["FT_Unaligned"], self.ref_seq)
        self.assertFalse(ft_un["covered"])
        self.assertEqual(ft_un["ref_start"], 0)
        self.assertEqual(ft_un["ref_end"], 0)
        self.assertEqual(ft_un["base_chars"], "")
        self.assertEqual(ft_un["base_ref_pos"], [])
        self.assertEqual(ft_un["base_raw_pos"], [])
        self.assertEqual(ft_un["total_raw_bases"], 100)
        for ch in "ACGT":
            self.assertEqual(ft_un["traces"][ch], [])

        # 2. Forward & RC het samples match extract_chromatogram_window signals at pos 80
        raw_paths = {"FT_FwdHet": p_fwd, "FT_RevHet": p_rc}
        for sname, expected_strand in (("FT_FwdHet", "+"), ("FT_RevHet", "-")):
            with self.subTest(sample=sname):
                sample = by_name[sname]
                raw_trace = read_ab1(str(raw_paths[sname]))
                ft = extract_full_aligned_trace(sample, self.ref_seq, pad_points=30)
                self.assertTrue(ft["covered"])
                self.assertEqual(ft["strand"], expected_strand)
                self.assertEqual(ft["ref_start"], 21)
                self.assertEqual(ft["ref_end"], 280)
                n_bases = len(ft["base_chars"])
                self.assertEqual(len(ft["base_ref_pos"]), n_bases)
                self.assertEqual(len(ft["base_phred"]), n_bases)
                self.assertEqual(len(ft["base_x"]), n_bases)
                self.assertEqual(len(ft["base_raw_pos"]), n_bases)
                self.assertEqual(ft["total_raw_bases"], len(raw_trace.sequence))

                # Verify raw_ab1_pos maps back to exact original .ab1 PBAS nucleotide & monotonicity
                raw_pos_list = ft["base_raw_pos"]
                for i, rpos in enumerate(raw_pos_list):
                    self.assertGreaterEqual(rpos, 1)
                    self.assertLessEqual(rpos, ft["total_raw_bases"])
                    orig_b = raw_trace.sequence[rpos - 1]
                    expected_b = orig_b if expected_strand == "+" else reverse_complement(orig_b)
                    self.assertEqual(ft["base_chars"][i], expected_b)
                if expected_strand == "+":
                    self.assertTrue(all(raw_pos_list[i + 1] == raw_pos_list[i] + 1 for i in range(n_bases - 1)))
                else:
                    self.assertTrue(all(raw_pos_list[i + 1] == raw_pos_list[i] - 1 for i in range(n_bases - 1)))

                # Verify helper raw_ab1_pos_for_query_idx directly (valid + out-of-range)
                q80 = sample.ref_to_query_idx[80]
                idx80 = ft["base_ref_pos"].index(80)
                self.assertEqual(raw_ab1_pos_for_query_idx(sample, q80), raw_pos_list[idx80])
                self.assertEqual(raw_ab1_pos_for_query_idx(sample, -1), 0)
                self.assertEqual(raw_ab1_pos_for_query_idx(sample, ft["total_raw_bases"]), 0)

                tlen = len(ft["traces"]["A"])
                self.assertGreater(tlen, 0)
                for ch in "ACGT":
                    self.assertEqual(len(ft["traces"][ch]), tlen)
                for bx in ft["base_x"]:
                    self.assertGreaterEqual(bx, 0)
                    self.assertLess(bx, tlen)

                idx80 = ft["base_ref_pos"].index(80)
                bx80 = ft["base_x"][idx80]
                win80 = extract_chromatogram_window(sample, 80, window_bp=10)
                z0 = int(round(0 - win80["x_start"]))
                for ch in "ACGT":
                    self.assertEqual(ft["traces"][ch][bx80], win80["traces"][ch][z0])
                self.assertGreater(ft["traces"]["A"][bx80], 1500)
                self.assertGreater(ft["traces"]["G"][bx80], 700)

        # 3. Insertion sample includes inserted base continuously with base_ref_pos == 0
        ft_ins = extract_full_aligned_trace(by_name["FT_Ins"], self.ref_seq)
        self.assertTrue(ft_ins["covered"])
        self.assertIn(0, ft_ins["base_ref_pos"])
        ins_idx = ft_ins["base_ref_pos"].index(0)
        self.assertEqual(ft_ins["base_chars"][ins_idx], "G")
        self.assertEqual(ft_ins["base_ref_pos"][ins_idx - 1], 230)
        self.assertEqual(ft_ins["base_ref_pos"][ins_idx + 1], 231)


if __name__ == "__main__":
    unittest.main()
