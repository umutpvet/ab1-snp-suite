"""ab1-snp-suite: Pure-Python Sanger (.ab1) SNP caller and chromatogram suite."""

from __future__ import annotations

from .abif import mott_trim, parse_ab1_bytes, read_ab1, reverse_complement, reverse_complement_trace
from .aligner import align_to_reference, read_fasta
from .annotation import (
    annotate_matrix,
    annotate_variant,
    build_coding_annotations_table,
    parse_cds_spec,
    translate_codon,
)
from .citation import (
    VERSION as __version__,
    format_apa,
    format_bibtex,
    format_cff,
    format_ris,
    get_citation_meta,
    repo_url,
)
from .demo import build_demo_ab1_bytes, create_demo_dataset_bytes
from .models import AlignedSample, SNPMatrix, TraceData, VariantCall
from .pairing import build_fr_concordance_table, pair_forward_reverse
from .projects import ProjectStore
from .snp_caller import (
    call_variants,
    extract_chromatogram_window,
    extract_full_aligned_trace,
    raw_ab1_pos_for_query_idx,
    run_analysis,
)

__all__ = [
    "__version__",
    "TraceData",
    "AlignedSample",
    "VariantCall",
    "SNPMatrix",
    "ProjectStore",
    "build_demo_ab1_bytes",
    "create_demo_dataset_bytes",
    "read_ab1",
    "parse_ab1_bytes",
    "mott_trim",
    "reverse_complement",
    "reverse_complement_trace",
    "read_fasta",
    "align_to_reference",
    "call_variants",
    "run_analysis",
    "extract_chromatogram_window",
    "extract_full_aligned_trace",
    "raw_ab1_pos_for_query_idx",
    "pair_forward_reverse",
    "build_fr_concordance_table",
    "annotate_variant",
    "annotate_matrix",
    "parse_cds_spec",
    "translate_codon",
    "build_coding_annotations_table",
    "get_citation_meta",
    "format_bibtex",
    "format_apa",
    "format_ris",
    "format_cff",
    "repo_url",
]
