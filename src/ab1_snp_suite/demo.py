"""Built-in synthetic ABIF (.ab1) demo dataset generator (pure Python stdlib)."""

from __future__ import annotations

import math
import random
import struct
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .abif import reverse_complement

_CANONICAL_BASES = ("A", "C", "G", "T")


def _build_demo_reference() -> str:
    """Build a deterministic 320 bp synthetic gene reference with an 8-bp Poly-G tract."""
    rng = random.Random(20260409)
    chars: List[str] = []
    # Avoid accidental homopolymers > 3 bp outside our intentional Poly-G tract
    for _ in range(320):
        candidates = list(_CANONICAL_BASES)
        if len(chars) >= 3 and chars[-1] == chars[-2] == chars[-3]:
            candidates.remove(chars[-1])
        chars.append(rng.choice(candidates))

    # Pin exact known reference bases at demo variant loci:
    # Locus A (pos 75, 0-based 74, Exon 1): G -> A (ALL_3_GENOTYPES)
    chars[74] = "G"
    # Locus B (pos 155, 0-based 154, Intron 1): C -> T (HOM_ALT)
    chars[154] = "C"
    # Poly-G 8-bp tract (pos 241..248, 0-based 240..247, Exon 2) flanked by C and T
    chars[239] = "C"
    for idx in range(240, 248):
        chars[idx] = "G"
    chars[248] = "T"
    return "".join(chars)


DEMO_REF_NAME = "DEMO_GENE_EX1_EX2"
DEMO_REF_SEQUENCE = _build_demo_reference()


