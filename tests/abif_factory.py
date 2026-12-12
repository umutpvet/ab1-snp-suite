"""Pure-Python synthetic ABIF v1.01 (.ab1) binary writer for testing ab1-snp-suite."""

from __future__ import annotations

import math
import struct
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

COMPLEMENT = {
    "A": "T",
    "T": "A",
    "C": "G",
    "G": "C",
    "N": "N",
    "R": "Y",
    "Y": "R",
    "S": "S",
    "W": "W",
    "K": "M",
    "M": "K",
    "B": "V",
    "V": "B",
    "D": "H",
    "H": "D",
}

# Standard ABIF element types
ET_BYTE = 1      # uint8 (1 byte)
ET_CHAR = 2      # ASCII char (1 byte)
ET_WORD = 3      # uint16 (2 bytes)
ET_SHORT = 4     # int16 (2 bytes)
ET_LONG = 5      # int32 (4 bytes)
ET_PSTRING = 18  # Pascal string (1 byte length + chars)
ET_CSTRING = 19  # Null-terminated string


def revcomp(seq: str) -> str:
    return "".join(COMPLEMENT.get(b, "N") for b in reversed(seq.upper()))


def _pack_directory_entry(
    tag_name: bytes,
    tag_number: int,
    element_type: int,
    element_size: int,
    num_elements: int,
    data_size: int,
    data_offset_bytes: bytes,
) -> bytes:
    assert len(tag_name) == 4
    assert len(data_offset_bytes) == 4
    return (
        struct.pack(
            ">4sihhii",
            tag_name,
            tag_number,
            element_type,
            element_size,
            num_elements,
            data_size,
        )
        + data_offset_bytes
        + struct.pack(">i", 0)  # data_handle = 0
    )


def build_abif_bytes(
    sequence: str,
    qualities: Sequence[int],
    channels: Dict[str, Sequence[int]],
    peak_locations: Sequence[int],
    *,
    fwo: str = "GATC",
    sample_name: Optional[str] = "Sample_1",
    pcon_2byte: bool = False,
    data_uint16: bool = False,
    include_tag_2: bool = True,
    extra_entries: Optional[List[Tuple[bytes, int, int, int, int, bytes]]] = None,
) -> bytes:
    """Serialize trace data into a spec-compliant ABIF v1.01 binary blob.

    Tags written:
      - FWO_ 1 (4-char dye order, inline in data_offset)
      - DATA 9..12 (channel traces mapped according to fwo)
      - PBAS 1 (and optionally 2)
      - PCON 1 (and optionally 2)
      - PLOC 1 (and optionally 2)
      - SMPL 1 (if sample_name is not None)
    """
    if len(fwo) != 4 or set(fwo.upper()) != {"A", "C", "G", "T"}:
        raise ValueError(f"Invalid FWO_ order: {fwo!r}")
    fwo_upper = fwo.upper()

    seq_bytes = sequence.encode("ascii")
    n_bases = len(seq_bytes)
    if len(qualities) != n_bases:
        raise ValueError("qualities length must match sequence length")
    if len(peak_locations) != n_bases:
        raise ValueError("peak_locations length must match sequence length")

    # Collect entries as (tag_name, tag_number, elem_type, elem_size, num_elems, raw_bytes)
    raw_entries: List[Tuple[bytes, int, int, int, int, bytes]] = []

    # FWO_ 1: 4 ASCII chars (data_size == 4 -> stored inline in data_offset)
    raw_entries.append((b"FWO_", 1, ET_CHAR, 1, 4, fwo_upper.encode("ascii")))

    # DATA 9, 10, 11, 12 corresponding to fwo_upper[0..3]
    data_et = ET_WORD if data_uint16 else ET_SHORT
    data_fmt = ">H" if data_uint16 else ">h"
    for idx, base in enumerate(fwo_upper):
        trace_vals = channels[base]
        clamped = [
            max(0, min(65535 if data_uint16 else 32767, int(v)))
            for v in trace_vals
        ]
        payload = struct.pack(f">{len(clamped)}{data_fmt[1]}", *clamped)
        raw_entries.append((b"DATA", 9 + idx, data_et, 2, len(clamped), payload))

    # PBAS 1 (and 2)
    tag_nums = (1, 2) if include_tag_2 else (1,)
    for tnum in tag_nums:
        raw_entries.append((b"PBAS", tnum, ET_CHAR, 1, n_bases, seq_bytes))

    # PCON 1 (and 2)
    if pcon_2byte:
        pcon_payload = struct.pack(f">{n_bases}h", *[max(0, min(99, int(q))) for q in qualities])
        for tnum in tag_nums:
            raw_entries.append((b"PCON", tnum, ET_SHORT, 2, n_bases, pcon_payload))
    else:
        pcon_payload = struct.pack(f">{n_bases}B", *[max(0, min(99, int(q))) for q in qualities])
        for tnum in tag_nums:
            raw_entries.append((b"PCON", tnum, ET_BYTE, 1, n_bases, pcon_payload))

    # PLOC 1 (and 2)
    ploc_payload = struct.pack(f">{n_bases}h", *[int(p) for p in peak_locations])
    for tnum in tag_nums:
        raw_entries.append((b"PLOC", tnum, ET_SHORT, 2, n_bases, ploc_payload))

    # SMPL 1 (Pascal string: 1 byte length + utf-8 bytes)
    if sample_name is not None:
        smpl_raw = sample_name.encode("utf-8")[:255]
        pstr = bytes([len(smpl_raw)]) + smpl_raw
        raw_entries.append((b"SMPL", 1, ET_PSTRING, 1, len(pstr), pstr))

    if extra_entries:
        raw_entries.extend(extra_entries)

    # Layout:
    #   [0..127]    128-byte header
    #   [128..D-1]  data payloads for entries with data_size > 4
    #   [D..end]    directory entries (28 bytes each)
    header_size = 128
    data_chunks: List[bytes] = []
    dir_entries_bytes: List[bytes] = []
    current_offset = header_size

    for tag_name, tag_num, elem_type, elem_size, num_elems, payload in raw_entries:
        data_size = len(payload)
        if data_size <= 4:
            # Inline in data_offset, right-padded with NULs to 4 bytes
            offset_field = payload.ljust(4, b"\x00")
        else:
            offset_field = struct.pack(">i", current_offset)
            data_chunks.append(payload)
            current_offset += data_size
            # Align to even byte boundary for neatness
            if current_offset % 2 != 0:
                data_chunks.append(b"\x00")
                current_offset += 1

        dir_entries_bytes.append(
            _pack_directory_entry(
                tag_name=tag_name,
                tag_number=tag_num,
                element_type=elem_type,
                element_size=elem_size,
                num_elements=num_elems,
                data_size=data_size,
                data_offset_bytes=offset_field,
            )
        )

    dir_offset = current_offset
    num_dir_entries = len(dir_entries_bytes)
    tdir_entry = _pack_directory_entry(
        tag_name=b"tdir",
        tag_number=1,
        element_type=1023,
        element_size=28,
        num_elements=num_dir_entries,
        data_size=num_dir_entries * 28,
        data_offset_bytes=struct.pack(">i", dir_offset),
    )

    header = b"ABIF" + struct.pack(">h", 101) + tdir_entry
    header = header.ljust(header_size, b"\x00")

    return header + b"".join(data_chunks) + b"".join(dir_entries_bytes)


