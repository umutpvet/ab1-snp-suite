"""Reference FASTA reader and fast semi-global Sanger read aligner."""

from __future__ import annotations

from collections import defaultdict
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple, Union

from .abif import reverse_complement_trace
from .models import AlignedSample, TraceData

IUPAC_BASES: Dict[str, Set[str]] = {
    "A": {"A"},
    "C": {"C"},
    "G": {"G"},
    "T": {"T"},
    "U": {"T"},
    "R": {"A", "G"},
    "Y": {"C", "T"},
    "S": {"C", "G"},
    "W": {"A", "T"},
    "K": {"G", "T"},
    "M": {"A", "C"},
    "B": {"C", "G", "T"},
    "D": {"A", "G", "T"},
    "H": {"A", "C", "T"},
    "V": {"A", "C", "G"},
    "N": {"A", "C", "G", "T"},
}

_EXACT_BASES = {"A", "C", "G", "T"}

# Alignment scoring parameters (affine gap)
_MATCH_SCORE = 2
_IUPAC_MATCH_SCORE = 1
_N_SCORE = 0
_MISMATCH_SCORE = -3
_GAP_OPEN = -5
_GAP_EXT = -1
_NEG_INF = -10**9


def read_fasta(path: Union[str, Path]) -> Tuple[str, str]:
    """Read the first sequence record from a FASTA file.

    Returns:
        Tuple `(ref_name, ref_sequence)` with whitespace stripped and uppercased.
    """
    p = Path(path)
    text = p.read_text(encoding="utf-8", errors="replace")

    ref_name = ""
    seq_parts: List[str] = []
    seen_header = False

    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        if line.startswith(">"):
            if seen_header:
                break
            seen_header = True
            header = line[1:].strip()
            ref_name = header.split()[0] if header else p.stem
        else:
            seq_parts.append("".join(line.split()).upper())

    if not ref_name:
        ref_name = p.stem

    ref_seq = "".join(seq_parts)
    if not ref_seq:
        raise ValueError(f"FASTA file contains no sequence data: {path}")

    return ref_name, ref_seq


def _base_score(r_base: str, q_base: str) -> int:
    """Compute IUPAC-aware substitution score between a reference base and query base."""
    if r_base == q_base and r_base in _EXACT_BASES:
        return _MATCH_SCORE
    if q_base == "N" or r_base == "N":
        return _N_SCORE
    q_set = IUPAC_BASES.get(q_base)
    r_set = IUPAC_BASES.get(r_base)
    if q_set is not None and r_set is not None and (q_set & r_set):
        return _IUPAC_MATCH_SCORE
    return _MISMATCH_SCORE


def _find_candidate_diagonals(
    ref_seq: str,
    query_seq: str,
    max_candidates: int = 3,
) -> List[int]:
    """Find top diagonal offsets `d = ref_pos - query_pos` via k-mer seeding."""
    ref_len = len(ref_seq)
    q_len = len(query_seq)
    if ref_len == 0 or q_len == 0:
        return []

    for k in (11, 7, 5):
        if ref_len < k or q_len < k:
            continue

        # Index reference k-mers (cap per k-mer to avoid repetitive blowup)
        ref_index: Dict[str, List[int]] = defaultdict(list)
        for ri in range(ref_len - k + 1):
            kmer = ref_seq[ri : ri + k]
            if "N" in kmer:
                continue
            bucket = ref_index[kmer]
            if len(bucket) < 25:
                bucket.append(ri)

        # Bin diagonal hits (bin size 8) to tolerate small indels
        bin_size = 8
        bin_counts: Dict[int, int] = defaultdict(int)
        bin_diag_sum: Dict[int, int] = defaultdict(int)
        step = 1 if q_len <= 400 else 2

        for qi in range(0, q_len - k + 1, step):
            kmer = query_seq[qi : qi + k]
            hits = ref_index.get(kmer)
            if not hits:
                continue
            for ri in hits:
                diag = ri - qi
                b = diag // bin_size
                bin_counts[b] += 1
                bin_diag_sum[b] += diag

        if not bin_counts:
            continue

        # Aggregate adjacent bins (b-1, b, b+1) for robust peak picking
        scored_bins: List[Tuple[int, int]] = []
        for b, cnt in bin_counts.items():
            neighborhood = cnt + bin_counts.get(b - 1, 0) + bin_counts.get(b + 1, 0)
            avg_diag = int(round(bin_diag_sum[b] / cnt))
            scored_bins.append((neighborhood, avg_diag))

        scored_bins.sort(key=lambda x: x[0], reverse=True)

        candidates: List[int] = []
        for _score, diag in scored_bins:
            if all(abs(diag - existing) > 24 for existing in candidates):
                candidates.append(diag)
                if len(candidates) >= max_candidates:
                    break

        if candidates:
            return candidates

    return []


