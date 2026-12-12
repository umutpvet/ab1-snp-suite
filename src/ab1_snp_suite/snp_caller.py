"""Heterozygous secondary-peak SNP caller, analysis pipeline, and chromatogram window extractor."""

from __future__ import annotations

from pathlib import Path
from statistics import median
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple, Union

from .abif import read_ab1
from .aligner import align_to_reference, read_fasta
from .models import AlignedSample, SNPMatrix, TraceData, VariantCall

_CANONICAL_BASES = ("A", "C", "G", "T")

PAIR_TO_IUPAC: Dict[Tuple[str, str], str] = {
    ("A", "G"): "R",
    ("C", "T"): "Y",
    ("C", "G"): "S",
    ("A", "T"): "W",
    ("G", "T"): "K",
    ("A", "C"): "M",
}

_HET_IUPAC_CODES = set(PAIR_TO_IUPAC.values())


def _is_local_peak(arr: List[int], x: int) -> bool:
    """Return True if index `x` is a local maximum in `arr` (tolerating 1-point flat tops)."""
    n = len(arr)
    v = arr[x]
    if v <= 0:
        return False
    left1 = arr[x - 1] if x > 0 else 0
    right1 = arr[x + 1] if x + 1 < n else 0
    if v < left1 or v < right1:
        return False
    if v > left1 or v > right1:
        return True
    # Allow a 2-point flat peak top if strictly above a ±2 neighbor
    left2 = arr[x - 2] if x >= 2 else 0
    right2 = arr[x + 2] if x + 2 < n else 0
    return v > left2 or v > right2


def _measure_peaks(
    trace: TraceData,
    q_idx: int,
    half_window: int = 1,
    flank_window: int = 8,
    min_primary_height: int = 20,
    min_prominence_frac: float = 0.30,
    min_prominence_abs: int = 15,
) -> Tuple[str, int, Optional[str], int, float]:
    """Measure primary and secondary fluorescence peak heights around `PLOC[q_idx]`.

    Primary peak is measured within `[peak_x - half_window, peak_x + half_window]`.
    To reject neighbor-base shoulder bleed, elevated flat dye baselines, and
    low-signal noise on real Sanger chromatograms, secondary candidate channels
    (`b != primary_base`) must exhibit:
      1. A genuine local maximum inside `[peak_x - half_window, peak_x + half_window]`.
      2. Sufficient topographic prominence above flanking valleys within `±flank_window`
         trace points (`prominence >= min_prominence_frac * val` and `>= min_prominence_abs`).

    Returns:
        `(primary_base, primary_height, secondary_base, secondary_height, secondary_ratio)`
    """
    seq_base = trace.sequence[q_idx].upper() if 0 <= q_idx < len(trace.sequence) else ""
    if not (0 <= q_idx < len(trace.peak_locations)):
        return (seq_base if seq_base in _CANONICAL_BASES else "", 0, None, 0, 0.0)

    peak_x = trace.peak_locations[q_idx]

    # 1. Identify primary base within ±half_window around peak_x
    primary_candidates: List[Tuple[int, int, str]] = []
    for base in _CANONICAL_BASES:
        arr = trace.channels.get(base, [])
        if not arr:
            h = 0
        else:
            lo = max(0, peak_x - half_window)
            hi = min(len(arr), peak_x + half_window + 1)
            h = max(0, max(arr[lo:hi])) if lo < hi else 0
        # Tie-breaker prefers the basecaller's called base
        tie_pref = 1 if base == seq_base else 0
        primary_candidates.append((h, tie_pref, base))

    primary_candidates.sort(key=lambda item: (item[0], item[1], item[2]), reverse=True)
    primary_height, _, primary_base = primary_candidates[0]

    if primary_height <= 0:
        fallback_base = seq_base if seq_base in _CANONICAL_BASES else ""
        return (fallback_base, 0, None, 0, 0.0)

    # 2. Detect genuine co-centered secondary peak in non-primary channels
    secondary_base: Optional[str] = None
    secondary_height = 0

    if primary_height >= min_primary_height:
        for base in _CANONICAL_BASES:
            if base == primary_base:
                continue
            arr = trace.channels.get(base, [])
            n = len(arr)
            if n == 0:
                continue
            lo = max(0, peak_x - half_window)
            hi = min(n - 1, peak_x + half_window)
            best_b_val = 0
            for bx in range(lo, hi + 1):
                if not _is_local_peak(arr, bx):
                    continue
                val = arr[bx]
                l_lo = max(0, bx - flank_window)
                r_hi = min(n, bx + flank_window + 1)
                left_min = min(arr[l_lo:bx]) if l_lo < bx else 0
                right_min = min(arr[bx + 1 : r_hi]) if bx + 1 < r_hi else 0
                prominence = val - max(left_min, right_min)
                if prominence >= min_prominence_frac * val and prominence >= min_prominence_abs:
                    if val > best_b_val:
                        best_b_val = val
            if best_b_val > secondary_height:
                secondary_height = best_b_val
                secondary_base = base

    if secondary_height <= 0 or secondary_base is None:
        return (primary_base, primary_height, None, 0, 0.0)

    ratio = secondary_height / float(primary_height)
    return (primary_base, primary_height, secondary_base, secondary_height, ratio)


