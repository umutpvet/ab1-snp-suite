"""Lightweight zero-dependency HTTP web application server for AB1 SNP Suite."""

from __future__ import annotations

import base64
import email.parser
import email.policy
import json
import os
import re
import socketserver
import tempfile
import threading
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class _FastThreadingHTTPServer(ThreadingHTTPServer):
    """ThreadingHTTPServer that avoids slow reverse-DNS `socket.getfqdn()` on bind."""

    allow_reuse_address = True

    def server_bind(self) -> None:
        socketserver.TCPServer.server_bind(self)
        host, port = self.server_address[:2]
        self.server_name = str(host)
        self.server_port = int(port)
from typing import Any, Callable, Dict, List, Optional, Tuple
from urllib.parse import unquote, urlparse

from ..exporter import (
    build_report_payload,
    build_xlsx_bytes,
    format_csv_text,
    format_detailed_csv_text,
    format_diploid_csv_text,
)
from ..models import AlignedSample, SNPMatrix, TraceData, VariantCall


def _empty_payload() -> Dict[str, Any]:
    return {
        "version": "1.0",
        "generated_at": "",
        "window_bp": 15,
        "reference": {"name": "", "length": 0, "sequence": ""},
        "params": {
            "min_phred": 20,
            "min_secondary_ratio": 0.25,
            "trim_error_prob": 0.05,
        },
        "summary": {
            "sample_count": 0,
            "aligned_count": 0,
            "variant_count": 0,
            "hom_alt_calls": 0,
            "het_calls": 0,
            "indel_calls": 0,
            "mean_identity_pct": 0.0,
            "mean_quality": 0.0,
        },
        "sample_names": [],
        "samples": [],
        "positions": [],
        "matrix": [],
        "locus_summary": {},
        "variants_detailed": [],
        "chromatograms": {},
        "full_traces": {},
    }


def _safe_inline_json(data: Any) -> str:
    """Serialize JSON safely for embedding inside an HTML <script> tag."""
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    return (
        raw.replace("<", "\\u003c")
        .replace(">", "\\u003e")
        .replace("&", "\\u0026")
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )


def _matrix_from_payload(payload: Dict[str, Any]) -> SNPMatrix:
    """Reconstruct a lightweight SNPMatrix from a report payload for server export fallback."""
    ref = payload.get("reference") or {}
    ref_name = str(ref.get("name") or "reference")
    ref_seq = str(ref.get("sequence") or "")
    sample_names = [str(x) for x in (payload.get("sample_names") or [])]

    samples: List[AlignedSample] = []
    for s in payload.get("samples") or []:
        sname = str(s.get("sample_name") or "")
        empty_trace = TraceData(
            sample_name=sname,
            file_path=str(s.get("file_path") or ""),
            sequence="",
            qualities=[],
            peak_locations=[],
            channels={"A": [], "C": [], "G": [], "T": []},
            trim_start=0,
            trim_end=0,
        )
        identity_val = float(s.get("identity", 0.0))
        if identity_val > 1.0:
            identity_val /= 100.0
        samples.append(
            AlignedSample(
                sample_name=sname,
                file_path=str(s.get("file_path") or ""),
                strand=str(s.get("strand") or "+"),
                ref_name=ref_name,
                ref_start=int(s.get("ref_start") or 0),
                ref_end=int(s.get("ref_end") or 0),
                identity=identity_val,
                aligned_ref="",
                aligned_query="",
                ref_to_query_idx={},
                oriented_trace=empty_trace,
                mean_quality=float(s.get("mean_quality") or 0.0),
                trimmed_length=int(s.get("trimmed_length") or 0),
            )
        )

    positions: List[int] = []
    ref_bases: Dict[int, str] = {}
    calls: Dict[int, Dict[str, VariantCall]] = {}
    for row in payload.get("matrix") or []:
        pos = int(row.get("ref_pos", 0))
        rbase = str(row.get("ref_base") or "N")
        positions.append(pos)
        ref_bases[pos] = rbase
        pos_calls: Dict[str, VariantCall] = {}
        for sname, c in (row.get("calls") or {}).items():
            pos_calls[sname] = VariantCall(
                sample_name=str(c.get("sample_name") or sname),
                ref_pos=int(c.get("ref_pos") or pos),
                ref_base=str(c.get("ref_base") or rbase),
                call=str(c.get("call") or "."),
                genotype_class=str(c.get("genotype_class") or "NO_COV"),
                primary_base=str(c.get("primary_base") or ""),
                primary_height=int(c.get("primary_height") or 0),
                secondary_base=c.get("secondary_base"),
                secondary_height=int(c.get("secondary_height") or 0),
                secondary_ratio=float(c.get("secondary_ratio") or 0.0),
                phred=int(c.get("phred") or 0),
                strand=str(c.get("strand") or "+"),
            )
        calls[pos] = pos_calls

    return SNPMatrix(
        ref_name=ref_name,
        ref_sequence=ref_seq,
        sample_names=sample_names,
        positions=positions,
        ref_bases=ref_bases,
        calls=calls,
        samples=samples,
        params=dict(payload.get("params") or {}),
    )


