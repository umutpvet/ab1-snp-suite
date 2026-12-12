"""Export utilities for ab1-snp-suite (CSV, TSV, pure-Python XLSX, JSON payload)."""

from __future__ import annotations

import csv
import datetime
import io
import json
import math
import os
import re
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple
from xml.sax.saxutils import escape as xml_escape

from .annotation import annotate_matrix, build_coding_annotations_table
from .models import AlignedSample, SNPMatrix, VariantCall
from .pairing import build_fr_concordance_table, pair_forward_reverse

_INVALID_XML_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")

_GENOTYPE_STYLE_MAP: Dict[str, int] = {
    "REF": 2,
    "HOM_ALT": 3,
    "HET": 4,
    "INDEL": 5,
    "LOW_QUAL": 6,
    "NO_COV": 6,
}

_IUPAC_TO_DIPLOID: Dict[str, str] = {
    "A": "A/A",
    "C": "C/C",
    "G": "G/G",
    "T": "T/T",
    "R": "A/G",
    "Y": "C/T",
    "S": "G/C",
    "W": "A/T",
    "K": "G/T",
    "M": "A/C",
}


def _call_to_diploid(vc: VariantCall) -> str:
    """Convert a VariantCall to a diploid genotype string (e.g. A/A, C/T) or NA."""
    if vc.genotype_class in ("LOW_QUAL", "NO_COV", "INDEL"):
        return "NA"
    return _IUPAC_TO_DIPLOID.get(vc.call.strip().upper(), "NA")


def _ensure_parent_dir(out_path: str) -> Path:
    path = Path(out_path)
    if path.parent and str(path.parent) not in ("", "."):
        path.parent.mkdir(parents=True, exist_ok=True)
    return path


def _xml_text(value: Any) -> str:
    raw = "" if value is None else str(value)
    cleaned = _INVALID_XML_RE.sub("", raw)
    return xml_escape(cleaned, {'"': "&quot;", "'": "&apos;"})


def _col_letter(col_idx: int) -> str:
    """Convert 1-based column index to Excel column name (1 -> A, 27 -> AA)."""
    letters: List[str] = []
    n = col_idx
    while n > 0:
        n, rem = divmod(n - 1, 26)
        letters.append(chr(ord("A") + rem))
    return "".join(reversed(letters))


def _default_no_cov_call(sample: Optional[AlignedSample], sample_name: str, pos: int, ref_base: str) -> VariantCall:
    strand = sample.strand if sample is not None else "+"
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


def _compute_position_stats(matrix: SNPMatrix, pos: int) -> Dict[str, Any]:
    sample_map = {s.sample_name: s for s in matrix.samples}
    pos_calls = matrix.calls.get(pos, {})
    ref_base = matrix.ref_bases.get(
        pos,
        matrix.ref_sequence[pos - 1] if 1 <= pos <= len(matrix.ref_sequence) else "N",
    )

    ref_count = 0
    hom_alt_count = 0
    het_count = 0
    indel_count = 0
    low_qual_count = 0
    no_cov_count = 0

    for sname in matrix.sample_names:
        vc = pos_calls.get(sname) or _default_no_cov_call(sample_map.get(sname), sname, pos, ref_base)
        gcls = vc.genotype_class
        if gcls == "REF":
            ref_count += 1
        elif gcls == "HOM_ALT":
            hom_alt_count += 1
        elif gcls == "HET":
            het_count += 1
        elif gcls == "INDEL":
            indel_count += 1
        elif gcls == "LOW_QUAL":
            low_qual_count += 1
        else:
            no_cov_count += 1

    alt_count = hom_alt_count + het_count + indel_count
    called_samples = ref_count + alt_count
    alt_freq = round(alt_count / called_samples, 4) if called_samples > 0 else 0.0

    return {
        "ref_pos": pos,
        "ref_base": ref_base,
        "ref_count": ref_count,
        "hom_alt_count": hom_alt_count,
        "het_count": het_count,
        "indel_count": indel_count,
        "alt_count": alt_count,
        "low_qual_count": low_qual_count,
        "no_cov_count": no_cov_count,
        "called_samples": called_samples,
        "alt_freq": alt_freq,
    }


def _call_to_dict(vc: VariantCall) -> Dict[str, Any]:
    return {
        "sample_name": vc.sample_name,
        "ref_pos": int(vc.ref_pos),
        "ref_base": vc.ref_base,
        "call": vc.call,
        "genotype_class": vc.genotype_class,
        "primary_base": vc.primary_base,
        "primary_height": int(vc.primary_height),
        "secondary_base": vc.secondary_base,
        "secondary_height": int(vc.secondary_height),
        "secondary_ratio": round(float(vc.secondary_ratio), 4),
        "phred": int(vc.phred),
        "strand": vc.strand,
    }


