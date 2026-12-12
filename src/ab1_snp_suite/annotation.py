"""Coding sequence (CDS) codon/amino-acid translation and HGVS variant annotation."""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .abif import reverse_complement
from .models import SNPMatrix

# Standard Genetic Code (NCBI Translation Table 1): codon -> (3-letter, 1-letter)
CODON_TABLE: Dict[str, Tuple[str, str]] = {
    "TTT": ("Phe", "F"),
    "TTC": ("Phe", "F"),
    "TTA": ("Leu", "L"),
    "TTG": ("Leu", "L"),
    "TCT": ("Ser", "S"),
    "TCC": ("Ser", "S"),
    "TCA": ("Ser", "S"),
    "TCG": ("Ser", "S"),
    "TAT": ("Tyr", "Y"),
    "TAC": ("Tyr", "Y"),
    "TAA": ("Ter", "*"),
    "TAG": ("Ter", "*"),
    "TGT": ("Cys", "C"),
    "TGC": ("Cys", "C"),
    "TGA": ("Ter", "*"),
    "TGG": ("Trp", "W"),
    "CTT": ("Leu", "L"),
    "CTC": ("Leu", "L"),
    "CTA": ("Leu", "L"),
    "CTG": ("Leu", "L"),
    "CCT": ("Pro", "P"),
    "CCC": ("Pro", "P"),
    "CCA": ("Pro", "P"),
    "CCG": ("Pro", "P"),
    "CAT": ("His", "H"),
    "CAC": ("His", "H"),
    "CAA": ("Gln", "Q"),
    "CAG": ("Gln", "Q"),
    "CGT": ("Arg", "R"),
    "CGC": ("Arg", "R"),
    "CGA": ("Arg", "R"),
    "CGG": ("Arg", "R"),
    "ATT": ("Ile", "I"),
    "ATC": ("Ile", "I"),
    "ATA": ("Ile", "I"),
    "ATG": ("Met", "M"),
    "ACT": ("Thr", "T"),
    "ACC": ("Thr", "T"),
    "ACA": ("Thr", "T"),
    "ACG": ("Thr", "T"),
    "AAT": ("Asn", "N"),
    "AAC": ("Asn", "N"),
    "AAA": ("Lys", "K"),
    "AAG": ("Lys", "K"),
    "AGT": ("Ser", "S"),
    "AGC": ("Ser", "S"),
    "AGA": ("Arg", "R"),
    "AGG": ("Arg", "R"),
    "GTT": ("Val", "V"),
    "GTC": ("Val", "V"),
    "GTA": ("Val", "V"),
    "GTG": ("Val", "V"),
    "GCT": ("Ala", "A"),
    "GCC": ("Ala", "A"),
    "GCA": ("Ala", "A"),
    "GCG": ("Ala", "A"),
    "GAT": ("Asp", "D"),
    "GAC": ("Asp", "D"),
    "GAA": ("Glu", "E"),
    "GAG": ("Glu", "E"),
    "GGT": ("Gly", "G"),
    "GGC": ("Gly", "G"),
    "GGA": ("Gly", "G"),
    "GGG": ("Gly", "G"),
}

_IUPAC_HET_BASES: Dict[str, Tuple[str, str]] = {
    "R": ("A", "G"),
    "Y": ("C", "T"),
    "S": ("C", "G"),
    "W": ("A", "T"),
    "K": ("G", "T"),
    "M": ("A", "C"),
}

_CANONICAL_BASES = frozenset({"A", "C", "G", "T"})
_RANGE_RE = re.compile(r"^\s*(\d+)\s*[-:]\s*(\d+)\s*$")


def translate_codon(codon: str) -> Tuple[str, str]:
    """Translate a 3-nt DNA codon into `(aa3, aa1)` using NCBI Table 1."""
    c = (codon or "").strip().upper().replace("U", "T")
    if len(c) != 3:
        return ("", "")
    return CODON_TABLE.get(c, ("Xaa", "X"))


