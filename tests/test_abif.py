"""Unit tests for ABIF v1.01 parsing, Mott trimming, and reverse-complement trace ops."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from ab1_snp_suite.abif import mott_trim, read_ab1, reverse_complement_trace
from ab1_snp_suite.models import TraceData
from tests.abif_factory import build_abif_bytes, create_synthetic_ab1, synthesize_chromatogram


# Deterministic 120 bp reference sequence with all four bases well-represented
REF_SEQ = (
    "ATGGCTAGCCTGAACGTTCGATCGATCGGCTAGCTAGCTGATCGATCGATGCTAGCTA"
    "CGATCGTTAGCGCTAGCATGCATGCTAGCTAGCGATCGATGCTAGCGATCGATGCTAG"
)


class TestABIFParser(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self.tmpdir = Path(self._tmpdir.name)

    def tearDown(self) -> None:
        self._tmpdir.cleanup()

    def test_read_ab1_basic_and_peak_channel_consistency(self) -> None:
        ab1_path = create_synthetic_ab1(
            self.tmpdir / "sample_wt.ab1",
            REF_SEQ,
            sample_name="WT_Forward_01",
            fwo="GATC",
        )
        trace = read_ab1(str(ab1_path))
        self.assertIsInstance(trace, TraceData)
        self.assertEqual(trace.sample_name, "WT_Forward_01")
        self.assertEqual(trace.sequence, REF_SEQ)
        self.assertEqual(len(trace.qualities), len(REF_SEQ))
        self.assertEqual(len(trace.peak_locations), len(REF_SEQ))
        self.assertEqual(set(trace.channels.keys()), {"A", "C", "G", "T"})

        # Every base's peak location must show highest signal in that base's channel
        for idx, base in enumerate(trace.sequence):
            loc = trace.peak_locations[idx]
            heights = {b: trace.channels[b][loc] for b in "ACGT"}
            dominant = max(heights, key=heights.get)
            self.assertEqual(dominant, base, f"Channel mismatch at base {idx} ({base}): {heights}")
            self.assertGreater(heights[base], 1500)

    def test_custom_fwo_channel_orders(self) -> None:
        for fwo in ("GATC", "ACGT", "TGCA", "CTAG"):
            with self.subTest(fwo=fwo):
                ab1_path = create_synthetic_ab1(
                    self.tmpdir / f"fwo_{fwo}.ab1",
                    REF_SEQ[:60],
                    sample_name=f"FWO_{fwo}",
                    fwo=fwo,
                )
                trace = read_ab1(str(ab1_path))
                self.assertEqual(trace.sequence, REF_SEQ[:60])
                for idx, base in enumerate(trace.sequence):
                    loc = trace.peak_locations[idx]
                    heights = {b: trace.channels[b][loc] for b in "ACGT"}
                    self.assertEqual(max(heights, key=heights.get), base)

    def test_missing_smpl_fallback_to_stem(self) -> None:
        ab1_path = create_synthetic_ab1(
            self.tmpdir / "fallback_sample_name.ab1",
            REF_SEQ[:50],
            sample_name=None,
        )
        trace = read_ab1(str(ab1_path))
        self.assertEqual(trace.sample_name, "fallback_sample_name")

    def test_non_ascii_sample_name(self) -> None:
        ab1_path = create_synthetic_ab1(
            self.tmpdir / "turkish_sample.ab1",
            REF_SEQ[:50],
            sample_name="Örnek_Ş_01",
        )
        trace = read_ab1(str(ab1_path))
        self.assertEqual(trace.sample_name, "Örnek_Ş_01")

    def test_pcon_2byte_uint16_data_and_tag1_only(self) -> None:
        ab1_path = create_synthetic_ab1(
            self.tmpdir / "alt_formats.ab1",
            REF_SEQ[:60],
            sample_name="AltFmt",
            pcon_2byte=True,
            data_uint16=True,
            include_tag_2=False,
        )
        trace = read_ab1(str(ab1_path))
        self.assertEqual(trace.sequence, REF_SEQ[:60])
        self.assertEqual(trace.qualities, [45] * 60)
        for idx, base in enumerate(trace.sequence):
            loc = trace.peak_locations[idx]
            self.assertGreater(trace.channels[base][loc], 1500)

    def test_invalid_magic_raises(self) -> None:
        bad_path = self.tmpdir / "not_an_ab1.ab1"
        bad_path.write_bytes(b"NOPE" + b"\x00" * 200)
        with self.assertRaises(ValueError):
            read_ab1(str(bad_path))

    def test_mott_trim_ends_and_edge_cases(self) -> None:
        # 15 low-qual 5', 80 high-qual core, 20 low-qual 3'
        quals = [4] * 15 + [45] * 80 + [3] * 20
        start, end = mott_trim(quals, error_prob=0.05)
        self.assertEqual((start, end), (15, 95))

        # All high quality -> keep entire sequence
        self.assertEqual(mott_trim([40] * 50, error_prob=0.05), (0, 50))

        # All low quality (Q=2 -> p_err ~ 0.63 > 0.05) -> empty trimmed region
        s_low, e_low = mott_trim([2] * 30, error_prob=0.05)
        self.assertEqual(s_low, e_low)

        # Empty input
        self.assertEqual(mott_trim([], error_prob=0.05), (0, 0))

    def test_read_ab1_applies_mott_trim(self) -> None:
        ab1_path = create_synthetic_ab1(
            self.tmpdir / "trimmed.ab1",
            REF_SEQ,
            sample_name="Trimmed_01",
            low_qual_5p=18,
            low_qual_3p=22,
            base_phred=45,
            low_end_phred=4,
        )
        trace = read_ab1(str(ab1_path), trim_error_prob=0.05)
        self.assertEqual(trace.trim_start, 18)
        self.assertEqual(trace.trim_end, 18 + len(REF_SEQ))
        self.assertEqual(trace.sequence[trace.trim_start : trace.trim_end], REF_SEQ)

    def test_reverse_complement_trace_channels_ploc_iupac_and_involution(self) -> None:
        # Construct a trace with both standard bases and IUPAC codes + Het peak
        seq = "ACGT" * 5 + "RYSWKMN" + "TTGCA"
        quals = [5] * 3 + [42] * (len(seq) - 8) + [4] * 5
        het_peaks = {4: ("A", "G", 0.5)}  # at index 4 (A + G)
        channels, plocs = synthesize_chromatogram(seq, quals, het_peaks=het_peaks)
        blob = build_abif_bytes(seq, quals, channels, plocs, sample_name="RC_Test")
        ab1_path = self.tmpdir / "rc_test.ab1"
        ab1_path.write_bytes(blob)

        trace = read_ab1(str(ab1_path), trim_error_prob=0.05)
        rc = reverse_complement_trace(trace)

        expected_rc_seq = "TGCAA" + "NKMWSRY" + "ACGT" * 5
        self.assertEqual(rc.sequence, expected_rc_seq)
        self.assertEqual(rc.qualities, list(reversed(trace.qualities)))

        trace_len = len(trace.channels["A"])
        expected_plocs = [trace_len - 1 - loc for loc in reversed(trace.peak_locations)]
        self.assertEqual(rc.peak_locations, expected_plocs)

        # Channel swap + reversal check
        self.assertEqual(rc.channels["A"], list(reversed(trace.channels["T"])))
        self.assertEqual(rc.channels["T"], list(reversed(trace.channels["A"])))
        self.assertEqual(rc.channels["C"], list(reversed(trace.channels["G"])))
        self.assertEqual(rc.channels["G"], list(reversed(trace.channels["C"])))

        # Trim boundaries mapped properly
        n = len(trace.sequence)
        self.assertEqual(rc.trim_start, n - trace.trim_end)
        self.assertEqual(rc.trim_end, n - trace.trim_start)

        # Check that the het peak at original index 4 (A + G) became (T + C) at index n-1-4
        rc_het_idx = n - 1 - 4
        rc_het_loc = rc.peak_locations[rc_het_idx]
        self.assertGreater(rc.channels["T"][rc_het_loc], 1500)
        self.assertGreater(rc.channels["C"][rc_het_loc], 800)
        self.assertLess(rc.channels["A"][rc_het_loc], 100)
        self.assertLess(rc.channels["G"][rc_het_loc], 100)

        # Double reverse-complement is an exact involution
        rc2 = reverse_complement_trace(rc)
        self.assertEqual(rc2.sequence, trace.sequence)
        self.assertEqual(rc2.qualities, trace.qualities)
        self.assertEqual(rc2.peak_locations, trace.peak_locations)
        self.assertEqual(rc2.channels, trace.channels)
        self.assertEqual(rc2.trim_start, trace.trim_start)
        self.assertEqual(rc2.trim_end, trace.trim_end)


if __name__ == "__main__":
    unittest.main()