def build_wide_table(matrix: SNPMatrix) -> Tuple[List[str], List[List[Any]], List[List[int]]]:
    """Build wide SNP matrix header, rows, and per-cell XLSX style indices."""
    headers: List[str] = [
        "Ref_Pos",
        "Ref_Base",
        "Alt_Count",
        "Hom_Alt_Count",
        "Het_Count",
        "Indel_Count",
        "Called_Samples",
        "Alt_Freq",
        *matrix.sample_names,
    ]
    sample_map = {s.sample_name: s for s in matrix.samples}
    rows: List[List[Any]] = []
    styles: List[List[int]] = []

    for pos in matrix.positions:
        stats = _compute_position_stats(matrix, pos)
        pos_calls = matrix.calls.get(pos, {})
        row: List[Any] = [
            pos,
            stats["ref_base"],
            stats["alt_count"],
            stats["hom_alt_count"],
            stats["het_count"],
            stats["indel_count"],
            stats["called_samples"],
            stats["alt_freq"],
        ]
        row_styles: List[int] = [0] * len(row)

        for sname in matrix.sample_names:
            vc = pos_calls.get(sname) or _default_no_cov_call(
                sample_map.get(sname), sname, pos, stats["ref_base"]
            )
            row.append(vc.call)
            row_styles.append(_GENOTYPE_STYLE_MAP.get(vc.genotype_class, 0))

        rows.append(row)
        styles.append(row_styles)

    return headers, rows, styles


def _sample_ab1_pos(sample: Optional[AlignedSample], ref_pos: int) -> Optional[int]:
    """Return 1-based native `.ab1` base position for `sample` at `ref_pos`, or None."""
    if sample is None or ref_pos not in sample.ref_to_query_idx:
        return None
    q_idx = sample.ref_to_query_idx[ref_pos]
    try:
        from .snp_caller import raw_ab1_pos_for_query_idx

        val = raw_ab1_pos_for_query_idx(sample, q_idx)
        return int(val) if val and val > 0 else None
    except ImportError:
        total = len(sample.oriented_trace.sequence)
        if not (0 <= q_idx < total):
            return None
        return (total - q_idx) if sample.strand == "-" else (q_idx + 1)


def build_detailed_table(matrix: SNPMatrix) -> Tuple[List[str], List[List[Any]], List[List[int]]]:
    """Build tidy/long variant details header, rows, and per-cell XLSX style indices."""
    headers: List[str] = [
        "Ref_Pos",
        "Ref_Base",
        "Sample",
        "Call",
        "Genotype_Class",
        "Primary_Base",
        "Primary_Height",
        "Secondary_Base",
        "Secondary_Height",
        "Secondary_Ratio",
        "Phred",
        "Strand",
        "Sample_AB1_Pos",
    ]
    sample_map = {s.sample_name: s for s in matrix.samples}
    rows: List[List[Any]] = []
    styles: List[List[int]] = []

    for pos in matrix.positions:
        ref_base = matrix.ref_bases.get(
            pos,
            matrix.ref_sequence[pos - 1] if 1 <= pos <= len(matrix.ref_sequence) else "N",
        )
        pos_calls = matrix.calls.get(pos, {})
        for sname in matrix.sample_names:
            sample_obj = sample_map.get(sname)
            vc = pos_calls.get(sname) or _default_no_cov_call(
                sample_obj, sname, pos, ref_base
            )
            ab1_pos = _sample_ab1_pos(sample_obj, pos)
            row: List[Any] = [
                int(pos),
                ref_base,
                sname,
                vc.call,
                vc.genotype_class,
                vc.primary_base,
                int(vc.primary_height),
                vc.secondary_base if vc.secondary_base is not None else "",
                int(vc.secondary_height),
                round(float(vc.secondary_ratio), 4),
                int(vc.phred),
                vc.strand,
                ab1_pos if ab1_pos is not None else "",
            ]
            gstyle = _GENOTYPE_STYLE_MAP.get(vc.genotype_class, 0)
            row_styles = [0, 0, 0, gstyle, gstyle, 0, 0, 0, 0, 0, 0, 0, 0]
            rows.append(row)
            styles.append(row_styles)

    return headers, rows, styles


def build_sample_qc_table(matrix: SNPMatrix) -> Tuple[List[str], List[List[Any]], List[List[int]]]:
    """Build Sample QC header, rows, and per-cell XLSX style indices."""
    headers: List[str] = [
        "Sample",
        "Strand",
        "Ref_Start",
        "Ref_End",
        "Trimmed_Length",
        "Identity_Pct",
        "Mean_Quality",
    ]
    rows: List[List[Any]] = []
    styles: List[List[int]] = []

    for s in matrix.samples:
        identity_pct = round(s.identity * 100.0, 2) if s.identity <= 1.0 else round(s.identity, 2)
        rows.append(
            [
                s.sample_name,
                s.strand,
                int(s.ref_start),
                int(s.ref_end),
                int(s.trimmed_length),
                identity_pct,
                round(float(s.mean_quality), 2),
            ]
        )
        styles.append([0] * len(headers))

    return headers, rows, styles


