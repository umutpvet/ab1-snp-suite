# Contributing to AB1 SNP Suite

Thank you for your interest in contributing to **AB1 SNP Suite**!

## Core Design Principles

1. **Zero external dependencies**: All runtime code and tests must run using only the Python 3.9+ standard library (including macOS `/usr/bin/python3` 3.9.6 out of the box).
2. **100% offline HTML reports**: Generated HTML/CSS/JS must contain zero external `http://` or `https://` CDN links.
3. **Never commit private sequencing data**: Keep personal or unpublished `.ab1` files, reference datasets, `data/`, `results/`, `projects/`, and `*.ab1proj.json` bundles out of git commits (enforced by `.gitignore`). Use synthetic `.ab1` generators (`src/ab1_snp_suite/demo.py` or `tests/abif_factory.py`) for demos and tests.

## Local Development Setup

```bash
# Optional editable install
pip install -e .

# Or run directly from source with zero install
PYTHONPATH=src python3 -m ab1_snp_suite --help
```

## Running Tests

Run the full unit and integration test suite using Python's built-in `unittest`:

```bash
PYTHONPATH=src python3 -m unittest discover -s tests -v
```

You can also sanity-check the end-to-end pipeline using the built-in synthetic demo dataset:

```bash
PYTHONPATH=src python3 -m ab1_snp_suite demo --out /tmp/ab1_demo_out
```

## Submitting Changes

- Add or update unit tests under `tests/` for any bug fix or new feature.
- Verify all tests pass cleanly on Python 3.9+ with no third-party packages installed.
- Keep pull requests focused, well-documented, and free of generated output artifacts.