def synthesize_chromatogram(
    sequence: str,
    qualities: Sequence[int],
    *,
    het_peaks: Optional[Dict[int, Tuple[str, str, float]]] = None,
    step: int = 12,
    start_offset: int = 10,
    sigma: float = 2.0,
    primary_height: int = 2000,
    baseline: int = 10,
) -> Tuple[Dict[str, List[int]], List[int]]:
    """Generate realistic Gaussian trace channels and peak locations for a base sequence.

    het_peaks maps 0-based sequence index -> (primary_base, secondary_base, secondary_ratio).
    """
    het_peaks = het_peaks or {}
    n_bases = len(sequence)
    peak_locations = [start_offset + i * step for i in range(n_bases)]
    trace_len = start_offset + max(n_bases, 1) * step + 10

    channels_f: Dict[str, List[float]] = {
        b: [float(baseline) for _ in range(trace_len)] for b in "ACGT"
    }

    radius = int(math.ceil(4 * sigma))
    for i, base in enumerate(sequence.upper()):
        center = peak_locations[i]
        q = qualities[i] if i < len(qualities) else 40
        # Slight height modulation for very low quality bases, still well above baseline
        scale = 0.5 if q < 15 else 1.0
        p_height = primary_height * scale

        if i in het_peaks:
            b1, b2, sec_ratio = het_peaks[i]
            b1, b2 = b1.upper(), b2.upper()
            peaks_to_add = [(b1, p_height), (b2, p_height * sec_ratio)]
        elif base in "ACGT":
            peaks_to_add = [(base, p_height)]
        else:
            # Ambiguous or N base without explicit het_peaks -> small equal signal
            peaks_to_add = [(b, p_height * 0.25) for b in "ACGT"]

        x_lo = max(0, center - radius)
        x_hi = min(trace_len - 1, center + radius)
        for ch_base, amp in peaks_to_add:
            arr = channels_f[ch_base]
            for x in range(x_lo, x_hi + 1):
                dx = (x - center) / sigma
                arr[x] += amp * math.exp(-0.5 * dx * dx)

    channels: Dict[str, List[int]] = {
        b: [int(round(v)) for v in arr] for b, arr in channels_f.items()
    }
    return channels, peak_locations


