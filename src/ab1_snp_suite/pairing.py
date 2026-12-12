"""Automatic Forward + Reverse (F/R) Sanger read pairing and concordance analysis."""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .models import AlignedSample, SNPMatrix, VariantCall

_AB1_EXT_RE = re.compile(r"\.ab1$", re.IGNORECASE)

# Default Sanger F/R suffix conventions (case-insensitive):
#   _F/_R, -F/-R, .F/.R, " F"/" R", _FWD/_REV, -FWD/-REV, _FOR/_REV,
#   _Forward/_Reverse, _1F/_1R, _F1/_R1, (F)/(R)
_DEFAULT_PAIR_PATTERNS: Tuple[re.Pattern[str], ...] = (
    re.compile(
        r"^(?P<id>.+?)[_\-.\s]*\(\s*(?P<dir>forward|reverse|fwd|rev|for|f|r)\s*\)$",
        re.IGNORECASE,
    ),
    re.compile(
        r"^(?P<id>.+?)(?:[_\-.\s]+)(?P<num>\d)?(?P<dir>forward|reverse|fwd|rev|for|f|r)$",
        re.IGNORECASE,
    ),
    re.compile(
        r"^(?P<id>.+?)(?:[_\-.\s]+)(?P<dir>forward|reverse|fwd|rev|for|f|r)(?P<num>\d)$",
        re.IGNORECASE,
    ),
)

_DEDUP_SUFFIX_RE = re.compile(r"^(?P<id>.+?)_(?P<dup>[2-9]\d*)$")

_FORWARD_TOKENS = frozenset({"f", "fwd", "for", "forward", "sense", "plus", "+"})
_REVERSE_TOKENS = frozenset({"r", "rev", "reverse", "antisense", "minus", "-"})

_NON_INFORMATIVE_CLASSES = frozenset({"NO_COV", "LOW_QUAL"})


def _classify_direction_token(token: Optional[str]) -> Optional[str]:
    """Classify a direction token into 'F', 'R', or None (ambiguous)."""
    if not token:
        return None
    norm = token.strip().lower()
    if norm in _FORWARD_TOKENS:
        return "F"
    if norm in _REVERSE_TOKENS:
        return "R"
    # Support custom tokens like "1F"/"2R" or "F1"/"R1"
    if re.fullmatch(r"\d*(?:forward|fwd|for|f)\d*", norm):
        return "F"
    if re.fullmatch(r"\d*(?:reverse|rev|r)\d*", norm):
        return "R"
    return None


def _parse_sample_name(
    sample_name: str,
    compiled_pattern: Optional[re.Pattern[str]] = None,
) -> Tuple[Optional[str], Optional[str], str]:
    """Extract `(stem, direction, sub_num)` from a sample name.

    Returns:
        - `stem`: normalized sample identifier stem (preserving original case), or `None` if unmatched.
        - `direction`: `'F'`, `'R'`, or `None` if ambiguous / no direction token.
        - `sub_num`: optional primer index digit (e.g. `'1'` from `_1F`), or `""`.
    """
    cleaned = _AB1_EXT_RE.sub("", sample_name.strip())
    if not cleaned:
        return None, None, ""

    if compiled_pattern is not None:
        m = compiled_pattern.search(cleaned)
        if not m:
            return None, None, ""
        gd = m.groupdict()
        if "id" in gd:
            stem = (gd.get("id") or "").strip()
            direction = _classify_direction_token(gd.get("dir"))
            sub_num = (gd.get("num") or "").strip() if "num" in gd else ""
            return (stem or None), direction, sub_num
        if compiled_pattern.groups >= 2:
            stem = (m.group(1) or "").strip()
            direction = _classify_direction_token(m.group(2))
            return (stem or None), direction, ""
        if compiled_pattern.groups == 1:
            stem = (m.group(1) or "").strip()
            return (stem or None), None, ""
        # 0 capturing groups -> treat pattern as suffix/token stripper
        matched_text = m.group(0)
        stem = compiled_pattern.sub("", cleaned, count=1).strip(" _-.")
        tok = matched_text.strip(" _-.()")
        direction = _classify_direction_token(tok)
        return (stem or None), direction, ""

    for pat in _DEFAULT_PAIR_PATTERNS:
        m = pat.match(cleaned)
        if m:
            stem = (m.group("id") or "").strip()
            if not stem:
                continue
            direction = _classify_direction_token(m.group("dir"))
            sub_num = (m.groupdict().get("num") or "").strip()
            return stem, direction, sub_num

    return None, None, ""


def _normalize_call(call: str) -> str:
    """Normalize a variant call string for genotype equality comparison."""
    return (call or "").strip().upper()


