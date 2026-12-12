"""Unit tests for ProjectStore multi-study persistence and pinned CD5L study."""

from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from ab1_snp_suite import __version__, create_demo_dataset_bytes
from ab1_snp_suite.cli import main as cli_main
from ab1_snp_suite.projects import ProjectStore
from ab1_snp_suite.viewer import build_html_report, serve_webapp
from tests.abif_factory import create_synthetic_ab1
from tests.test_alignment_and_snps import build_test_reference
from tests.test_exporter_cli_web import _read_xlsx_sheets


class TestProjectStore(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self.tmpdir = Path(self._tmpdir.name)
        self.store = ProjectStore(str(self.tmpdir / "projects"))
        self.ref_seq = build_test_reference(300)
        self.ref_fasta = self.tmpdir / "ref.fasta"
        self.ref_fasta.write_text(f">TestGene\n{self.ref_seq}\n", encoding="utf-8")

        self.p_wt = create_synthetic_ab1(
            self.tmpdir / "01_wt.ab1", self.ref_seq, sample_name="Sample_WT"
        )
        self.p_hom = create_synthetic_ab1(
            self.tmpdir / "02_hom.ab1",
            self.ref_seq,
            sample_name="Sample_Hom",
            hom_snps={80: "G"},
        )
        self.p_het = create_synthetic_ab1(
            self.tmpdir / "03_het.ab1",
            self.ref_seq,
            sample_name="Sample_Het",
            het_snps={120: ("T", "C", 0.45)},
        )

    def tearDown(self) -> None:
        self._tmpdir.cleanup()

    def test_create_list_add_state_duplicate_bundle_delete_lifecycle(self) -> None:
        # 1. Create a pinned study (with plain sequence without '>' to test auto-wrapping)
        pinned = self.store.create_project(
            name="CD5L Sabit Çalışma",
            ref_fasta_bytes=self.ref_seq.encode("utf-8"),
            ab1_files=[("01_wt.ab1", self.p_wt.read_bytes())],
            project_id="pinned_ref",
            pinned=True,
            ui_state={"minPhred": 20, "xZoom": 1.2},
        )
        self.assertEqual(pinned["meta"]["id"], "pinned_ref")
        self.assertTrue(pinned["meta"]["pinned"])
        self.assertEqual(pinned["meta"]["sample_count"], 1)
        self.assertEqual(pinned["meta"]["ref_length"], 300)
        self.assertIn("full_traces", pinned["payload"])

        # 2. Create a normal study
        created = self.store.create_project(
            name="Yeni Örnek Çalışma",
            ref_fasta_bytes=self.ref_fasta.read_bytes(),
            ab1_files=[
                ("01_wt.ab1", self.p_wt.read_bytes()),
                ("02_hom.ab1", self.p_hom.read_bytes()),
            ],
        )
        pid = created["meta"]["id"]
        self.assertFalse(created["meta"]["pinned"])
        self.assertEqual(created["meta"]["sample_count"], 2)
        self.assertIn(80, created["payload"]["positions"])

        # 3. list_projects puts pinned first
        listed = self.store.list_projects()
        self.assertEqual(len(listed), 2)
        self.assertEqual(listed[0]["id"], "pinned_ref")
        self.assertEqual(listed[1]["id"], pid)

        # 4. Pinned protections: add_ab1_files, rename, and delete must raise PermissionError
        with self.assertRaises(PermissionError):
            self.store.add_ab1_files("pinned_ref", [("02_hom.ab1", self.p_hom.read_bytes())])
        with self.assertRaises(PermissionError):
            self.store.update_project_state("pinned_ref", name="Renamed")
        with self.assertRaises(PermissionError):
            self.store.delete_project("pinned_ref")

        # Updating ui_state on pinned project IS allowed
        upd_pinned = self.store.update_project_state(
            "pinned_ref", ui_state={"minPhred": 25, "xZoom": 1.5}
        )
        self.assertEqual(upd_pinned["ui_state"]["minPhred"], 25)

        # 5. Add .ab1 incrementally to non-pinned study -> re-analyzes with 3 samples & new SNP pos 120
        added = self.store.add_ab1_files(pid, [("03_het.ab1", self.p_het.read_bytes())])
        self.assertEqual(added["meta"]["sample_count"], 3)
        self.assertEqual(len(added["ab1_files"]), 3)
        self.assertIn(80, added["payload"]["positions"])
        self.assertIn(120, added["payload"]["positions"])

        # 6. get_project & get_project_matrix
        fetched = self.store.get_project(pid)
        self.assertEqual(fetched["meta"]["sample_count"], 3)
        mat = self.store.get_project_matrix(pid)
        self.assertEqual(len(mat.samples), 3)
        self.assertIn(120, mat.positions)

        # 7. Duplicate pinned study -> non-pinned editable copy
        dup = self.store.duplicate_project("pinned_ref", "CD5L Kopya")
        dup_id = dup["meta"]["id"]
        self.assertNotEqual(dup_id, "pinned_ref")
        self.assertFalse(dup["meta"]["pinned"])
        self.assertEqual(dup["meta"]["name"], "CD5L Kopya")
        dup_added = self.store.add_ab1_files(dup_id, [("02_hom.ab1", self.p_hom.read_bytes())])
        self.assertEqual(dup_added["meta"]["sample_count"], 2)

        # 8. Export portable bundle
        bundle = self.store.export_portable_bundle(pid)
        self.assertEqual(bundle["format"], "ab1-snp-project-v1")
        self.assertEqual(bundle["meta"]["id"], pid)
        self.assertIn("full_traces", bundle["payload"])

        # 9. Delete non-pinned project
        self.store.delete_project(pid)
        with self.assertRaises((KeyError, FileNotFoundError)):
            self.store.get_project(pid)

    def test_import_from_paths_and_path_traversal_blocked(self) -> None:
        imported = self.store.import_project_from_paths(
            name="Path Import",
            ref_fasta_path=str(self.ref_fasta),
            ab1_paths=[str(self.p_wt), str(self.p_hom)],
            project_id="path_import_01",
        )
        self.assertEqual(imported["meta"]["id"], "path_import_01")
        self.assertEqual(imported["meta"]["sample_count"], 2)

        for bad_id in ("../escape", "..", "a/b", "bad\\id", ""):
            with self.subTest(bad_id=bad_id):
                with self.assertRaises((ValueError, KeyError, FileNotFoundError)):
                    self.store.get_project(bad_id)

    def test_seeded_pinned_cd5l_project_integrity(self) -> None:
        repo_projects = Path(__file__).resolve().parent.parent / "projects"
        if not (repo_projects / "cd5l" / "meta.json").is_file():
            self.skipTest("Seeded projects/cd5l not present")
        store = ProjectStore(str(repo_projects))
        proj = store.get_project("cd5l")
        meta = proj["meta"]
        self.assertEqual(meta["id"], "cd5l")
        self.assertTrue(meta["pinned"])
        self.assertEqual(meta["sample_count"], 56)
        self.assertEqual(meta["ref_length"], 525)
        self.assertEqual(len(proj["ab1_files"]), 56)
        self.assertEqual(len(proj["payload"]["full_traces"]), 56)

    def test_live_projects_rest_api_and_pinned_guards(self) -> None:
        # Seed a pinned study in temp projects_dir
        self.store.create_project(
            name="CD5L Pinned Test",
            ref_fasta_bytes=self.ref_fasta.read_bytes(),
            ab1_files=[
                ("01_wt.ab1", self.p_wt.read_bytes()),
                ("02_hom.ab1", self.p_hom.read_bytes()),
            ],
            project_id="cd5l_pin",
            pinned=True,
        )

        ready_evt = threading.Event()
        holder = {}

        def _on_ready(srv: object) -> None:
            holder["server"] = srv
            ready_evt.set()

        t = threading.Thread(
            target=serve_webapp,
            kwargs={
                "host": "127.0.0.1",
                "port": 0,
                "projects_dir": str(self.tmpdir / "projects"),
                "initial_project_id": "cd5l_pin",
                "on_ready": _on_ready,
            },
            daemon=True,
        )
        t.start()
        self.assertTrue(ready_evt.wait(timeout=5.0))
        server = holder["server"]
        host, port = server.server_address[:2]
        base = f"http://{host}:{port}"

        def _json_req(method: str, path: str, body: dict = None):
            data = json.dumps(body).encode("utf-8") if body is not None else None
            headers = {"Content-Type": "application/json"} if data is not None else {}
            req = urllib.request.Request(f"{base}{path}", data=data, headers=headers, method=method)
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))

        try:
            # 1. GET /api/projects
            st, data = _json_req("GET", "/api/projects")
            self.assertEqual(st, 200)
            self.assertEqual(data["active_project_id"], "cd5l_pin")
            self.assertEqual(len(data["projects"]), 1)

            # 2. Lazy /api/export/xlsx on preloaded project
            with urllib.request.urlopen(f"{base}/api/export/xlsx", timeout=10) as resp:
                self.assertEqual(resp.status, 200)
                sheets = _read_xlsx_sheets(resp.read())
                self.assertEqual(len(sheets), 6)

            # 3. Pinned guards: add ab1 -> 403, rename -> 403, delete -> 403
            for method, path, body in (
                (
                    "POST",
                    "/api/projects/cd5l_pin/ab1",
                    {"ab1_files": [{"filename": "03_het.ab1", "content_b64": base64.b64encode(self.p_het.read_bytes()).decode()}]},
                ),
                ("POST", "/api/projects/cd5l_pin/state", {"name": "BlockedRename"}),
                ("DELETE", "/api/projects/cd5l_pin", None),
            ):
                with self.assertRaises(urllib.error.HTTPError) as ctx:
                    _json_req(method, path, body)
                self.assertEqual(ctx.exception.code, 403)

            # 4. Saving ui_state on pinned project -> 200
            st, st_res = _json_req("POST", "/api/projects/cd5l_pin/state", {"ui_state": {"minPhred": 25}})
            self.assertEqual(st, 200)
            self.assertEqual(st_res["meta"]["ui_state"]["minPhred"], 25)

            # 5. POST /api/projects (create new study via ref_text)
            st, created = _json_req(
                "POST",
                "/api/projects",
                {
                    "name": "Yeni API Çalışması",
                    "ref_text": f">ApiRef\n{self.ref_seq}\n",
                    "ab1_files": [
                        {"filename": "01_wt.ab1", "content_b64": base64.b64encode(self.p_wt.read_bytes()).decode()},
                        {"filename": "02_hom.ab1", "content_b64": base64.b64encode(self.p_hom.read_bytes()).decode()},
                    ],
                },
            )
            self.assertEqual(st, 200)
            new_id = created["meta"]["id"]
            self.assertEqual(created["meta"]["sample_count"], 2)

            # 6. POST /api/projects/<id>/ab1 -> adds 3rd sample with pos 120 het
            st, added = _json_req(
                "POST",
                f"/api/projects/{new_id}/ab1",
                {
                    "ab1_files": [
                        {"filename": "03_het.ab1", "content_b64": base64.b64encode(self.p_het.read_bytes()).decode()}
                    ]
                },
            )
            self.assertEqual(st, 200)
            self.assertEqual(added["meta"]["sample_count"], 3)
            self.assertIn(120, added["payload"]["positions"])

            # 7. GET /api/projects/<id>/export/html -> offline HTML with zero external URLs
            with urllib.request.urlopen(f"{base}/api/projects/{new_id}/export/html", timeout=10) as resp:
                self.assertEqual(resp.status, 200)
                exp_html = resp.read().decode("utf-8")
                self.assertNotIn("http://", exp_html.lower())
                self.assertNotIn("https://", exp_html.lower())
                self.assertIn("reportDataJson", exp_html)

            # 8. POST /api/projects/cd5l_pin/duplicate -> non-pinned copy
            st, dup = _json_req("POST", "/api/projects/cd5l_pin/duplicate", {"name": "CD5L Kopya API"})
            self.assertEqual(st, 200)
            dup_id = dup["meta"]["id"]
            self.assertFalse(dup["meta"]["pinned"])

            # 9. GET /api/projects/<id> switches active project; DELETE removes non-pinned
            st, got = _json_req("GET", f"/api/projects/{new_id}")
            self.assertEqual(st, 200)
            self.assertEqual(got["meta"]["id"], new_id)

            st, _ = _json_req("DELETE", f"/api/projects/{dup_id}")
            self.assertEqual(st, 200)
            st, _ = _json_req("DELETE", f"/api/projects/{new_id}")
            self.assertEqual(st, 200)
        finally:
            server.shutdown()
            t.join(timeout=5.0)
            self.assertFalse(t.is_alive())

    def test_synced_numeric_sliders_and_workspace_ui_in_jsc(self) -> None:
        proj = self.store.create_project(
            name="UI Sync Test",
            ref_fasta_bytes=self.ref_fasta.read_bytes(),
            ab1_files=[
                ("01_wt.ab1", self.p_wt.read_bytes()),
                ("02_hom.ab1", self.p_hom.read_bytes()),
            ],
            pinned=True,
        )
        html = build_html_report(proj["payload"], server_mode=False)
        self.assertNotIn("http://", html.lower())
        self.assertNotIn("https://", html.lower())

        for marker in (
            'id="minPhredNum"',
            'id="minRatioNum"',
            'id="xZoomNum"',
            'id="yGainNum"',
            'id="studyWorkspaceBar"',
            'id="projectSelect"',
            'id="newStudyBtn"',
            'id="addAb1Btn"',
            'id="saveStudyBtn"',
            'id="duplicateStudyBtn"',
            'id="deleteStudyBtn"',
            'id="exportStudyFileBtn"',
            'id="importStudyFileInput"',
            'id="dupAndAddAb1Btn"',
        ):
            self.assertIn(marker, html, f"Missing UI marker: {marker!r}")

        jsc_bin = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc"
        if os.path.isfile(jsc_bin):
            m_json = re.search(
                r'<script\s+id="reportDataJson"\s+type="application/json">(.*?)</script>',
                html,
                flags=re.DOTALL,
            )
            embedded = json.loads(m_json.group(1))
            js_code = re.findall(r"<script>(.*?)</script>", html, flags=re.DOTALL)[-1]
            harness = (
                "var __rawPayload = " + json.dumps(embedded) + ";\n"
                "var __mkEl = function(id) {\n"
                "  return { id: id, value: '', textContent: id === 'reportDataJson' ? JSON.stringify(__rawPayload) : '',\n"
                "    innerHTML: '', checked: true, disabled: false, style: {}, clientWidth: 960, width: 960, height: 400,\n"
                "    classList: { add: function(){}, remove: function(){}, toggle: function(){}, contains: function(){ return false; } },\n"
                "    getContext: function(){ return { setTransform:function(){}, fillRect:function(){}, strokeRect:function(){},\n"
                "      beginPath:function(){}, moveTo:function(){}, lineTo:function(){}, stroke:function(){}, save:function(){},\n"
                "      restore:function(){}, clip:function(){}, rect:function(){}, setLineDash:function(){}, fillText:function(){},\n"
                "      measureText:function(){ return { width: 40 }; } }; },\n"
                "    querySelectorAll: function(){ return []; }, addEventListener: function(){},\n"
                "    getBoundingClientRect: function(){ return { left: 0, top: 0, width: 960, height: 400 }; },\n"
                "    setAttribute: function(){}, getAttribute: function(){ return ''; } };\n"
                "};\n"
                "var __els = {};\n"
                "var document = { readyState: 'complete', documentElement: { setAttribute: function(){} },\n"
                "  getElementById: function(id){ if (!__els[id]) __els[id] = __mkEl(id); return __els[id]; },\n"
                "  querySelectorAll: function(){ return []; }, addEventListener: function(){} };\n"
                "var window = { devicePixelRatio: 1, addEventListener: function(){},\n"
                "  getComputedStyle: function(){ return { getPropertyValue: function(){ return ''; } }; } };\n"
                "var getComputedStyle = window.getComputedStyle;\n"
                + js_code
                + "\nvar api = window.__ab1Suite;\n"
                "api.applyUiState({ min_phred: 28, min_secondary_ratio: 0.35, x_zoom: 1.75, y_gain: 1.4 });\n"
                "var ui1 = api.collectUiState();\n"
                "__els['minPhredNum'].value = '33'; __els['minPhredNum'].oninput({ target: __els['minPhredNum'] });\n"
                "__els['minRatioNum'].value = '0.42'; __els['minRatioNum'].oninput({ target: __els['minRatioNum'] });\n"
                "__els['xZoomNum'].value = '2.25'; __els['xZoomNum'].oninput({ target: __els['xZoomNum'] });\n"
                "__els['yGainNum'].value = '1.85'; __els['yGainNum'].oninput({ target: __els['yGainNum'] });\n"
                "var ui2 = api.collectUiState();\n"
                "var wZoomIn = __els['chromCanvas'].style.width;\n"
                "var hbZoomIn = api.getEffectiveHalfBp();\n"
                "__els['xZoomNum'].value = '1.0'; __els['xZoomNum'].oninput({ target: __els['xZoomNum'] });\n"
                "var w10 = __els['chromCanvas'].style.width; var hb10 = api.getEffectiveHalfBp();\n"
                "__els['xZoomNum'].value = '0.4'; __els['xZoomNum'].oninput({ target: __els['xZoomNum'] });\n"
                "var w04 = __els['chromCanvas'].style.width; var hb04 = api.getEffectiveHalfBp();\n"
                "__els['xZoomNum'].value = '0.15'; __els['xZoomNum'].oninput({ target: __els['xZoomNum'] });\n"
                "var w015 = __els['chromCanvas'].style.width; var hb015 = api.getEffectiveHalfBp();\n"
                "print(JSON.stringify({ ui1: ui1, ui2: ui2, sPhred: __els['filterPhred'].value, sRatio: __els['filterRatio'].value, sZoom: __els['xZoomSlider'].value, sGain: __els['yGainSlider'].value, wZoomIn: wZoomIn, w10: w10, w04: w04, w015: w015, hbZoomIn: hbZoomIn, hb10: hb10, hb04: hb04, hb015: hb015 }));\n"
            )
            hp = self.tmpdir / "test_sync_ui.js"
            hp.write_text(harness, encoding="utf-8")
            proc = subprocess.run([jsc_bin, str(hp)], capture_output=True, text=True)
            self.assertEqual(proc.returncode, 0, f"jsc sync test failed: {proc.stderr}\n{proc.stdout}")
            out = json.loads(proc.stdout.strip())
            self.assertEqual(out["ui1"]["min_phred"], 28)
            self.assertAlmostEqual(float(out["ui1"]["min_secondary_ratio"]), 0.35, places=2)
            self.assertAlmostEqual(float(out["ui1"]["x_zoom"]), 1.75, places=2)
            self.assertAlmostEqual(float(out["ui1"]["y_gain"]), 1.4, places=2)
            self.assertEqual(out["ui2"]["min_phred"], 33)
            self.assertEqual(str(out["sPhred"]), "33")
            self.assertAlmostEqual(float(out["sRatio"]), 0.42, places=2)
            self.assertAlmostEqual(float(out["sZoom"]), 0.15, places=2)
            self.assertAlmostEqual(float(out["sGain"]), 1.85, places=2)
            # Fixed full container width across all X-Zoom levels; zooming out reveals more bp!
            self.assertEqual(out["wZoomIn"], out["w10"])
            self.assertEqual(out["w10"], out["w04"])
            self.assertEqual(out["w04"], out["w015"])
            self.assertLess(out["hbZoomIn"], out["hb10"])
            self.assertLess(out["hb10"], out["hb04"])
            self.assertLess(out["hb04"], out["hb015"])

    def test_macos_launcher_script(self) -> None:
        launcher = Path(__file__).resolve().parent.parent / "AB1_SNP_Suite_Baslat.command"
        self.assertTrue(launcher.is_file(), "Missing AB1_SNP_Suite_Baslat.command launcher")
        text = launcher.read_text(encoding="utf-8")
        self.assertIn("--projects-dir", text)
        self.assertNotIn("--project cd5l", text, "Launcher should open Home Start Page by default")
        if sys.platform != "win32":
            self.assertTrue(os.access(launcher, os.X_OK), "Launcher script must be executable")
            proc = subprocess.run(["bash", "-n", str(launcher)], capture_output=True, text=True)
            self.assertEqual(proc.returncode, 0, f"bash -n failed: {proc.stderr}")

    def test_cli_demo_subcommand(self) -> None:
        out_demo = self.tmpdir / "demo_cli_out"
        rc = cli_main(["demo", "--out", str(out_demo)])
        self.assertEqual(rc, 0)
        for fname in (
            "snp_matrix.csv",
            "snp_matrix.tsv",
            "snp_matrix_diploid.csv",
            "variants_detailed.csv",
            "snp_matrix.xlsx",
            "report_data.json",
            "chromatogram_report.html",
        ):
            self.assertTrue((out_demo / fname).is_file(), f"Missing demo artifact: {fname}")
        sheets = _read_xlsx_sheets((out_demo / "snp_matrix.xlsx").read_bytes())
        self.assertEqual(len(sheets), 6)
        self.assertEqual(len(sheets["Sample_QC"]) - 1, 6)
        html = (out_demo / "chromatogram_report.html").read_text(encoding="utf-8")
        self.assertNotIn("http://", html.lower())
        self.assertNotIn("https://", html.lower())
        self.assertIn("DEMO_GENE_EX1_EX2", html)

    def test_home_boot_demo_import_endpoints_and_ui_jsc(self) -> None:
        # Seed one pinned project in temp projects_dir, launch serve_webapp with initial_project_id=None
        self.store.create_project(
            name="Pinned Study Home",
            ref_fasta_bytes=self.ref_fasta.read_bytes(),
            ab1_files=[
                ("01_wt.ab1", self.p_wt.read_bytes()),
                ("02_hom.ab1", self.p_hom.read_bytes()),
            ],
            project_id="pinned_home",
            pinned=True,
            description="Pinned reference study",
        )

        ready_evt = threading.Event()
        holder = {}

        def _on_ready(srv: object) -> None:
            holder["server"] = srv
            ready_evt.set()

        t = threading.Thread(
            target=serve_webapp,
            kwargs={
                "host": "127.0.0.1",
                "port": 0,
                "projects_dir": str(self.tmpdir / "projects"),
                "initial_project_id": None,
                "on_ready": _on_ready,
            },
            daemon=True,
        )
        t.start()
        self.assertTrue(ready_evt.wait(timeout=5.0))
        server = holder["server"]
        host, port = server.server_address[:2]
        base = f"http://{host}:{port}"

        def _json_req(method: str, path: str, body: dict = None):
            data = json.dumps(body).encode("utf-8") if body is not None else None
            headers = {"Content-Type": "application/json"} if data is not None else {}
            req = urllib.request.Request(f"{base}{path}", data=data, headers=headers, method=method)
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))

        try:
            # 1. Default Home boot: active_project_id is None & GET / renders Home Start Page
            st, listed = _json_req("GET", "/api/projects")
            self.assertEqual(st, 200)
            self.assertIsNone(listed["active_project_id"])
            self.assertEqual(len(listed["projects"]), 1)

            with urllib.request.urlopen(f"{base}/", timeout=10) as resp:
                self.assertEqual(resp.status, 200)
                home_html = resp.read().decode("utf-8")
            self.assertNotIn("http://", home_html.lower())
            self.assertNotIn("https://", home_html.lower())
            for marker in (
                'id="homeView"',
                'id="workspaceView"',
                'id="homeNewStudyBtn"',
                'id="homeDemoBtn"',
                'id="projectGrid"',
                'id="goHomeBtn"',
                'id="saveStateBadge"',
                'id="editStudyMetaModal"',
            ):
                self.assertIn(marker, home_html, f"Missing Home/App marker: {marker!r}")

            # 2. POST /api/projects/demo -> creates & activates 6-sample demo study with 3 regions
            st, demo_res = _json_req("POST", "/api/projects/demo", {})
            self.assertEqual(st, 200)
            demo_id = demo_res["meta"]["id"]
            self.assertEqual(demo_res["meta"]["sample_count"], 6)
            self.assertEqual(demo_res["meta"]["region_count"], 3)

            # 3. Update description via POST /api/projects/<id>/state
            st, upd_res = _json_req(
                "POST",
                f"/api/projects/{demo_id}/state",
                {"description": "Edited note via API"},
            )
            self.assertEqual(st, 200)
            self.assertEqual(upd_res["meta"]["description"], "Edited note via API")

            # 4. POST /api/projects/import -> persists portable bundle into library
            bundle = self.store.export_portable_bundle(demo_id)
            st, imp_res = _json_req(
                "POST",
                "/api/projects/import",
                {"bundle": bundle, "name": "Imported Via API", "description": "API bundle note"},
            )
            self.assertEqual(st, 200)
            self.assertEqual(imp_res["meta"]["name"], "Imported Via API")
            self.assertEqual(imp_res["meta"]["description"], "API bundle note")
            self.assertEqual(imp_res["meta"]["region_count"], 3)

            # 5. Execute Home Start Page JS in jsc: verify Home boot, switchView, and dirty-state toggle
            jsc_bin = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc"
            if os.path.isfile(jsc_bin):
                m_proj = re.search(
                    r'<script\s+id="initialProjectsJson"\s+type="application/json">(.*?)</script>',
                    home_html,
                    flags=re.DOTALL,
                )
                self.assertIsNotNone(m_proj)
                init_projs = json.loads(m_proj.group(1))
                js_code = re.findall(r"<script>(.*?)</script>", home_html, flags=re.DOTALL)[-1]
                harness = (
                    "var __initProjs = " + json.dumps(init_projs) + ";\n"
                    "var __mkEl = function(id) {\n"
                    "  var _cls = {};\n"
                    "  return { id: id, value: '', textContent: id === 'initialProjectsJson' ? JSON.stringify(__initProjs) : (id === 'reportDataJson' ? '{}' : ''),\n"
                    "    innerHTML: '', checked: true, disabled: false, style: {}, clientWidth: 960, width: 960, height: 400,\n"
                    "    classList: {\n"
                    "      add: function(c){ _cls[c] = true; },\n"
                    "      remove: function(c){ delete _cls[c]; },\n"
                    "      toggle: function(c, force){ if (force === undefined) { if (_cls[c]) delete _cls[c]; else _cls[c] = true; } else if (force) _cls[c] = true; else delete _cls[c]; },\n"
                    "      contains: function(c){ return !!_cls[c]; }\n"
                    "    },\n"
                    "    getContext: function(){ return { setTransform:function(){}, fillRect:function(){}, strokeRect:function(){},\n"
                    "      beginPath:function(){}, moveTo:function(){}, lineTo:function(){}, stroke:function(){}, save:function(){},\n"
                    "      restore:function(){}, clip:function(){}, rect:function(){}, setLineDash:function(){}, fillText:function(){},\n"
                    "      measureText:function(){ return { width: 40 }; } }; },\n"
                    "    querySelectorAll: function(){ return []; }, addEventListener: function(){},\n"
                    "    getBoundingClientRect: function(){ return { left: 0, top: 0, width: 960, height: 400 }; },\n"
                    "    setAttribute: function(){}, getAttribute: function(){ return ''; } };\n"
                    "};\n"
                    "var __els = {};\n"
                    "var document = { readyState: 'complete', documentElement: { setAttribute: function(){} },\n"
                    "  getElementById: function(id){ if (!__els[id]) __els[id] = __mkEl(id); return __els[id]; },\n"
                    "  querySelectorAll: function(){ return []; }, addEventListener: function(){} };\n"
                    "var window = { devicePixelRatio: 1, addEventListener: function(){},\n"
                    "  getComputedStyle: function(){ return { getPropertyValue: function(){ return ''; } }; } };\n"
                    "var getComputedStyle = window.getComputedStyle;\n"
                    "var fetch = function(){ return { then: function(){ return this; }, catch: function(){ return this; }, finally: function(){ return this; } }; };\n"
                    + js_code
                    + "\nvar api = window.__ab1Suite;\n"
                    "var homeVisibleAtBoot = !__els['homeView'].classList.contains('hidden');\n"
                    "api.switchView('workspace');\n"
                    "var wsVisible = !__els['workspaceView'].classList.contains('hidden');\n"
                    "api.markDirty();\n"
                    "var dirtyText = __els['saveStateBadge'].textContent;\n"
                    "api.setDirty(false);\n"
                    "var savedText = __els['saveStateBadge'].textContent;\n"
                    "print(JSON.stringify({ homeVisibleAtBoot: homeVisibleAtBoot, wsVisible: wsVisible, dirtyText: dirtyText, savedText: savedText, gridHasPinned: __els['projectGrid'].innerHTML.indexOf('Pinned Study Home') >= 0 }));\n"
                )
                hp = self.tmpdir / "test_home_shell.js"
                hp.write_text(harness, encoding="utf-8")
                proc = subprocess.run([jsc_bin, str(hp)], capture_output=True, text=True)
                self.assertEqual(proc.returncode, 0, f"jsc home shell test failed: {proc.stderr}\n{proc.stdout}")
                res = json.loads(proc.stdout.strip())
                self.assertTrue(res["homeVisibleAtBoot"])
                self.assertTrue(res["wsVisible"])
                self.assertTrue(res["gridHasPinned"])
                self.assertNotEqual(res["dirtyText"], res["savedText"])
        finally:
            server.shutdown()
            t.join(timeout=5.0)
            self.assertFalse(t.is_alive())

    def test_demo_dataset_project_import_bundle_and_oss_files(self) -> None:
        # 1. Open-source release files & privacy-safe .gitignore
        repo_root = Path(__file__).resolve().parent.parent
        self.assertEqual(__version__, "1.0.0")
        self.assertTrue((repo_root / "LICENSE").is_file())
        self.assertTrue((repo_root / "CONTRIBUTING.md").is_file())
        gi = (repo_root / ".gitignore").read_text(encoding="utf-8")
        for ignored in ("data/", "results/", "projects/", "*.ab1proj.json"):
            self.assertIn(ignored, gi, f".gitignore must ignore {ignored!r}")

        # 2. Built-in synthetic 6-sample demo dataset
        demo_data = create_demo_dataset_bytes()
        self.assertEqual(demo_data["name"], "Demo_Sanger_Panel")
        self.assertEqual(demo_data["ref_name"], "DEMO_GENE_EX1_EX2")
        self.assertEqual(len(demo_data["ab1_files"]), 6)
        self.assertEqual(len(demo_data["ui_state"]["regions"]), 3)

        # 3. ProjectStore.create_demo_project + description/region_count + import_portable_bundle
        demo_proj = self.store.create_demo_project()
        d_meta = demo_proj["meta"]
        d_id = d_meta["id"]
        self.assertEqual(d_meta["sample_count"], 6)
        self.assertEqual(d_meta["region_count"], 3)
        self.assertTrue(bool(d_meta.get("description")))
        ls = demo_proj["payload"]["locus_summary"]
        statuses = {info["segregation_status"] for info in ls.values()}
        self.assertIn("ALL_3_GENOTYPES", statuses)
        self.assertIn("INDEL", statuses)

        # Update description & verify persistence
        upd = self.store.update_project_state(d_id, description="Updated demo notes")
        self.assertEqual(upd["description"], "Updated demo notes")

        # Export portable bundle & import back as a new persisted study
        bundle = self.store.export_portable_bundle(d_id)
        imported = self.store.import_portable_bundle(
            bundle,
            name="Imported_Demo_Copy",
            description="Imported from .ab1proj.json",
        )
        imp_meta = imported["meta"]
        self.assertNotEqual(imp_meta["id"], d_id)
        self.assertEqual(imp_meta["name"], "Imported_Demo_Copy")
        self.assertEqual(imp_meta["description"], "Imported from .ab1proj.json")
        self.assertEqual(imp_meta["region_count"], 3)
        self.assertEqual(imp_meta["sample_count"], 6)
        fetched_imp = self.store.get_project(imp_meta["id"])
        self.assertEqual(len(fetched_imp["payload"]["full_traces"]), 6)


if __name__ == "__main__":
    unittest.main()