def _extract_sample_indels(
    sample: AlignedSample,
) -> Tuple[Set[int], Dict[int, Tuple[str, List[int]]]]:
    """Extract deletions and anchored insertions from an `AlignedSample`.

    Returns:
        - `deletions`: set of 1-based `ref_pos` deleted in the query.
        - `insertions`: mapping `anchor_ref_pos -> (inserted_bases, inserted_q_indices)`.
    """
    deletions: Set[int] = set()
    insertions: Dict[int, Tuple[str, List[int]]] = {}

    if sample.ref_start <= 0 or not sample.aligned_ref:
        return deletions, insertions

    r_pos = sample.ref_start
    q_idx = sample.ref_to_query_idx.get(sample.ref_start, sample.oriented_trace.trim_start)

    ins_chars: List[str] = []
    ins_q_indices: List[int] = []
    ins_anchor: Optional[int] = None

    for rc, qc in zip(sample.aligned_ref, sample.aligned_query):
        if rc == "-" and qc != "-":
            # Insertion immediately following the previous reference base
            if ins_anchor is None:
                ins_anchor = max(sample.ref_start, r_pos - 1)
            ins_chars.append(qc)
            ins_q_indices.append(q_idx)
            q_idx += 1
        else:
            if ins_anchor is not None and ins_chars:
                insertions[ins_anchor] = ("".join(ins_chars), list(ins_q_indices))
                ins_chars.clear()
                ins_q_indices.clear()
                ins_anchor = None

            if rc != "-" and qc == "-":
                deletions.add(r_pos)
                r_pos += 1
            elif rc != "-" and qc != "-":
                q_idx = sample.ref_to_query_idx.get(r_pos, q_idx)
                r_pos += 1
                q_idx += 1

    if ins_anchor is not None and ins_chars:
        insertions[ins_anchor] = ("".join(ins_chars), list(ins_q_indices))

    return deletions, insertions


def _flanking_phred(sample: AlignedSample, ref_pos: int) -> int:
    """Estimate Phred quality at a deleted position from immediately flanking bases."""
    trace = sample.oriented_trace
    quals: List[int] = []
    for delta in (-1, 1):
        neighbor = sample.ref_to_query_idx.get(ref_pos + delta)
        if neighbor is not None and 0 <= neighbor < len(trace.qualities):
            quals.append(trace.qualities[neighbor])
    if quals:
        return min(quals)
    return int(round(sample.mean_quality))


