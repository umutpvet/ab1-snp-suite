"""Pure-Python ABIF (.ab1) binary parser, Mott quality trimmer, and trace utilities."""

from __future__ import annotations

from pathlib import Path
import struct
from typing import Any, Dict, List, Optional, Tuple, Union

from .models import TraceData

# Full IUPAC nucleotide complement mapping (forward <-> reverse complement).
IUPAC_COMPLEMENT = str.maketrans(
    "ACGTURYSWKMBDHVNacgturyswkmbdhvn-",
    "TGCAAYRSWMKVHDBNtgcaayrswmkvhdbn-",
)

_ABIF_MAGIC = b"ABIF"
_DIR_ENTRY_STRUCT = struct.Struct(">4sihhiiii")
_DIR_ENTRY_SIZE = 28


def reverse_complement(seq: str) -> str:
    """Return the reverse complement of a nucleotide sequence (IUPAC-aware)."""
    return seq.translate(IUPAC_COMPLEMENT)[::-1]


def mott_trim(qualities: List[int], error_prob: float = 0.05) -> Tuple[int, int]:
    """Compute Mott's modified quality-trimming interval `[trim_start, trim_end)`.

    Uses Kadane's maximum-subarray scan over per-base scores
    `error_prob - 10 ** (-Q / 10)`.

    Args:
        qualities: List of per-base Phred quality scores.
        error_prob: Maximum allowed per-base error probability (default 0.05, Q~13).

    Returns:
        Tuple `(trim_start, trim_end)` as a 0-based half-open slice.
        Returns `(0, 0)` if `qualities` is empty or no positive-scoring segment exists.
    """
    if not qualities:
        return (0, 0)

    cur_score = 0.0
    cur_start = 0
    best_score = 0.0
    best_start = 0
    best_end = 0

    for i, q in enumerate(qualities):
        q_val = q if q > 0 else 0
        p_err = 10.0 ** (-q_val / 10.0)
        cur_score += error_prob - p_err
        if cur_score <= 0.0:
            cur_score = 0.0
            cur_start = i + 1
        elif cur_score > best_score:
            best_score = cur_score
            best_start = cur_start
            best_end = i + 1

    if best_score <= 0.0:
        return (0, 0)
    return (best_start, best_end)


def reverse_complement_trace(trace: TraceData) -> TraceData:
    """Return a new TraceData reverse-complemented across sequence, qualities, peaks, and channels.

    - Sequence is reverse-complemented (IUPAC-aware).
    - Qualities are reversed.
    - Trace channels are reversed and swapped: A <-> T, C <-> G.
    - Peak locations are remapped as `(trace_len - 1 - loc)` in reversed order.
    - `trim_start` and `trim_end` are remapped to the reversed sequence coordinates.
    """
    n_bases = len(trace.sequence)
    rc_seq = reverse_complement(trace.sequence)
    rc_qualities = list(reversed(trace.qualities))

    chan_a = trace.channels.get("A", [])
    chan_c = trace.channels.get("C", [])
    chan_g = trace.channels.get("G", [])
    chan_t = trace.channels.get("T", [])
    trace_len = max(len(chan_a), len(chan_c), len(chan_g), len(chan_t), 0)

    rc_channels: Dict[str, List[int]] = {
        "A": list(reversed(chan_t)),
        "T": list(reversed(chan_a)),
        "C": list(reversed(chan_g)),
        "G": list(reversed(chan_c)),
    }

    if trace_len > 0:
        max_idx = trace_len - 1
        rc_peaks = [
            max(0, min(max_idx, max_idx - loc))
            for loc in reversed(trace.peak_locations)
        ]
    else:
        rc_peaks = [0] * len(trace.peak_locations)

    if 0 <= trace.trim_start < trace.trim_end <= n_bases:
        rc_trim_start = n_bases - trace.trim_end
        rc_trim_end = n_bases - trace.trim_start
    else:
        rc_trim_start = 0
        rc_trim_end = 0

    new_meta = dict(trace.metadata)
    new_meta["reverse_complemented"] = not bool(
        trace.metadata.get("reverse_complemented", False)
    )

    return TraceData(
        sample_name=trace.sample_name,
        file_path=trace.file_path,
        sequence=rc_seq,
        qualities=rc_qualities,
        peak_locations=rc_peaks,
        channels=rc_channels,
        trim_start=rc_trim_start,
        trim_end=rc_trim_end,
        metadata=new_meta,
    )


