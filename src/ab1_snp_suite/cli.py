"""Command-line interface for ab1-snp-suite."""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
import webbrowser
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence

from . import __version__
from .annotation import parse_cds_spec
from .citation import format_apa, format_bibtex, format_cff, format_ris
from .exporter import (
    build_report_payload,
    export_csv,
    export_diploid_csv,
    export_tsv,
    export_variants_detailed_csv,
    export_xlsx,
)
from .models import SNPMatrix
from .viewer import render_html_report, serve_webapp


def discover_ab1_files(
    ab1_files: Optional[Sequence[str]] = None,
    ab1_dir: Optional[str] = None,
    recursive: bool = False,
) -> List[str]:
    """Collect and deduplicate .ab1 trace files from explicit paths and/or a directory.

    Directory scanning is non-recursive by default so nested trash/archive folders
    are skipped unless `recursive=True`.
    """
    found: List[Path] = []
    seen: set = set()

    def _scan_dir(directory: Path) -> None:
        iterator = sorted(directory.rglob("*")) if recursive else sorted(directory.iterdir())
        for child in iterator:
            if child.is_file() and child.suffix.lower() == ".ab1":
                res = child.resolve()
                if res not in seen:
                    seen.add(res)
                    found.append(child)

    if ab1_files:
        for raw in ab1_files:
            p = Path(raw)
            if p.is_dir():
                _scan_dir(p)
            elif p.is_file():
                res = p.resolve()
                if res not in seen:
                    seen.add(res)
                    found.append(p)
            else:
                raise FileNotFoundError(f"AB1 file not found: {raw}")

    if ab1_dir:
        d = Path(ab1_dir)
        if not d.is_dir():
            raise NotADirectoryError(f"AB1 directory not found: {ab1_dir}")
        _scan_dir(d)

    return [str(p) for p in found]


def _format_table(headers: Sequence[str], rows: Sequence[Sequence[str]]) -> str:
    widths = [len(h) for h in headers]
    for row in rows:
        for i, val in enumerate(row):
            if i < len(widths):
                widths[i] = max(widths[i], len(val))
    sep = "+-" + "-+-".join("-" * w for w in widths) + "-+"
    fmt = "| " + " | ".join(f"{{:<{w}}}" for w in widths) + " |"
    lines = [sep, fmt.format(*headers), sep]
    for row in rows:
        lines.append(fmt.format(*[row[i] if i < len(row) else "" for i in range(len(headers))]))
    lines.append(sep)
    return "\n".join(lines)


def _print_summary(matrix: SNPMatrix, out_dir: Path, written_files: Sequence[str]) -> None:
    print("")
    print(f"AB1 SNP Suite v{__version__} — Analysis Summary")
    print(f"Reference : {matrix.ref_name} ({len(matrix.ref_sequence)} bp)")
    print(f"Samples   : {len(matrix.samples)}")
    print(f"Variants  : {len(matrix.positions)} polymorphic / indel positions")
    print("")

    qc_headers = ["Sample", "Strand", "Span", "TrimLen", "Identity%", "MeanQ"]
    qc_rows: List[List[str]] = []
    for s in matrix.samples:
        span = f"{s.ref_start}-{s.ref_end}" if (s.ref_start > 0 and s.ref_end >= s.ref_start) else "unaligned"
        id_pct = s.identity * 100.0 if s.identity <= 1.0 else s.identity
        qc_rows.append(
            [
                s.sample_name,
                s.strand,
                span,
                str(s.trimmed_length),
                f"{id_pct:.2f}%",
                f"{s.mean_quality:.1f}",
            ]
        )
    print("Sample QC:")
    print(_format_table(qc_headers, qc_rows))
    print("")

    if matrix.positions:
        display_samples = matrix.sample_names[:8]
        extra = len(matrix.sample_names) - len(display_samples)
        mat_headers = ["Pos", "Ref", *display_samples]
        if extra > 0:
            mat_headers.append(f"+{extra} more")
        mat_rows: List[List[str]] = []
        for pos in matrix.positions[:25]:
            ref_b = matrix.ref_bases.get(pos, "N")
            pos_calls = matrix.calls.get(pos, {})
            row = [str(pos), ref_b]
            for sname in display_samples:
                vc = pos_calls.get(sname)
                if vc is None:
                    row.append(".")
                elif vc.genotype_class == "HET":
                    row.append(f"{vc.call}({vc.secondary_ratio:.2f})")
                else:
                    row.append(vc.call)
            if extra > 0:
                row.append("...")
            mat_rows.append(row)
        print("SNP Matrix Preview:")
        print(_format_table(mat_headers, mat_rows))
        if len(matrix.positions) > 25:
            print(f"... ({len(matrix.positions) - 25} more variant positions in exported files)")
        print("")
    else:
        print("No polymorphic or indel positions detected under current thresholds.\n")

    print(f"Output directory: {out_dir}")
    for fpath in written_files:
        print(f"  - {fpath}")
    print("")