def _sanitize_filename(name: str, fallback: str) -> str:
    base = os.path.basename(name or "").strip()
    if not base or base in (".", ".."):
        return fallback
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", base)
    return cleaned or fallback


def _parse_multipart_form(
    content_type: str, body: bytes
) -> Tuple[Optional[Tuple[str, bytes]], List[Tuple[str, bytes]], Dict[str, str]]:
    """Parse multipart/form-data using Python stdlib email parser."""
    raw_msg = (
        f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("latin-1") + body
    )
    msg = email.parser.BytesParser(policy=email.policy.default).parsebytes(raw_msg)
    if not msg.is_multipart():
        raise ValueError("Request body is not valid multipart/form-data.")

    ref_file: Optional[Tuple[str, bytes]] = None
    ab1_files: List[Tuple[str, bytes]] = []
    fields: Dict[str, str] = {}

    for part in msg.iter_parts():
        field_name = (part.get_param("name", header="content-disposition") or "").strip()
        filename = part.get_filename()
        data = part.get_payload(decode=True)
        if data is None:
            text_payload = part.get_payload()
            data = text_payload.encode("utf-8") if isinstance(text_payload, str) else b""

        lower_name = field_name.lower()
        if lower_name in ("ref", "ref_fasta", "reference", "fasta"):
            if filename:
                ref_file = (_sanitize_filename(filename, "reference.fasta"), data)
            else:
                ref_file = ("reference.fasta", data)
        elif lower_name in ("ab1", "ab1_files", "files", "traces", "samples") or (
            filename and filename.lower().endswith(".ab1")
        ):
            fname = _sanitize_filename(filename or f"sample_{len(ab1_files) + 1}.ab1", "sample.ab1")
            if not fname.lower().endswith(".ab1"):
                fname += ".ab1"
            ab1_files.append((fname, data))
        elif field_name:
            fields[field_name] = data.decode("utf-8", errors="replace").strip()

    return ref_file, ab1_files, fields


def _parse_json_analyze(
    body: bytes,
) -> Tuple[Optional[Tuple[str, bytes]], List[Tuple[str, bytes]], Dict[str, Any]]:
    """Parse JSON/base64 analyze request body."""
    obj = json.loads(body.decode("utf-8"))
    if not isinstance(obj, dict):
        raise ValueError("JSON body must be an object.")

    ref_file: Optional[Tuple[str, bytes]] = None
    ref_filename = _sanitize_filename(str(obj.get("ref_filename") or "reference.fasta"), "reference.fasta")
    if "ref_fasta_b64" in obj and obj["ref_fasta_b64"]:
        ref_file = (ref_filename, base64.b64decode(obj["ref_fasta_b64"]))
    elif "ref_fasta" in obj and obj["ref_fasta"]:
        ref_file = (ref_filename, str(obj["ref_fasta"]).encode("utf-8"))
    elif "reference" in obj and isinstance(obj["reference"], str) and obj["reference"]:
        ref_file = (ref_filename, obj["reference"].encode("utf-8"))
    elif "ref_seq" in obj and obj["ref_seq"]:
        rname = str(obj.get("ref_name") or "reference")
        fasta_txt = f">{rname}\n{obj['ref_seq']}\n"
        ref_file = (ref_filename, fasta_txt.encode("utf-8"))

    ab1_files: List[Tuple[str, bytes]] = []
    raw_list = obj.get("ab1_files") or obj.get("ab1") or obj.get("files") or []
    if not isinstance(raw_list, list):
        raise ValueError("'ab1_files' must be a list of file objects.")

    for idx, item in enumerate(raw_list, start=1):
        if not isinstance(item, dict):
            raise ValueError("Each item in 'ab1_files' must be an object.")
        fname = _sanitize_filename(
            str(item.get("filename") or item.get("name") or f"sample_{idx}.ab1"),
            f"sample_{idx}.ab1",
        )
        if not fname.lower().endswith(".ab1"):
            fname += ".ab1"
        b64_data = item.get("content_b64") or item.get("data_b64") or item.get("data")
        if not b64_data:
            raise ValueError(f"Missing base64 content for file '{fname}'.")
        ab1_files.append((fname, base64.b64decode(b64_data)))

    return ref_file, ab1_files, obj