def build_demo_ab1_bytes(
    sequence: str,
    qualities: Sequence[int],
    *,
    sample_name: str = "Demo_Sample",
    fwo: str = "GATC",
    het_peaks: Optional[Dict[int, Tuple[str, float]]] = None,
    spacing: int = 12,
    sigma: float = 2.0,
    peak_height: int = 1200,
    baseline: int = 12,
) -> bytes:
    """Generate spec-compliant ABIF v1.01 binary `.ab1` bytes with Gaussian trace peaks.

    Args:
        sequence: Basecalled nucleotide sequence (uppercase).
        qualities: Per-base Phred scores (same length as `sequence`).
        sample_name: Sample name written to `SMPL` #1.
        fwo: 4-character dye channel order for `DATA` 9–12 (default `"GATC"`).
        het_peaks: Optional mapping `base_index -> (secondary_base, ratio)` to add
            co-centered overlapping heterozygous Gaussian peaks.
        spacing: Trace points between adjacent base peaks.
        sigma: Gaussian peak standard deviation in trace points.
        peak_height: Primary peak intensity above baseline.
        baseline: Flat background intensity in each channel.
    """
    seq = sequence.upper()
    n = len(seq)
    if len(qualities) != n:
        raise ValueError("qualities must have the same length as sequence.")
    fwo_clean = fwo.upper()
    if len(fwo_clean) != 4 or set(fwo_clean) != set(_CANONICAL_BASES):
        raise ValueError(f"Invalid FWO order: {fwo!r}")

    het_map = het_peaks or {}
    lead_pad = spacing * 2
    trace_len = n * spacing + lead_pad * 2
    peak_locations = [lead_pad + i * spacing for i in range(n)]

    channels: Dict[str, List[int]] = {b: [baseline] * trace_len for b in _CANONICAL_BASES}
    half_span = max(4, int(math.ceil(3.0 * sigma)))
    inv_2sig2 = 0.5 / (sigma * sigma)

    for i, base in enumerate(seq):
        cx = peak_locations[i]
        q_scale = 0.35 if qualities[i] < 15 else 1.0
        amp = peak_height * q_scale
        sec = het_map.get(i)

        lo = max(0, cx - half_span)
        hi = min(trace_len, cx + half_span + 1)
        for x in range(lo, hi):
            dx = x - cx
            g = math.exp(-dx * dx * inv_2sig2)
            if base in channels:
                channels[base][x] += int(round(amp * g))
            else:
                # Low noisy signal for 'N'
                noise_amp = int(round(amp * 0.25 * g))
                for cb in _CANONICAL_BASES:
                    channels[cb][x] += noise_amp
            if sec is not None:
                sec_base, ratio = sec
                if sec_base in channels and ratio > 0:
                    channels[sec_base][x] += int(round(amp * ratio * g))

    entries: List[Tuple[bytes, int, int, int, int, bytes]] = []

    def add_entry(
        tag: str,
        num: int,
        elem_type: int,
        elem_size: int,
        num_elems: int,
        raw: bytes,
    ) -> None:
        entries.append((tag.encode("ascii"), num, elem_type, elem_size, num_elems, raw))

    # Filter wheel order (inline 4 bytes)
    add_entry("FWO_", 1, 2, 1, 4, fwo_clean.encode("ascii"))

    # Trace channels DATA 9..12 (signed 16-bit big-endian)
    for offset, base in enumerate(fwo_clean):
        clamped = [max(-32768, min(32767, v)) for v in channels[base]]
        raw_chan = struct.pack(f">{trace_len}h", *clamped)
        add_entry("DATA", 9 + offset, 4, 2, trace_len, raw_chan)

    # Basecalls (PBAS 1 & 2)
    pbas_raw = seq.encode("ascii")
    add_entry("PBAS", 1, 2, 1, n, pbas_raw)
    add_entry("PBAS", 2, 2, 1, n, pbas_raw)

    # Phred qualities (PCON 1 & 2, 1-byte unsigned)
    pcon_raw = bytes(max(0, min(99, int(q))) for q in qualities)
    add_entry("PCON", 1, 2, 1, n, pcon_raw)
    add_entry("PCON", 2, 2, 1, n, pcon_raw)

    # Peak locations (PLOC 1 & 2, signed int16 big-endian)
    ploc_raw = struct.pack(f">{n}h", *peak_locations)
    add_entry("PLOC", 1, 4, 2, n, ploc_raw)
    add_entry("PLOC", 2, 4, 2, n, ploc_raw)

    # Sample name (SMPL 1, Pascal string)
    smpl_bytes = sample_name.encode("utf-8")[:250]
    smpl_pstr = bytes([len(smpl_bytes)]) + smpl_bytes
    add_entry("SMPL", 1, 18, 1, len(smpl_pstr), smpl_pstr)

    # Assemble ABIF v1.01 binary layout
    header_size = 128
    body = bytearray()
    dir_bytes = bytearray()

    for tag, num, elem_type, elem_size, num_elems, raw in entries:
        data_size = len(raw)
        if data_size <= 4:
            padded = raw + b"\x00" * (4 - data_size)
            data_offset = struct.unpack(">i", padded)[0]
        else:
            data_offset = header_size + len(body)
            body.extend(raw)
        dir_bytes.extend(
            struct.pack(
                ">4sihhiiii",
                tag,
                num,
                elem_type,
                elem_size,
                num_elems,
                data_size,
                data_offset,
                0,
            )
        )

    dir_offset = header_size + len(body)
    header = bytearray(header_size)
    header[0:4] = b"ABIF"
    struct.pack_into(">H", header, 4, 101)
    struct.pack_into(
        ">4sihhiiii",
        header,
        6,
        b"tdir",
        1,
        1023,
        28,
        len(entries),
        len(dir_bytes),
        dir_offset,
        0,
    )
    return bytes(header) + bytes(body) + bytes(dir_bytes)


def _make_sample_read(
    ref_seq: str,
    *,
    sample_name: str,
    reverse: bool = False,
    substitutions: Optional[Dict[int, str]] = None,
    het_loci: Optional[Dict[int, Tuple[str, float]]] = None,
    delete_1based_pos: Optional[int] = None,
    fwo: str = "GATC",
) -> bytes:
    """Create a realistic trimmed-ready synthetic Sanger `.ab1` read from `ref_seq`."""
    subs = substitutions or {}
    hets = het_loci or {}

    core_bases: List[str] = []
    core_hets: Dict[int, Tuple[str, float]] = {}

    for pos1, base in enumerate(ref_seq, start=1):
        if delete_1based_pos is not None and pos1 == delete_1based_pos:
            continue
        cur_idx = len(core_bases)
        called = subs.get(pos1, base)
        core_bases.append(called)
        if pos1 in hets:
            core_hets[cur_idx] = hets[pos1]

    core_seq = "".join(core_bases)
    core_len = len(core_seq)

    if reverse:
        oriented_seq = reverse_complement(core_seq)
        oriented_hets: Dict[int, Tuple[str, float]] = {}
        for idx, (sec_base, ratio) in core_hets.items():
            rc_idx = core_len - 1 - idx
            oriented_hets[rc_idx] = (reverse_complement(sec_base), ratio)
    else:
        oriented_seq = core_seq
        oriented_hets = dict(core_hets)

    # Add realistic low-quality 5' and 3' sequencing ends (trimmed by Mott algorithm)
    flank5 = "ACGTNACGTN"
    flank3 = "NTGCANTGCA"
    full_seq = flank5 + oriented_seq + flank3
    full_quals = [6] * len(flank5) + [42] * core_len + [6] * len(flank3)
    shifted_hets = {idx + len(flank5): val for idx, val in oriented_hets.items()}

    return build_demo_ab1_bytes(
        full_seq,
        full_quals,
        sample_name=sample_name,
        fwo=fwo,
        het_peaks=shifted_hets,
    )


