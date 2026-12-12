"""Tests for academic citation metadata, CITATION.cff, CI/CD workflows, and v1.0.0 release assets."""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path
from typing import Any

from ab1_snp_suite import citation

REPO_ROOT = Path(__file__).resolve().parents[1]


def _collect_strings(obj: Any) -> list[str]:
    strings: list[str] = []
    if isinstance(obj, str):
        strings.append(obj)
    elif isinstance(obj, dict):
        for k, v in obj.items():
            strings.extend(_collect_strings(k))
            strings.extend(_collect_strings(v))
    elif isinstance(obj, (list, tuple, set)):
        for item in obj:
            strings.extend(_collect_strings(item))
    return strings


class TestCitationModule(unittest.TestCase):
    def test_get_citation_meta_values_and_no_raw_url_scheme(self) -> None:
        meta = citation.get_citation_meta()
        # JSON-safe roundtrip
        dumped = json.dumps(meta)
        self.assertIsInstance(dumped, str)

        self.assertEqual(meta["title"], "AB1 SNP Suite")
        self.assertEqual(meta["version"], "1.0.0")
        self.assertEqual(meta["release_date"], "2026-12-11")
        self.assertEqual(meta["year"], 2026)
        self.assertEqual(meta["license"], "MIT")
        self.assertEqual(meta["repo_host"], "github.com")
        self.assertEqual(meta["repo_path"], "umutpvet/ab1-snp-suite")

        self.assertEqual(len(meta["authors"]), 1)
        author = meta["authors"][0]
        self.assertEqual(author["name"], "Umut Polat")
        self.assertEqual(author["given_names"], "Umut")
        self.assertEqual(author["family_names"], "Polat")
        self.assertEqual(
            author["affiliation"],
            "Istanbul University-Cerrahpasa, Faculty of Veterinary Medicine, Department of Biochemistry",
        )
        self.assertNotIn("orcid", author)

        # Ensure no raw http:// or https:// strings exist inside get_citation_meta()
        for value in _collect_strings(meta):
            self.assertNotIn("http://", value.lower())
            self.assertNotIn("https://", value.lower())

        # Returned structure should be a defensive copy
        meta["authors"][0]["name"] = "Mutated"
        self.assertEqual(citation.get_citation_meta()["authors"][0]["name"], "Umut Polat")

    def test_repo_url(self) -> None:
        self.assertEqual(citation.repo_url(), "https://github.com/umutpvet/ab1-snp-suite")

    def test_format_bibtex(self) -> None:
        bib = citation.format_bibtex()
        self.assertIn("@software{polat2026ab1snpsuite,", bib)
        self.assertIn("author       = {Polat, Umut},", bib)
        self.assertIn("version      = {1.0.0},", bib)
        self.assertIn("year         = {2026},", bib)
        self.assertIn("license      = {MIT},", bib)
        self.assertIn("url          = {https://github.com/umutpvet/ab1-snp-suite},", bib)
        self.assertIn("doi          = {10.5281/zenodo.25136490},", bib)
        self.assertTrue(bib.strip().endswith("}"))

    def test_format_apa(self) -> None:
        apa = citation.format_apa()
        self.assertEqual(
            apa,
            "Polat, U. (2026). AB1 SNP Suite (Version 1.0.0) [Computer software]. "
            "https://doi.org/10.5281/zenodo.25136490",
        )

    def test_format_ris(self) -> None:
        ris = citation.format_ris()
        self.assertIn("TY  - COMP", ris)
        self.assertIn("AU  - Polat, Umut", ris)
        self.assertIn("PY  - 2026", ris)
        self.assertIn("VL  - 1.0.0", ris)
        self.assertIn("UR  - https://github.com/umutpvet/ab1-snp-suite", ris)
        self.assertIn("DO  - 10.5281/zenodo.25136490", ris)
        self.assertTrue(ris.strip().endswith("ER  -"))

    def test_format_cff(self) -> None:
        cff = citation.format_cff()
        self.assertIn("cff-version: 1.2.0", cff)
        self.assertIn('title: "AB1 SNP Suite"', cff)
        self.assertIn("type: software", cff)
        self.assertIn('version: "1.0.0"', cff)
        self.assertIn('date-released: "2026-12-11"', cff)
        self.assertIn('license: "MIT"', cff)
        self.assertIn('repository-code: "https://github.com/umutpvet/ab1-snp-suite"', cff)
        self.assertIn('url: "https://github.com/umutpvet/ab1-snp-suite"', cff)
        self.assertIn('family-names: "Polat"', cff)
        self.assertIn('given-names: "Umut"', cff)
        self.assertIn(
            'affiliation: "Istanbul University-Cerrahpasa, Faculty of Veterinary Medicine, Department of Biochemistry"',
            cff,
        )
        self.assertNotIn("orcid:", cff.lower())