def create_synthetic_ab1(
    out_path: str | Path,
    ref_seq: str,
    *,
    sample_name: Optional[str] = "Sample_WT",
    read_start_1based: int = 1,
    read_end_1based: Optional[int] = None,
    hom_snps: Optional[Dict[int, str]] = None,
    het_snps: Optional[Dict[int, Tuple[str, str, float]]] = None,
    deletions: Optional[Iterable[int]] = None,
    insertions: Optional[Dict[int, str]] = None,
    low_qual_positions: Optional[Dict[int, int]] = None,
    low_qual_5p: int = 0,
    low_qual_3p: int = 0,
    base_phred: int = 45,
    low_end_phred: int = 4,
    reverse_complement: bool = False,
    fwo: str = "GATC",
    pcon_2byte: bool = False,
    data_uint16: bool = False,
    include_tag_2: bool = True,
    step: int = 12,
    sigma: float = 2.0,
    primary_height: int = 2000,
) -> Path:
    """Create a realistic synthetic .ab1 file derived from a reference sequence.

    All genomic coordinates (`read_start_1based`, `read_end_1based`, `hom_snps`,
    `het_snps`, `deletions`, `insertions`, `low_qual_positions`) are specified in
    1-based forward reference coordinates, even when `reverse_complement=True`!
    """
    ref_upper = ref_seq.upper()
    if read_end_1based is None:
        read_end_1based = len(ref_upper)

    hom_snps = hom_snps or {}
    het_snps = het_snps or {}
    deletion_set = set(deletions or ())
    insertions = insertions or {}
    low_qual_positions = low_qual_positions or {}

    # 1. Build forward biological sequence, qualities, and het annotations
    fwd_bases: List[str] = []
    fwd_quals: List[int] = []
    fwd_hets: Dict[int, Tuple[str, str, float]] = {}

    for pos in range(read_start_1based, read_end_1based + 1):
        if pos not in deletion_set:
            q_idx = len(fwd_bases)
            ref_b = ref_upper[pos - 1]
            if pos in het_snps:
                b1, b2, ratio = het_snps[pos]
                fwd_bases.append(b1.upper())
                fwd_hets[q_idx] = (b1.upper(), b2.upper(), ratio)
            elif pos in hom_snps:
                fwd_bases.append(hom_snps[pos].upper())
            else:
                fwd_bases.append(ref_b)
            fwd_quals.append(low_qual_positions.get(pos, base_phred))

        if pos in insertions:
            for ins_b in insertions[pos].upper():
                fwd_bases.append(ins_b)
                fwd_quals.append(base_phred)

    # 2. If reverse_complement=True, convert to reverse-primer Sanger orientation
    #    BEFORE adding 5' and 3' low-quality Sanger read ends.
    if reverse_complement:
        n_core = len(fwd_bases)
        core_bases = [COMPLEMENT[b] for b in reversed(fwd_bases)]
        core_quals = list(reversed(fwd_quals))
        core_hets: Dict[int, Tuple[str, str, float]] = {}
        for idx, (b1, b2, ratio) in fwd_hets.items():
            rev_idx = n_core - 1 - idx
            core_hets[rev_idx] = (COMPLEMENT[b1], COMPLEMENT[b2], ratio)
    else:
        core_bases = fwd_bases
        core_quals = fwd_quals
        core_hets = fwd_hets

    # 3. Add low-quality 5' and 3' ends (classic Sanger primer/tail artifacts)
    #    Use deterministic non-matching filler bases so untrimmed alignment would degrade
    filler_pattern = "ACGT"
    prefix_bases = [filler_pattern[i % 4] for i in range(low_qual_5p)]
    prefix_quals = [low_end_phred] * low_qual_5p
    suffix_bases = [filler_pattern[(i + 2) % 4] for i in range(low_qual_3p)]
    suffix_quals = [low_end_phred] * low_qual_3p

    full_seq = "".join(prefix_bases + core_bases + suffix_bases)
    full_quals = prefix_quals + core_quals + suffix_quals
    shifted_hets = {idx + low_qual_5p: val for idx, val in core_hets.items()}

    # 4. Synthesize Gaussian chromatogram traces and peak locations
    channels, peak_locations = synthesize_chromatogram(
        full_seq,
        full_quals,
        het_peaks=shifted_hets,
        step=step,
        sigma=sigma,
        primary_height=primary_height,
    )

    # 5. Pack ABIF binary
    blob = build_abif_bytes(
        sequence=full_seq,
        qualities=full_quals,
        channels=channels,
        peak_locations=peak_locations,
        fwo=fwo,
        sample_name=sample_name,
        pcon_2byte=pcon_2byte,
        data_uint16=data_uint16,
        include_tag_2=include_tag_2,
    )

    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(blob)
    return out_path