def parse_cds_spec(spec: str) -> Dict[str, Any]:
    """Parse a CLI `--cds` specification string into a coding region dict.

    Supported formats:
        - `"start-end"` (defaults: frame=1, strand="+", name="CDS_<start>_<end>")
        - `"start-end:frame"`
        - `"start-end:frame:strand"`
        - `"start-end:frame:strand:name"`

    Examples:
        - `"1-110"`
        - `"1-110:1:+:Exon 1"`
        - `"196-320:2:-:Exon 2"`
    """
    raw = (spec or "").strip()
    if not raw:
        raise ValueError("Empty CDS specification.")

    parts = raw.split(":", 3)
    range_part = parts[0].strip()
    m = _RANGE_RE.match(range_part)
    if not m:
        raise ValueError(
            f"Invalid CDS coordinate range {range_part!r}; expected 'start-end' (e.g. '1-110')."
        )
    start = int(m.group(1))
    end = int(m.group(2))
    if start < 1 or end < 1:
        raise ValueError(f"CDS coordinates must be 1-based positive integers, got {start}-{end}.")
    if end < start:
        raise ValueError(f"CDS end ({end}) must be >= start ({start}).")

    frame = 1
    if len(parts) >= 2 and parts[1].strip():
        try:
            frame = int(parts[1].strip())
        except ValueError as exc:
            raise ValueError(f"Invalid CDS frame {parts[1]!r}; must be 1, 2, or 3.") from exc
        if frame not in (1, 2, 3):
            raise ValueError(f"Invalid CDS frame {frame}; must be 1, 2, or 3.")

    strand = "+"
    if len(parts) >= 3 and parts[2].strip():
        strand = parts[2].strip()
        if strand not in ("+", "-"):
            raise ValueError(f"Invalid CDS strand {strand!r}; must be '+' or '-'.")

    name = f"CDS_{start}_{end}"
    if len(parts) >= 4 and parts[3].strip():
        name = parts[3].strip()

    safe_id = re.sub(r"[^A-Za-z0-9_]+", "_", name).strip("_").lower() or f"cds_{start}_{end}"
    reg_type = "Exon" if name.lower().startswith("exon") else "CDS"

    return {
        "id": f"reg_{safe_id}_{start}_{end}",
        "name": name,
        "type": reg_type,
        "start": start,
        "end": end,
        "frame": frame,
        "strand": strand,
        "isCoding": True,
    }


def _normalize_region(reg: Dict[str, Any]) -> Dict[str, Any]:
    """Normalize a region dict with defaults for `isCoding`, `frame`, `strand`, and `cds_offset`."""
    start = int(reg.get("start", 0))
    end = int(reg.get("end", 0))
    if start > end:
        start, end = end, start
    reg_type = str(reg.get("type") or "Custom").strip()
    type_lower = reg_type.lower()

    is_coding_val = reg.get("isCoding")
    if is_coding_val is None:
        is_coding = type_lower in ("exon", "cds")
    else:
        is_coding = bool(is_coding_val)

    raw_frame = reg.get("frame", 1)
    try:
        frame = int(raw_frame)
    except (TypeError, ValueError):
        frame = 1
    if frame not in (1, 2, 3):
        frame = 1

    strand = str(reg.get("strand") or "+").strip()
    if strand not in ("+", "-"):
        strand = "+"

    try:
        cds_offset = max(0, int(reg.get("cds_offset", 0) or 0))
    except (TypeError, ValueError):
        cds_offset = 0

    return {
        "id": str(reg.get("id") or ""),
        "name": str(reg.get("name") or ""),
        "type": reg_type,
        "start": start,
        "end": end,
        "frame": frame,
        "strand": strand,
        "isCoding": is_coding,
        "cds_offset": cds_offset,
    }


