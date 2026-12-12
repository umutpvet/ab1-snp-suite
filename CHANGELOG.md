# Changelog

All notable changes to **AB1 SNP Suite** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-11

### Added
- **Forward & Reverse (F/R) Strand Pairing & Concordance (`pairing.py`)**: Automatically detects bidirectional read pairs per biological sample, evaluates per-locus F/R genotype concordance (`CONCORDANT`, `DISCORDANT`, single-strand), and surfaces concordance summaries in exports and the interactive chromatogram workspace.
- **Exon/CDS Codon & Amino-Acid Consequence Annotation (`annotation.py`)**: Translates coding sequences (`--cds` in CLI and CDS regions in the web app) to annotate SNPs and indels as `Synonymous`, `Missense`, `Nonsense`, `Start_Lost`, `Stop_Lost`, `Inframe_Indel`, or `Frameshift` with HGVS-style protein nomenclature (e.g., `p.Arg25His`, `c.74G>A`).
- **Full English / Turkish (`EN / TR`) Internationalization (`i18n.js`)**: Instant runtime language toggle across the Home Start Page, Chromatogram Comparator, SNP Matrix, Exon/Intron Manager, Flags, 2-Stage Triage, and offline HTML5 reports.
- **Modular Web Frontend Architecture (`src/ab1_snp_suite/web/`)**: Refactored monolithic viewer template into maintainable `web/templates/index.html`, `web/static/css/`, and `web/static/js/` assets that compile cleanly into 100% offline single-file HTML5 reports with zero external URLs or CDNs.
- **Academic Citation Support (`CITATION.cff`, `citation.py`, `ab1-snp cite`, In-App `📖 Cite` Modal)**: Canonical CFF 1.2.0 metadata with one-click copy/export in **BibTeX**, **APA**, **RIS**, and **CFF** formats from both CLI (`ab1-snp cite --format ...`) and the web UI.
- **CI/CD & PyPI Release Packaging**:
  - Cross-platform GitHub Actions CI matrix (`.github/workflows/ci.yml`) testing Linux, macOS, and Windows across Python 3.9–3.13, CLI smoke checks, wheel/sdist builds, `twine check`, and private-data leak guards.
  - Automated tag-triggered PyPI Trusted Publishing (OIDC) and GitHub Release workflow (`.github/workflows/release.yml`).
  - `pyproject.toml` updated for `v1.0.0` Production/Stable status, project URLs, author metadata, and `[tool.setuptools.package-data]` for modular web assets.

### Changed
- Upgraded project version to `1.0.0` with updated MIT copyright (`Copyright (c) 2026 Umut Polat`) and international open-source documentation in `README.md`.

## [0.2.0] - 2026-12-09

### Added
- **Home Start Page (`Ana Sayfa`) & Persistent Multi-Study `ProjectStore`**: Local study library with search, pinned study filtering, study metadata cards, 1-click Demo Study creation, new study upload wizard, `.ab1proj.json` portable bundle import/export, live save status (`Cmd/Ctrl+S`), pinned read-only protection with 1-click Duplicate, and per-study standalone offline HTML export.
- **Exon/Intron Region Manager & 🎯 Focus Range**: Inline and drag-selection region authoring (`Exon`, `Intron`, `CDS`, `UTR`, `Custom`), labeled color bands on the Overview Minimap and Sticky Reference track, region-scoped SNP filtering, and full-workspace `[start..end]` Focus locking persisted with each study.
- **🚩 Flags & Bookmarks (`#flagsPanel`)**: Curate loci or dragged sequence spans with status presets (`Confirmed`, `Suspect`, `Artifact`, `Note`), sample tags, labels, and notes via shortcut `F` or matrix row actions, with slideshow navigation, minimap/reference markers, CSV export, and dedicated Excel sheets.
- **🃏 2-Stage Tinder-Style SNP Triage & ✅ Confirmed Export**:
  - Rapid swipe deck (`Hızlı Tarama`) embedding interactive all-sample chromatograms (smart-sorted `HOM_ALT` → `HET` → `INDEL` → `REF` → `LOW_QUAL`), drag/keyboard swipe actions (`←/A`, `→/D`, `Z`, `↓`), and automatic persistence.
  - Final confirmation review (`Teyit Listesi`) with inline trace preview, notes, automatic Flag sync, and Confirmed-only Excel (`.xlsx`) & CSV exports.
- **3 Coordinate Numbering Modes**: Switch seamlessly between Reference (`Ref Pos`), Sample-native `.ab1` (`Own AB1 Pos` / `Sample_AB1_Pos`), and Region-relative (`Region Pos`) coordinates.
- **Built-In Synthetic Demo Dataset (`ab1-snp demo`)**: 6-sample forward & reverse Sanger panel with 3-genotype SNP, RC heterozygote, fixed hom-SNP, 8-bp Poly-G deletion, and pre-annotated Exon 1 / Intron 1 / Exon 2 regions.

## [0.1.0] - 2026-12-08

### Added
- **Pure-Python ABIF (`.ab1`) Parser (`abif.py`)**: Zero-dependency binary parser reading `DATA` 9–12 dye channels, `FWO_` channel order, `PBAS`, `PCON` Phred scores, `PLOC`, and `SMPL`, with Mott quality trimming.
- **Orientation-Aware Reference Aligner (`aligner.py`)**: Automatic `+ FWD` / `- RC` strand detection with reverse-complemented trace normalization onto unified reference coordinates.
- **Heterozygous SNP & Indel Caller (`snp_caller.py`)**: Secondary-to-primary peak ratio heterozygote calling (IUPAC codes), homopolymer run detection, indel calling, and Mendelian segregation / Hardy–Weinberg equilibrium (HWE) locus classification.
- **Offline HTML5 Interactive Chromatogram Comparator (`viewer.py`)**: Single-file offline interactive chromatogram viewer with Stacked & Overlay modes, RC view, X-Zoom / Y-Gain, Phred cutoff line, Peak Inspector, drag-to-select sequence copy, motif search, and PNG/SVG export.
- **Multi-Format Exporters (`exporter.py`)**: Wide IUPAC CSV/TSV, Diploid genotype CSV, tidy `variants_detailed.csv`, JSON payload, and styled 6-sheet Excel workbook (`SNP_Matrix`, `Variant_Details`, `Sample_QC`, `Diploid_Matrix`, `SNP_Summary`, `Indel_Summary`) built purely with Python's standard library.

[1.0.0]: https://github.com/umutpvet/ab1-snp-suite/releases/tag/v1.0.0
[0.2.0]: https://github.com/umutpvet/ab1-snp-suite/releases/tag/v0.2.0
[0.1.0]: https://github.com/umutpvet/ab1-snp-suite/releases/tag/v0.1.0