def _banded_semiglobal_align(
    ref_win: str,
    query: str,
    center_diag: int,
    band_half: int,
    free_5prime_query: bool,
    free_3prime_query: bool,
) -> Tuple[int, int, int, str, str]:
    """Run banded affine-gap semi-global DP on `(ref_win, query)`.

    Returns:
        Tuple `(best_score, ref_win_start_idx, query_start_idx, aligned_ref, aligned_query)`
        with leading/trailing pure overhang columns stripped.
    """
    m = len(ref_win)
    n = len(query)
    if m == 0 or n == 0:
        return (_NEG_INF, 0, 0, "", "")

    gap_first = _GAP_OPEN + _GAP_EXT
    gap_ext = _GAP_EXT

    # Precompute column band [j_lo[i], j_hi[i]] (inclusive) for each row i in 0..m
    j_lo = [0] * (m + 1)
    j_hi = [0] * (m + 1)
    for i in range(m + 1):
        lo = i - center_diag - band_half
        hi = i - center_diag + band_half
        if lo < 0:
            lo = 0
        if hi > n:
            hi = n
        j_lo[i] = lo
        j_hi[i] = hi

    # Ensure row 0 covers 5' query overhang when aligned at start of reference
    if free_5prime_query:
        j_lo[0] = 0
        if j_hi[0] < min(n, max(0, -center_diag) + band_half):
            j_hi[0] = min(n, max(0, -center_diag) + band_half)

    # Ensure row m covers 3' query overhang when aligned at end of reference
    if free_3prime_query:
        j_hi[m] = n
        if j_lo[m] > n:
            j_lo[m] = max(0, m - center_diag - band_half)

    # Traceback storage: 1 byte per active DP cell
    # bits 0..1: M prev state, bits 2..3: D prev state, bits 4..5: I prev state
    tb_rows: List[bytearray] = [bytearray()] * (m + 1)

    # Row 0 initialization
    lo0 = j_lo[0]
    hi0 = j_hi[0]
    w0 = hi0 - lo0 + 1 if hi0 >= lo0 else 0
    prev_M = [_NEG_INF] * w0
    prev_D = [_NEG_INF] * w0
    prev_I = [_NEG_INF] * w0
    tb0 = bytearray(w0)

    if w0 > 0:
        for idx in range(w0):
            j = lo0 + idx
            if j == 0:
                prev_M[idx] = 0
            elif free_5prime_query:
                prev_M[idx] = 0
            else:
                prev_I[idx] = _GAP_OPEN + _GAP_EXT * j
                tb0[idx] = 2 << 4
    tb_rows[0] = tb0

    best_score = _NEG_INF
    best_i = 0
    best_j = 0
    best_state = 0

    neg_inf = _NEG_INF
    neg_inf_half = neg_inf // 2
    match_sc = _MATCH_SCORE
    mismatch_sc = _MISMATCH_SCORE
    exact_bases = _EXACT_BASES
    score_fn = _base_score

    for i in range(1, m + 1):
        lo = j_lo[i]
        hi = j_hi[i]
        if hi < lo:
            prev_M = []
            prev_D = []
            prev_I = []
            tb_rows[i] = bytearray()
            continue

        width = hi - lo + 1
        cur_M = [neg_inf] * width
        cur_D = [neg_inf] * width
        cur_I = [neg_inf] * width
        tb_row = bytearray(width)

        p_lo = j_lo[i - 1]
        p_hi = j_hi[i - 1]
        r_ch = ref_win[i - 1]
        r_is_exact = r_ch in exact_bases

        for idx in range(width):
            j = lo + idx
            if j == 0:
                # Free leading reference gap before query starts
                cur_M[idx] = 0
                continue

            q_ch = query[j - 1]
            tb_val = 0

            # 1. M[i, j] from (i-1, j-1)
            pj = j - 1
            if p_lo <= pj <= p_hi:
                pidx = pj - p_lo
                pm = prev_M[pidx]
                pd = prev_D[pidx]
                pi = prev_I[pidx]
                if pm >= pd and pm >= pi:
                    m_best = pm
                    m_src = 0
                elif pd >= pi:
                    m_best = pd
                    m_src = 1
                else:
                    m_best = pi
                    m_src = 2
                if m_best > neg_inf_half:
                    if r_ch == q_ch and r_is_exact:
                        sub_sc = match_sc
                    elif r_is_exact and q_ch in exact_bases:
                        sub_sc = mismatch_sc
                    else:
                        sub_sc = score_fn(r_ch, q_ch)
                    cur_M[idx] = m_best + sub_sc
                    tb_val |= m_src

            # 2. D[i, j] (gap in query / deletion) from (i-1, j)
            if p_lo <= j <= p_hi:
                pidx = j - p_lo
                d_from_m = prev_M[pidx] + gap_first
                d_from_d = prev_D[pidx] + gap_ext
                d_from_i = prev_I[pidx] + gap_first
                if d_from_d >= d_from_m and d_from_d >= d_from_i:
                    d_best = d_from_d
                    d_src = 1
                elif d_from_m >= d_from_i:
                    d_best = d_from_m
                    d_src = 0
                else:
                    d_best = d_from_i
                    d_src = 2
                if d_best > neg_inf_half:
                    cur_D[idx] = d_best
                    tb_val |= d_src << 2

            # 3. I[i, j] (gap in ref / insertion) from (i, j-1)
            if idx > 0:
                lidx = idx - 1
                i_from_m = cur_M[lidx] + gap_first
                i_from_i = cur_I[lidx] + gap_ext
                i_from_d = cur_D[lidx] + gap_first
                if i_from_i >= i_from_m and i_from_i >= i_from_d:
                    i_best = i_from_i
                    i_src = 2
                elif i_from_m >= i_from_d:
                    i_best = i_from_m
                    i_src = 0
                else:
                    i_best = i_from_d
                    i_src = 1
                if i_best > neg_inf_half:
                    cur_I[idx] = i_best
                    tb_val |= i_src << 4

            tb_row[idx] = tb_val

        # Check end-of-query column (j == n) for free trailing reference overhang
        if lo <= n <= hi:
            end_idx = n - lo
            for st, sc in ((0, cur_M[end_idx]), (1, cur_D[end_idx]), (2, cur_I[end_idx])):
                if sc > best_score:
                    best_score = sc
                    best_i = i
                    best_j = n
                    best_state = st

        # Check last row (i == m) if query is allowed to overhang 3' end of reference
        if i == m and free_3prime_query:
            for idx in range(width):
                j = lo + idx
                for st, sc in ((0, cur_M[idx]), (1, cur_D[idx]), (2, cur_I[idx])):
                    if sc > best_score:
                        best_score = sc
                        best_i = m
                        best_j = j
                        best_state = st

        tb_rows[i] = tb_row
        prev_M = cur_M
        prev_D = cur_D
        prev_I = cur_I

    if best_score <= neg_inf // 2:
        return (_NEG_INF, 0, 0, "", "")

    # Traceback from (best_i, best_j, best_state)
    aligned_r: List[str] = []
    aligned_q: List[str] = []
    ci = best_i
    cj = best_j
    state = best_state

    while ci > 0 and cj > 0:
        lo = j_lo[ci]
        tb_val = tb_rows[ci][cj - lo]
        if state == 0:
            aligned_r.append(ref_win[ci - 1])
            aligned_q.append(query[cj - 1])
            state = tb_val & 3
            ci -= 1
            cj -= 1
        elif state == 1:
            aligned_r.append(ref_win[ci - 1])
            aligned_q.append("-")
            state = (tb_val >> 2) & 3
            ci -= 1
        else:
            aligned_r.append("-")
            aligned_q.append(query[cj - 1])
            state = (tb_val >> 4) & 3
            cj -= 1

    aligned_r.reverse()
    aligned_q.reverse()

    r_start = ci
    q_start = cj

    # Strip any leading pure-gap columns defensively
    lead = 0
    total_cols = len(aligned_r)
    while lead < total_cols and (aligned_r[lead] == "-" or aligned_q[lead] == "-"):
        if aligned_r[lead] != "-":
            r_start += 1
        if aligned_q[lead] != "-":
            q_start += 1
        lead += 1

    # Strip any trailing pure-gap columns defensively
    trail = total_cols
    while trail > lead and (aligned_r[trail - 1] == "-" or aligned_q[trail - 1] == "-"):
        trail -= 1

    return (
        best_score,
        r_start,
        q_start,
        "".join(aligned_r[lead:trail]),
        "".join(aligned_q[lead:trail]),
    )