def _load_cli_regions(
    cds_specs: Optional[Sequence[str]] = None,
    regions_json_path: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Parse --cds specs and optional --regions-json file into region dicts."""
    regions: List[Dict[str, Any]] = []
    if regions_json_path:
        raw = json.loads(Path(regions_json_path).read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            raw_list = raw.get("regions") or []
        elif isinstance(raw, list):
            raw_list = raw
        else:
            raise ValueError("regions JSON must be a list of regions or an object with a 'regions' key.")
        for item in raw_list:
            if isinstance(item, dict):
                regions.append(dict(item))
    if cds_specs:
        for idx, spec in enumerate(cds_specs, start=1):
            parsed = parse_cds_spec(spec)
            if not parsed.get("name"):
                parsed["name"] = f"CDS {idx}"
            if not parsed.get("id"):
                parsed["id"] = f"cli_cds_{idx}"
            regions.append(parsed)
    return regions


def _run_analyze_cmd(args: argparse.Namespace) -> int:
    from .snp_caller import run_analysis

    if not os.path.isfile(args.ref):
        print(f"Error: reference FASTA not found: {args.ref}", file=sys.stderr)
        return 2

    try:
        ab1_paths = discover_ab1_files(args.ab1, args.ab1_dir, recursive=args.recursive)
    except (FileNotFoundError, NotADirectoryError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2

    if not ab1_paths:
        print("Error: no .ab1 files found. Provide --ab1 and/or --ab1-dir.", file=sys.stderr)
        return 2

    try:
        regions = _load_cli_regions(getattr(args, "cds", None), getattr(args, "regions_json", None))
    except (OSError, ValueError) as exc:
        print(f"Error parsing regions/CDS: {exc}", file=sys.stderr)
        return 2

    pair_pattern = getattr(args, "fr_pattern", None)

    matrix = run_analysis(
        args.ref,
        ab1_paths,
        min_phred=args.min_phred,
        min_secondary_ratio=args.min_het_ratio,
        trim_error_prob=args.trim_error,
        min_trim_len=args.min_trim_len,
    )

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    csv_path = export_csv(matrix, str(out_dir / "snp_matrix.csv"))
    tsv_path = export_tsv(matrix, str(out_dir / "snp_matrix.tsv"))
    dip_path = export_diploid_csv(matrix, str(out_dir / "snp_matrix_diploid.csv"))
    det_path = export_variants_detailed_csv(matrix, str(out_dir / "variants_detailed.csv"))
    xlsx_path = export_xlsx(
        matrix,
        str(out_dir / "snp_matrix.xlsx"),
        regions=regions or None,
        pair_pattern=pair_pattern,
    )
    payload = build_report_payload(
        matrix,
        window_bp=args.window,
        regions=regions or None,
        pair_pattern=pair_pattern,
    )
    json_path = str(out_dir / "report_data.json")
    Path(json_path).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    initial_meta = {"ui_state": {"regions": regions}} if regions else None
    html_path = render_html_report(
        payload,
        str(out_dir / "chromatogram_report.html"),
        initial_project_meta=initial_meta,
    )

    written = [csv_path, tsv_path, dip_path, det_path, xlsx_path, json_path, html_path]
    _print_summary(matrix, out_dir, written)

    fr_info = payload.get("fr_pairs") or {}
    if fr_info.get("pair_count"):
        print(f"F/R Pairs : {fr_info['pair_count']} forward/reverse read pairs analyzed.")
    coding_info = payload.get("coding_annotations") or {}
    if coding_info:
        print(f"Coding Ann: {len(coding_info)} variant positions annotated against {len(regions)} region(s).")

    if args.open:
        webbrowser.open(Path(html_path).resolve().as_uri())

    return 0


def _run_cite_cmd(args: argparse.Namespace) -> int:
    fmt = (getattr(args, "format", "bibtex") or "bibtex").lower()
    if fmt == "bibtex":
        print(format_bibtex())
    elif fmt == "apa":
        print(format_apa())
    elif fmt == "ris":
        print(format_ris())
    elif fmt == "cff":
        print(format_cff().rstrip("\n"))
    elif fmt == "all":
        print("=== BibTeX ===")
        print(format_bibtex())
        print("\n=== APA ===")
        print(format_apa())
        print("\n=== RIS ===")
        print(format_ris())
    else:
        print(f"Error: unsupported citation format: {fmt}", file=sys.stderr)
        return 2
    return 0


def _run_demo_cmd(args: argparse.Namespace) -> int:
    from .demo import create_demo_dataset_bytes
    from .snp_caller import run_analysis

    demo_data = create_demo_dataset_bytes()
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="ab1_snp_demo_") as tmpdir:
        ref_path = os.path.join(tmpdir, "demo_reference.fasta")
        with open(ref_path, "wb") as rf:
            rf.write(demo_data["ref_fasta_bytes"])

        ab1_paths: List[str] = []
        for fname, fbytes in demo_data["ab1_files"]:
            fpath = os.path.join(tmpdir, fname)
            with open(fpath, "wb") as af:
                af.write(fbytes)
            ab1_paths.append(fpath)

        matrix = run_analysis(
            ref_path,
            ab1_paths,
            min_phred=args.min_phred,
            min_secondary_ratio=args.min_het_ratio,
            trim_error_prob=args.trim_error,
            min_trim_len=args.min_trim_len,
        )

    csv_path = export_csv(matrix, str(out_dir / "snp_matrix.csv"))
    tsv_path = export_tsv(matrix, str(out_dir / "snp_matrix.tsv"))
    dip_path = export_diploid_csv(matrix, str(out_dir / "snp_matrix_diploid.csv"))
    det_path = export_variants_detailed_csv(matrix, str(out_dir / "variants_detailed.csv"))
    xlsx_path = export_xlsx(matrix, str(out_dir / "snp_matrix.xlsx"))
    demo_regions = (demo_data.get("ui_state") or {}).get("regions") or None
    payload = build_report_payload(matrix, window_bp=args.window, regions=demo_regions)
    json_path = str(out_dir / "report_data.json")
    Path(json_path).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    demo_meta = {
        "id": "demo_sanger_panel",
        "name": demo_data.get("name", "Demo_Sanger_Panel"),
        "description": demo_data.get("description", ""),
        "pinned": False,
        "ui_state": demo_data.get("ui_state") or {},
    }
    html_path = render_html_report(
        payload,
        str(out_dir / "chromatogram_report.html"),
        initial_project_meta=demo_meta,
    )

    written = [csv_path, tsv_path, dip_path, det_path, xlsx_path, json_path, html_path]
    _print_summary(matrix, out_dir, written)

    if args.open:
        webbrowser.open(Path(html_path).resolve().as_uri())

    return 0


def _default_projects_dir() -> str:
    """Resolve default projects directory: <repo>/projects if present, else ~/.ab1_snp_suite/projects."""
    repo_root = Path(__file__).resolve().parents[2]
    repo_projects = repo_root / "projects"
    if repo_projects.is_dir():
        return str(repo_projects)
    return str(Path.home() / ".ab1_snp_suite" / "projects")


def _run_serve_cmd(args: argparse.Namespace) -> int:
    initial_payload = None
    initial_matrix = None

    if args.ref and (args.ab1 or args.ab1_dir):
        from .snp_caller import run_analysis

        if not os.path.isfile(args.ref):
            print(f"Error: reference FASTA not found: {args.ref}", file=sys.stderr)
            return 2
        try:
            ab1_paths = discover_ab1_files(args.ab1, args.ab1_dir, recursive=args.recursive)
        except (FileNotFoundError, NotADirectoryError) as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 2
        if ab1_paths:
            initial_matrix = run_analysis(
                args.ref,
                ab1_paths,
                min_phred=args.min_phred,
                min_secondary_ratio=args.min_het_ratio,
                trim_error_prob=args.trim_error,
                min_trim_len=args.min_trim_len,
            )
            initial_payload = build_report_payload(initial_matrix, window_bp=args.window)
            print(
                f"Pre-loaded {len(initial_matrix.samples)} samples "
                f"({len(initial_matrix.positions)} variant loci)."
            )

    projects_dir = args.projects_dir if args.projects_dir else _default_projects_dir()

    def _on_ready(server: object) -> None:
        if args.open:
            addr = getattr(server, "server_address", (args.host, args.port))
            webbrowser.open(f"http://{addr[0]}:{addr[1]}/")

    serve_webapp(
        host=args.host,
        port=args.port,
        initial_payload=initial_payload,
        initial_matrix=initial_matrix,
        on_ready=_on_ready if args.open else None,
        projects_dir=projects_dir,
        initial_project_id=args.project,
    )
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="ab1-snp",
        description="Pure-Python Sanger (.ab1) SNP matrix caller & interactive chromatogram comparator.",
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")

    subparsers = parser.add_subparsers(dest="command", required=True)

    # analyze subcommand
    p_an = subparsers.add_parser(
        "analyze",
        help="Align .ab1 chromatograms to a reference FASTA, call SNPs/hets/indels, and export reports.",
    )
    p_an.add_argument("--ref", required=True, help="Path to reference FASTA file.")
    p_an.add_argument("--ab1", nargs="+", default=None, help="One or more .ab1 trace files.")
    p_an.add_argument(
        "--ab1-dir",
        default=None,
        help="Directory to scan for *.ab1 trace files (non-recursive by default).",
    )
    p_an.add_argument(
        "--recursive",
        action="store_true",
        default=False,
        help="Recursively scan subdirectories under --ab1-dir for *.ab1 files.",
    )
    p_an.add_argument(
        "--out",
        default="ab1_snp_report",
        help="Output directory for CSV/TSV/XLSX/JSON/HTML reports (default: ab1_snp_report).",
    )
    p_an.add_argument(
        "--min-phred",
        type=int,
        default=20,
        help="Minimum Phred quality score for variant calling (default: 20).",
    )
    p_an.add_argument(
        "--min-het-ratio",
        "--min-secondary-ratio",
        dest="min_het_ratio",
        type=float,
        default=0.25,
        help="Minimum secondary/primary peak height ratio for heterozygous calls (default: 0.25).",
    )
    p_an.add_argument(
        "--trim-error",
        "--trim-error-prob",
        dest="trim_error",
        type=float,
        default=0.05,
        help="Mott quality trimming error probability cutoff (default: 0.05).",
    )
    p_an.add_argument(
        "--min-trim-len",
        type=int,
        default=30,
        help="Minimum trimmed sequence length required to align (default: 30).",
    )
    p_an.add_argument(
        "--window",
        type=int,
        default=15,
        help="Chromatogram window size (+/- bp) around each SNP (default: 15).",
    )
    p_an.add_argument(
        "--cds",
        action="append",
        default=None,
        help="Coding Exon/CDS interval spec 'start-end[:frame[:strand[:name]]]' (repeatable).",
    )
    p_an.add_argument(
        "--regions-json",
        default=None,
        help="Optional JSON file containing Exon/CDS/Intron region definitions.",
    )
    p_an.add_argument(
        "--fr-pattern",
        default=None,
        help="Optional custom regex for pairing forward/reverse read names.",
    )
    p_an.add_argument(
        "--open",
        action="store_true",
        help="Open generated chromatogram_report.html in the default browser.",
    )
    p_an.set_defaults(func=_run_analyze_cmd)

    # serve subcommand
    p_sv = subparsers.add_parser(
        "serve",
        help="Launch the interactive local web UI with drag-and-drop .ab1 analysis.",
    )
    p_sv.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1).")
    p_sv.add_argument("--port", type=int, default=8765, help="Bind port (default: 8765).")
    p_sv.add_argument(
        "--projects-dir",
        default=None,
        help="Directory for persistent saved studies (default: <repo>/projects or ~/.ab1_snp_suite/projects).",
    )
    p_sv.add_argument(
        "--project",
        default=None,
        help="Optional initial saved project ID to load on startup (e.g. cd5l).",
    )
    p_sv.add_argument("--ref", default=None, help="Optional reference FASTA to pre-load on startup.")
    p_sv.add_argument("--ab1", nargs="+", default=None, help="Optional .ab1 files to pre-load.")
    p_sv.add_argument(
        "--ab1-dir",
        default=None,
        help="Optional directory of .ab1 files to pre-load on startup (non-recursive by default).",
    )
    p_sv.add_argument(
        "--recursive",
        action="store_true",
        default=False,
        help="Recursively scan subdirectories under --ab1-dir when pre-loading.",
    )
    p_sv.add_argument("--min-phred", type=int, default=20, help="Default min Phred (default: 20).")
    p_sv.add_argument(
        "--min-het-ratio",
        "--min-secondary-ratio",
        dest="min_het_ratio",
        type=float,
        default=0.25,
        help="Default min heterozygous peak ratio (default: 0.25).",
    )
    p_sv.add_argument(
        "--trim-error",
        "--trim-error-prob",
        dest="trim_error",
        type=float,
        default=0.05,
        help="Default Mott trim error probability (default: 0.05).",
    )
    p_sv.add_argument("--min-trim-len", type=int, default=30, help="Minimum trimmed length (default: 30).")
    p_sv.add_argument("--window", type=int, default=15, help="Chromatogram window (+/- bp, default: 15).")
    p_sv.add_argument("--open", action="store_true", help="Open web app in default browser.")
    p_sv.set_defaults(func=_run_serve_cmd)

    # demo subcommand
    p_dm = subparsers.add_parser(
        "demo",
        help="Generate the built-in synthetic 6-sample Sanger demo dataset and run full analysis.",
    )
    p_dm.add_argument(
        "--out",
        default="ab1_demo_report",
        help="Output directory for synthetic demo reports (default: ab1_demo_report).",
    )
    p_dm.add_argument("--min-phred", type=int, default=20, help="Minimum Phred quality score (default: 20).")
    p_dm.add_argument(
        "--min-het-ratio",
        "--min-secondary-ratio",
        dest="min_het_ratio",
        type=float,
        default=0.25,
        help="Minimum heterozygous secondary peak ratio (default: 0.25).",
    )
    p_dm.add_argument(
        "--trim-error",
        "--trim-error-prob",
        dest="trim_error",
        type=float,
        default=0.05,
        help="Mott quality trimming error probability cutoff (default: 0.05).",
    )
    p_dm.add_argument("--min-trim-len", type=int, default=30, help="Minimum trimmed length (default: 30).")
    p_dm.add_argument("--window", type=int, default=15, help="Chromatogram window (+/- bp, default: 15).")
    p_dm.add_argument(
        "--open",
        action="store_true",
        help="Open generated demo chromatogram_report.html in the default browser.",
    )
    p_dm.set_defaults(func=_run_demo_cmd)

    # cite subcommand
    p_ct = subparsers.add_parser(
        "cite",
        help="Print academic citation for AB1 SNP Suite (BibTeX, APA, RIS, or CFF).",
    )
    p_ct.add_argument(
        "--format",
        choices=("bibtex", "apa", "ris", "cff", "all"),
        default="bibtex",
        help="Citation output format (default: bibtex).",
    )
    p_ct.set_defaults(func=_run_cite_cmd)

    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        reconf = getattr(stream, "reconfigure", None)
        if callable(reconf):
            try:
                reconf(encoding="utf-8", errors="replace")
            except (OSError, ValueError):
                pass
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