def build_diploid_table(matrix: SNPMatrix) -> Tuple[List[str], List[List[Any]], List[List[int]]]:
    """Build sample-by-position diploid genotype matrix (`Sample`, `Pos_<pos>_<ref>`, ...)."""
    col_defs: List[Tuple[int, str, str]] = []
    for pos in matrix.positions:
        ref_base = matrix.ref_bases.get(
            pos,
            matrix.ref_sequence[pos - 1] if 1 <= pos <= len(matrix.ref_sequence) else "N",
        )
        col_defs.append((pos, ref_base, f"Pos_{pos}_{ref_base}"))

    headers: List[str] = ["Sample", *[col_name for _, _, col_name in col_defs]]
    sample_map = {s.sample_name: s for s in matrix.samples}
    rows: List[List[Any]] = []
    styles: List[List[int]] = []

    for sname in matrix.sample_names:
        row: List[Any] = [sname]
        row_styles: List[int] = [0]
        for pos, ref_base, _ in col_defs:
            pos_calls = matrix.calls.get(pos, {})
            vc = pos_calls.get(sname) or _default_no_cov_call(
                sample_map.get(sname), sname, pos, ref_base
            )
            diploid = _call_to_diploid(vc)
            row.append(diploid)
            if diploid == "NA":
                row_styles.append(6)
            else:
                row_styles.append(_GENOTYPE_STYLE_MAP.get(vc.genotype_class, 0))
        rows.append(row)
        styles.append(row_styles)

    return headers, rows, styles


def _homopolymer_run(ref_seq: str, ref_pos: int) -> Tuple[int, str]:
    """Return `(max_run_len, run_base)` for contiguous homopolymers at or adjacent (±1 bp) to 1-based `ref_pos`."""
    seq = (ref_seq or "").upper()
    n = len(seq)
    if n == 0 or ref_pos < 1 or ref_pos > n:
        return (0, "")

    best_len = 0
    best_base = ""
    center_idx = ref_pos - 1
    for idx in (center_idx, center_idx - 1, center_idx + 1):
        if idx < 0 or idx >= n:
            continue
        base = seq[idx]
        if base not in ("A", "C", "G", "T"):
            continue
        lo = idx
        while lo > 0 and seq[lo - 1] == base:
            lo -= 1
        hi = idx
        while hi + 1 < n and seq[hi + 1] == base:
            hi += 1
        run_len = hi - lo + 1
        if run_len > best_len:
            best_len = run_len
            best_base = base
    return (best_len, best_base)


def _compute_locus_summary(
    matrix: SNPMatrix,
    pos: int,
    sample_map: Optional[Dict[str, AlignedSample]] = None,
) -> Dict[str, Any]:
    """Compute diploid genotype distribution, MAF %, Mendelian segregation, and indel metrics."""
    if sample_map is None:
        sample_map = {s.sample_name: s for s in matrix.samples}
    ref_base = matrix.ref_bases.get(
        pos,
        matrix.ref_sequence[pos - 1] if 1 <= pos <= len(matrix.ref_sequence) else "N",
    )
    col_name = f"Pos_{pos}_{ref_base}"
    pos_calls = matrix.calls.get(pos, {})

    gt_counts: Dict[str, int] = {}
    allele_counts: Dict[str, int] = {}
    indel_allele_counts: Dict[str, int] = {}
    valid_samples = 0
    missing_na = 0
    covered_samples = 0
    ref_hom_count = 0
    het_count = 0
    alt_hom_count = 0
    del_count = 0
    ins_count = 0

    for sname in matrix.sample_names:
        vc = pos_calls.get(sname) or _default_no_cov_call(
            sample_map.get(sname), sname, pos, ref_base
        )
        if vc.genotype_class != "NO_COV":
            covered_samples += 1
        if vc.genotype_class == "INDEL":
            call_str = (vc.call or "").strip()
            if call_str == "-":
                del_count += 1
            else:
                ins_count += 1
            if call_str:
                indel_allele_counts[call_str] = indel_allele_counts.get(call_str, 0) + 1
        diploid = _call_to_diploid(vc)
        if diploid == "NA":
            missing_na += 1
        else:
            valid_samples += 1
            gt_counts[diploid] = gt_counts.get(diploid, 0) + 1
            a1, a2 = diploid.split("/")
            allele_counts[a1] = allele_counts.get(a1, 0) + 1
            allele_counts[a2] = allele_counts.get(a2, 0) + 1
            if a1 == ref_base and a2 == ref_base:
                ref_hom_count += 1
            elif a1 != a2:
                het_count += 1
            else:
                alt_hom_count += 1

    indel_count = del_count + ins_count
    indel_freq_pct = (
        round((100.0 * indel_count) / float(covered_samples), 2) if covered_samples > 0 else 0.0
    )
    if del_count > 0 and ins_count > 0:
        indel_type = "DEL+INS"
    elif del_count > 0:
        indel_type = "DEL"
    elif ins_count > 0:
        indel_type = "INS"
    else:
        indel_type = ""

    indel_alleles_str = ", ".join(
        f"{al}: {cnt}"
        for al, cnt in sorted(indel_allele_counts.items(), key=lambda kv: (-kv[1], kv[0]))
    )
    homopolymer_run, homopolymer_base = _homopolymer_run(matrix.ref_sequence, pos)
    if indel_count >= 2 and indel_freq_pct >= 5.0:
        meaningful_indel = "YES"
    elif indel_count >= 1:
        meaningful_indel = "LOW_FREQ"
    else:
        meaningful_indel = ""

    dist_str = ", ".join(
        f"{gt}: {cnt}"
        for gt, cnt in sorted(gt_counts.items(), key=lambda kv: (-kv[1], kv[0]))
    )

    total_alleles = 2 * valid_samples
    if total_alleles > 0 and len(allele_counts) >= 2:
        sorted_alleles = sorted(
            allele_counts.items(),
            key=lambda kv: (-kv[1], 0 if kv[0] == ref_base else 1, kv[0]),
        )
        minor_allele, minor_count = sorted_alleles[1]
        maf_pct = round((minor_count / float(total_alleles)) * 100.0, 2)
    else:
        minor_allele = "-"
        maf_pct = 0.0

    if ref_hom_count > 0 and het_count > 0 and alt_hom_count > 0:
        segregation_status = "ALL_3_GENOTYPES"
    elif alt_hom_count > 0 and ref_hom_count == 0 and het_count == 0:
        segregation_status = "FIXED_ALT"
    elif alt_hom_count > 0:
        segregation_status = "HOM_ALT_CONFIRMED"
    elif het_count > 0 and alt_hom_count == 0:
        segregation_status = "HET_ONLY"
    elif indel_count > 0 and het_count == 0 and alt_hom_count == 0:
        segregation_status = "INDEL"
    else:
        segregation_status = "OTHER"

    if valid_samples > 0:
        alt_allele_freq = (het_count + 2 * alt_hom_count) / float(2 * valid_samples)
        expected_alt_hom = round(valid_samples * (alt_allele_freq ** 2), 2)
    else:
        expected_alt_hom = 0.0

    if segregation_status == "ALL_3_GENOTYPES":
        validation_flag = "CONFIRMED_3GENO"
    elif alt_hom_count == 0 and expected_alt_hom >= 2.0:
        validation_flag = "SUSPECT_HET_EXCESS"
    else:
        validation_flag = "OK"

    return {
        "ref_pos": int(pos),
        "ref_base": ref_base,
        "column_name": col_name,
        "valid_samples": valid_samples,
        "missing_na": missing_na,
        "genotype_distribution": dist_str,
        "minor_allele": minor_allele,
        "maf_percent": maf_pct,
        "ref_hom_count": ref_hom_count,
        "het_count": het_count,
        "alt_hom_count": alt_hom_count,
        "indel_count": indel_count,
        "segregation_status": segregation_status,
        "expected_alt_hom": expected_alt_hom,
        "validation_flag": validation_flag,
        "del_count": del_count,
        "ins_count": ins_count,
        "covered_samples": covered_samples,
        "indel_freq_percent": indel_freq_pct,
        "indel_type": indel_type,
        "indel_alleles": indel_alleles_str,
        "homopolymer_run": homopolymer_run,
        "homopolymer_base": homopolymer_base,
        "meaningful_indel": meaningful_indel,
    }