class TestReleaseFiles(unittest.TestCase):
    def test_citation_cff_file_matches_formatter(self) -> None:
        cff_path = REPO_ROOT / "CITATION.cff"
        self.assertTrue(cff_path.is_file(), "CITATION.cff must exist at repository root")
        content = cff_path.read_text(encoding="utf-8")
        self.assertEqual(content, citation.format_cff())

        required_prefixes = [
            "cff-version: 1.2.0",
            "message:",
            "title:",
            "abstract:",
            "type: software",
            'version: "1.0.0"',
            'date-released: "2026-12-11"',
            'license: "MIT"',
            'repository-code: "https://github.com/umutpvet/ab1-snp-suite"',
            'url: "https://github.com/umutpvet/ab1-snp-suite"',
            "authors:",
            "keywords:",
        ]
        for prefix in required_prefixes:
            self.assertIn(prefix, content)
        self.assertNotIn("orcid:", content.lower())

        # Optional YAML parse validation if PyYAML is installed in the test environment
        try:
            import yaml  # type: ignore
        except ImportError:
            yaml = None
        if yaml is not None:
            parsed = yaml.safe_load(content)
            self.assertEqual(parsed["cff-version"], "1.2.0")
            self.assertEqual(parsed["version"], "1.0.0")
            self.assertEqual(parsed["authors"][0]["family-names"], "Polat")
            self.assertEqual(parsed["authors"][0]["given-names"], "Umut")

    def test_license_file(self) -> None:
        license_path = REPO_ROOT / "LICENSE"
        self.assertTrue(license_path.is_file())
        content = license_path.read_text(encoding="utf-8")
        self.assertIn("MIT License", content)
        self.assertIn("Copyright (c) 2026 Umut Polat", content)

    def test_pyproject_toml_v1_metadata_and_package_data(self) -> None:
        pyproject_path = REPO_ROOT / "pyproject.toml"
        self.assertTrue(pyproject_path.is_file())
        raw = pyproject_path.read_text(encoding="utf-8")

        self.assertIn('version = "1.0.0"', raw)
        self.assertIn("Umut Polat", raw)
        self.assertIn("Development Status :: 5 - Production/Stable", raw)
        self.assertIn('requires-python = ">=3.9"', raw)
        self.assertIn("dependencies = []", raw)
        self.assertIn('Homepage = "https://github.com/umutpvet/ab1-snp-suite"', raw)
        self.assertIn('Repository = "https://github.com/umutpvet/ab1-snp-suite"', raw)
        self.assertIn('Issues = "https://github.com/umutpvet/ab1-snp-suite/issues"', raw)
        self.assertIn('Changelog = "https://github.com/umutpvet/ab1-snp-suite/blob/main/CHANGELOG.md"', raw)
        self.assertIn("web/templates/*.html", raw)
        self.assertIn("web/static/css/*.css", raw)
        self.assertIn("web/static/js/*.js", raw)

        if sys.version_info >= (3, 11):
            import tomllib

            data = tomllib.loads(raw)
            project = data["project"]
            self.assertEqual(project["version"], "1.0.0")
            self.assertEqual(project["dependencies"], [])
            self.assertEqual(project["requires-python"], ">=3.9")
            self.assertEqual(project["authors"], [{"name": "Umut Polat"}])
            self.assertIn("Development Status :: 5 - Production/Stable", project["classifiers"])
            self.assertEqual(
                project["urls"]["Repository"],
                "https://github.com/umutpvet/ab1-snp-suite",
            )
            pkg_data = data["tool"]["setuptools"]["package-data"]["ab1_snp_suite"]
            self.assertIn("web/templates/*.html", pkg_data)
            self.assertIn("web/static/css/*.css", pkg_data)
            self.assertIn("web/static/js/*.js", pkg_data)

    def test_changelog_md(self) -> None:
        changelog_path = REPO_ROOT / "CHANGELOG.md"
        self.assertTrue(changelog_path.is_file())
        content = changelog_path.read_text(encoding="utf-8")
        self.assertIn("[1.0.0] - 2026-12-11", content)
        self.assertIn("[0.2.0]", content)
        self.assertIn("[0.1.0]", content)
        self.assertIn("CITATION.cff", content)
        self.assertIn("pairing.py", content)
        self.assertIn("annotation.py", content)

    def test_readme_md(self) -> None:
        readme_path = REPO_ROOT / "README.md"
        self.assertTrue(readme_path.is_file())
        content = readme_path.read_text(encoding="utf-8")
        self.assertIn("v1.0.0", content)
        self.assertIn("pip install ab1-snp-suite", content)
        self.assertIn("ab1-snp cite", content)
        self.assertIn("--cds", content)
        self.assertIn("CITATION.cff", content)
        self.assertIn("@software{polat2026ab1snpsuite,", content)
        self.assertIn("Polat, U. (2026).", content)
        self.assertIn("Zenodo", content)
        self.assertIn("pairing.py", content)
        self.assertIn("annotation.py", content)
        self.assertIn("citation.py", content)
        self.assertIn("EN / TR", content)

    def test_github_workflows(self) -> None:
        ci_path = REPO_ROOT / ".github" / "workflows" / "ci.yml"
        release_path = REPO_ROOT / ".github" / "workflows" / "release.yml"
        self.assertTrue(ci_path.is_file(), ".github/workflows/ci.yml must exist")
        self.assertTrue(release_path.is_file(), ".github/workflows/release.yml must exist")

        ci_text = ci_path.read_text(encoding="utf-8")
        for expected in [
            "ubuntu-latest",
            "macos-latest",
            "windows-latest",
            '"3.9"',
            '"3.10"',
            '"3.11"',
            '"3.12"',
            '"3.13"',
            "fail-fast: false",
            "python -m unittest discover -s tests -v",
            "pip install --no-build-isolation --no-deps .",
            "ab1-snp --version",
            "ab1-snp cite --format bibtex",
            "ab1-snp demo --out ./ci_demo_out",
            "chromatogram_report.html",
            "snp_matrix.xlsx",
            "python -m build",
            "twine check dist/*",
            "ab1_snp_suite/web/templates/index.html",
            "ab1_snp_suite/web/static/js/i18n.js",
        ]:
            self.assertIn(expected, ci_text)
        # Ensure CI checks private directories
        for priv in ("data", "results", "projects"):
            self.assertIn(priv, ci_text)

        rel_text = release_path.read_text(encoding="utf-8")
        for expected in [
            'v*',
            "workflow_dispatch",
            "python -m build",
            "twine check dist/*",
            "pypa/gh-action-pypi-publish@release/v1",
            "id-token: write",
            "softprops/action-gh-release@v2",
            "CITATION.cff",
        ]:
            self.assertIn(expected, rel_text)

    def test_gitignore_preserves_private_data_rules(self) -> None:
        gitignore_path = REPO_ROOT / ".gitignore"
        self.assertTrue(gitignore_path.is_file())
        lines = [line.strip() for line in gitignore_path.read_text(encoding="utf-8").splitlines()]
        for required_entry in ("data/", "results/", "projects/", "*.ab1proj.json"):
            self.assertIn(
                required_entry,
                lines,
                f".gitignore must continue to ignore {required_entry}",
            )

    def test_cli_cite_and_analyze_cds_end_to_end(self) -> None:
        import contextlib
        import io
        import json
        import tempfile

        from ab1_snp_suite.cli import main as cli_main
        from ab1_snp_suite.demo import create_demo_dataset_bytes

        # 1. Test `ab1-snp cite` across all formats
        for fmt, marker in (
            ("bibtex", "@software{polat2026ab1snpsuite,"),
            ("apa", "Polat, U. (2026)."),
            ("ris", "TY  - COMP"),
            ("cff", "cff-version: 1.2.0"),
            ("all", "=== BibTeX ==="),
        ):
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                rc = cli_main(["cite", "--format", fmt])
            self.assertEqual(rc, 0)
            self.assertIn(marker, buf.getvalue())

        # 2. Test `ab1-snp analyze --cds` end-to-end
        demo_data = create_demo_dataset_bytes()
        with tempfile.TemporaryDirectory() as td:
            td_path = Path(td)
            ref_path = td_path / "ref.fasta"
            ref_path.write_bytes(demo_data["ref_fasta_bytes"])
            ab1_dir = td_path / "ab1s"
            ab1_dir.mkdir()
            for fname, fbytes in demo_data["ab1_files"]:
                (ab1_dir / fname).write_bytes(fbytes)
            out_dir = td_path / "out"
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                rc = cli_main(
                    [
                        "analyze",
                        "--ref",
                        str(ref_path),
                        "--ab1-dir",
                        str(ab1_dir),
                        "--out",
                        str(out_dir),
                        "--cds",
                        "1-110:1:+:Exon 1",
                        "--cds",
                        "196-320:1:+:Exon 2",
                    ]
                )
            self.assertEqual(rc, 0)
            payload = json.loads((out_dir / "report_data.json").read_text(encoding="utf-8"))
            ca = payload.get("coding_annotations") or {}
            self.assertIn("75", ca)
            self.assertEqual(ca["75"]["consequence"], "Synonymous")
            self.assertIn("241", ca)
            self.assertEqual(ca["241"]["consequence"], "Frameshift")
            html = (out_dir / "chromatogram_report.html").read_text(encoding="utf-8")
            self.assertNotIn("http://", html.lower())
            self.assertNotIn("https://", html.lower())


if __name__ == "__main__":
    unittest.main()