def _call_sample_at_pos(
    sample: AlignedSample,
    ref_pos: int,
    ref_base: str,
    deletions: Set[int],
    insertions: Dict[int, Tuple[str, List[int]]],
    min_phred: int,
    min_secondary_ratio: float,
) -> VariantCall:
    """Make a `VariantCall` for a single sample at 1-based `ref_pos`."""
    # 1. Uncovered position
    if sample.ref_start <= 0 or ref_pos < sample.ref_start or ref_pos > sample.ref_end:
        return VariantCall(
            sample_name=sample.sample_name,
            ref_pos=ref_pos,
            ref_base=ref_base,
            call=".",
            genotype_class="NO_COV",
            primary_base="",
            primary_height=0,
            secondary_base=None,
            secondary_height=0,
            secondary_ratio=0.0,
            phred=0,
            strand=sample.strand,
        )

    trace = sample.oriented_trace

    # 2. Deletion at this reference position
    if ref_pos in deletions:
        return VariantCall(
            sample_name=sample.sample_name,
            ref_pos=ref_pos,
            ref_base=ref_base,
            call="-",
            genotype_class="INDEL",
            primary_base="",
            primary_height=0,
            secondary_base=None,
            secondary_height=0,
            secondary_ratio=0.0,
            phred=_flanking_phred(sample, ref_pos),
            strand=sample.strand,
        )

    q_idx = sample.ref_to_query_idx.get(ref_pos)
    if q_idx is None or not (0 <= q_idx < len(trace.sequence)):
        return VariantCall(
            sample_name=sample.sample_name,
            ref_pos=ref_pos,
            ref_base=ref_base,
            call=".",
            genotype_class="NO_COV",
            primary_base="",
            primary_height=0,
            secondary_base=None,
            secondary_height=0,
            secondary_ratio=0.0,
            phred=0,
            strand=sample.strand,
        )

    phred = trace.qualities[q_idx] if q_idx < len(trace.qualities) else 0
    seq_base = trace.sequence[q_idx].upper()
    primary_base, primary_height, secondary_base, secondary_height, secondary_ratio = (
        _measure_peaks(trace, q_idx)
    )

    # 3. Insertion anchored immediately after this reference position
    if ref_pos in insertions:
        ins_seq, ins_q_indices = insertions[ref_pos]
        ins_phreds = [phred] + [
            trace.qualities[iq]
            for iq in ins_q_indices
            if 0 <= iq < len(trace.qualities)
        ]
        eff_phred = min(ins_phreds) if ins_phreds else phred
        anchor_base = primary_base if primary_height > 0 else seq_base
        return VariantCall(
            sample_name=sample.sample_name,
            ref_pos=ref_pos,
            ref_base=ref_base,
            call=f"{anchor_base}+{ins_seq}",
            genotype_class="INDEL",
            primary_base=primary_base,
            primary_height=primary_height,
            secondary_base=secondary_base,
            secondary_height=secondary_height,
            secondary_ratio=secondary_ratio,
            phred=eff_phred,
            strand=sample.strand,
        )

    # 4. Low quality base
    if phred < min_phred:
        return VariantCall(
            sample_name=sample.sample_name,
            ref_pos=ref_pos,
            ref_base=ref_base,
            call="N",
            genotype_class="LOW_QUAL",
            primary_base=primary_base,
            primary_height=primary_height,
            secondary_base=secondary_base,
            secondary_height=secondary_height,
            secondary_ratio=secondary_ratio,
            phred=phred,
            strand=sample.strand,
        )

    # 5. Heterozygous secondary peak detection
    if (
        primary_height > 0
        and secondary_base is not None
        and primary_base in _CANONICAL_BASES
        and secondary_base in _CANONICAL_BASES
        and primary_base != secondary_base
        and secondary_ratio >= min_secondary_ratio
    ):
        pair = (
            (primary_base, secondary_base)
            if primary_base < secondary_base
            else (secondary_base, primary_base)
        )
        iupac_code = PAIR_TO_IUPAC[pair]
        return VariantCall(
            sample_name=sample.sample_name,
            ref_pos=ref_pos,
            ref_base=ref_base,
            call=iupac_code,
            genotype_class="HET",
            primary_base=primary_base,
            primary_height=primary_height,
            secondary_base=secondary_base,
            secondary_height=secondary_height,
            secondary_ratio=secondary_ratio,
            phred=phred,
            strand=sample.strand,
        )

    # Fallback if trace channels are absent but basecaller explicitly called an IUPAC het
    if primary_height == 0 and seq_base in _HET_IUPAC_CODES:
        return VariantCall(
            sample_name=sample.sample_name,
            ref_pos=ref_pos,
            ref_base=ref_base,
            call=seq_base,
            genotype_class="HET",
            primary_base=primary_base,
            primary_height=0,
            secondary_base=None,
            secondary_height=0,
            secondary_ratio=0.0,
            phred=phred,
            strand=sample.strand,
        )

    # 6. Homozygous REF or HOM_ALT call
    called = primary_base if primary_height > 0 else seq_base
    if called == ref_base and called in _CANONICAL_BASES:
        genotype_class = "REF"
        call_str = called
    elif called in _CANONICAL_BASES:
        genotype_class = "HOM_ALT"
        call_str = called
    else:
        genotype_class = "LOW_QUAL"
        call_str = "N"

    return VariantCall(
        sample_name=sample.sample_name,
        ref_pos=ref_pos,
        ref_base=ref_base,
        call=call_str,
        genotype_class=genotype_class,
        primary_base=primary_base,
        primary_height=primary_height,
        secondary_base=secondary_base,
        secondary_height=secondary_height,
        secondary_ratio=secondary_ratio,
        phred=phred,
        strand=sample.strand,
    )


