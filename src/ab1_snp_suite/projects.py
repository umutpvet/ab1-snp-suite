"""Zero-dependency filesystem project store for saving and managing AB1 SNP studies."""

from __future__ import annotations

from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import shutil
from typing import Any, Dict, List, Optional, Sequence, Tuple, Union
import unicodedata

from .demo import create_demo_dataset_bytes
from .models import SNPMatrix
from .snp_caller import run_analysis

_VALID_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")

_TURKISH_ASCII_MAP = str.maketrans(
    {
        "ç": "c",
        "Ç": "c",
        "ğ": "g",
        "Ğ": "g",
        "ı": "i",
        "İ": "i",
        "ö": "o",
        "Ö": "o",
        "ş": "s",
        "Ş": "s",
        "ü": "u",
        "Ü": "u",
    }
)

DEFAULT_PROJECT_PARAMS: Dict[str, Any] = {
    "min_phred": 20,
    "min_secondary_ratio": 0.25,
    "trim_error_prob": 0.05,
    "min_trim_len": 30,
    "window_bp": 15,
}


def _utc_now() -> str:
    """Return an ISO-8601 UTC timestamp string with microsecond precision."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def sanitize_project_id(raw: str) -> str:
    """Sanitize a string into a safe `[a-z0-9_-]` project identifier."""
    folded = raw.translate(_TURKISH_ASCII_MAP)
    norm = unicodedata.normalize("NFKD", folded).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9_-]+", "_", norm.lower())
    slug = re.sub(r"[_-]{2,}", "_", slug).strip("_-")
    if not slug:
        slug = "study"
    if not slug[0].isalnum():
        slug = "s_" + slug
    return slug[:64]


def _sanitize_ab1_filename(filename: str) -> str:
    """Sanitize an uploaded or imported .ab1 filename to prevent path traversal."""
    base = Path(str(filename).replace("\\", "/")).name
    # Strip control characters and path separators
    cleaned = re.sub(r"[\x00-\x1f\x7f/\\]+", "_", base).strip()
    if not cleaned or cleaned in (".", ".."):
        cleaned = "sample.ab1"
    if not cleaned.lower().endswith(".ab1"):
        cleaned = f"{cleaned}.ab1"
    return cleaned


def _normalize_ref_fasta(ref_fasta_bytes: bytes, default_name: str = "Reference") -> bytes:
    """Ensure reference bytes are valid UTF-8 FASTA (wrapping plain sequence if needed)."""
    text = ref_fasta_bytes.decode("utf-8", errors="replace").lstrip("\ufeff").strip()
    if not text:
        raise ValueError("Reference FASTA content is empty.")
    if not text.startswith(">"):
        seq = "".join(text.split()).upper()
        if not seq:
            raise ValueError("Reference sequence is empty.")
        safe_name = default_name.strip().split()[0] if default_name.strip() else "Reference"
        text = f">{safe_name}\n{seq}"
    return (text.rstrip() + "\n").encode("utf-8")


def _normalize_params(
    params: Optional[Dict[str, Any]],
    base: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Merge and coerce analysis parameters cleanly."""
    merged = dict(DEFAULT_PROJECT_PARAMS)
    if base:
        merged.update(base)
    if params:
        for k, v in params.items():
            if v is not None:
                merged[k] = v
    return {
        "min_phred": int(merged["min_phred"]),
        "min_secondary_ratio": float(merged["min_secondary_ratio"]),
        "trim_error_prob": float(merged["trim_error_prob"]),
        "min_trim_len": int(merged["min_trim_len"]),
        "window_bp": int(merged["window_bp"]),
    }


def _region_count_from_ui_state(ui_state: Optional[Dict[str, Any]]) -> int:
    """Count custom exon/intron regions stored in `ui_state`."""
    if not isinstance(ui_state, dict):
        return 0
    regions = ui_state.get("regions")
    return len(regions) if isinstance(regions, list) else 0


