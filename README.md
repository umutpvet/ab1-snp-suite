# AB1 SNP Suite (`v1.0.0`)

[![CI](https://github.com/umutpvet/ab1-snp-suite/actions/workflows/ci.yml/badge.svg)](https://github.com/umutpvet/ab1-snp-suite/actions/workflows/ci.yml)
[![PyPI Version](https://img.shields.io/pypi/v/ab1-snp-suite)](https://pypi.org/project/ab1-snp-suite/)
[![Python 3.9+](https://img.shields.io/badge/python-3.9%2B-blue)](https://www.python.org/downloads/)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-zero%20(stdlib%20only)-brightgreen)](#installation--kurulum)
[![Citation: CFF 1.2.0](https://img.shields.io/badge/citation-CFF%201.2.0-orange)](CITATION.cff)

**Zero-dependency, pure-Python (3.9+ standard library only) Sanger sequencing (`.ab1` / ABIF) chromatogram parser, reference aligner, heterozygous SNP & indel caller, Forward/Reverse strand concordance analyzer, Exon/CDS amino-acid consequence annotator, multi-sample genotype matrix exporter, offline FinchTV-style HTML5 Chromatogram Comparator, and local Multi-Study desktop/web application.**

> **Türkçe Özet:** Hiçbir harici paket gerektirmeyen (yalnızca Python 3.9+ standart kütüphanesi), `.ab1` (Sanger ABIF) kromatogramlarını referans FASTA dizisine hizalayan; homozigot SNP, heterozigot çift pik (IUPAC) ve indel varyantlarını tespit eden; **Forward + Reverse (F/R) zincir uyumu (`Concordance`)**, **Exon/CDS kodon ve amino asit çevirisi (`Synonymous / Missense / Nonsense / Frameshift`, `p.Arg25His`)**, tam **`EN / TR / DE / FR` 4 dilli arayüz & etkileşimli Yardım Kılavuzu (`?`)**, uygulama içi **`📖 Cite` akademik atıf penceresi**, **Ana Sayfa (`Home`)**, **kalıcı çoklu çalışma kütüphanesi (`ProjectStore`)**, **2 aşamalı hızlı SNP triyajı** ve **%100 çevrimdışı tek-dosya HTML5 kromatogram raporu** sunan açık kaynaklı biyoenformatik uygulaması.

---

## Highlights / Öne Çıkan Özellikler (`v1.0.0`)

- **Zero External Dependencies**: Runs out of the box on macOS, Linux, and Windows with standard Python `3.9+` (no NumPy, Biopython, SciPy, or openpyxl required). Generated HTML5 reports contain zero external URLs or CDNs and work **100% offline**.
- **Forward + Reverse (F/R) Strand Pairing & Concordance**:
  - Automatically pairs bidirectional reads belonging to the same biological sample (`_F` / `_R`, `FWD` / `REV`, `+` / `-`).
  - Evaluates per-locus F/R genotype concordance (`CONCORDANT`, `DISCORDANT`, single-strand) to catch dye artifacts and confirm true heterozygotes with bidirectional support.
- **Exon / CDS Codon & Amino Acid Translation**:
  - Supply coding intervals via `--cds` in CLI or define `CDS` / `Exon` regions directly in the interactive workspace.
  - Automatically annotates every coding variant with codon change, amino acid substitution, HGVS-style protein notation (e.g., `p.Arg25His`), and functional consequence (`Synonymous`, `Missense`, `Nonsense`, `Start_Lost`, `Stop_Lost`, `Inframe_Indel`, `Frameshift`).
- **Full `EN / TR / DE / FR` Multilingual Interface (`i18n`) & Interactive Help Guide (`?`)**:
  - Instant one-click English, Turkish, German, and French (`EN / TR / DE / FR`) language switcher across the Home Start Page, Chromatogram Comparator, SNP Matrix, Exon/Intron Manager, Flags, 2-Stage Triage, Cite modal, searchable 6-chapter interactive Help & User Guide (`?`), and exported standalone HTML5 reports.
- **In-App `📖 Cite` Modal & `ab1-snp cite` CLI**:
  - One-click academic citation export in **BibTeX**, **APA**, **RIS**, and **CFF 1.2.0** formats backed by a single canonical metadata source (`CITATION.cff` & `ab1_snp_suite.citation`).
- **Modular Web Architecture Compiled to Single-File Offline HTML**:
  - Clean modular frontend under `src/ab1_snp_suite/web/` (`templates/index.html`, `static/css/`, `static/js/`) served cleanly by `ab1-snp serve` and bundled automatically into self-contained offline HTML5 reports (`chromatogram_report.html`).
- **Full Local Multi-Study Desktop/Web App (`ab1-snp serve`)**:
  - **Home Start Page (`Home` / `Ana Sayfa`)**: Manage all saved studies in one local library with search, pinned filter, study cards (Reference, Samples, Variants, Regions, last updated), **1-click Demo Study**, **New Study wizard**, and **Import `.ab1proj.json`**.
  - **In-App Persistence (`Cmd/Ctrl+S`)**: Live save-status badge, editable study names & descriptions, pinned read-only study protection with 1-click Duplicate, and standalone offline HTML export per study.
- **Pure-Python ABIF (`.ab1`) Parser & Orientation-Aware Aligner**:
  - Reads `DATA` 9–12 dye traces, `FWO_` channel order, `PBAS`, `PCON` (Phred scores), `PLOC`, and `SMPL` with Mott quality trimming.
  - Automatically detects read orientation (`+ FWD` / `- RC-normalized`), reverse-complementing traces (`A↔T`, `C↔G`) so forward and reverse primer reads align pixel-for-pixel on the exact same reference coordinate.
- **FinchTV / SnapGene-Style Interactive Chromatogram Comparator**:
  - **True Fixed-Width Viewport X-Zoom (`0.15x`–`4.0x`)**, synced numeric inputs (`Min Phred`, `Min Secondary Ratio`, `X-Zoom`, `Y-Gain`), **Stacked & Overlay Views**, **RC View (`3'→5'`)**, **Auto-Scale Y**, **Phred Q-cutoff line**, **Peak Inspector**, **Trace Info**, Dark/Light theme, and crisp **PNG** & vector **SVG** export.
  - **3 Coordinate Numbering Modes**: Reference (`Ref Pos`), Sample-native `.ab1` (`Own AB1 Pos` / `Sample_AB1_Pos`), and Region-relative (`Region Pos`).
  - **Exon/Intron Region Manager & 🎯 Focus Range**: Author regions inline or from drag-selection, display color-coded bands on the Minimap and Sticky Reference track, filter SNPs/exports by region, or lock the entire workspace to `[start..end]`.
  - **🚩 Flags / Bookmarks**: Curate loci or ranges (`Confirmed`, `Suspect`, `Artifact`, `Note`) via shortcut `F`, filter/search/slideshow from `#flagsPanel`, and export to CSV & Excel.
  - **🃏 2-Stage Tinder-Style SNP Triage & ✅ Final Confirmation**: Swipe through filtered candidate SNPs with embedded all-sample chromatograms (`←/A` Artifact, `→/D` Confirm queue, `Z` Undo, `↓` Skip), review confirmed variants in the Confirmation List, and export **Confirmed-Only Excel (`.xlsx`) & CSV**.
  - **Drag-to-Select Sequence & Copy**: Inspect length/GC%/native `.ab1` span and copy Seq (`Ctrl/Cmd+C`), RC, FASTA/Multi-FASTA, or run IUPAC + RC Motif Search.
- **Mendelian Segregation, HWE & Indel Analysis**:
  - Classifies loci (`ALL_3_GENOTYPES`, `HOM_ALT_CONFIRMED`, `FIXED_ALT`, `HET_ONLY`, `SUSPECT_HET_EXCESS` HWE warning, `DEL`/`INS`, homopolymer annotations like `Poly-G×8`).
  - Exports wide IUPAC CSV/TSV, Diploid genotype CSV (`A/A`, `C/T`, `NA`), tidy `variants_detailed.csv`, styled 6-sheet Excel `.xlsx` (`SNP_Matrix`, `Variant_Details`, `Sample_QC`, `Diploid_Matrix`, `SNP_Summary`, `Indel_Summary`), and live client-side filtered exports.

---

## Installation / Kurulum

### From PyPI (Recommended)

```bash
pip install ab1-snp-suite
ab1-snp --version
```

### From Source (Zero External Dependencies)

Run directly from a cloned repository without installing third-party packages:

```bash
git clone https://github.com/umutpvet/ab1-snp-suite.git
cd ab1-snp-suite
PYTHONPATH=src python3 -m ab1_snp_suite --help
```

Or install locally in editable mode to enable the `ab1-snp` command:

```bash
pip install -e . --no-build-isolation --no-deps
ab1-snp --help
```

---

## Quick Start / Hızlı Başlangıç

### 1. Run the Built-In Synthetic Demo (`demo`)

Generate a self-contained 6-sample Sanger dataset (forward & reverse reads, 3-genotype SNP, RC heterozygote, fixed hom-SNP, 8-bp Poly-G deletion, and pre-annotated Exon 1 / Intron 1 / Exon 2 regions) and open the offline interactive report:

```bash
ab1-snp demo --out ./ab1_demo_report --open
```

### 2. Launch the Local Multi-Study App (`serve`)

**macOS One-Click Launch:** Double-click **`AB1_SNP_Suite_Baslat.command`** in Finder.

**Command Line:**

```bash
ab1-snp serve --port 8765 --open
# Custom persistent projects library folder:
ab1-snp serve --projects-dir ./projects --port 8765 --open
# Jump straight into a specific saved study:
ab1-snp serve --projects-dir ./projects --project demo_sanger_panel --port 8765 --open
```

### 3. Batch CLI Analysis with CDS Codon Annotation (`analyze`)

```bash
ab1-snp analyze \
  --ref reference.fasta \
  --ab1-dir ./traces/ \
  --cds 15-180 \
  --out ./results/ \
  --min-phred 20 \
  --min-het-ratio 0.25 \
  --trim-error 0.05 \
  --window 15 \
  --open
```

Or analyze specific `.ab1` files directly:

```bash
ab1-snp analyze --ref reference.fasta --ab1 sample1_F.ab1 sample1_R.ab1 --cds 15-180 --out ./results/
```

### 4. Print Ready-to-Use Academic Citations (`cite`)

```bash
ab1-snp cite --format bibtex
ab1-snp cite --format apa
ab1-snp cite --format ris
ab1-snp cite --format cff
```

#### Key CLI Options / Temel Parametreler

| Option | Default | Description (EN / TR) |
| --- | --- | --- |
| `--ref` | *(required)* | Reference FASTA file / Referans FASTA dosyası |
| `--ab1` | `None` | One or more `.ab1` files / Bir veya daha fazla `.ab1` dosyası |
| `--ab1-dir` | `None` | Directory scanned for `*.ab1` (non-recursive by default) / `*.ab1` tarama dizini |
| `--recursive` | `False` | Also scan subdirectories under `--ab1-dir` / Alt klasörleri de özyinelemeli tara |
| `--cds` | `None` | Coding sequence interval(s) (e.g., `15-180` or multi-exon ranges) for codon/amino-acid consequence annotation / Kodon ve amino asit çevirisi için CDS aralığı |
| `--out` | `ab1_snp_report` | Output directory / Çıktı klasörü |
| `--min-phred` | `20` | Minimum Phred quality score / Minimum Phred kalite skoru |
| `--min-het-ratio` | `0.25` | Min secondary/primary peak ratio for Het calls / Heterozigot için min. ikincil pik oranı |
| `--trim-error` | `0.05` | Mott trimming error probability cutoff / Mott uç kırpma hata olasılığı eşiği |
| `--window` | `15` | Base chromatogram window (`± bp`) / Temel kromatogram penceresi (`± bp`) |
| `--projects-dir` | `<repo>/projects` or `~/.ab1_snp_suite/projects` | Persistent saved studies directory (`serve`) / Kalıcı çalışma kütüphanesi klasörü |
| `--project` | `None` | Optional study ID to open directly on startup (`serve`) / Doğrudan açılacak çalışma ID'si |
| `--format` (`cite`) | `bibtex` | Citation output format: `bibtex`, `apa`, `ris`, or `cff` / Atıf biçimi |
| `--open` | `False` | Open browser automatically / Tarayıcıda otomatik aç |

---

## How to Cite / Nasıl Atıf Yapılır?

If you use **AB1 SNP Suite** in academic research, publications, or theses, please cite it using the metadata in [`CITATION.cff`](CITATION.cff) (also accessible inside the app via **`📖 Cite`** or via `ab1-snp cite`).

### BibTeX

```bibtex
@software{polat2026ab1snpsuite,
  author       = {Polat, Umut},
  title        = {AB1 SNP Suite: Zero-dependency Python Sanger (.ab1) chromatogram parser, reference aligner, heterozygous SNP/indel caller, and offline FinchTV-style interactive comparator},
  version      = {1.0.0},
  year         = {2026},
  license      = {MIT},
  url          = {https://github.com/umutpvet/ab1-snp-suite},
}
```

### APA (7th Edition)

> Polat, U. (2026). *AB1 SNP Suite* (Version 1.0.0) [Computer software]. https://github.com/umutpvet/ab1-snp-suite

### Archival DOI via Zenodo (For Maintainers)

To mint a permanent versioned DOI for every release:

1. Connect `umutpvet/ab1-snp-suite` to [Zenodo](https://zenodo.org/) (GitHub → Settings → Zenodo integration).
2. Publish a GitHub Release tag (e.g., `v1.0.0`) — Zenodo automatically reads `CITATION.cff` and mints a DOI.
3. Add the minted DOI to `CITATION_META["doi"]` in `src/ab1_snp_suite/citation.py`, regenerate `CITATION.cff`, and add the Zenodo DOI badge to this README.

---

## Project Architecture / Proje Mimarisi

```text
ab1-snp-suite/
├── CITATION.cff                     # Canonical CFF 1.2.0 academic citation metadata
├── CHANGELOG.md                     # Version history (Keep a Changelog)
├── LICENSE                          # MIT License (Copyright (c) 2026 Umut Polat)
├── pyproject.toml                   # Zero-dependency PEP 621 package & package-data config
├── README.md
├── .github/workflows/
│   ├── ci.yml                       # Cross-OS (Linux/macOS/Windows) × Python 3.9–3.13 CI
│   └── release.yml                  # Automated PyPI OIDC Trusted Publishing & GitHub Release
├── src/ab1_snp_suite/
│   ├── __init__.py
│   ├── __main__.py
│   ├── abif.py                      # Pure-Python binary ABIF (.ab1) parser & Mott trimmer
│   ├── aligner.py                   # Orientation-aware (+ FWD / - RC) reference aligner
│   ├── annotation.py                # Exon/CDS codon & amino-acid consequence translator
│   ├── citation.py                  # Canonical citation metadata & BibTeX/APA/RIS/CFF formatters
│   ├── cli.py                       # CLI entrypoints: analyze, serve, demo, cite
│   ├── demo.py                      # Synthetic 6-sample bidirectional Sanger demo generator
│   ├── exporter.py                  # CSV, TSV, Diploid, Detailed, JSON & 6-sheet XLSX exporters
│   ├── models.py                    # Core dataclasses (AB1Trace, VariantCall, SNPMatrix, etc.)
│   ├── pairing.py                   # Forward/Reverse (F/R) strand pairing & concordance engine
│   ├── projects.py                  # Persistent multi-study ProjectStore
│   ├── snp_caller.py                # Heterozygous peak/indel caller & Mendelian/HWE classifier
│   ├── viewer.py                    # Local HTTP server & offline single-file HTML5 bundler
│   └── web/
│       ├── templates/index.html     # Modular HTML5 app shell template
│       ├── static/css/              # Modular stylesheets (light/dark themes, comparator, triage)
│       └── static/js/               # Modular frontend JS (i18n.js, chromatogram canvas, state, etc.)
└── tests/                           # Pure stdlib unittest suite
```

---

## Output Files & REST API

### Generated Reports (`analyze` / `demo`)

| File | Description |
| --- | --- |
| `snp_matrix.csv` / `.tsv` | Wide SNP matrix (positions × samples + summary stats, F/R concordance & CDS consequence) |
| `snp_matrix_diploid.csv` | Sample-by-position diploid genotype matrix (`A/A`, `C/T`, `NA`) |
| `variants_detailed.csv` | Tidy variant table with primary/secondary peaks, heights, ratios, Phred, strand, `Sample_AB1_Pos`, and annotations |
| `snp_matrix.xlsx` | Styled 6-sheet Excel workbook (`SNP_Matrix`, `Variant_Details`, `Sample_QC`, `Diploid_Matrix`, `SNP_Summary`, `Indel_Summary`) |
| `report_data.json` | Full machine-readable JSON payload with `full_traces`, `base_raw_pos`, `locus_summary`, pairing, and CDS annotations |
| `chromatogram_report.html` | 100% offline single-file HTML5 interactive Chromatogram Comparator |

### Local Web App API (`serve`)

- `GET /` — App shell (Home Start Page by default, or active study Workspace)
- `GET /api/projects` — List saved studies (`projects`, `active_project_id`, `enabled`)
- `GET /api/projects/<id>` — Load a study (`meta`, `payload`, `ab1_files`) and set it active
- `POST /api/projects` — Create & analyze a persistent study (`name`, `description`, `ref_fasta_b64`/`ref_text`, `ab1_files`, `params`, `ui_state`)
- `POST /api/projects/demo` — Create & open the built-in 6-sample synthetic demo study
- `POST /api/projects/import` — Import a portable `.ab1proj.json` bundle permanently into the app library
- `POST /api/projects/<id>/ab1` — Append `.ab1` files & re-analyze (`403` if pinned)
- `POST /api/projects/<id>/state` — Persist `ui_state` (filters, Exon/Intron/CDS regions, flags, triage, coord mode), `description`, and optional `name` (`403` if renaming pinned)
- `POST /api/projects/<id>/duplicate` — Duplicate a study under a new name
- `DELETE /api/projects/<id>` — Delete a non-pinned study (`403` if pinned)
- `GET /api/projects/<id>/export/html` — Download a standalone offline HTML report for that study
- `POST /api/analyze` — Ad-hoc analysis (`multipart/form-data` or JSON/base64)
- `GET /api/export/{csv,diploid.csv,detailed.csv,xlsx}` — Download exports for the active analysis
- `GET /api/health` — Health check (`{"status": "ok"}`)

---

## Development & Tests / Geliştirme ve Testler

```bash
PYTHONPATH=src python3 -m unittest discover -s tests -v
```

Personal research data folders (`data/`, `results/`, `projects/`, `*.ab1proj.json`) are explicitly listed in `.gitignore` and verified by CI so private sequencing datasets are never committed or packaged accidentally. See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines.

---

## License

Released under the **MIT License** (`Copyright (c) 2026 Umut Polat`) — see [LICENSE](LICENSE).