def _align_single_orientation(
    ref_seq: str,
    query_seq: str,
) -> Tuple[int, int, int, str, str]:
    """Align `query_seq` against `ref_seq` in one orientation.

    Returns:
        Tuple `(score, ref_0based_start, query_0based_start, aligned_ref, aligned_query)`.
    """
    ref_len = len(ref_seq)
    q_len = len(query_seq)
    if ref_len == 0 or q_len == 0:
        return (_NEG_INF, 0, 0, "", "")

    # Small sequences: run exact unbanded semi-global DP directly
    if ref_len * q_len <= 60_000:
        return _banded_semiglobal_align(
            ref_win=ref_seq,
            query=query_seq,
            center_diag=0,
            band_half=max(ref_len, q_len) + 1,
            free_5prime_query=True,
            free_3prime_query=True,
        )

    candidates = _find_candidate_diagonals(ref_seq, query_seq, max_candidates=3)
    if not candidates:
        return (_NEG_INF, 0, 0, "", "")

    band_half = max(32, min(64, q_len // 12 + 24))
    margin = band_half

    best_result: Tuple[int, int, int, str, str] = (_NEG_INF, 0, 0, "", "")
    early_stop_threshold = int(1.6 * q_len)

    for diag in candidates:
        r_win_start = max(0, diag - margin)
        r_win_end = min(ref_len, diag + q_len + margin)
        if r_win_end <= r_win_start:
            continue

        ref_win = ref_seq[r_win_start:r_win_end]
        center_diag = diag - r_win_start

        score, r_sub_start, q_sub_start, aln_r, aln_q = _banded_semiglobal_align(
            ref_win=ref_win,
            query=query_seq,
            center_diag=center_diag,
            band_half=band_half,
            free_5prime_query=(r_win_start == 0),
            free_3prime_query=(r_win_end == ref_len),
        )
        if score > best_result[0]:
            best_result = (score, r_win_start + r_sub_start, q_sub_start, aln_r, aln_q)
            if score >= early_stop_threshold:
                break

    return best_result


def align_to_reference(
    trace: TraceData,
    ref_name: str,
    ref_seq: str,
    min_identity: float = 0.50,
) -> AlignedSample:
    """Align a trimmed Sanger `TraceData` to a reference sequence on both strands.

    Automatically selects the best-scoring orientation (`"+"` or `"-"`) and
    returns an `AlignedSample` whose `oriented_trace` is oriented to the
    reference forward strand.
    """
    ref_upper = "".join(ref_seq.split()).upper()
    trimmed_len = max(0, trace.trim_end - trace.trim_start)

    if trimmed_len == 0 or not ref_upper:
        return AlignedSample(
            sample_name=trace.sample_name,
            file_path=trace.file_path,
            strand="+",
            ref_name=ref_name,
            ref_start=0,
            ref_end=0,
            identity=0.0,
            aligned_ref="",
            aligned_query="",
            ref_to_query_idx={},
            oriented_trace=trace,
            mean_quality=0.0,
            trimmed_length=trimmed_len,
        )

    trimmed_quals = trace.qualities[trace.trim_start : trace.trim_end]
    mean_quality = (
        sum(trimmed_quals) / float(len(trimmed_quals)) if trimmed_quals else 0.0
    )

    fwd_query = trace.sequence[trace.trim_start : trace.trim_end].upper()
    fwd_res = _align_single_orientation(ref_upper, fwd_query)

    rc_trace = reverse_complement_trace(trace)
    rc_query = rc_trace.sequence[rc_trace.trim_start : rc_trace.trim_end].upper()
    rc_res = _align_single_orientation(ref_upper, rc_query)

    if rc_res[0] > fwd_res[0]:
        strand = "-"
        oriented = rc_trace
        best_score, ref_0_start, q_0_start, aln_r, aln_q = rc_res
    else:
        strand = "+"
        oriented = trace
        best_score, ref_0_start, q_0_start, aln_r, aln_q = fwd_res

    aln_len = len(aln_r)
    if aln_len == 0 or best_score <= 0:
        return AlignedSample(
            sample_name=trace.sample_name,
            file_path=trace.file_path,
            strand="+",
            ref_name=ref_name,
            ref_start=0,
            ref_end=0,
            identity=0.0,
            aligned_ref="",
            aligned_query="",
            ref_to_query_idx={},
            oriented_trace=trace,
            mean_quality=mean_quality,
            trimmed_length=trimmed_len,
        )

    # Calculate alignment identity and aligned non-gap base count
    exact_matches = 0
    iupac_matches = 0
    aligned_pairs = 0
    for rc, qc in zip(aln_r, aln_q):
        if rc != "-" and qc != "-":
            aligned_pairs += 1
            if rc == qc:
                exact_matches += 1
                iupac_matches += 1
            elif qc in IUPAC_BASES and rc in IUPAC_BASES[qc]:
                iupac_matches += 1

    identity = exact_matches / float(aln_len)
    effective_identity = iupac_matches / float(aln_len)

    # Require a meaningful aligned overlap to reject spurious 1-5 bp boundary dovetails
    min_possible = min(trimmed_len, len(ref_upper))
    if min_possible >= 20:
        min_overlap = min(30, max(15, int(0.25 * min_possible)))
    else:
        min_overlap = max(1, int(0.6 * min_possible))

    if aligned_pairs < min_overlap or effective_identity < min_identity:
        return AlignedSample(
            sample_name=trace.sample_name,
            file_path=trace.file_path,
            strand="+",
            ref_name=ref_name,
            ref_start=0,
            ref_end=0,
            identity=0.0,
            aligned_ref="",
            aligned_query="",
            ref_to_query_idx={},
            oriented_trace=trace,
            mean_quality=mean_quality,
            trimmed_length=trimmed_len,
        )

    # Build 1-based ref_pos -> 0-based oriented_trace query index map
    ref_start = ref_0_start + 1
    r_pos = ref_start
    q_idx = oriented.trim_start + q_0_start
    ref_to_query_idx: Dict[int, int] = {}

    for rc, qc in zip(aln_r, aln_q):
        if rc != "-" and qc != "-":
            ref_to_query_idx[r_pos] = q_idx
            r_pos += 1
            q_idx += 1
        elif rc != "-" and qc == "-":
            # Deletion in query
            r_pos += 1
        elif rc == "-" and qc != "-":
            # Insertion in query
            q_idx += 1

    ref_end = r_pos - 1

    return AlignedSample(
        sample_name=trace.sample_name,
        file_path=trace.file_path,
        strand=strand,
        ref_name=ref_name,
        ref_start=ref_start,
        ref_end=ref_end,
        identity=identity,
        aligned_ref=aln_r,
        aligned_query=aln_q,
        ref_to_query_idx=ref_to_query_idx,
        oriented_trace=oriented,
        mean_quality=mean_quality,
        trimmed_length=trimmed_len,
    )