def _is_informative(vc: Optional[VariantCall]) -> bool:
    """Return True if VariantCall has an informative call (not NO_COV or LOW_QUAL)."""
    if vc is None:
        return False
    return vc.genotype_class not in _NON_INFORMATIVE_CLASSES


def _default_no_cov(sample_name: str, pos: int, ref_base: str, strand: str) -> VariantCall:
    return VariantCall(
        sample_name=sample_name,
        ref_pos=pos,
        ref_base=ref_base,
        call=".",
        genotype_class="NO_COV",
        primary_base="",
        primary_height=0,
        secondary_base=None,
        secondary_height=0,
        secondary_ratio=0.0,
        phred=0,
        strand=strand,
    )


def _detect_pairs(
    matrix: SNPMatrix,
    pair_pattern: Optional[str] = None,
) -> Tuple[List[Tuple[str, str, str]], List[str]]:
    """Detect `(pair_id, forward_sample, reverse_sample)` tuples and unpaired samples."""
    compiled: Optional[re.Pattern[str]] = None
    if pair_pattern is not None and pair_pattern.strip():
        try:
            compiled = re.compile(pair_pattern, re.IGNORECASE)
        except re.error as exc:
            raise ValueError(f"Invalid pair_pattern regex {pair_pattern!r}: {exc}") from exc

    sample_map: Dict[str, AlignedSample] = {s.sample_name: s for s in matrix.samples}
    sample_names = list(matrix.sample_names)

    def _strand_of(sname: str) -> str:
        s = sample_map.get(sname)
        return s.strand if s is not None else "+"

    # Parse every sample name
    parsed: List[Tuple[str, Optional[str], Optional[str], str]] = []
    for sname in sample_names:
        stem, direction, sub_num = _parse_sample_name(sname, compiled_pattern=compiled)
        parsed.append((sname, stem, direction, sub_num))

    # Group matched samples by case-insensitive stem
    stem_groups: Dict[str, List[Tuple[str, str, Optional[str], str]]] = {}
    stem_order: List[str] = []
    for sname, stem, direction, sub_num in parsed:
        if stem is None:
            continue
        key = stem.lower()
        if key not in stem_groups:
            stem_groups[key] = []
            stem_order.append(key)
        stem_groups[key].append((sname, stem, direction, sub_num))

    detected_pairs: List[Tuple[str, str, str]] = []
    paired_samples: set[str] = set()

    def _pair_group(group_id: str, items: List[Tuple[str, str, Optional[str], str]]) -> None:
        f_items = [it for it in items if it[2] == "F"]
        r_items = [it for it in items if it[2] == "R"]
        ambig_items = [it for it in items if it[2] is None]

        # 1. Explicit F + R matches (prefer strand-matching candidates first)
        if f_items and r_items:
            f_sorted = sorted(f_items, key=lambda it: 0 if _strand_of(it[0]) == "+" else 1)
            r_sorted = sorted(r_items, key=lambda it: 0 if _strand_of(it[0]) == "-" else 1)
            n_pairs = min(len(f_sorted), len(r_sorted))
            for idx in range(n_pairs):
                f_name = f_sorted[idx][0]
                r_name = r_sorted[idx][0]
                pid = group_id if n_pairs == 1 else f"{group_id}_{idx + 1}"
                detected_pairs.append((pid, f_name, r_name))
                paired_samples.add(f_name)
                paired_samples.add(r_name)

        # 2. Ambiguous direction tokens sharing the same normalized stem with opposite strands
        rem_ambig = [it for it in ambig_items if it[0] not in paired_samples]
        if len(rem_ambig) >= 2:
            plus_items = [it for it in rem_ambig if _strand_of(it[0]) == "+"]
            minus_items = [it for it in rem_ambig if _strand_of(it[0]) == "-"]
            n_opp = min(len(plus_items), len(minus_items))
            for idx in range(n_opp):
                f_name = plus_items[idx][0]
                r_name = minus_items[idx][0]
                pid = (
                    group_id
                    if (n_opp == 1 and not any(p[0] == group_id for p in detected_pairs))
                    else f"{group_id}_{idx + 1}"
                )
                detected_pairs.append((pid, f_name, r_name))
                paired_samples.add(f_name)
                paired_samples.add(r_name)

    for key in stem_order:
        items = stem_groups[key]
        # If multiple distinct sub-numbers (e.g. SampleA_1F/1R and SampleA_2F/2R) exist
        # and there are > 2 items, refine by sub_num so each primer pair matches cleanly.
        distinct_nums = {it[3] for it in items if it[3]}
        if len(distinct_nums) > 1 and len(items) > 2:
            sub_groups: Dict[str, List[Tuple[str, str, Optional[str], str]]] = {}
            sub_order: List[str] = []
            for it in items:
                skey = it[3] or ""
                if skey not in sub_groups:
                    sub_groups[skey] = []
                    sub_order.append(skey)
                sub_groups[skey].append(it)
            for skey in sub_order:
                sub_items = sub_groups[skey]
                base_display = sub_items[0][1]
                gid = f"{base_display}_{skey}" if skey else base_display
                _pair_group(gid, sub_items)
        else:
            # Prefer forward sample's stem casing if present
            display_stem = next((it[1] for it in items if it[2] == "F"), items[0][1])
            _pair_group(display_stem, items)

    # 3. Fallback for deduplicated identical sample names with opposite strands
    #    (e.g. "Patient1" (+) and "Patient1_2" (-) when both .ab1 files had SMPL="Patient1").
    if compiled is None:
        unpaired_so_far = [s for s in sample_names if s not in paired_samples]
        unpaired_lower = {s.lower(): s for s in unpaired_so_far}
        used_fallback: set[str] = set()
        for sname in unpaired_so_far:
            if sname in used_fallback:
                continue
            m_dup = _DEDUP_SUFFIX_RE.match(sname)
            if not m_dup:
                continue
            base_id = m_dup.group("id")
            partner = unpaired_lower.get(base_id.lower())
            if partner is None or partner == sname or partner in used_fallback:
                continue
            s1_strand = _strand_of(partner)
            s2_strand = _strand_of(sname)
            if {s1_strand, s2_strand} == {"+", "-"}:
                if s1_strand == "+":
                    f_name, r_name = partner, sname
                else:
                    f_name, r_name = sname, partner
                detected_pairs.append((partner, f_name, r_name))
                paired_samples.add(f_name)
                paired_samples.add(r_name)
                used_fallback.add(f_name)
                used_fallback.add(r_name)

    unpaired_samples = [s for s in sample_names if s not in paired_samples]
    return detected_pairs, unpaired_samples