def _ensure_meta_defaults(meta: Dict[str, Any]) -> Dict[str, Any]:
    """Ensure backward-compatible metadata fields exist on loaded `meta.json` dicts."""
    meta.setdefault("description", "")
    ui_state = meta.get("ui_state")
    if not isinstance(ui_state, dict):
        ui_state = {}
        meta["ui_state"] = ui_state
    meta["region_count"] = _region_count_from_ui_state(ui_state)
    return meta


def _atomic_write_json(path: Path, data: Any, *, compact: bool = False) -> None:
    """Atomically write JSON data via a sibling temporary file + os.replace."""
    tmp_path = path.with_name(f".{path.name}.tmp.{os.getpid()}")
    if compact:
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    else:
        text = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    try:
        tmp_path.write_text(text, encoding="utf-8")
        os.replace(str(tmp_path), str(path))
    finally:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


class ProjectStore:
    """Filesystem-backed workspace manager for AB1 SNP studies.

    Directory layout per project `<projects_dir>/<project_id>/`:
      - `meta.json`: Study metadata, description, analysis params, and persisted UI state.
      - `ref.fasta`: Reference sequence FASTA file.
      - `ab1/`: Raw `.ab1` chromatogram files.
      - `payload.json`: Cached compact report payload (`include_full_traces=True`,
        `include_windows=False`).
    """

    def __init__(self, projects_dir: Union[str, Path]) -> None:
        self.projects_dir = Path(projects_dir)
        self.projects_dir.mkdir(parents=True, exist_ok=True)
        self._resolved_root = self.projects_dir.resolve()

    def _resolve_project_dir(self, project_id: str, *, must_exist: bool = True) -> Path:
        """Validate `project_id` strictly against traversal and return its directory."""
        if not isinstance(project_id, str) or not _VALID_ID_RE.match(project_id):
            raise ValueError(f"Invalid project_id: {project_id!r}")
        proj_dir = (self.projects_dir / project_id).resolve()
        if proj_dir.parent != self._resolved_root:
            raise ValueError(f"Project path escapes projects_dir: {project_id!r}")
        if must_exist and not (proj_dir / "meta.json").is_file():
            raise FileNotFoundError(f"Project not found: {project_id}")
        return proj_dir

    def _unique_project_id(self, preferred: str) -> str:
        """Return a unique sanitized project id under `projects_dir`."""
        base = sanitize_project_id(preferred)
        if not (self.projects_dir / base).exists():
            return base
        idx = 2
        while True:
            suffix = f"_{idx}"
            candidate = f"{base[: 64 - len(suffix)]}{suffix}"
            if not (self.projects_dir / candidate).exists():
                return candidate
            idx += 1

    def _list_ab1_paths(self, proj_dir: Path) -> List[Path]:
        ab1_dir = proj_dir / "ab1"
        if not ab1_dir.is_dir():
            return []
        return sorted(
            [p for p in ab1_dir.iterdir() if p.is_file() and p.suffix.lower() == ".ab1"],
            key=lambda p: p.name.lower(),
        )

    def _read_meta(self, proj_dir: Path) -> Dict[str, Any]:
        meta_path = proj_dir / "meta.json"
        if not meta_path.is_file():
            raise FileNotFoundError(f"Missing meta.json in {proj_dir}")
        raw = json.loads(meta_path.read_text(encoding="utf-8"))
        return _ensure_meta_defaults(raw)

    def _analyze_and_cache(
        self,
        proj_dir: Path,
        params: Dict[str, Any],
    ) -> Tuple[SNPMatrix, Dict[str, Any], List[str]]:
        """Run analysis on `proj_dir/ref.fasta` + `proj_dir/ab1/*.ab1` and cache `payload.json`."""
        ref_path = proj_dir / "ref.fasta"
        ab1_paths = self._list_ab1_paths(proj_dir)
        if not ab1_paths:
            raise ValueError("Project contains no .ab1 files to analyze.")

        matrix = run_analysis(
            ref_fasta_path=ref_path,
            ab1_paths=ab1_paths,
            min_phred=params["min_phred"],
            min_secondary_ratio=params["min_secondary_ratio"],
            trim_error_prob=params["trim_error_prob"],
            min_trim_len=params["min_trim_len"],
        )

        # Lazy import avoids circular dependency between projects <-> exporter
        from .exporter import build_report_payload

        payload = build_report_payload(
            matrix,
            window_bp=params["window_bp"],
            include_windows=False,
            include_full_traces=True,
        )
        _atomic_write_json(proj_dir / "payload.json", payload, compact=True)
        ab1_names = [p.name for p in ab1_paths]
        return matrix, payload, ab1_names

    def list_projects(self) -> List[Dict[str, Any]]:
        """List all saved projects sorted by `(not pinned, updated_at desc)`."""
        metas: List[Dict[str, Any]] = []
        if not self.projects_dir.is_dir():
            return metas

        for entry in self.projects_dir.iterdir():
            if not entry.is_dir():
                continue
            if not _VALID_ID_RE.match(entry.name):
                continue
            meta_file = entry / "meta.json"
            if not meta_file.is_file():
                continue
            try:
                meta = json.loads(meta_file.read_text(encoding="utf-8"))
                if isinstance(meta, dict) and "id" in meta:
                    metas.append(_ensure_meta_defaults(meta))
            except (OSError, ValueError):
                continue

        # Sort by updated_at desc, then stably group pinned=True first
        metas.sort(key=lambda m: str(m.get("updated_at", "")), reverse=True)
        metas.sort(key=lambda m: not bool(m.get("pinned", False)))
        return metas

    def get_project(self, project_id: str) -> Dict[str, Any]:
        """Load a saved project's metadata, cached payload, and .ab1 filename list."""
        proj_dir = self._resolve_project_dir(project_id, must_exist=True)
        meta = self._read_meta(proj_dir)
        payload_path = proj_dir / "payload.json"
        if payload_path.is_file():
            payload = json.loads(payload_path.read_text(encoding="utf-8"))
        else:
            params = _normalize_params(meta.get("params"))
            _, payload, _ = self._analyze_and_cache(proj_dir, params)
        ab1_files = [p.name for p in self._list_ab1_paths(proj_dir)]
        return {
            "meta": meta,
            "payload": payload,
            "ab1_files": ab1_files,
        }

    def get_project_matrix(self, project_id: str) -> SNPMatrix:
        """Re-run `run_analysis` from stored `ref.fasta` and `ab1/` using saved params."""
        proj_dir = self._resolve_project_dir(project_id, must_exist=True)
        meta = self._read_meta(proj_dir)
        params = _normalize_params(meta.get("params"))
        ref_path = proj_dir / "ref.fasta"
        ab1_paths = self._list_ab1_paths(proj_dir)
        if not ab1_paths:
            raise ValueError(f"Project {project_id!r} contains no .ab1 files.")
        return run_analysis(
            ref_fasta_path=ref_path,
            ab1_paths=ab1_paths,
            min_phred=params["min_phred"],
            min_secondary_ratio=params["min_secondary_ratio"],
            trim_error_prob=params["trim_error_prob"],
            min_trim_len=params["min_trim_len"],
        )

    def create_project(
        self,
        name: str,
        ref_fasta_bytes: bytes,
        ab1_files: Sequence[Tuple[str, bytes]],
        params: Optional[Dict[str, Any]] = None,
        ui_state: Optional[Dict[str, Any]] = None,
        project_id: Optional[str] = None,
        pinned: bool = False,
        description: str = "",
    ) -> Dict[str, Any]:
        """Create a new persisted project, run analysis, and cache its payload."""
        clean_name = str(name).strip()
        if not clean_name:
            raise ValueError("Project name must not be empty.")
        if not ab1_files:
            raise ValueError("At least one .ab1 file is required to create a project.")

        norm_ref = _normalize_ref_fasta(ref_fasta_bytes, default_name=clean_name)
        norm_params = _normalize_params(params)
        clean_ui_state = dict(ui_state) if ui_state else {}
        clean_desc = str(description).strip() if description else ""

        if project_id is not None:
            pid = sanitize_project_id(project_id)
            proj_dir = self._resolve_project_dir(pid, must_exist=False)
            if proj_dir.exists():
                raise FileExistsError(f"Project already exists: {pid}")
        else:
            pid = self._unique_project_id(clean_name)
            proj_dir = self._resolve_project_dir(pid, must_exist=False)

        ab1_dir = proj_dir / "ab1"
        try:
            ab1_dir.mkdir(parents=True, exist_ok=False)
            (proj_dir / "ref.fasta").write_bytes(norm_ref)

            for raw_filename, raw_bytes in ab1_files:
                safe_name = _sanitize_ab1_filename(raw_filename)
                (ab1_dir / safe_name).write_bytes(raw_bytes)

            matrix, payload, saved_ab1_names = self._analyze_and_cache(proj_dir, norm_params)

            now = _utc_now()
            meta: Dict[str, Any] = {
                "id": pid,
                "name": clean_name,
                "description": clean_desc,
                "created_at": now,
                "updated_at": now,
                "pinned": bool(pinned),
                "ref_name": matrix.ref_name,
                "ref_length": len(matrix.ref_sequence),
                "sample_count": len(matrix.samples),
                "variant_count": len(matrix.positions),
                "region_count": _region_count_from_ui_state(clean_ui_state),
                "ab1_files": saved_ab1_names,
                "params": norm_params,
                "ui_state": clean_ui_state,
            }
            _atomic_write_json(proj_dir / "meta.json", meta, compact=False)
        except Exception:
            if proj_dir.exists():
                shutil.rmtree(proj_dir, ignore_errors=True)
            raise

        return {
            "meta": meta,
            "payload": payload,
            "ab1_files": saved_ab1_names,
            "matrix": matrix,
        }

    def add_ab1_files(
        self,
        project_id: str,
        new_ab1_files: Sequence[Tuple[str, bytes]],
        params: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Add `.ab1` files incrementally to an existing non-pinned project and re-analyze."""
        proj_dir = self._resolve_project_dir(project_id, must_exist=True)
        meta = self._read_meta(proj_dir)
        if meta.get("pinned", False):
            raise PermissionError(
                "Pinned project cannot be modified directly; duplicate it first."
            )
        if not new_ab1_files:
            raise ValueError("No .ab1 files provided.")

        ab1_dir = proj_dir / "ab1"
        ab1_dir.mkdir(parents=True, exist_ok=True)
        for raw_filename, raw_bytes in new_ab1_files:
            safe_name = _sanitize_ab1_filename(raw_filename)
            (ab1_dir / safe_name).write_bytes(raw_bytes)

        norm_params = _normalize_params(params, base=meta.get("params"))
        matrix, payload, saved_ab1_names = self._analyze_and_cache(proj_dir, norm_params)

        meta["updated_at"] = _utc_now()
        meta["ref_name"] = matrix.ref_name
        meta["ref_length"] = len(matrix.ref_sequence)
        meta["sample_count"] = len(matrix.samples)
        meta["variant_count"] = len(matrix.positions)
        meta["region_count"] = _region_count_from_ui_state(meta.get("ui_state"))
        meta["ab1_files"] = saved_ab1_names
        meta["params"] = norm_params
        _atomic_write_json(proj_dir / "meta.json", meta, compact=False)

        return {
            "meta": meta,
            "payload": payload,
            "ab1_files": saved_ab1_names,
            "matrix": matrix,
        }

    def update_project_state(
        self,
        project_id: str,
        ui_state: Optional[Dict[str, Any]] = None,
        name: Optional[str] = None,
        description: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Update saved `ui_state`, `description`, and optional `name` (non-pinned only)."""
        proj_dir = self._resolve_project_dir(project_id, must_exist=True)
        meta = self._read_meta(proj_dir)

        if name is not None:
            clean_name = str(name).strip()
            if not clean_name:
                raise ValueError("Project name must not be empty.")
            if meta.get("pinned", False) and clean_name != meta.get("name"):
                raise PermissionError(
                    "Pinned project cannot be renamed; duplicate it first."
                )
            meta["name"] = clean_name

        if description is not None:
            meta["description"] = str(description).strip()

        if ui_state is not None:
            meta["ui_state"] = dict(ui_state)

        meta["region_count"] = _region_count_from_ui_state(meta.get("ui_state"))
        meta["updated_at"] = _utc_now()
        _atomic_write_json(proj_dir / "meta.json", meta, compact=False)
        return meta

    def duplicate_project(self, project_id: str, new_name: str) -> Dict[str, Any]:
        """Duplicate an existing project (pinned or not) into a new non-pinned project."""
        src_dir = self._resolve_project_dir(project_id, must_exist=True)
        src_meta = self._read_meta(src_dir)

        clean_name = (
            str(new_name).strip()
            if new_name
            else f"{src_meta.get('name', project_id)} (Copy)"
        )
        new_id = self._unique_project_id(clean_name)
        dst_dir = self._resolve_project_dir(new_id, must_exist=False)

        try:
            shutil.copytree(src_dir, dst_dir)
            now = _utc_now()
            new_meta = dict(src_meta)
            new_meta["id"] = new_id
            new_meta["name"] = clean_name
            new_meta["pinned"] = False
            new_meta["created_at"] = now
            new_meta["updated_at"] = now
            new_meta["region_count"] = _region_count_from_ui_state(new_meta.get("ui_state"))
            _atomic_write_json(dst_dir / "meta.json", new_meta, compact=False)

            payload_path = dst_dir / "payload.json"
            if payload_path.is_file():
                payload = json.loads(payload_path.read_text(encoding="utf-8"))
            else:
                params = _normalize_params(new_meta.get("params"))
                _, payload, _ = self._analyze_and_cache(dst_dir, params)
            ab1_files = [p.name for p in self._list_ab1_paths(dst_dir)]
            new_meta["ab1_files"] = ab1_files
            _atomic_write_json(dst_dir / "meta.json", new_meta, compact=False)
        except Exception:
            if dst_dir.exists():
                shutil.rmtree(dst_dir, ignore_errors=True)
            raise

        return {
            "meta": new_meta,
            "payload": payload,
            "ab1_files": ab1_files,
        }

    def delete_project(self, project_id: str) -> None:
        """Delete a non-pinned project permanently (raises PermissionError if pinned)."""
        proj_dir = self._resolve_project_dir(project_id, must_exist=True)
        meta = self._read_meta(proj_dir)
        if meta.get("pinned", False):
            raise PermissionError("Pinned project cannot be deleted.")
        shutil.rmtree(proj_dir)

    def import_project_from_paths(
        self,
        name: str,
        ref_fasta_path: Union[str, Path],
        ab1_paths: Sequence[Union[str, Path]],
        project_id: Optional[str] = None,
        pinned: bool = False,
        params: Optional[Dict[str, Any]] = None,
        ui_state: Optional[Dict[str, Any]] = None,
        description: str = "",
    ) -> Dict[str, Any]:
        """Seed a project directly from local reference FASTA and `.ab1` file paths."""
        ref_bytes = Path(ref_fasta_path).read_bytes()
        ab1_items: List[Tuple[str, bytes]] = []
        for p in ab1_paths:
            path_obj = Path(p)
            ab1_items.append((path_obj.name, path_obj.read_bytes()))
        return self.create_project(
            name=name,
            ref_fasta_bytes=ref_bytes,
            ab1_files=ab1_items,
            params=params,
            ui_state=ui_state,
            project_id=project_id,
            pinned=pinned,
            description=description,
        )

    def export_portable_bundle(self, project_id: str) -> Dict[str, Any]:
        """Export a self-contained JSON-serializable study bundle (`.ab1proj.json`)."""
        proj = self.get_project(project_id)
        meta = proj["meta"]
        return {
            "format": "ab1-snp-project-v1",
            "meta": meta,
            "ui_state": meta.get("ui_state", {}),
            "payload": proj["payload"],
        }

    def import_portable_bundle(
        self,
        bundle: Dict[str, Any],
        name: Optional[str] = None,
        description: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Import a portable `.ab1proj.json` (`ab1-snp-project-v1`) study into the project library."""
        if not isinstance(bundle, dict):
            raise ValueError("Portable bundle must be a JSON object.")
        if bundle.get("format") != "ab1-snp-project-v1":
            raise ValueError(
                f"Unsupported portable bundle format: {bundle.get('format')!r}"
            )
        payload = bundle.get("payload")
        if not isinstance(payload, dict):
            raise ValueError("Portable bundle is missing a valid 'payload' object.")

        bundle_meta = bundle.get("meta") if isinstance(bundle.get("meta"), dict) else {}
        ref_info = payload.get("reference") if isinstance(payload.get("reference"), dict) else {}

        ref_name = str(ref_info.get("name") or bundle_meta.get("ref_name") or "Reference").strip()
        if not ref_name:
            ref_name = "Reference"
        ref_seq = "".join(str(ref_info.get("sequence") or "").split()).upper()

        raw_name = name if (name is not None and str(name).strip()) else (
            bundle_meta.get("name") or ref_name or "Imported Study"
        )
        clean_name = str(raw_name).strip() or "Imported Study"

        if description is not None:
            clean_desc = str(description).strip()
        else:
            clean_desc = str(bundle_meta.get("description") or "").strip()

        raw_ui_state = bundle.get("ui_state")
        if not isinstance(raw_ui_state, dict):
            raw_ui_state = bundle_meta.get("ui_state")
        ui_state = dict(raw_ui_state) if isinstance(raw_ui_state, dict) else {}

        norm_params = _normalize_params(bundle_meta.get("params") or payload.get("params"))
        sample_names = payload.get("sample_names")
        sample_count = (
            len(sample_names)
            if isinstance(sample_names, list)
            else int(bundle_meta.get("sample_count") or 0)
        )
        positions = payload.get("positions")
        variant_count = (
            len(positions)
            if isinstance(positions, list)
            else int(bundle_meta.get("variant_count") or 0)
        )
        ref_length = len(ref_seq) if ref_seq else int(
            ref_info.get("length") or bundle_meta.get("ref_length") or 0
        )

        pid = self._unique_project_id(clean_name)
        proj_dir = self._resolve_project_dir(pid, must_exist=False)
        ab1_dir = proj_dir / "ab1"

        try:
            ab1_dir.mkdir(parents=True, exist_ok=False)
            if ref_seq:
                (proj_dir / "ref.fasta").write_bytes(
                    f">{ref_name}\n{ref_seq}\n".encode("utf-8")
                )
            _atomic_write_json(proj_dir / "payload.json", payload, compact=True)

            now = _utc_now()
            meta: Dict[str, Any] = {
                "id": pid,
                "name": clean_name,
                "description": clean_desc,
                "created_at": now,
                "updated_at": now,
                "pinned": False,
                "ref_name": ref_name,
                "ref_length": ref_length,
                "sample_count": sample_count,
                "variant_count": variant_count,
                "region_count": _region_count_from_ui_state(ui_state),
                "ab1_files": [],
                "params": norm_params,
                "ui_state": ui_state,
            }
            _atomic_write_json(proj_dir / "meta.json", meta, compact=False)
        except Exception:
            if proj_dir.exists():
                shutil.rmtree(proj_dir, ignore_errors=True)
            raise

        return {
            "meta": meta,
            "payload": payload,
            "ab1_files": [],
        }

    def create_demo_project(self, name: str = "Demo_Sanger_Panel") -> Dict[str, Any]:
        """Create and persist the built-in synthetic 6-sample Sanger demo study."""
        demo = create_demo_dataset_bytes()
        resolved_name = str(name).strip() if name else demo["name"]
        return self.create_project(
            name=resolved_name,
            ref_fasta_bytes=demo["ref_fasta_bytes"],
            ab1_files=demo["ab1_files"],
            ui_state=demo["ui_state"],
            description=demo["description"],
            pinned=False,
        )