def _extract_project_ref_bytes(obj: Dict[str, Any]) -> bytes:
    """Extract reference FASTA bytes from a /api/projects JSON request body."""
    if obj.get("ref_fasta_b64"):
        raw = base64.b64decode(obj["ref_fasta_b64"])
    elif obj.get("ref_fasta"):
        raw = str(obj["ref_fasta"]).encode("utf-8")
    elif obj.get("ref_text"):
        raw = str(obj["ref_text"]).encode("utf-8")
    elif obj.get("reference") and isinstance(obj["reference"], str):
        raw = obj["reference"].encode("utf-8")
    elif obj.get("ref_seq"):
        rname = str(obj.get("ref_name") or obj.get("name") or "reference").strip()
        raw = f">{rname}\n{obj['ref_seq']}\n".encode("utf-8")
    else:
        raise ValueError("Reference FASTA ('ref_fasta_b64', 'ref_fasta', or 'ref_text') is required.")

    text = raw.decode("utf-8", errors="replace").strip()
    if not text:
        raise ValueError("Reference FASTA content is empty.")
    if not text.startswith(">"):
        header = str(obj.get("ref_name") or obj.get("name") or "reference").strip() or "reference"
        header = re.sub(r"[\r\n]+", " ", header)
        seq_only = re.sub(r"\s+", "", text)
        text = f">{header}\n{seq_only}\n"
        return text.encode("utf-8")
    return raw


def _extract_project_ab1_files(obj: Dict[str, Any]) -> List[Tuple[str, bytes]]:
    """Extract [(filename, bytes), ...] from a JSON body containing 'ab1_files'."""
    raw_list = obj.get("ab1_files") or obj.get("ab1") or obj.get("files") or []
    if not isinstance(raw_list, list) or not raw_list:
        raise ValueError("At least one .ab1 file is required in 'ab1_files'.")
    ab1_files: List[Tuple[str, bytes]] = []
    for idx, item in enumerate(raw_list, start=1):
        if not isinstance(item, dict):
            raise ValueError("Each item in 'ab1_files' must be an object.")
        fname = _sanitize_filename(
            str(item.get("filename") or item.get("name") or f"sample_{idx}.ab1"),
            f"sample_{idx}.ab1",
        )
        if not fname.lower().endswith(".ab1"):
            fname += ".ab1"
        b64_data = item.get("content_b64") or item.get("data_b64") or item.get("data")
        if not b64_data:
            raise ValueError(f"Missing base64 content for file '{fname}'.")
        ab1_files.append((fname, base64.b64decode(b64_data)))
    return ab1_files


class _AppState:
    def __init__(
        self,
        initial_payload: Optional[Dict[str, Any]] = None,
        initial_matrix: Optional[SNPMatrix] = None,
        project_store: Optional[Any] = None,
        active_project_id: Optional[str] = None,
        active_project_meta: Optional[Dict[str, Any]] = None,
    ) -> None:
        self.lock = threading.Lock()
        self.payload: Optional[Dict[str, Any]] = initial_payload
        self.matrix: Optional[SNPMatrix] = initial_matrix
        self.project_store: Optional[Any] = project_store
        self.active_project_id: Optional[str] = active_project_id
        self.active_project_meta: Optional[Dict[str, Any]] = active_project_meta