def pair_forward_reverse(
    matrix: SNPMatrix,
    pair_pattern: Optional[str] = None,
) -> Dict[str, Any]:
    """Detect Forward/Reverse Sanger read pairs and evaluate per-position concordance.

    Args:
        matrix: Multi-sample `SNPMatrix` from `call_variants` / `run_analysis`.
        pair_pattern: Optional custom regex string for sample pairing. Supports
            named groups `(?P<id>...)` and `(?P<dir>...)`, positional groups, or
            suffix-stripping regexes.

    Returns:
        JSON-serializable dictionary with `pair_count`, `unpaired_samples`,
        `pairs`, and `by_position`.
    """
    sample_map: Dict[str, AlignedSample] = {s.sample_name: s for s in matrix.samples}
    detected_pairs, unpaired_samples = _detect_pairs(matrix, pair_pattern=pair_pattern)

    pair_stats: Dict[str, Dict[str, Any]] = {}
    pairs_list: List[Dict[str, Any]] = []
    for pair_id, f_name, r_name in detected_pairs:
        f_strand = sample_map[f_name].strand if f_name in sample_map else "+"
        r_strand = sample_map[r_name].strand if r_name in sample_map else "-"
        entry: Dict[str, Any] = {
            "pair_id": pair_id,
            "forward_sample": f_name,
            "reverse_sample": r_name,
            "forward_strand": f_strand,
            "reverse_strand": r_strand,
            "concordant_count": 0,
            "discordant_count": 0,
            "single_strand_count": 0,
            "low_qual_one_strand_count": 0,
            "concordance_pct": 100.0,
        }
        pair_stats[pair_id] = entry
        pairs_list.append(entry)

    by_position: Dict[str, Dict[str, Any]] = {}

    for pos in matrix.positions:
        ref_base = matrix.ref_bases.get(
            pos,
            matrix.ref_sequence[pos - 1] if 1 <= pos <= len(matrix.ref_sequence) else "N",
        )
        pos_calls = matrix.calls.get(pos, {})

        pos_concordant = 0
        pos_discordant = 0
        pos_single_strand = 0
        pos_low_qual_one_strand = 0
        pair_calls_map: Dict[str, Dict[str, Any]] = {}

        for entry in pairs_list:
            pair_id = entry["pair_id"]
            f_name = entry["forward_sample"]
            r_name = entry["reverse_sample"]
            f_vc = pos_calls.get(f_name) or _default_no_cov(
                f_name, pos, ref_base, entry["forward_strand"]
            )
            r_vc = pos_calls.get(r_name) or _default_no_cov(
                r_name, pos, ref_base, entry["reverse_strand"]
            )

            f_info = _is_informative(f_vc)
            r_info = _is_informative(r_vc)

            if f_info and r_info:
                if _normalize_call(f_vc.call) == _normalize_call(r_vc.call):
                    status = "CONCORDANT"
                    consensus_call = f_vc.call
                    entry["concordant_count"] += 1
                    pos_concordant += 1
                else:
                    status = "DISCORDANT"
                    consensus_call = (
                        r_vc.call if int(r_vc.phred) > int(f_vc.phred) else f_vc.call
                    )
                    entry["discordant_count"] += 1
                    pos_discordant += 1
            elif f_info and not r_info:
                if r_vc.genotype_class == "LOW_QUAL":
                    status = "LOW_QUAL_ONE_STRAND"
                    entry["low_qual_one_strand_count"] += 1
                    pos_low_qual_one_strand += 1
                else:
                    status = "SINGLE_STRAND_F"
                    entry["single_strand_count"] += 1
                    pos_single_strand += 1
                consensus_call = f_vc.call
            elif r_info and not f_info:
                if f_vc.genotype_class == "LOW_QUAL":
                    status = "LOW_QUAL_ONE_STRAND"
                    entry["low_qual_one_strand_count"] += 1
                    pos_low_qual_one_strand += 1
                else:
                    status = "SINGLE_STRAND_R"
                    entry["single_strand_count"] += 1
                    pos_single_strand += 1
                consensus_call = r_vc.call
            else:
                status = "NO_COV"
                consensus_call = "."

            pair_calls_map[pair_id] = {
                "forward_sample": f_name,
                "reverse_sample": r_name,
                "forward_call": f_vc.call,
                "reverse_call": r_vc.call,
                "forward_phred": int(f_vc.phred),
                "reverse_phred": int(r_vc.phred),
                "status": status,
                "consensus_call": consensus_call,
            }

        if pos_discordant > 0:
            pos_status = "DISCORDANT"
        elif pos_concordant > 0:
            pos_status = "CONCORDANT"
        elif pos_single_strand > 0 or pos_low_qual_one_strand > 0:
            pos_status = "SINGLE_STRAND"
        else:
            pos_status = "NO_COV"

        by_position[str(pos)] = {
            "concordant": pos_concordant,
            "discordant": pos_discordant,
            "single_strand": pos_single_strand,
            "low_qual_one_strand": pos_low_qual_one_strand,
            "status": pos_status,
            "pair_calls": pair_calls_map,
        }

    for entry in pairs_list:
        both_covered = entry["concordant_count"] + entry["discordant_count"]
        if both_covered > 0:
            entry["concordance_pct"] = round(
                (entry["concordant_count"] / float(both_covered)) * 100.0, 2
            )
        else:
            entry["concordance_pct"] = 100.0

    return {
        "pair_count": len(pairs_list),
        "unpaired_samples": unpaired_samples,
        "pairs": pairs_list,
        "by_position": by_position,
    }