def create_demo_dataset_bytes() -> Dict[str, Any]:
    """Return a self-contained synthetic 6-sample Sanger demo dataset in memory.

    Showcases:
      - Locus A (`pos 75`, Exon 1, `G->A`): all 3 Mendelian genotypes (`G/G`, `A/G`, `A/A`)
        including both forward (`+`) and reverse-complement (`-`) heterozygous reads.
      - Locus B (`pos 155`, Intron 1, `C->T`): Homozygous Alt SNP (`C/C` vs `T/T`).
      - Poly-G 8-bp tract (`pos 241..248`, Exon 2): 1-bp deletion (`8G -> 7G`) in 3 samples.
      - Pre-annotated Exon 1 / Intron 1 / Exon 2 region tracks in `ui_state`.
    """
    ref = DEMO_REF_SEQUENCE
    ref_fasta_bytes = f">{DEMO_REF_NAME}\n{ref}\n".encode("utf-8")

    ab1_files: List[Tuple[str, bytes]] = [
        (
            "Demo_01_WT_F.ab1",
            _make_sample_read(ref, sample_name="Demo_01_WT_F", reverse=False),
        ),
        (
            "Demo_02_Het_F.ab1",
            _make_sample_read(
                ref,
                sample_name="Demo_02_Het_F",
                reverse=False,
                substitutions={155: "T"},
                het_loci={75: ("A", 0.50)},
            ),
        ),
        (
            "Demo_03_HomAlt_F.ab1",
            _make_sample_read(
                ref,
                sample_name="Demo_03_HomAlt_F",
                reverse=False,
                substitutions={75: "A", 155: "T"},
            ),
        ),
        (
            "Demo_04_RevHet_R.ab1",
            _make_sample_read(
                ref,
                sample_name="Demo_04_RevHet_R",
                reverse=True,
                het_loci={75: ("A", 0.48)},
                delete_1based_pos=241,
            ),
        ),
        (
            "Demo_05_Del_R.ab1",
            _make_sample_read(
                ref,
                sample_name="Demo_05_Del_R",
                reverse=True,
                substitutions={155: "T"},
                delete_1based_pos=241,
            ),
        ),
        (
            "Demo_06_WT_R.ab1",
            _make_sample_read(
                ref,
                sample_name="Demo_06_WT_R",
                reverse=True,
                delete_1based_pos=241,
            ),
        ),
    ]

    ui_state: Dict[str, Any] = {
        "coord_mode": "ref",
        "regions": [
            {
                "id": "reg_exon1",
                "name": "Exon 1",
                "type": "Exon",
                "start": 1,
                "end": 110,
                "startNum": 1,
                "frame": 1,
                "strand": "+",
            },
            {
                "id": "reg_intron1",
                "name": "Intron 1",
                "type": "Intron",
                "start": 111,
                "end": 195,
                "startNum": 1,
            },
            {
                "id": "reg_exon2",
                "name": "Exon 2",
                "type": "Exon",
                "start": 196,
                "end": 320,
                "startNum": 1,
                "frame": 1,
                "strand": "+",
            },
        ],
        "active_region_id": "",
        "filter_by_region": False,
    }

    return {
        "name": "Demo_Sanger_Panel",
        "description": (
            "Built-in synthetic 6-sample Sanger demo "
            "(3-genotype SNP, RC Het, Fixed Hom-SNP, Poly-G Indel, Exon/Intron regions)"
        ),
        "ref_name": DEMO_REF_NAME,
        "ref_fasta_bytes": ref_fasta_bytes,
        "ab1_files": ab1_files,
        "ui_state": ui_state,
    }