def call_variants(
    samples: Sequence[AlignedSample],
    ref_name: str,
    ref_seq: str,
    min_phred: int = 20,
    min_secondary_ratio: float = 0.25,
    params: Optional[Dict[str, Any]] = None,
) -> SNPMatrix:
    """Build a multi-sample `SNPMatrix` across aligned Sanger samples.

    Only reference positions where at least one sample has a variant call
    (`HOM_ALT`, `HET`, or `INDEL`) are included in `SNPMatrix.positions`.
    """
    ref_upper = "".join(ref_seq.split()).upper()
    sample_list = list(samples)
    sample_names = [s.sample_name for s in sample_list]

    # Pre-extract indel annotations per sample
    sample_indels = [_extract_sample_indels(s) for s in sample_list]

    positions: List[int] = []
    ref_bases: Dict[int, str] = {}
    calls: Dict[int, Dict[str, VariantCall]] = {}

    variant_classes = {"HOM_ALT", "HET", "INDEL"}

    for ref_pos in range(1, len(ref_upper) + 1):
        ref_base = ref_upper[ref_pos - 1]
        pos_calls: Dict[str, VariantCall] = {}
        has_variant = False

        for sample, (dels, ins) in zip(sample_list, sample_indels):
            vc = _call_sample_at_pos(
                sample=sample,
                ref_pos=ref_pos,
                ref_base=ref_base,
                deletions=dels,
                insertions=ins,
                min_phred=min_phred,
                min_secondary_ratio=min_secondary_ratio,
            )
            pos_calls[sample.sample_name] = vc
            if vc.genotype_class in variant_classes:
                has_variant = True

        if has_variant:
            positions.append(ref_pos)
            ref_bases[ref_pos] = ref_base
            calls[ref_pos] = pos_calls

    matrix_params = dict(params) if params is not None else {}
    matrix_params.setdefault("min_phred", min_phred)
    matrix_params.setdefault("min_secondary_ratio", min_secondary_ratio)

    return SNPMatrix(
        ref_name=ref_name,
        ref_sequence=ref_upper,
        sample_names=sample_names,
        positions=positions,
        ref_bases=ref_bases,
        calls=calls,
        samples=sample_list,
        params=matrix_params,
    )


def _deduplicate_sample_name(name: str, seen: Dict[str, int]) -> str:
    """Return a unique sample name, appending `_2`, `_3`, ... on collisions."""
    if name not in seen:
        seen[name] = 1
        return name
    seen[name] += 1
    candidate = f"{name}_{seen[name]}"
    while candidate in seen:
        seen[name] += 1
        candidate = f"{name}_{seen[name]}"
    seen[candidate] = 1
    return candidate


