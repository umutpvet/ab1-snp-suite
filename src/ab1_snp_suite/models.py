"""Shared data models for ab1-snp-suite."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional


@dataclass
class TraceData:
    """Parsed Sanger sequencing trace from an ABIF (.ab1) file.

    Attributes:
        sample_name: Sample identifier (from SMPL tag or filename stem).
        file_path: Original path to the .ab1 file.
        sequence: Basecalled nucleotide sequence (uppercase).
        qualities: Per-base Phred quality scores (same length as sequence).
        peak_locations: 0-based trace array index for each base call.
        channels: Raw signal intensity arrays keyed by "A", "C", "G", "T".
        trim_start: 0-based inclusive start index of high-quality trimmed region.
        trim_end: 0-based exclusive end index of high-quality trimmed region.
        metadata: Optional extra metadata extracted from ABIF tags.
    """

    sample_name: str
    file_path: str
    sequence: str
    qualities: List[int]
    peak_locations: List[int]
    channels: Dict[str, List[int]]
    trim_start: int
    trim_end: int
    metadata: Dict[str, Any] = field(default_factory=dict)


@dataclass
class AlignedSample:
    """Reference-aligned Sanger sample with strand-oriented trace data.

    Attributes:
        sample_name: Sample identifier.
        file_path: Original path to the .ab1 file.
        strand: Alignment orientation ("+" or "-").
        ref_name: Reference sequence identifier.
        ref_start: 1-based inclusive start coordinate on reference (0 if unaligned).
        ref_end: 1-based inclusive end coordinate on reference (0 if unaligned).
        identity: Fraction of aligned non-gap matching positions in [0.0, 1.0].
        aligned_ref: Gapped reference alignment string (with '-' for insertions).
        aligned_query: Gapped query alignment string (with '-' for deletions).
        ref_to_query_idx: Mapping from 1-based reference position to 0-based index
            into `oriented_trace` (within the trimmed aligned range).
        oriented_trace: TraceData oriented to match the reference forward strand
            (reverse-complemented if strand == "-").
        mean_quality: Mean Phred quality score over the trimmed region.
        trimmed_length: Length of the trimmed region (`trim_end - trim_start`).
    """

    sample_name: str
    file_path: str
    strand: str
    ref_name: str
    ref_start: int
    ref_end: int
    identity: float
    aligned_ref: str
    aligned_query: str
    ref_to_query_idx: Dict[int, int]
    oriented_trace: TraceData
    mean_quality: float
    trimmed_length: int


@dataclass
class VariantCall:
    """Variant or reference call for a single sample at a 1-based reference position.

    Attributes:
        sample_name: Sample identifier.
        ref_pos: 1-based position on the reference sequence.
        ref_base: Reference nucleotide at `ref_pos`.
        call: Called base/IUPAC ambiguity code, deletion ("-"), insertion string
            (e.g. "+AC" or "A+C"), or "N" / "." for low quality / no coverage.
        genotype_class: One of "REF", "HOM_ALT", "HET", "INDEL", "LOW_QUAL", "NO_COV".
        primary_base: Highest-signal nucleotide at this peak ("A","C","G","T" or "").
        primary_height: Signal height of primary peak.
        secondary_base: Second-highest nucleotide if present, else None.
        secondary_height: Signal height of secondary peak.
        secondary_ratio: Ratio `secondary_height / primary_height` (0.0 if primary == 0).
        phred: Phred quality score at this position (0 if uncovered/indel gap).
        strand: Sample alignment strand ("+" or "-").
    """

    sample_name: str
    ref_pos: int
    ref_base: str
    call: str
    genotype_class: str
    primary_base: str
    primary_height: int
    secondary_base: Optional[str]
    secondary_height: int
    secondary_ratio: float
    phred: int
    strand: str


@dataclass
class SNPMatrix:
    """Multi-sample SNP and variant matrix aligned to a single reference.

    Attributes:
        ref_name: Reference sequence name.
        ref_sequence: Full reference nucleotide sequence (uppercase).
        sample_names: Ordered list of unique sample names.
        positions: Sorted list of 1-based variant/polymorphic reference positions.
        ref_bases: Mapping from 1-based variant position to reference base.
        calls: Nested mapping `calls[ref_pos][sample_name] -> VariantCall`.
        samples: Ordered list of `AlignedSample` objects.
        params: Analysis parameters used to generate this matrix.
    """

    ref_name: str
    ref_sequence: str
    sample_names: List[str]
    positions: List[int]
    ref_bases: Dict[int, str]
    calls: Dict[int, Dict[str, VariantCall]]
    samples: List[AlignedSample]
    params: Dict[str, Any] = field(default_factory=dict)