def build_snp_summary_table(matrix: SNPMatrix) -> Tuple[List[str], List[List[Any]], List[List[int]]]:
    """Build per-SNP genotype distribution, MAF %, Mendelian segregation, and indel summary."""
    headers: List[str] = [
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
    ]
    sample_map = {s.sample_name: s for s in matrix.samples}
    rows: List[List[Any]] = []
    styles: List[List[int]] = []

    for pos in matrix.positions:
        info = _compute_locus_summary(matrix, pos, sample_map=sample_map)
        rows.append(
            [
                info["ref_pos"],
                info["ref_base"],
                info["column_name"],
                info["valid_samples"],
                info["missing_na"],
                info["genotype_distribution"],
                info["minor_allele"],
                info["maf_percent"],
                info["ref_hom_count"],
                info["het_count"],
                info["alt_hom_count"],
                info["segregation_status"],
                info["expected_alt_hom"],
                info["validation_flag"],
                info["del_count"],
                info["ins_count"],
                info["covered_samples"],
                info["indel_freq_percent"],
                info["indel_type"],
                info["indel_alleles"],
                info["homopolymer_run"],
                info["meaningful_indel"],
            ]
        )
        seg = info["segregation_status"]
        vflag = info["validation_flag"]
        seg_style = (
            5
            if seg in ("ALL_3_GENOTYPES", "INDEL")
            else (3 if seg in ("FIXED_ALT", "HOM_ALT_CONFIRMED") else (4 if seg == "HET_ONLY" else 0))
        )
        flag_style = 5 if vflag == "CONFIRMED_3GENO" else (3 if vflag == "SUSPECT_HET_EXCESS" else 0)
        indel_style = 5 if info["meaningful_indel"] == "YES" else (6 if info["meaningful_indel"] == "LOW_FREQ" else 0)
        styles.append(
            [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, seg_style, 0, flag_style, 0, 0, 0, 0, indel_style, 0, 0, indel_style]
        )

    return headers, rows, styles


