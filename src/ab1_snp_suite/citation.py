"""Canonical citation metadata and formatters for AB1 SNP Suite."""

from __future__ import annotations

from typing import Any, Dict, List

VERSION = "1.0.0"
RELEASE_DATE = "2026-12-11"
RELEASE_YEAR = 2026

AUTHORS: List[Dict[str, str]] = [
    {
        "given_names": "Umut",
        "family_names": "Polat",
        "name": "Umut Polat",
        "affiliation": (
            "Istanbul University-Cerrahpasa, Faculty of Veterinary Medicine, "
            "Department of Biochemistry"
        ),
    }
]

CITATION_META: Dict[str, Any] = {
    "title": "AB1 SNP Suite",
    "subtitle": (
        "Zero-dependency Python software for Sanger (.ab1) chromatogram visualization, "
        "heterozygous SNP/indel calling, F/R concordance, and coding amino acid annotation"
    ),
    "version": VERSION,
    "release_date": RELEASE_DATE,
    "year": RELEASE_YEAR,
    "license": "MIT",
    "authors": [dict(a) for a in AUTHORS],
    "repo_host": "github.com",
    "repo_path": "umutpvet/ab1-snp-suite",
    "doi": "10.5281/zenodo.25136490",
    "citation_key": f"polat{RELEASE_YEAR}ab1snpsuite",
}


def get_citation_meta() -> Dict[str, Any]:
    """Return a JSON-safe copy of citation metadata (without raw URL scheme literals)."""
    return {
        **CITATION_META,
        "authors": [dict(a) for a in CITATION_META["authors"]],
    }


def repo_url() -> str:
    """Construct the canonical repository URL."""
    return f"https://{CITATION_META['repo_host']}/{CITATION_META['repo_path']}"


def doi_url() -> str:
    """Construct the DOI URL if a DOI is configured, else empty string."""
    doi = str(CITATION_META.get("doi") or "").strip()
    return f"https://doi.org/{doi}" if doi else ""


def format_bibtex() -> str:
    """Format a BibTeX @software entry for AB1 SNP Suite."""
    authors_bib = " and ".join(
        f"{a['family_names']}, {a['given_names']}" for a in CITATION_META["authors"]
    )
    lines = [
        f"@software{{{CITATION_META['citation_key']},",
        f"  author       = {{{authors_bib}}},",
        f"  title        = {{{CITATION_META['title']}: {CITATION_META['subtitle']}}},",
        f"  version      = {{{CITATION_META['version']}}},",
        f"  year         = {{{CITATION_META['year']}}},",
        f"  license      = {{{CITATION_META['license']}}},",
        f"  url          = {{{repo_url()}}},",
    ]
    doi = str(CITATION_META.get("doi") or "").strip()
    if doi:
        lines.append(f"  doi          = {{{doi}}},")
    lines.append("}")
    return "\n".join(lines)


def format_apa() -> str:
    """Format an APA 7th-edition software citation."""
    formatted_authors: List[str] = []
    for a in CITATION_META["authors"]:
        initials = " ".join(f"{part[0]}." for part in a["given_names"].split() if part)
        formatted_authors.append(f"{a['family_names']}, {initials}")
    if len(formatted_authors) == 1:
        author_str = formatted_authors[0]
    else:
        author_str = ", ".join(formatted_authors[:-1]) + ", & " + formatted_authors[-1]

    url_part = doi_url() or repo_url()
    return (
        f"{author_str} ({CITATION_META['year']}). "
        f"{CITATION_META['title']} (Version {CITATION_META['version']}) [Computer software]. "
        f"{url_part}"
    )


def format_ris() -> str:
    """Format an RIS bibliographic record."""
    lines = ["TY  - COMP"]
    for a in CITATION_META["authors"]:
        lines.append(f"AU  - {a['family_names']}, {a['given_names']}")
    lines.extend(
        [
            f"TI  - {CITATION_META['title']}: {CITATION_META['subtitle']}",
            f"PY  - {CITATION_META['year']}",
            f"VL  - {CITATION_META['version']}",
            f"UR  - {repo_url()}",
        ]
    )
    doi = str(CITATION_META.get("doi") or "").strip()
    if doi:
        lines.append(f"DO  - {doi}")
    lines.append("ER  -")
    return "\n".join(lines)


def format_cff() -> str:
    """Format a CITATION.cff (CFF 1.2.0) document."""
    lines = [
        "cff-version: 1.2.0",
        'message: "If you use AB1 SNP Suite in your research, please cite it using the metadata below."',
        f'title: "{CITATION_META["title"]}"',
        f'abstract: "{CITATION_META["subtitle"]}."',
        "type: software",
        f'version: "{CITATION_META["version"]}"',
        f'date-released: "{CITATION_META["release_date"]}"',
        f'license: "{CITATION_META["license"]}"',
        f'repository-code: "{repo_url()}"',
        f'url: "{repo_url()}"',
        "authors:",
    ]
    for a in CITATION_META["authors"]:
        lines.append(f'  - family-names: "{a["family_names"]}"')
        lines.append(f'    given-names: "{a["given_names"]}"')
        if a.get("affiliation"):
            lines.append(f'    affiliation: "{a["affiliation"]}"')
        if a.get("orcid"):
            lines.append(f'    orcid: "https://orcid.org/{a["orcid"]}"')
    doi = str(CITATION_META.get("doi") or "").strip()
    if doi:
        lines.append(f'doi: "{doi}"')
    lines.extend(
        [
            "keywords:",
            "  - bioinformatics",
            "  - sanger-sequencing",
            "  - ab1",
            "  - chromatogram",
            "  - snp-calling",
            "  - heterozygote",
            "  - indel",
            "  - genomics",
        ]
    )
    return "\n".join(lines) + "\n"