def run_analysis(
    ref_fasta_path: Optional[Union[str, Path]] = None,
    ab1_paths: Sequence[Union[str, Path]] = (),
    min_phred: int = 20,
    min_secondary_ratio: float = 0.25,
    trim_error_prob: float = 0.05,
    min_trim_len: int = 30,
    *,
    ref_name: Optional[str] = None,
    ref_seq: Optional[str] = None,
) -> SNPMatrix:
    """End-to-end Sanger AB1 SNP calling pipeline.

    Either `ref_fasta_path` or `ref_seq` must be provided.
    """
    if ref_seq is not None:
        resolved_ref_seq = "".join(ref_seq.split()).upper()
        if not resolved_ref_seq:
            raise ValueError("Provided ref_seq is empty.")
        resolved_ref_name = ref_name or "reference"
    elif ref_fasta_path is not None:
        resolved_ref_name, resolved_ref_seq = read_fasta(ref_fasta_path)
        if ref_name:
            resolved_ref_name = ref_name
    else:
        raise ValueError("Either ref_fasta_path or ref_seq must be provided.")

    effective_min_trim = min(min_trim_len, len(resolved_ref_seq))
    seen_names: Dict[str, int] = {}
    aligned_samples: List[AlignedSample] = []

    for path in ab1_paths:
        trace = read_ab1(path, trim_error_prob=trim_error_prob)
        unique_name = _deduplicate_sample_name(trace.sample_name, seen_names)
        if unique_name != trace.sample_name:
            trace.sample_name = unique_name

        trimmed_len = max(0, trace.trim_end - trace.trim_start)
        if trimmed_len < effective_min_trim:
            trimmed_quals = trace.qualities[trace.trim_start : trace.trim_end]
            mean_q = (
                sum(trimmed_quals) / float(len(trimmed_quals)) if trimmed_quals else 0.0
            )
            aligned_samples.append(
                AlignedSample(
                    sample_name=trace.sample_name,
                    file_path=trace.file_path,
                    strand="+",
                    ref_name=resolved_ref_name,
                    ref_start=0,
                    ref_end=0,
                    identity=0.0,
                    aligned_ref="",
                    aligned_query="",
                    ref_to_query_idx={},
                    oriented_trace=trace,
                    mean_quality=mean_q,
                    trimmed_length=trimmed_len,
                )
            )
        else:
            aligned = align_to_reference(trace, resolved_ref_name, resolved_ref_seq)
            aligned_samples.append(aligned)

    return call_variants(
        samples=aligned_samples,
        ref_name=resolved_ref_name,
        ref_seq=resolved_ref_seq,
        min_phred=min_phred,
        min_secondary_ratio=min_secondary_ratio,
        params={
            "min_phred": min_phred,
            "min_secondary_ratio": min_secondary_ratio,
            "trim_error_prob": trim_error_prob,
            "min_trim_len": min_trim_len,
        },
    )


def _build_ref_base_lookup(
    sample: AlignedSample,
    ref_seq: Optional[str] = None,
) -> Dict[int, str]:
    """Build a 1-based `ref_pos -> ref_base` lookup from `ref_seq` or `sample.aligned_ref`."""
    lookup: Dict[int, str] = {}
    if sample.ref_start > 0 and sample.aligned_ref:
        r_pos = sample.ref_start
        for rc in sample.aligned_ref:
            if rc != "-":
                lookup[r_pos] = rc
                r_pos += 1
    if ref_seq:
        ref_upper = ref_seq.upper()
        # Allow looking up any ref_pos even outside aligned_ref
        for r_pos in range(max(1, sample.ref_start - 50), min(len(ref_upper), sample.ref_end + 50) + 1):
            lookup.setdefault(r_pos, ref_upper[r_pos - 1])
    return lookup