def build_indel_summary_table(matrix: SNPMatrix) -> Tuple[List[str], List[List[Any]], List[List[int]]]:
    """Build dedicated Indel_Summary table containing only loci with Del_Count + Ins_Count > 0."""
    headers: List[str] = [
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
    ]
    sample_map = {s.sample_name: s for s in matrix.samples}
    rows: List[List[Any]] = []
    styles: List[List[int]] = []

    for pos in matrix.positions:
        info = _compute_locus_summary(matrix, pos, sample_map=sample_map)
        if info["del_count"] + info["ins_count"] <= 0:
            continue
        rows.append(
            [
                info["ref_pos"],
                info["ref_base"],
                info["indel_type"],
                info["del_count"],
                info["ins_count"],
                info["covered_samples"],
                info["indel_freq_percent"],
                info["indel_alleles"],
                info["homopolymer_run"],
                info["meaningful_indel"],
            ]
        )
        m_style = 5 if info["meaningful_indel"] == "YES" else 6
        styles.append([0, 0, 5, 0, 0, 0, 0, 0, 0, m_style])

    return headers, rows, styles


def format_csv_text(matrix: SNPMatrix, delimiter: str = ",") -> str:
    """Render the wide SNP matrix as a CSV or TSV string."""
    headers, rows, _ = build_wide_table(matrix)
    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=delimiter, lineterminator="\n")
    writer.writerow(headers)
    writer.writerows(rows)
    return buf.getvalue()


def format_detailed_csv_text(matrix: SNPMatrix, delimiter: str = ",") -> str:
    """Render the tidy/long variant details table as a CSV or TSV string."""
    headers, rows, _ = build_detailed_table(matrix)
    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=delimiter, lineterminator="\n")
    writer.writerow(headers)
    writer.writerows(rows)
    return buf.getvalue()


def format_diploid_csv_text(matrix: SNPMatrix, delimiter: str = ",") -> str:
    """Render the sample-by-position diploid genotype matrix as a CSV or TSV string."""
    headers, rows, _ = build_diploid_table(matrix)
    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=delimiter, lineterminator="\n")
    writer.writerow(headers)
    writer.writerows(rows)
    return buf.getvalue()


def export_csv(matrix: SNPMatrix, out_path: str) -> str:
    """Write wide SNP matrix to CSV file."""
    path = _ensure_parent_dir(out_path)
    content = format_csv_text(matrix, delimiter=",")
    path.write_text(content, encoding="utf-8")
    return str(path)


def export_tsv(matrix: SNPMatrix, out_path: str) -> str:
    """Write wide SNP matrix to TSV file."""
    path = _ensure_parent_dir(out_path)
    content = format_csv_text(matrix, delimiter="\t")
    path.write_text(content, encoding="utf-8")
    return str(path)


def export_variants_detailed_csv(matrix: SNPMatrix, out_path: str) -> str:
    """Write tidy/long variant details table to CSV file."""
    path = _ensure_parent_dir(out_path)
    content = format_detailed_csv_text(matrix, delimiter=",")
    path.write_text(content, encoding="utf-8")
    return str(path)


def export_diploid_csv(matrix: SNPMatrix, out_path: str) -> str:
    """Write sample-by-position diploid genotype matrix to CSV file."""
    path = _ensure_parent_dir(out_path)
    content = format_diploid_csv_text(matrix, delimiter=",")
    path.write_text(content, encoding="utf-8")
    return str(path)


export_detailed_csv = export_variants_detailed_csv


def _build_worksheet_xml(
    headers: Sequence[str],
    rows: Sequence[Sequence[Any]],
    styles: Sequence[Sequence[int]],
    tab_selected: bool = False,
) -> str:
    num_cols = max(1, len(headers))
    num_rows = 1 + len(rows)
    last_col = _col_letter(num_cols)
    dim_ref = f"A1:{last_col}{num_rows}"

    col_widths = [max(len(str(h)) + 3, 10) for h in headers]
    for row in rows:
        for idx, val in enumerate(row):
            if idx < len(col_widths):
                col_widths[idx] = max(col_widths[idx], len(str("" if val is None else val)) + 2)
    col_widths = [min(w, 36) for w in col_widths]

    cols_xml = "".join(
        f'<col min="{i + 1}" max="{i + 1}" width="{w:.1f}" customWidth="1"/>'
        for i, w in enumerate(col_widths)
    )

    tab_attr = ' tabSelected="1"' if tab_selected else ""
    parts: List[str] = [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
        f'<dimension ref="{dim_ref}"/>',
        "<sheetViews>",
        f'<sheetView{tab_attr} workbookViewId="0">',
        '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>',
        "</sheetView>",
        "</sheetViews>",
        '<sheetFormatPr defaultRowHeight="18"/>',
        f"<cols>{cols_xml}</cols>",
        "<sheetData>",
    ]

    # Header row (row 1)
    header_cells: List[str] = []
    for c_idx, h in enumerate(headers, start=1):
        ref = f"{_col_letter(c_idx)}1"
        header_cells.append(
            f'<c r="{ref}" s="1" t="inlineStr"><is><t xml:space="preserve">{_xml_text(h)}</t></is></c>'
        )
    parts.append(f'<row r="1">{"".join(header_cells)}</row>')

    # Data rows
    for r_offset, row in enumerate(rows, start=2):
        r_styles = styles[r_offset - 2] if (r_offset - 2) < len(styles) else []
        cells: List[str] = []
        for c_idx, val in enumerate(row, start=1):
            ref = f"{_col_letter(c_idx)}{r_offset}"
            s_idx = r_styles[c_idx - 1] if (c_idx - 1) < len(r_styles) else 0
            if (
                isinstance(val, (int, float))
                and not isinstance(val, bool)
                and math.isfinite(float(val))
            ):
                cells.append(f'<c r="{ref}" s="{s_idx}" t="n"><v>{val}</v></c>')
            else:
                cells.append(
                    f'<c r="{ref}" s="{s_idx}" t="inlineStr">'
                    f'<is><t xml:space="preserve">{_xml_text(val)}</t></is></c>'
                )
        parts.append(f'<row r="{r_offset}">{"".join(cells)}</row>')

    parts.append("</sheetData>")
    parts.append("</worksheet>")
    return "".join(parts)


