"""Offline single-file HTML5 Chromatogram Comparator facade & web server re-exports."""

from __future__ import annotations

from importlib import resources
from pathlib import Path
from typing import Any, Dict, List, Optional

from .citation import get_citation_meta
from .web.server import (
    _AppState,
    _empty_payload,
    _extract_project_ab1_files,
    _extract_project_ref_bytes,
    _matrix_from_payload,
    _parse_json_analyze,
    _parse_multipart_form,
    _safe_inline_json,
    _sanitize_filename,
    create_webapp_server,
    serve_webapp,
)

_JS_MODULES = (
    "i18n.js",
    "citation.js",
    "annotation.js",
    "help.js",
    "app.js",
)


def _load_web_assets() -> tuple[str, str, str]:
    """Load modular HTML template, CSS, and ordered JS assets via importlib.resources."""
    web_root = resources.files("ab1_snp_suite.web")
    template_html = (web_root / "templates" / "index.html").read_text(encoding="utf-8")
    css_text = (web_root / "static" / "css" / "styles.css").read_text(encoding="utf-8")
    js_parts = [
        (web_root / "static" / "js" / fname).read_text(encoding="utf-8")
        for fname in _JS_MODULES
    ]
    js_bundle = "\n".join(js_parts)
    return template_html, css_text, js_bundle


def build_html_report(
    payload: Optional[Dict[str, Any]],
    server_mode: bool = False,
    initial_project_meta: Optional[Dict[str, Any]] = None,
    projects_enabled: bool = False,
    initial_projects: Optional[List[Dict[str, Any]]] = None,
) -> str:
    """Render the self-contained HTML5 Chromatogram Comparator app as a string.

    When `payload` includes compact `full_traces`, redundant per-SNP `chromatograms` /
    `windows` arrays are omitted from the embedded HTML payload (reducing multi-sample
    HTML size dramatically while supporting continuous 1..ref_len FinchTV navigation).
    """
    effective_payload = payload if payload is not None else _empty_payload()
    if effective_payload.get("full_traces"):
        embed_payload = {
            k: v
            for k, v in effective_payload.items()
            if k not in ("chromatograms", "windows", "variants_detailed")
        }
        embed_payload["chromatograms"] = {}
        embed_payload["variants_detailed"] = []
    else:
        embed_payload = effective_payload

    template_html, css_text, js_bundle = _load_web_assets()

    payload_json = _safe_inline_json(embed_payload)
    meta_json = _safe_inline_json(initial_project_meta or {})
    projects_json = _safe_inline_json(initial_projects or [])
    citation_json = _safe_inline_json(get_citation_meta())

    # Assemble static assets first, then config flags, then data payloads last
    html = template_html.replace("/*__INLINE_CSS__*/", css_text)
    html = html.replace("/*__INLINE_JS__*/", js_bundle)
    html = html.replace("__SERVER_MODE__", "true" if server_mode else "false")
    html = html.replace(
        "__PROJECTS_ENABLED__", "true" if (server_mode and projects_enabled) else "false"
    )
    html = html.replace("__CITATION_META_JSON__", citation_json)
    html = html.replace("__INITIAL_PROJECTS_JSON__", projects_json)
    html = html.replace("__PROJECT_META_JSON__", meta_json)
    html = html.replace("__PAYLOAD_JSON__", payload_json)
    return html


def render_html_report(
    payload: Dict[str, Any],
    out_path: str,
    initial_project_meta: Optional[Dict[str, Any]] = None,
) -> str:
    """Write a completely offline, single-file HTML5 Chromatogram Comparator report."""
    path = Path(out_path)
    if path.parent and str(path.parent) not in ("", "."):
        path.parent.mkdir(parents=True, exist_ok=True)
    html = build_html_report(
        payload,
        server_mode=False,
        initial_project_meta=initial_project_meta,
        projects_enabled=False,
    )
    path.write_text(html, encoding="utf-8")
    return str(path)


__all__ = [
    "_AppState",
    "_empty_payload",
    "_extract_project_ab1_files",
    "_extract_project_ref_bytes",
    "_matrix_from_payload",
    "_parse_json_analyze",
    "_parse_multipart_form",
    "_safe_inline_json",
    "_sanitize_filename",
    "build_html_report",
    "create_webapp_server",
    "render_html_report",
    "serve_webapp",
]