def extract_chromatogram_window(
    sample: AlignedSample,
    ref_pos: int,
    window_bp: int = 12,
    ref_seq: Optional[str] = None,
) -> Dict[str, Any]:
    """Extract a normalized chromatogram slice centered on 1-based `ref_pos`.

    All returned x-coordinates (`x_start`, `x_end`, and each entry's `x` in `bases`)
    are shifted by `-center_trace_x` so that `x == 0` aligns directly on `ref_pos`
    across all samples (including reverse-complemented reads).

    Invariant for non-empty `traces`:
        `len(traces[b]) == x_end - x_start + 1`, and trace point `traces[b][i]`
        sits at normalized coordinate `x_start + i`.
    """
    uncovered_payload: Dict[str, Any] = {
        "sample_name": sample.sample_name,
        "strand": sample.strand,
        "ref_pos": ref_pos,
        "covered": False,
        "center_trace_x": 0,
        "bases": [],
        "traces": {"A": [], "C": [], "G": [], "T": []},
        "x_start": 0,
        "x_end": 0,
    }

    if sample.ref_start <= 0 or ref_pos < sample.ref_start or ref_pos > sample.ref_end:
        return uncovered_payload

    trace = sample.oriented_trace
    n_bases = len(trace.sequence)
    if n_bases == 0 or not trace.peak_locations:
        return uncovered_payload

    trace_len = max((len(trace.channels.get(b, [])) for b in _CANONICAL_BASES), default=0)
    if trace_len == 0:
        return uncovered_payload

    # Locate center query index and trace coordinate (supports deletions smoothly)
    center_q_idx = sample.ref_to_query_idx.get(ref_pos)
    if center_q_idx is not None and 0 <= center_q_idx < len(trace.peak_locations):
        center_trace_x = trace.peak_locations[center_q_idx]
    else:
        # Deletion at ref_pos: interpolate center between nearest left & right aligned peaks
        left_q: Optional[int] = None
        right_q: Optional[int] = None
        for r in range(ref_pos - 1, sample.ref_start - 1, -1):
            if r in sample.ref_to_query_idx:
                left_q = sample.ref_to_query_idx[r]
                break
        for r in range(ref_pos + 1, sample.ref_end + 1):
            if r in sample.ref_to_query_idx:
                right_q = sample.ref_to_query_idx[r]
                break

        if left_q is not None and right_q is not None:
            center_q_idx = left_q
            center_trace_x = (
                trace.peak_locations[left_q] + trace.peak_locations[right_q]
            ) // 2
        elif left_q is not None:
            center_q_idx = left_q
            center_trace_x = trace.peak_locations[left_q]
        elif right_q is not None:
            center_q_idx = right_q
            center_trace_x = trace.peak_locations[right_q]
        else:
            return uncovered_payload

    q_lo = max(0, center_q_idx - window_bp)
    q_hi = min(n_bases - 1, center_q_idx + window_bp)

    # Estimate typical peak-to-peak spacing for clean padding at window edges
    win_peaks = trace.peak_locations[q_lo : q_hi + 1]
    diffs = [win_peaks[i + 1] - win_peaks[i] for i in range(len(win_peaks) - 1) if win_peaks[i + 1] > win_peaks[i]]
    step = int(round(median(diffs))) if diffs else 10
    pad = max(step, 10)

    slice_start = max(0, trace.peak_locations[q_lo] - pad)
    slice_end = min(trace_len, trace.peak_locations[q_hi] + pad + 1)

    # Ensure center_trace_x is inside [slice_start, slice_end)
    if center_trace_x < slice_start:
        slice_start = max(0, center_trace_x - pad)
    if center_trace_x >= slice_end:
        slice_end = min(trace_len, center_trace_x + pad + 1)

    query_to_ref: Dict[int, int] = {q: r for r, q in sample.ref_to_query_idx.items()}
    ref_base_map = _build_ref_base_lookup(sample, ref_seq=ref_seq)

    bases: List[Dict[str, Any]] = []
    for qi in range(q_lo, q_hi + 1):
        rp = query_to_ref.get(qi)
        rb = ref_base_map.get(rp, "") if rp is not None else ""
        phred = trace.qualities[qi] if qi < len(trace.qualities) else 0
        bases.append(
            {
                "ref_pos": rp,
                "query_idx": qi,
                "base": trace.sequence[qi],
                "ref_base": rb,
                "phred": phred,
                "x": trace.peak_locations[qi] - center_trace_x,
            }
        )

    traces: Dict[str, List[int]] = {}
    for b in _CANONICAL_BASES:
        arr = trace.channels.get(b, [])
        if len(arr) >= slice_end:
            traces[b] = list(arr[slice_start:slice_end])
        elif len(arr) > slice_start:
            sliced = list(arr[slice_start:])
            sliced.extend([0] * (slice_end - slice_start - len(sliced)))
            traces[b] = sliced
        else:
            traces[b] = [0] * (slice_end - slice_start)

    x_start = slice_start - center_trace_x
    x_end = (slice_end - 1) - center_trace_x if slice_end > slice_start else 0

    return {
        "sample_name": sample.sample_name,
        "strand": sample.strand,
        "ref_pos": ref_pos,
        "covered": True,
        "center_trace_x": center_trace_x,
        "bases": bases,
        "traces": traces,
        "x_start": x_start,
        "x_end": x_end,
    }


def raw_ab1_pos_for_query_idx(sample: AlignedSample, q_idx: int) -> int:
    """Return the 1-based base index in the original `.ab1` PBAS sequence for oriented `q_idx`.

    - For forward (`"+"`) reads, oriented index `q_idx` maps to `q_idx + 1`.
    - For reverse-complement (`"-"`) reads, `reverse_complement_trace` reversed the
      original sequence of length `total_raw_bases`, so oriented `q_idx` maps to
      original 0-based index `total_raw_bases - 1 - q_idx`, i.e., 1-based
      `total_raw_bases - q_idx`.
    - Returns `0` if `q_idx` is outside `[0, total_raw_bases)`.
    """
    total_raw_bases = len(sample.oriented_trace.sequence)
    if not (0 <= q_idx < total_raw_bases):
        return 0
    if sample.strand == "-":
        return total_raw_bases - q_idx
    return q_idx + 1