def _build_styles_xml() -> str:
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        "<fonts count=\"6\">"
        '<font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>'
        '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>'
        '<font><b/><sz val="11"/><color rgb="FF991B1B"/><name val="Calibri"/></font>'
        '<font><b/><sz val="11"/><color rgb="FF92400E"/><name val="Calibri"/></font>'
        '<font><b/><sz val="11"/><color rgb="FF115E59"/><name val="Calibri"/></font>'
        '<font><sz val="11"/><color rgb="FF64748B"/><name val="Calibri"/></font>'
        "</fonts>"
        "<fills count=\"8\">"
        '<fill><patternFill patternType="none"/></fill>'
        '<fill><patternFill patternType="gray125"/></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/><bgColor indexed="64"/></patternFill></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/><bgColor indexed="64"/></patternFill></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/><bgColor indexed="64"/></patternFill></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/><bgColor indexed="64"/></patternFill></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FFCCFBF1"/><bgColor indexed="64"/></patternFill></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>'
        "</fills>"
        "<borders count=\"2\">"
        "<border><left/><right/><top/><bottom/><diagonal/></border>"
        '<border>'
        '<left style="thin"><color rgb="FFE2E8F0"/></left>'
        '<right style="thin"><color rgb="FFE2E8F0"/></right>'
        '<top style="thin"><color rgb="FFE2E8F0"/></top>'
        '<bottom style="thin"><color rgb="FFE2E8F0"/></bottom>'
        "<diagonal/>"
        "</border>"
        "</borders>"
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        '<cellXfs count="7">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>'
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
        '<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1"/>'
        '<xf numFmtId="0" fontId="2" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
        '<xf numFmtId="0" fontId="3" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
        '<xf numFmtId="0" fontId="4" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
        '<xf numFmtId="0" fontId="5" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
        "</cellXfs>"
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
        "</styleSheet>"
    )


_FR_STATUS_STYLE_MAP: Dict[str, int] = {
    "CONCORDANT": 5,
    "DISCORDANT": 3,
    "SINGLE_STRAND_F": 4,
    "SINGLE_STRAND_R": 4,
    "LOW_QUAL_ONE_STRAND": 4,
    "NO_COV": 6,
}

_CONSEQUENCE_STYLE_MAP: Dict[str, int] = {
    "Nonsense": 3,
    "Frameshift": 3,
    "Start_Lost": 3,
    "Stop_Lost": 3,
    "Missense": 4,
    "Inframe_Del": 4,
    "Inframe_Ins": 4,
    "Synonymous": 5,
    "Intronic": 6,
    "UTR": 6,
    "Non_Coding": 6,
}


def format_fr_concordance_csv_text(
    matrix: SNPMatrix,
    pair_pattern: Optional[str] = None,
    delimiter: str = ",",
) -> str:
    """Render the F/R pair concordance table as a CSV or TSV string."""
    fr_pairs = pair_forward_reverse(matrix, pair_pattern=pair_pattern)
    headers, rows = build_fr_concordance_table(fr_pairs, matrix)
    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=delimiter, lineterminator="\n")
    writer.writerow(headers)
    writer.writerows(rows)
    return buf.getvalue()


def export_fr_concordance_csv(
    matrix: SNPMatrix,
    out_path: str,
    pair_pattern: Optional[str] = None,
) -> str:
    """Write F/R pair concordance table to CSV file."""
    path = _ensure_parent_dir(out_path)
    content = format_fr_concordance_csv_text(matrix, pair_pattern=pair_pattern, delimiter=",")
    path.write_text(content, encoding="utf-8")
    return str(path)