def create_webapp_server(
    host: str = "127.0.0.1",
    port: int = 8765,
    initial_payload: Optional[Dict[str, Any]] = None,
    initial_matrix: Optional[SNPMatrix] = None,
    projects_dir: Optional[str] = None,
    initial_project_id: Optional[str] = None,
) -> ThreadingHTTPServer:
    """Create a configured ThreadingHTTPServer for the interactive AB1 SNP web app."""
    store = None
    active_pid: Optional[str] = None
    active_meta: Optional[Dict[str, Any]] = None
    loaded_payload = initial_payload
    loaded_matrix = initial_matrix

    if projects_dir:
        from ..projects import ProjectStore

        store = ProjectStore(projects_dir)
        if loaded_payload is None and initial_project_id:
            try:
                proj = store.get_project(initial_project_id)
                loaded_payload = proj.get("payload")
                active_meta = proj.get("meta")
                active_pid = (
                    str(active_meta["id"])
                    if active_meta and active_meta.get("id")
                    else initial_project_id
                )
            except (FileNotFoundError, ValueError):
                pass

    state = _AppState(
        initial_payload=loaded_payload,
        initial_matrix=loaded_matrix,
        project_store=store,
        active_project_id=active_pid,
        active_project_meta=active_meta,
    )

    class AB1WebHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def _send_bytes(
            self,
            status: int,
            content_type: str,
            data: bytes,
            extra_headers: Optional[Dict[str, str]] = None,
        ) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            if extra_headers:
                for k, v in extra_headers.items():
                    self.send_header(k, v)
            self.end_headers()
            self.wfile.write(data)

        def _send_json(self, status: int, obj: Any) -> None:
            data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self._send_bytes(status, "application/json; charset=utf-8", data)

        def _read_body_bytes(self, max_bytes: int = 200 * 1024 * 1024) -> Optional[bytes]:
            try:
                content_length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid Content-Length header."})
                return None
            if content_length <= 0:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Empty request body."})
                return None
            if content_length > max_bytes:
                self._send_json(
                    HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
                    {"error": f"Upload exceeds {max_bytes // (1024 * 1024)} MB limit."},
                )
                return None
            return self.rfile.read(content_length)

        def _read_json_body(self) -> Optional[Dict[str, Any]]:
            body = self._read_body_bytes()
            if body is None:
                return None
            try:
                obj = json.loads(body.decode("utf-8"))
                if not isinstance(obj, dict):
                    raise ValueError("JSON body must be an object.")
                return obj
            except Exception as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": f"Invalid JSON body: {exc}"})
                return None

        def _get_matrix_or_none(self) -> Optional[SNPMatrix]:
            with state.lock:
                if state.matrix is not None:
                    return state.matrix
                cur_store = state.project_store
                cur_pid = state.active_project_id
                cur_payload = state.payload
            if cur_store is not None and cur_pid:
                try:
                    mat = cur_store.get_project_matrix(cur_pid)
                    with state.lock:
                        if state.active_project_id == cur_pid and state.matrix is None:
                            state.matrix = mat
                    return mat
                except Exception:
                    pass
            if cur_payload is not None:
                return _matrix_from_payload(cur_payload)
            return None

        def _require_project_store(self) -> Optional[Any]:
            if state.project_store is None:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Project workspace is not enabled on this server (start with --projects-dir)."},
                )
                return None
            return state.project_store

        def do_GET(self) -> None:  # noqa: N802
            from ..viewer import build_html_report

            parsed = urlparse(self.path)
            path = parsed.path

            if path in ("/", "/index.html"):
                with state.lock:
                    cur_payload = state.payload
                    cur_meta = state.active_project_meta
                    cur_store = state.project_store
                init_projs = cur_store.list_projects() if cur_store is not None else []
                html = build_html_report(
                    cur_payload,
                    server_mode=True,
                    initial_project_meta=cur_meta,
                    projects_enabled=(cur_store is not None),
                    initial_projects=init_projs,
                ).encode("utf-8")
                self._send_bytes(HTTPStatus.OK, "text/html; charset=utf-8", html)
                return

            if path == "/api/health":
                self._send_json(HTTPStatus.OK, {"status": "ok"})
                return

            if path == "/api/payload":
                with state.lock:
                    cur_payload = state.payload or _empty_payload()
                self._send_json(HTTPStatus.OK, cur_payload)
                return

            if path == "/api/projects":
                cur_store = state.project_store
                with state.lock:
                    cur_active = state.active_project_id
                projects = cur_store.list_projects() if cur_store is not None else []
                self._send_json(
                    HTTPStatus.OK,
                    {
                        "projects": projects,
                        "active_project_id": cur_active,
                        "enabled": cur_store is not None,
                    },
                )
                return

            if path.startswith("/api/projects/"):
                cur_store = self._require_project_store()
                if cur_store is None:
                    return
                tail = path[len("/api/projects/"):].strip("/")
                parts = [unquote(p) for p in tail.split("/") if p]
                if len(parts) == 1:
                    pid = parts[0]
                    try:
                        proj = cur_store.get_project(pid)
                    except (FileNotFoundError, KeyError) as exc:
                        self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
                        return
                    except ValueError as exc:
                        self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                        return
                    with state.lock:
                        state.payload = proj["payload"]
                        state.matrix = None
                        state.active_project_id = proj["meta"]["id"]
                        state.active_project_meta = proj["meta"]
                    self._send_json(HTTPStatus.OK, proj)
                    return

                if len(parts) == 3 and parts[1] == "export" and parts[2] == "html":
                    pid = parts[0]
                    try:
                        proj = cur_store.get_project(pid)
                    except (FileNotFoundError, KeyError) as exc:
                        self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
                        return
                    except ValueError as exc:
                        self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                        return
                    html_bytes = build_html_report(
                        proj["payload"],
                        server_mode=False,
                        initial_project_meta=proj["meta"],
                        projects_enabled=False,
                    ).encode("utf-8")
                    safe_pid = _sanitize_filename(pid, "study")
                    self._send_bytes(
                        HTTPStatus.OK,
                        "text/html; charset=utf-8",
                        html_bytes,
                        {"Content-Disposition": f'attachment; filename="{safe_pid}_report.html"'},
                    )
                    return

                self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown endpoint: {path}"})
                return

            if path == "/api/export/csv":
                matrix = self._get_matrix_or_none()
                if matrix is None:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "No analysis available to export."})
                    return
                csv_bytes = format_csv_text(matrix, delimiter=",").encode("utf-8")
                self._send_bytes(
                    HTTPStatus.OK,
                    "text/csv; charset=utf-8",
                    csv_bytes,
                    {"Content-Disposition": 'attachment; filename="snp_matrix.csv"'},
                )
                return

            if path == "/api/export/detailed.csv":
                matrix = self._get_matrix_or_none()
                if matrix is None:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "No analysis available to export."})
                    return
                csv_bytes = format_detailed_csv_text(matrix, delimiter=",").encode("utf-8")
                self._send_bytes(
                    HTTPStatus.OK,
                    "text/csv; charset=utf-8",
                    csv_bytes,
                    {"Content-Disposition": 'attachment; filename="variants_detailed.csv"'},
                )
                return

            if path == "/api/export/diploid.csv":
                matrix = self._get_matrix_or_none()
                if matrix is None:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "No analysis available to export."})
                    return
                csv_bytes = format_diploid_csv_text(matrix, delimiter=",").encode("utf-8")
                self._send_bytes(
                    HTTPStatus.OK,
                    "text/csv; charset=utf-8",
                    csv_bytes,
                    {"Content-Disposition": 'attachment; filename="snp_matrix_diploid.csv"'},
                )
                return

            if path == "/api/export/xlsx":
                matrix = self._get_matrix_or_none()
                if matrix is None:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "No analysis available to export."})
                    return
                xlsx_bytes = build_xlsx_bytes(matrix)
                self._send_bytes(
                    HTTPStatus.OK,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    xlsx_bytes,
                    {"Content-Disposition": 'attachment; filename="snp_matrix.xlsx"'},
                )
                return

            self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown endpoint: {path}"})

        def do_DELETE(self) -> None:  # noqa: N802
            parsed = urlparse(self.path)
            path = parsed.path
            if not path.startswith("/api/projects/"):
                self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown endpoint: {path}"})
                return
            cur_store = self._require_project_store()
            if cur_store is None:
                return
            tail = path[len("/api/projects/"):].strip("/")
            parts = [unquote(p) for p in tail.split("/") if p]
            if len(parts) != 1:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown endpoint: {path}"})
                return
            pid = parts[0]
            try:
                cur_store.delete_project(pid)
            except PermissionError as exc:
                self._send_json(HTTPStatus.FORBIDDEN, {"error": str(exc)})
                return
            except (FileNotFoundError, KeyError) as exc:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
                return
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return

            new_active_id: Optional[str] = None
            with state.lock:
                was_active = state.active_project_id == pid
                if was_active:
                    state.active_project_id = None
                    state.active_project_meta = None
                    state.payload = None
                    state.matrix = None
                else:
                    new_active_id = state.active_project_id

            if was_active:
                remaining = cur_store.list_projects()
                pinned_rem = [p for p in remaining if p.get("pinned")]
                pick = pinned_rem[0] if pinned_rem else (remaining[0] if remaining else None)
                if pick:
                    try:
                        next_proj = cur_store.get_project(str(pick["id"]))
                        with state.lock:
                            state.active_project_id = next_proj["meta"]["id"]
                            state.active_project_meta = next_proj["meta"]
                            state.payload = next_proj["payload"]
                            state.matrix = None
                        new_active_id = next_proj["meta"]["id"]
                    except Exception:
                        pass

            self._send_json(
                HTTPStatus.OK,
                {"deleted": pid, "active_project_id": new_active_id},
            )

        def do_POST(self) -> None:  # noqa: N802
            parsed = urlparse(self.path)
            path = parsed.path

            if path == "/api/projects/demo":
                cur_store = self._require_project_store()
                if cur_store is None:
                    return
                demo_name = "Demo_Sanger_Panel"
                cl_hdr = self.headers.get("Content-Length", "0")
                try:
                    cl_val = int(cl_hdr)
                except ValueError:
                    cl_val = 0
                if cl_val > 0:
                    obj = self._read_json_body()
                    if obj is None:
                        return
                    if obj.get("name"):
                        demo_name = str(obj["name"]).strip() or demo_name
                try:
                    created = cur_store.create_demo_project(name=demo_name)
                except Exception as exc:
                    self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": f"Demo creation failed: {exc}"})
                    return
                with state.lock:
                    state.payload = created["payload"]
                    state.matrix = created.get("matrix")
                    state.active_project_id = created["meta"]["id"]
                    state.active_project_meta = created["meta"]
                self._send_json(
                    HTTPStatus.OK,
                    {
                        "meta": created["meta"],
                        "payload": created["payload"],
                        "ab1_files": created["ab1_files"],
                    },
                )
                return

            if path == "/api/projects/import":
                cur_store = self._require_project_store()
                if cur_store is None:
                    return
                obj = self._read_json_body()
                if obj is None:
                    return
                bundle = obj.get("bundle") if isinstance(obj.get("bundle"), dict) else obj
                imp_name = str(obj["name"]).strip() if obj.get("name") else None
                imp_desc = str(obj["description"]).strip() if "description" in obj and obj["description"] is not None else None
                try:
                    imported = cur_store.import_portable_bundle(
                        bundle,
                        name=imp_name,
                        description=imp_desc,
                    )
                except ValueError as exc:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                    return
                except Exception as exc:
                    self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": f"Import failed: {exc}"})
                    return
                with state.lock:
                    state.payload = imported["payload"]
                    state.matrix = None
                    state.active_project_id = imported["meta"]["id"]
                    state.active_project_meta = imported["meta"]
                self._send_json(
                    HTTPStatus.OK,
                    {
                        "meta": imported["meta"],
                        "payload": imported["payload"],
                        "ab1_files": imported["ab1_files"],
                    },
                )
                return

            if path == "/api/projects":
                cur_store = self._require_project_store()
                if cur_store is None:
                    return
                obj = self._read_json_body()
                if obj is None:
                    return
                try:
                    name = str(obj.get("name") or "").strip()
                    if not name:
                        raise ValueError("Study 'name' is required.")
                    description = str(obj.get("description") or "").strip()
                    ref_bytes = _extract_project_ref_bytes(obj)
                    ab1_files = _extract_project_ab1_files(obj)
                    params = obj.get("params") if isinstance(obj.get("params"), dict) else None
                    ui_state = obj.get("ui_state") if isinstance(obj.get("ui_state"), dict) else None
                except Exception as exc:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": f"Invalid project payload: {exc}"})
                    return

                try:
                    created = cur_store.create_project(
                        name=name,
                        ref_fasta_bytes=ref_bytes,
                        ab1_files=ab1_files,
                        params=params,
                        ui_state=ui_state,
                        description=description,
                    )
                except (ValueError, FileExistsError) as exc:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                    return
                except Exception as exc:
                    self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": f"Project creation failed: {exc}"})
                    return

                with state.lock:
                    state.payload = created["payload"]
                    state.matrix = created.get("matrix")
                    state.active_project_id = created["meta"]["id"]
                    state.active_project_meta = created["meta"]

                self._send_json(
                    HTTPStatus.OK,
                    {
                        "meta": created["meta"],
                        "payload": created["payload"],
                        "ab1_files": created["ab1_files"],
                    },
                )
                return

            if path.startswith("/api/projects/"):
                cur_store = self._require_project_store()
                if cur_store is None:
                    return
                tail = path[len("/api/projects/"):].strip("/")
                parts = [unquote(p) for p in tail.split("/") if p]
                if len(parts) != 2:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown endpoint: {path}"})
                    return
                pid, action = parts[0], parts[1]
                obj = self._read_json_body()
                if obj is None:
                    return

                if action == "ab1":
                    try:
                        new_ab1 = _extract_project_ab1_files(obj)
                        params = obj.get("params") if isinstance(obj.get("params"), dict) else None
                    except Exception as exc:
                        self._send_json(HTTPStatus.BAD_REQUEST, {"error": f"Invalid .ab1 payload: {exc}"})
                        return
                    try:
                        updated = cur_store.add_ab1_files(pid, new_ab1, params=params)
                    except PermissionError as exc:
                        self._send_json(HTTPStatus.FORBIDDEN, {"error": str(exc)})
                        return
                    except (FileNotFoundError, KeyError) as exc:
                        self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
                        return
                    except ValueError as exc:
                        self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                        return
                    except Exception as exc:
                        self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": f"Failed to add .ab1 files: {exc}"})
                        return

                    with state.lock:
                        state.payload = updated["payload"]
                        state.matrix = updated.get("matrix")
                        state.active_project_id = updated["meta"]["id"]
                        state.active_project_meta = updated["meta"]

                    self._send_json(
                        HTTPStatus.OK,
                        {
                            "meta": updated["meta"],
                            "payload": updated["payload"],
                            "ab1_files": updated["ab1_files"],
                        },
                    )
                    return

                if action == "state":
                    ui_state = obj.get("ui_state") if isinstance(obj.get("ui_state"), dict) else None
                    new_name = obj.get("name")
                    if new_name is not None:
                        new_name = str(new_name).strip()
                    new_desc = obj.get("description") if "description" in obj else None
                    if new_desc is not None:
                        new_desc = str(new_desc).strip()
                    try:
                        meta = cur_store.update_project_state(
                            pid,
                            ui_state=ui_state,
                            name=new_name,
                            description=new_desc,
                        )
                    except PermissionError as exc:
                        self._send_json(HTTPStatus.FORBIDDEN, {"error": str(exc)})
                        return
                    except (FileNotFoundError, KeyError) as exc:
                        self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
                        return
                    except ValueError as exc:
                        self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                        return

                    with state.lock:
                        if state.active_project_id == pid:
                            state.active_project_meta = meta
                    self._send_json(HTTPStatus.OK, {"meta": meta})
                    return

                if action == "duplicate":
                    new_name = str(obj.get("name") or "").strip()
                    if not new_name:
                        self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Duplicate 'name' is required."})
                        return
                    try:
                        copied = cur_store.duplicate_project(pid, new_name)
                    except (FileNotFoundError, KeyError) as exc:
                        self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
                        return
                    except (ValueError, FileExistsError) as exc:
                        self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                        return
                    except Exception as exc:
                        self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": f"Duplicate failed: {exc}"})
                        return

                    with state.lock:
                        state.payload = copied["payload"]
                        state.matrix = None
                        state.active_project_id = copied["meta"]["id"]
                        state.active_project_meta = copied["meta"]

                    self._send_json(HTTPStatus.OK, copied)
                    return

                self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown endpoint: {path}"})
                return

            if path != "/api/analyze":
                self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown endpoint: {path}"})
                return

            body = self._read_body_bytes(max_bytes=100 * 1024 * 1024)
            if body is None:
                return
            content_type = self.headers.get("Content-Type", "")

            try:
                if "multipart/form-data" in content_type.lower():
                    ref_file, ab1_files, fields = _parse_multipart_form(content_type, body)
                elif "application/json" in content_type.lower() or body.lstrip().startswith(b"{"):
                    ref_file, ab1_files, fields = _parse_json_analyze(body)
                else:
                    self._send_json(
                        HTTPStatus.UNSUPPORTED_MEDIA_TYPE,
                        {"error": "Expected multipart/form-data or application/json."},
                    )
                    return

                if ref_file is None or not ref_file[1].strip():
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Reference FASTA file is required."})
                    return
                if not ab1_files:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "At least one .ab1 file is required."})
                    return

                min_phred = int(fields.get("min_phred", 20))
                min_secondary_ratio = float(
                    fields.get("min_secondary_ratio", fields.get("min_het_ratio", 0.25))
                )
                trim_error_prob = float(
                    fields.get("trim_error_prob", fields.get("trim_error", 0.05))
                )
                min_trim_len = int(fields.get("min_trim_len", 30))
                window_bp = int(fields.get("window_bp", fields.get("window", 15)))
            except Exception as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": f"Invalid request payload: {exc}"})
                return

            try:
                from ..snp_caller import run_analysis

                with tempfile.TemporaryDirectory(prefix="ab1_snp_web_") as tmpdir:
                    ref_path = os.path.join(tmpdir, ref_file[0])
                    with open(ref_path, "wb") as rf:
                        rf.write(ref_file[1])

                    ab1_paths: List[str] = []
                    used_names: Dict[str, int] = {}
                    for fname, fbytes in ab1_files:
                        count = used_names.get(fname, 0)
                        used_names[fname] = count + 1
                        if count > 0:
                            stem, ext = os.path.splitext(fname)
                            save_name = f"{stem}_{count + 1}{ext}"
                        else:
                            save_name = fname
                        fpath = os.path.join(tmpdir, save_name)
                        with open(fpath, "wb") as af:
                            af.write(fbytes)
                        ab1_paths.append(fpath)

                    matrix = run_analysis(
                        ref_path,
                        ab1_paths,
                        min_phred=min_phred,
                        min_secondary_ratio=min_secondary_ratio,
                        trim_error_prob=trim_error_prob,
                        min_trim_len=min_trim_len,
                    )
                    payload = build_report_payload(matrix, window_bp=window_bp)

                with state.lock:
                    state.matrix = matrix
                    state.payload = payload
                    state.active_project_id = None
                    state.active_project_meta = None

                self._send_json(HTTPStatus.OK, payload)
            except Exception as exc:
                self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": f"Analysis failed: {exc}"})

    server = _FastThreadingHTTPServer((host, port), AB1WebHandler)
    return server


def serve_webapp(
    host: str = "127.0.0.1",
    port: int = 8765,
    initial_payload: Optional[Dict[str, Any]] = None,
    initial_matrix: Optional[SNPMatrix] = None,
    projects_dir: Optional[str] = None,
    initial_project_id: Optional[str] = None,
    on_ready: Optional[Callable[[ThreadingHTTPServer], None]] = None,
) -> None:
    """Start the lightweight AB1 SNP Suite web application server."""
    server = create_webapp_server(
        host=host,
        port=port,
        initial_payload=initial_payload,
        initial_matrix=initial_matrix,
        projects_dir=projects_dir,
        initial_project_id=initial_project_id,
    )
    bound_host, bound_port = server.server_address[:2]
    if on_ready is not None:
        on_ready(server)
    print(f"AB1 SNP Suite web app running at http://{bound_host}:{bound_port} (Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