def _select_region_for_pos(
    ref_pos: int,
    regions: Sequence[Dict[str, Any]],
) -> Optional[Dict[str, Any]]:
    """Find the highest-priority region overlapping 1-based `ref_pos`.

    Priority: coding region > UTR > Intron > Custom/other.
    """
    overlapping: List[Dict[str, Any]] = []
    for raw_reg in regions:
        reg = _normalize_region(raw_reg)
        if reg["start"] <= ref_pos <= reg["end"]:
            overlapping.append(reg)

    if not overlapping:
        return None

    def _priority(reg: Dict[str, Any]) -> int:
        if reg["isCoding"]:
            return 0
        t = reg["type"].lower()
        if "utr" in t:
            return 1
        if t == "intron":
            return 2
        return 3

    overlapping.sort(key=_priority)
    return overlapping[0]


def _resolve_alt_allele(ref_base: str, alt_call: str) -> Tuple[str, str, int]:
    """Classify `alt_call` into `(kind, value, length)`.

    Returns:
        - `("SNP", base, 1)` for canonical bases or resolved heterozygous IUPAC codes
        - `("DEL", "", del_len)` for deletions (`"-"`, `"---"`, `"-ACG"`)
        - `("INS", inserted_seq, ins_len)` for insertions (`"+AC"`, `"A+C"`, `"G+ACG"`)
        - `("UNKNOWN", "", 0)` for `.`, `N`, or empty calls
    """
    call = (alt_call or "").strip().upper()
    ref_u = (ref_base or "").strip().upper()
    if not call or call in (".", "N"):
        return ("UNKNOWN", "", 0)

    if "+" in call:
        ins_seq = call.split("+", 1)[1].strip().upper()
        ins_clean = "".join(ch for ch in ins_seq if ch in _CANONICAL_BASES or ch == "N")
        if ins_clean:
            return ("INS", ins_clean, len(ins_clean))
        return ("UNKNOWN", "", 0)

    if call.startswith("-"):
        if set(call) == {"-"}:
            return ("DEL", "", len(call))
        del_bases = call[1:].strip()
        return ("DEL", del_bases, max(1, len(del_bases)))

    if call in _CANONICAL_BASES:
        return ("SNP", call, 1)

    if call in _IUPAC_HET_BASES:
        b1, b2 = _IUPAC_HET_BASES[call]
        if b1 == ref_u:
            return ("SNP", b2, 1)
        if b2 == ref_u:
            return ("SNP", b1, 1)
        return ("SNP", b1, 1)

    return ("UNKNOWN", "", 0)


def _non_coding_result(
    ref_pos: int,
    region: Optional[Dict[str, Any]],
    consequence: str,
) -> Dict[str, Any]:
    return {
        "ref_pos": int(ref_pos),
        "region_name": region["name"] if region else "",
        "region_type": region["type"] if region else "",
        "strand": region["strand"] if region else "+",
        "frame": int(region["frame"]) if region else 1,
        "coding_pos": None,
        "codon_number": None,
        "codon_position": None,
        "ref_codon": "",
        "alt_codon": "",
        "ref_aa": "",
        "alt_aa": "",
        "ref_aa1": "",
        "alt_aa1": "",
        "hgvs_c": "",
        "hgvs_p": "",
        "consequence": consequence,
    }