def build_xlsx_bytes(
    matrix: SNPMatrix,
    regions: Optional[List[Dict[str, Any]]] = None,
    pair_pattern: Optional[str] = None,
) -> bytes:
    """Build a valid multi-sheet OOXML (.xlsx) workbook in memory using only stdlib.

    Always includes the 6 core sheets (`SNP_Matrix`, `Variant_Details`, `Sample_QC`,
    `Diploid_Matrix`, `SNP_Summary`, `Indel_Summary`) in exact order. Appends
    `FR_Concordance` when F/R read pairs are detected and `Coding_Annotations`
    when `regions` is supplied.
    """
    wide_headers, wide_rows, wide_styles = build_wide_table(matrix)
    det_headers, det_rows, det_styles = build_detailed_table(matrix)
    qc_headers, qc_rows, qc_styles = build_sample_qc_table(matrix)
    dip_headers, dip_rows, dip_styles = build_diploid_table(matrix)
    sum_headers, sum_rows, sum_styles = build_snp_summary_table(matrix)
    ind_headers, ind_rows, ind_styles = build_indel_summary_table(matrix)

    sheets_spec: List[Tuple[str, List[str], List[List[Any]], List[List[int]]]] = [
        ("SNP_Matrix", wide_headers, wide_rows, wide_styles),
        ("Variant_Details", det_headers, det_rows, det_styles),
        ("Sample_QC", qc_headers, qc_rows, qc_styles),
        ("Diploid_Matrix", dip_headers, dip_rows, dip_styles),
        ("SNP_Summary", sum_headers, sum_rows, sum_styles),
        ("Indel_Summary", ind_headers, ind_rows, ind_styles),
    ]

    fr_pairs = pair_forward_reverse(matrix, pair_pattern=pair_pattern)
    if fr_pairs["pair_count"] > 0:
        fr_headers, fr_rows = build_fr_concordance_table(fr_pairs, matrix)
        fr_status_idx = fr_headers.index("Status") if "Status" in fr_headers else -1
        fr_styles: List[List[int]] = []
        for row in fr_rows:
            rstyle = [0] * len(fr_headers)
            if fr_status_idx >= 0:
                rstyle[fr_status_idx] = _FR_STATUS_STYLE_MAP.get(str(row[fr_status_idx]), 0)
            fr_styles.append(rstyle)
        sheets_spec.append(("FR_Concordance", fr_headers, fr_rows, fr_styles))

    if regions:
        coding_ann = annotate_matrix(matrix, regions=regions)
        ann_headers, ann_rows = build_coding_annotations_table(coding_ann, matrix)
        cons_idx = ann_headers.index("Consequence") if "Consequence" in ann_headers else -1
        ann_styles: List[List[int]] = []
        for row in ann_rows:
            rstyle = [0] * len(ann_headers)
            if cons_idx >= 0:
                rstyle[cons_idx] = _CONSEQUENCE_STYLE_MAP.get(str(row[cons_idx]), 0)
            ann_styles.append(rstyle)
        sheets_spec.append(("Coding_Annotations", ann_headers, ann_rows, ann_styles))

    sheet_xmls: List[str] = [
        _build_worksheet_xml(hdrs, rows, stls, tab_selected=(idx == 0))
        for idx, (_, hdrs, rows, stls) in enumerate(sheets_spec)
    ]

    sheet_overrides = "".join(
        f'<Override PartName="/xl/worksheets/sheet{i}.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        for i in range(1, len(sheets_spec) + 1)
    )
    content_types_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/styles.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        f"{sheet_overrides}"
        "</Types>"
    )

    root_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="xl/workbook.xml"/>'
        "</Relationships>"
    )

    workbook_sheets_xml = "".join(
        f'<sheet name="{_xml_text(name)}" sheetId="{i}" r:id="rId{i}"/>'
        for i, (name, _, _, _) in enumerate(sheets_spec, start=1)
    )
    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f"<sheets>{workbook_sheets_xml}</sheets>"
        "</workbook>"
    )

    ws_rels_xml = "".join(
        f'<Relationship Id="rId{i}" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
        f'Target="worksheets/sheet{i}.xml"/>'
        for i in range(1, len(sheets_spec) + 1)
    )
    styles_rid = len(sheets_spec) + 1
    workbook_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        f"{ws_rels_xml}"
        f'<Relationship Id="rId{styles_rid}" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" '
        'Target="styles.xml"/>'
        "</Relationships>"
    )

    styles_xml = _build_styles_xml()

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types_xml.encode("utf-8"))
        zf.writestr("_rels/.rels", root_rels_xml.encode("utf-8"))
        zf.writestr("xl/workbook.xml", workbook_xml.encode("utf-8"))
        zf.writestr("xl/_rels/workbook.xml.rels", workbook_rels_xml.encode("utf-8"))
        zf.writestr("xl/styles.xml", styles_xml.encode("utf-8"))
        for i, s_xml in enumerate(sheet_xmls, start=1):
            zf.writestr(f"xl/worksheets/sheet{i}.xml", s_xml.encode("utf-8"))
    return buf.getvalue()


def export_xlsx(
    matrix: SNPMatrix,
    out_path: str,
    regions: Optional[List[Dict[str, Any]]] = None,
    pair_pattern: Optional[str] = None,
) -> str:
    """Write a pure-Python multi-sheet OOXML .xlsx workbook to out_path."""
    path = _ensure_parent_dir(out_path)
    path.write_bytes(build_xlsx_bytes(matrix, regions=regions, pair_pattern=pair_pattern))
    return str(path)