def build_fr_concordance_table(
    fr_pairs: Dict[str, Any],
    matrix: SNPMatrix,
) -> Tuple[List[str], List[List[Any]]]:
    """Build tabular headers and rows for CSV/XLSX export of F/R concordance."""
    headers: List[str] = [
        "Ref_Pos",
        "Ref_Base",
        "Pair_ID",
        "Forward_Sample",
        "Reverse_Sample",
        "Forward_Call",
        "Reverse_Call",
        "Forward_Phred",
        "Reverse_Phred",
        "Status",
        "Consensus_Call",
        "Pair_Concordance_Pct",
    ]
    rows: List[List[Any]] = []
    pairs_list: Sequence[Dict[str, Any]] = fr_pairs.get("pairs", [])
    by_position: Dict[str, Any] = fr_pairs.get("by_position", {})

    for pos in matrix.positions:
        ref_base = matrix.ref_bases.get(
            pos,
            matrix.ref_sequence[pos - 1] if 1 <= pos <= len(matrix.ref_sequence) else "N",
        )
        pos_entry = by_position.get(str(pos), {})
        pair_calls = pos_entry.get("pair_calls", {})
        for pair in pairs_list:
            pid = pair["pair_id"]
            pcall = pair_calls.get(pid)
            if pcall is None:
                continue
            rows.append(
                [
                    int(pos),
                    ref_base,
                    pid,
                    pcall["forward_sample"],
                    pcall["reverse_sample"],
                    pcall["forward_call"],
                    pcall["reverse_call"],
                    int(pcall["forward_phred"]),
                    int(pcall["reverse_phred"]),
                    pcall["status"],
                    pcall["consensus_call"],
                    float(pair["concordance_pct"]),
                ]
            )

    return headers, rows