def _extract_entry_bytes(
    data: bytes,
    entry_offset: int,
    data_size: int,
    data_offset: int,
) -> bytes:
    """Extract raw payload bytes for an ABIF directory entry.

    Per the ABIF v1.01 spec, payloads of 4 bytes or fewer are stored inline
    in the 4-byte `dataoffset` field (bytes 20..24 of the 28-byte entry).
    """
    if data_size <= 0:
        return b""
    if data_size <= 4:
        return data[entry_offset + 20 : entry_offset + 20 + data_size]
    if data_offset < 0 or data_offset + data_size > len(data):
        raise ValueError(
            f"ABIF entry out of bounds: offset={data_offset}, size={data_size}, file_len={len(data)}"
        )
    return data[data_offset : data_offset + data_size]


def _decode_int_array(
    raw: bytes,
    elem_type: int,
    elem_size: int,
    num_elems: int,
    unsigned_bytes_for_char: bool = False,
) -> List[int]:
    """Decode a big-endian numeric array from an ABIF tag payload."""
    if not raw or num_elems <= 0:
        return []

    if elem_size == 1 or elem_type in (1, 2, 13):
        count = min(num_elems, len(raw))
        if elem_type == 1 or elem_type == 13 or unsigned_bytes_for_char:
            return list(raw[:count])
        return list(struct.unpack(f">{count}b", raw[:count]))

    if elem_size == 2 or elem_type in (3, 4):
        count = min(num_elems, len(raw) // 2)
        fmt = f">{count}H" if elem_type == 3 else f">{count}h"
        return list(struct.unpack(fmt, raw[: count * 2]))

    if elem_size == 4 or elem_type == 5:
        count = min(num_elems, len(raw) // 4)
        return list(struct.unpack(f">{count}i", raw[: count * 4]))

    raise ValueError(f"Unsupported ABIF integer element type={elem_type}, size={elem_size}")


def _decode_string(raw: bytes, elem_type: int) -> str:
    """Decode an ABIF pString (type 18), cString (type 19), or char array (type 2)."""
    if not raw:
        return ""
    if elem_type == 18:
        # Pascal string: first byte is string length
        length = raw[0]
        payload = raw[1 : 1 + length]
    elif elem_type == 19:
        # Null-terminated C string
        nul = raw.find(b"\x00")
        payload = raw[:nul] if nul != -1 else raw
    else:
        payload = raw.rstrip(b"\x00")
    return payload.decode("utf-8", errors="replace").strip()


def parse_ab1_bytes(
    data: bytes,
    file_path: str = "",
    trim_error_prob: float = 0.05,
) -> TraceData:
    """Parse raw bytes of an ABIF (.ab1) file into a `TraceData` object."""
    if len(data) < 34:
        raise ValueError(f"File too short to be a valid ABIF file ({len(data)} bytes)")
    if data[:4] != _ABIF_MAGIC:
        raise ValueError(f"Invalid ABIF magic header: {data[:4]!r}")

    version = struct.unpack_from(">H", data, 4)[0]
    (
        _root_tag,
        _root_num,
        _root_type,
        _root_elem_size,
        num_entries,
        _root_data_size,
        dir_offset,
        _root_handle,
    ) = _DIR_ENTRY_STRUCT.unpack_from(data, 6)

    if num_entries < 0 or dir_offset < 0 or dir_offset + num_entries * _DIR_ENTRY_SIZE > len(data):
        raise ValueError(
            f"Invalid ABIF directory table: offset={dir_offset}, entries={num_entries}"
        )

    # Index all directory entries by (tag_name, tag_number)
    entries: Dict[Tuple[str, int], Tuple[int, int, int, bytes]] = {}
    for idx in range(num_entries):
        entry_off = dir_offset + idx * _DIR_ENTRY_SIZE
        (
            raw_tag,
            tag_num,
            elem_type,
            elem_size,
            num_elems,
            data_size,
            data_offset,
            _handle,
        ) = _DIR_ENTRY_STRUCT.unpack_from(data, entry_off)
        tag_name = raw_tag.decode("latin-1")
        payload = _extract_entry_bytes(data, entry_off, data_size, data_offset)
        entries[(tag_name, tag_num)] = (elem_type, elem_size, num_elems, payload)

    # 1. Filter Wheel Order (FWO_ #1): maps DATA 9, 10, 11, 12 -> base letters
    fwo = "GATC"
    if ("FWO_", 1) in entries:
        _, _, _, raw_fwo = entries[("FWO_", 1)]
        decoded_fwo = raw_fwo.decode("latin-1").strip("\x00 ").upper()
        if len(decoded_fwo) == 4 and set(decoded_fwo) == {"A", "C", "G", "T"}:
            fwo = decoded_fwo

    # 2. Trace channels (DATA 9, 10, 11, 12)
    channels: Dict[str, List[int]] = {"A": [], "C": [], "G": [], "T": []}
    for offset, base in enumerate(fwo):
        key = ("DATA", 9 + offset)
        if key in entries:
            elem_type, elem_size, num_elems, raw_chan = entries[key]
            channels[base] = _decode_int_array(raw_chan, elem_type, elem_size, num_elems)

    trace_len = max((len(v) for v in channels.values()), default=0)

    # 3. Base calls (PBAS #1 preferred, fallback to PBAS #2)
    sequence = ""
    for tag_num in (1, 2):
        if ("PBAS", tag_num) in entries:
            _, _, _, raw_seq = entries[("PBAS", tag_num)]
            seq_candidate = raw_seq.decode("latin-1").replace("\x00", "").strip().upper()
            if seq_candidate:
                sequence = seq_candidate
                break

    # 4. Phred quality scores (PCON #1 preferred, fallback to PCON #2)
    qualities: List[int] = []
    missing_pcon = False
    for tag_num in (1, 2):
        if ("PCON", tag_num) in entries:
            elem_type, elem_size, num_elems, raw_q = entries[("PCON", tag_num)]
            q_candidate = _decode_int_array(
                raw_q,
                elem_type,
                elem_size,
                num_elems,
                unsigned_bytes_for_char=True,
            )
            if q_candidate:
                qualities = [max(0, int(q)) for q in q_candidate]
                break

    if not qualities and sequence:
        # Graceful fallback when optional PCON tag is absent
        missing_pcon = True
        qualities = [20] * len(sequence)
    elif len(qualities) < len(sequence):
        qualities.extend([0] * (len(sequence) - len(qualities)))
    elif len(qualities) > len(sequence):
        qualities = qualities[: len(sequence)]

    # 5. Peak locations (PLOC #1 preferred, fallback to PLOC #2)
    peak_locations: List[int] = []
    for tag_num in (1, 2):
        if ("PLOC", tag_num) in entries:
            elem_type, elem_size, num_elems, raw_ploc = entries[("PLOC", tag_num)]
            ploc_candidate = _decode_int_array(raw_ploc, elem_type, elem_size, num_elems)
            if ploc_candidate:
                peak_locations = [max(0, int(p)) for p in ploc_candidate]
                break

    if not peak_locations and sequence:
        if trace_len > 0 and len(sequence) > 1:
            step = (trace_len - 1) / float(len(sequence) - 1)
            peak_locations = [int(round(i * step)) for i in range(len(sequence))]
        else:
            peak_locations = [0] * len(sequence)
    elif len(peak_locations) < len(sequence):
        last_loc = peak_locations[-1] if peak_locations else 0
        peak_locations.extend([last_loc] * (len(sequence) - len(peak_locations)))
    elif len(peak_locations) > len(sequence):
        peak_locations = peak_locations[: len(sequence)]

    if trace_len > 0:
        max_trace_idx = trace_len - 1
        peak_locations = [min(max_trace_idx, max(0, p)) for p in peak_locations]

    # 6. Sample name (SMPL #1, fallback to filename stem)
    sample_name = ""
    if ("SMPL", 1) in entries:
        elem_type, _, _, raw_smpl = entries[("SMPL", 1)]
        sample_name = _decode_string(raw_smpl, elem_type)
    if not sample_name:
        sample_name = Path(file_path).stem if file_path else "unknown_sample"

    # 7. Mott quality trimming
    trim_start, trim_end = mott_trim(qualities, error_prob=trim_error_prob)

    # 8. Optional metadata tags
    metadata: Dict[str, Any] = {
        "abif_version": version,
        "fwo": fwo,
        "trace_length": trace_len,
        "reverse_complemented": False,
    }
    if missing_pcon:
        metadata["missing_pcon"] = True

    for meta_key, tag_key in (
        ("machine", ("MCHN", 1)),
        ("dye_set", ("DySN", 1)),
        ("run_name", ("RunN", 1)),
        ("lane", ("LANE", 1)),
    ):
        if tag_key in entries:
            e_type, e_size, n_elems, raw_val = entries[tag_key]
            if e_type in (2, 18, 19):
                val = _decode_string(raw_val, e_type)
                if val:
                    metadata[meta_key] = val
            elif e_type in (1, 3, 4, 5):
                arr = _decode_int_array(raw_val, e_type, e_size, n_elems)
                if arr:
                    metadata[meta_key] = arr[0] if len(arr) == 1 else arr

    return TraceData(
        sample_name=sample_name,
        file_path=str(file_path),
        sequence=sequence,
        qualities=qualities,
        peak_locations=peak_locations,
        channels=channels,
        trim_start=trim_start,
        trim_end=trim_end,
        metadata=metadata,
    )


def read_ab1(path: Union[str, Path], trim_error_prob: float = 0.05) -> TraceData:
    """Read and parse an ABIF (.ab1) file from disk."""
    p = Path(path)
    data = p.read_bytes()
    return parse_ab1_bytes(data, file_path=str(p), trim_error_prob=trim_error_prob)