def build_report_payload(
    matrix: SNPMatrix,
    window_bp: int = 15,
    include_windows: bool = True,
    include_full_traces: bool = True,
    regions: Optional[List[Dict[str, Any]]] = None,
    pair_pattern: Optional[str] = None,
) -> Dict[str, Any]:
    """Build JSON-serializable report payload with QC, SNP matrix, details, and chromatograms."""
    from .snp_caller import extract_chromatogram_window, extract_full_aligned_trace

    sample_map = {s.sample_name: s for s in matrix.samples}
    samples_payload: List[Dict[str, Any]] = []
    aligned_identities: List[float] = []
    mean_qualities: List[float] = []

    for s in matrix.samples:
        id_frac = float(s.identity) if s.identity <= 1.0 else float(s.identity) / 100.0
        id_pct = round(id_frac * 100.0, 2)
        aligned = bool(s.ref_start > 0 and s.ref_end >= s.ref_start)
        if aligned:
            aligned_identities.append(id_pct)
        if s.trimmed_length > 0:
            mean_qualities.append(float(s.mean_quality))
        samples_payload.append(
            {
                "sample_name": s.sample_name,
                "file_name": os.path.basename(s.file_path) if s.file_path else s.sample_name,
                "file_path": s.file_path,
                "strand": s.strand,
                "ref_start": int(s.ref_start),
                "ref_end": int(s.ref_end),
                "trimmed_length": int(s.trimmed_length),
                "identity": round(id_frac, 4),
                "identity_pct": id_pct,
                "mean_quality": round(float(s.mean_quality), 2),
                "aligned": aligned,
            }
        )

    matrix_rows: List[Dict[str, Any]] = []
    variants_detailed: List[Dict[str, Any]] = []
    chromatograms: Dict[str, Dict[str, Any]] = {}
    locus_summary: Dict[str, Dict[str, Any]] = {}

    total_het = 0
    total_hom_alt = 0
    total_indel = 0

    for pos in matrix.positions:
        stats = _compute_position_stats(matrix, pos)
        lsum = _compute_locus_summary(matrix, pos, sample_map=sample_map)
        locus_summary[str(pos)] = lsum
        total_het += stats["het_count"]
        total_hom_alt += stats["hom_alt_count"]
        total_indel += stats["indel_count"]

        pos_calls = matrix.calls.get(pos, {})
        calls_dict: Dict[str, Dict[str, Any]] = {}
        for sname in matrix.sample_names:
            sample_obj = sample_map.get(sname)
            vc = pos_calls.get(sname) or _default_no_cov_call(
                sample_obj, sname, pos, stats["ref_base"]
            )
            vc_dict = _call_to_dict(vc)
            ab1_pos = _sample_ab1_pos(sample_obj, pos)
            if ab1_pos is not None:
                vc_dict["sample_ab1_pos"] = ab1_pos
            calls_dict[sname] = vc_dict
            variants_detailed.append(vc_dict)

        matrix_rows.append(
            {
                **stats,
                "calls": calls_dict,
            }
        )

        if include_windows:
            pos_chroms: Dict[str, Any] = {}
            for s in matrix.samples:
                try:
                    win = extract_chromatogram_window(
                        s, pos, window_bp=window_bp, ref_seq=matrix.ref_sequence
                    )
                except TypeError:
                    win = extract_chromatogram_window(s, pos, window_bp=window_bp)
                pos_chroms[s.sample_name] = win
            chromatograms[str(pos)] = pos_chroms

    full_traces: Dict[str, Any] = {}
    if include_full_traces:
        for s in matrix.samples:
            full_traces[s.sample_name] = extract_full_aligned_trace(s, matrix.ref_sequence)

    fr_pairs = pair_forward_reverse(matrix, pair_pattern=pair_pattern)
    coding_annotations = annotate_matrix(matrix, regions=regions) if regions else {}

    generated_at = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    return {
        "version": "1.0",
        "generated_at": generated_at,
        "window_bp": int(window_bp),
        "reference": {
            "name": matrix.ref_name,
            "length": len(matrix.ref_sequence),
            "sequence": matrix.ref_sequence,
        },
        "params": dict(matrix.params),
        "summary": {
            "sample_count": len(matrix.samples),
            "aligned_count": sum(1 for item in samples_payload if item["aligned"]),
            "variant_count": len(matrix.positions),
            "hom_alt_calls": total_hom_alt,
            "het_calls": total_het,
            "indel_calls": total_indel,
            "mean_identity_pct": (
                round(sum(aligned_identities) / len(aligned_identities), 2)
                if aligned_identities
                else 0.0
            ),
            "mean_quality": (
                round(sum(mean_qualities) / len(mean_qualities), 2) if mean_qualities else 0.0
            ),
        },
        "sample_names": list(matrix.sample_names),
        "samples": samples_payload,
        "positions": [int(p) for p in matrix.positions],
        "matrix": matrix_rows,
        "locus_summary": locus_summary,
        "fr_pairs": fr_pairs,
        "coding_annotations": coding_annotations,
        "variants_detailed": variants_detailed,
        "chromatograms": chromatograms,
        "full_traces": full_traces,
    }


def export_json(
    matrix: SNPMatrix,
    out_path: str,
    window_bp: int = 15,
    regions: Optional[List[Dict[str, Any]]] = None,
    pair_pattern: Optional[str] = None,
) -> str:
    """Build report payload and write formatted JSON to out_path."""
    path = _ensure_parent_dir(out_path)
    payload = build_report_payload(
        matrix,
        window_bp=window_bp,
        regions=regions,
        pair_pattern=pair_pattern,
    )
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return str(path)