def annotate_variant(
    ref_seq: str,
    ref_pos: int,
    ref_base: str,
    alt_call: str,
    regions: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """Annotate a single variant at 1-based `ref_pos` against defined genomic regions.

    Supports `+` and `-` strands, reading frames 1/2/3, optional `cds_offset`,
    heterozygous IUPAC resolution, SNPs (Synonymous, Missense, Nonsense,
    Start_Lost, Stop_Lost), and indels (Frameshift, Inframe_Del, Inframe_Ins).
    """
    seq_u = "".join((ref_seq or "").split()).upper()
    pos = int(ref_pos)
    ref_u = (ref_base or "").strip().upper()
    if not ref_u and 1 <= pos <= len(seq_u):
        ref_u = seq_u[pos - 1]

    region = _select_region_for_pos(pos, regions or [])
    if region is None:
        return _non_coding_result(pos, None, "Non_Coding")

    reg_type_lower = region["type"].lower()
    if not region["isCoding"]:
        if reg_type_lower == "intron":
            return _non_coding_result(pos, region, "Intronic")
        if "utr" in reg_type_lower:
            return _non_coding_result(pos, region, "UTR")
        return _non_coding_result(pos, region, "Non_Coding")

    # Coding region (Exon / CDS)
    start = region["start"]
    end = region["end"]
    frame = region["frame"]
    strand = region["strand"]
    cds_offset = region["cds_offset"]
    frame_skip = frame - 1

    # Validate sequence bounds
    if start < 1 or end > len(seq_u) or pos < start or pos > end:
        return _non_coding_result(pos, region, "Non_Coding")

    genomic_slice = seq_u[start - 1 : end]
    if strand == "-":
        coding_seq = reverse_complement(genomic_slice)
        reg_idx = end - pos
    else:
        coding_seq = genomic_slice
        reg_idx = pos - start

    # Base falls before reading frame start (e.g. frame=2 at index 0)
    if reg_idx < frame_skip:
        return _non_coding_result(pos, region, "Non_Coding")

    rel_idx = reg_idx - frame_skip
    coding_idx0 = cds_offset + rel_idx
    coding_pos = coding_idx0 + 1
    codon_number = (coding_idx0 // 3) + 1
    codon_pos0 = coding_idx0 % 3
    codon_position = codon_pos0 + 1

    codon_start_in_slice = reg_idx - codon_pos0
    if 0 <= codon_start_in_slice and codon_start_in_slice + 3 <= len(coding_seq):
        ref_codon = coding_seq[codon_start_in_slice : codon_start_in_slice + 3]
        ref_aa, ref_aa1 = translate_codon(ref_codon)
    else:
        ref_codon = ""
        ref_aa, ref_aa1 = "", ""

    kind, val, length = _resolve_alt_allele(ref_u, alt_call)

    # Indels inside coding sequence
    if kind == "DEL":
        hgvs_c = (
            f"c.{coding_pos}del"
            if length == 1
            else f"c.{coding_pos}_{coding_pos + length - 1}del"
        )
        if length % 3 != 0:
            consequence = "Frameshift"
            hgvs_p = f"p.{ref_aa}{codon_number}fs" if ref_aa else f"p.{codon_number}fs"
        else:
            consequence = "Inframe_Del"
            n_codons = length // 3
            if n_codons == 1:
                hgvs_p = f"p.{ref_aa}{codon_number}del" if ref_aa else f"p.{codon_number}del"
            else:
                end_codon_num = codon_number + n_codons - 1
                hgvs_p = (
                    f"p.{ref_aa}{codon_number}_{end_codon_num}del"
                    if ref_aa
                    else f"p.{codon_number}_{end_codon_num}del"
                )
        return {
            "ref_pos": pos,
            "region_name": region["name"],
            "region_type": region["type"],
            "strand": strand,
            "frame": frame,
            "coding_pos": coding_pos,
            "codon_number": codon_number,
            "codon_position": codon_position,
            "ref_codon": ref_codon,
            "alt_codon": "",
            "ref_aa": ref_aa,
            "alt_aa": "",
            "ref_aa1": ref_aa1,
            "alt_aa1": "",
            "hgvs_c": hgvs_c,
            "hgvs_p": hgvs_p,
            "consequence": consequence,
        }

    if kind == "INS":
        ins_coding = reverse_complement(val) if strand == "-" else val
        if strand == "-" and coding_pos > 1:
            hgvs_c = f"c.{coding_pos - 1}_{coding_pos}ins{ins_coding}"
        else:
            hgvs_c = f"c.{coding_pos}_{coding_pos + 1}ins{ins_coding}"
        if length % 3 != 0:
            consequence = "Frameshift"
            hgvs_p = f"p.{ref_aa}{codon_number}fs" if ref_aa else f"p.{codon_number}fs"
        else:
            consequence = "Inframe_Ins"
            ins_aa_parts = [
                translate_codon(ins_coding[i : i + 3])[0]
                for i in range(0, len(ins_coding), 3)
            ]
            ins_aa_str = "".join(ins_aa_parts)
            hgvs_p = (
                f"p.{ref_aa}{codon_number}ins{ins_aa_str}"
                if ref_aa
                else f"p.{codon_number}ins{ins_aa_str}"
            )
        return {
            "ref_pos": pos,
            "region_name": region["name"],
            "region_type": region["type"],
            "strand": strand,
            "frame": frame,
            "coding_pos": coding_pos,
            "codon_number": codon_number,
            "codon_position": codon_position,
            "ref_codon": ref_codon,
            "alt_codon": "",
            "ref_aa": ref_aa,
            "alt_aa": "",
            "ref_aa1": ref_aa1,
            "alt_aa1": "",
            "hgvs_c": hgvs_c,
            "hgvs_p": hgvs_p,
            "consequence": consequence,
        }

    # SNP inside coding sequence
    if kind != "SNP" or not ref_codon:
        return {
            "ref_pos": pos,
            "region_name": region["name"],
            "region_type": region["type"],
            "strand": strand,
            "frame": frame,
            "coding_pos": coding_pos,
            "codon_number": codon_number,
            "codon_position": codon_position,
            "ref_codon": ref_codon,
            "alt_codon": "",
            "ref_aa": ref_aa,
            "alt_aa": "",
            "ref_aa1": ref_aa1,
            "alt_aa1": "",
            "hgvs_c": "",
            "hgvs_p": "",
            "consequence": "Non_Coding",
        }

    ref_base_coding = reverse_complement(ref_u) if strand == "-" else ref_u
    alt_base_coding = reverse_complement(val) if strand == "-" else val
    alt_codon_chars = list(ref_codon)
    alt_codon_chars[codon_pos0] = alt_base_coding
    alt_codon = "".join(alt_codon_chars)
    alt_aa, alt_aa1 = translate_codon(alt_codon)

    hgvs_c = f"c.{coding_pos}{ref_base_coding}>{alt_base_coding}"

    if codon_number == 1 and ref_codon == "ATG" and alt_aa1 != "M":
        consequence = "Start_Lost"
        hgvs_p = "p.Met1?"
    elif ref_aa1 == "*" and alt_aa1 != "*":
        consequence = "Stop_Lost"
        hgvs_p = f"p.Ter{codon_number}{alt_aa}ext*?"
    elif ref_aa1 != "*" and alt_aa1 == "*":
        consequence = "Nonsense"
        hgvs_p = f"p.{ref_aa}{codon_number}*"
    elif ref_aa1 == alt_aa1:
        consequence = "Synonymous"
        hgvs_p = f"p.{ref_aa}{codon_number}="
    else:
        consequence = "Missense"
        hgvs_p = f"p.{ref_aa}{codon_number}{alt_aa}"

    return {
        "ref_pos": pos,
        "region_name": region["name"],
        "region_type": region["type"],
        "strand": strand,
        "frame": frame,
        "coding_pos": coding_pos,
        "codon_number": codon_number,
        "codon_position": codon_position,
        "ref_codon": ref_codon,
        "alt_codon": alt_codon,
        "ref_aa": ref_aa,
        "alt_aa": alt_aa,
        "ref_aa1": ref_aa1,
        "alt_aa1": alt_aa1,
        "hgvs_c": hgvs_c,
        "hgvs_p": hgvs_p,
        "consequence": consequence,
    }


def _primary_alt_call_for_position(matrix: SNPMatrix, pos: int, ref_base: str) -> str:
    """Determine the most frequent alternate allele (base or indel) at `pos`."""
    pos_calls = matrix.calls.get(pos, {})
    counts: Dict[str, int] = {}
    class_rank: Dict[str, int] = {}
    rank_order = {"HOM_ALT": 0, "HET": 1, "INDEL": 2}

    for sname in matrix.sample_names:
        vc = pos_calls.get(sname)
        if vc is None or vc.genotype_class not in ("HOM_ALT", "HET", "INDEL"):
            continue
        raw_call = (vc.call or "").strip().upper()
        if not raw_call:
            continue
        if vc.genotype_class == "HET":
            kind, resolved, _ = _resolve_alt_allele(ref_base, raw_call)
            allele_key = resolved if kind == "SNP" and resolved else raw_call
        else:
            allele_key = raw_call
        counts[allele_key] = counts.get(allele_key, 0) + 1
        cur_rank = rank_order[vc.genotype_class]
        if allele_key not in class_rank or cur_rank < class_rank[allele_key]:
            class_rank[allele_key] = cur_rank

    if not counts:
        return ref_base

    best_allele = sorted(
        counts.items(),
        key=lambda kv: (-kv[1], class_rank.get(kv[0], 9), kv[0]),
    )[0][0]
    return best_allele


def annotate_matrix(
    matrix: SNPMatrix,
    regions: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Dict[str, Any]]:
    """Annotate all variant positions in `matrix` against `regions`.

    Returns a JSON-serializable dict keyed by `str(ref_pos)`.
    Returns `{}` when `regions` is `None` or empty.
    """
    if not regions:
        return {}

    annotations: Dict[str, Dict[str, Any]] = {}
    for pos in matrix.positions:
        ref_base = matrix.ref_bases.get(
            pos,
            matrix.ref_sequence[pos - 1] if 1 <= pos <= len(matrix.ref_sequence) else "N",
        )
        alt_call = _primary_alt_call_for_position(matrix, pos, ref_base)
        annotations[str(pos)] = annotate_variant(
            ref_seq=matrix.ref_sequence,
            ref_pos=pos,
            ref_base=ref_base,
            alt_call=alt_call,
            regions=regions,
        )
    return annotations


def build_coding_annotations_table(
    coding_annotations: Dict[str, Dict[str, Any]],
    matrix: SNPMatrix,
) -> Tuple[List[str], List[List[Any]]]:
    """Build tabular headers and rows for CSV/XLSX export of coding annotations."""
    headers: List[str] = [
        "Ref_Pos",
        "Ref_Base",
        "Region_Name",
        "Region_Type",
        "Strand",
        "Frame",
        "Coding_Pos",
        "Codon_Number",
        "Codon_Pos",
        "Ref_Codon",
        "Alt_Codon",
        "Ref_AA",
        "Alt_AA",
        "HGVS_c",
        "HGVS_p",
        "Consequence",
    ]
    rows: List[List[Any]] = []
    for pos in matrix.positions:
        ann = coding_annotations.get(str(pos))
        if ann is None:
            continue
        ref_base = matrix.ref_bases.get(
            pos,
            matrix.ref_sequence[pos - 1] if 1 <= pos <= len(matrix.ref_sequence) else "N",
        )
        rows.append(
            [
                int(pos),
                ref_base,
                ann.get("region_name", ""),
                ann.get("region_type", ""),
                ann.get("strand", "+"),
                int(ann.get("frame", 1)),
                ann["coding_pos"] if ann.get("coding_pos") is not None else "",
                ann["codon_number"] if ann.get("codon_number") is not None else "",
                ann["codon_position"] if ann.get("codon_position") is not None else "",
                ann.get("ref_codon", ""),
                ann.get("alt_codon", ""),
                ann.get("ref_aa", ""),
                ann.get("alt_aa", ""),
                ann.get("hgvs_c", ""),
                ann.get("hgvs_p", ""),
                ann.get("consequence", ""),
            ]
        )
    return headers, rows