def extract_full_aligned_trace(
    sample: AlignedSample,
    ref_seq: str = "",
    pad_points: int = 40,
) -> Dict[str, Any]:
    """Extract the compact full aligned trace for a sample for continuous FinchTV-style browsing.

    Slices the strand-oriented trace channels once across the sample's full
    aligned range `[min_q..max_q]` (including internal insertions) with
    `pad_points` padding on both ends. All `base_x` coordinates are relative to
    `x_origin` (`0 <= base_x[i] < len(traces[b])`). Also includes each base's
    original 1-based `.ab1` PBAS position in `base_raw_pos` and `total_raw_bases`.
    """
    _ = ref_seq  # Retained in signature for caller symmetry with extract_chromatogram_window
    trace = sample.oriented_trace
    total_raw_bases = len(trace.sequence)
    uncovered: Dict[str, Any] = {
        "sample_name": sample.sample_name,
        "strand": sample.strand,
        "covered": False,
        "ref_start": 0,
        "ref_end": 0,
        "x_origin": 0,
        "total_raw_bases": total_raw_bases,
        "traces": {"A": [], "C": [], "G": [], "T": []},
        "base_ref_pos": [],
        "base_raw_pos": [],
        "base_chars": "",
        "base_phred": [],
        "base_x": [],
    }

    if sample.ref_start <= 0 or not sample.ref_to_query_idx:
        return uncovered

    n_bases = total_raw_bases
    n_peaks = len(trace.peak_locations)
    if n_bases == 0 or n_peaks == 0:
        return uncovered

    trace_len = max((len(trace.channels.get(b, [])) for b in _CANONICAL_BASES), default=0)
    if trace_len == 0:
        return uncovered

    valid_qs = [q for q in sample.ref_to_query_idx.values() if 0 <= q < n_bases and q < n_peaks]
    if not valid_qs:
        return uncovered

    min_q = min(valid_qs)
    max_q = max(valid_qs)
    ploc_slice = trace.peak_locations[min_q : max_q + 1]

    pad = max(0, int(pad_points))
    x_origin = max(0, min(ploc_slice) - pad)
    x_end = min(trace_len - 1, max(ploc_slice) + pad)
    if x_end < x_origin:
        x_end = x_origin

    slice_end = x_end + 1
    slice_len = slice_end - x_origin
    traces: Dict[str, List[int]] = {}
    for b in _CANONICAL_BASES:
        arr = trace.channels.get(b, [])
        if len(arr) >= slice_end:
            traces[b] = list(arr[x_origin:slice_end])
        elif len(arr) > x_origin:
            sliced = list(arr[x_origin:])
            sliced.extend([0] * (slice_len - len(sliced)))
            traces[b] = sliced
        else:
            traces[b] = [0] * slice_len

    query_to_ref: Dict[int, int] = {q: r for r, q in sample.ref_to_query_idx.items()}
    n_quals = len(trace.qualities)
    base_ref_pos: List[int] = []
    base_raw_pos: List[int] = []
    base_phred: List[int] = []
    base_x: List[int] = []

    for q in range(min_q, max_q + 1):
        base_ref_pos.append(query_to_ref.get(q, 0))
        base_raw_pos.append(raw_ab1_pos_for_query_idx(sample, q))
        base_phred.append(trace.qualities[q] if q < n_quals else 0)
        base_x.append(trace.peak_locations[q] - x_origin)

    return {
        "sample_name": sample.sample_name,
        "strand": sample.strand,
        "covered": True,
        "ref_start": sample.ref_start,
        "ref_end": sample.ref_end,
        "x_origin": x_origin,
        "total_raw_bases": total_raw_bases,
        "traces": traces,
        "base_ref_pos": base_ref_pos,
        "base_raw_pos": base_raw_pos,
        "base_chars": trace.sequence[min_q : max_q + 1],
        "base_phred": base_phred,
        "base_x": base_x,
    }
