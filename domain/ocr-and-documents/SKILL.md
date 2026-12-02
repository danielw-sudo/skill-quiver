---
name: ocr-and-documents
description: "Extract text from PDFs/scans (pymupdf, marker-pdf)."
version: 2.3.0
author: Hermes Agent
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [PDF, Documents, Research, Arxiv, Text-Extraction, OCR]
    related_skills: []
---

# PDF & Document Extraction

For DOCX: use `python-docx` (parses actual document structure, far better than OCR).
For PPTX: use a pptx skill (e.g. the built-in pptx skill, which uses `python-pptx` with full slide/notes support).
This skill covers **PDFs and scanned documents**.

## Step 1: Remote URL Available?

If the document has a URL, first try your environment's web-fetch or page-extraction tool (most agent hosts have one that turns a PDF URL into text or markdown). For arXiv, the `/abs/` page gives the abstract and `/pdf/` the full paper.

Only use local extraction when: the file is local, the fetch tool fails or returns poor text, or you need batch processing.

## Step 2: Choose Local Extractor

| Feature | pymupdf (~25MB) | marker-pdf (~3-5GB) |
|---------|-----------------|---------------------|
| **Text-based PDF** | ✅ | ✅ |
| **Scanned PDF (OCR)** | ❌ | ✅ (90+ languages) |
| **Tables** | ✅ (basic) | ✅ (high accuracy) |
| **Equations / LaTeX** | ❌ | ✅ |
| **Code blocks** | ❌ | ✅ |
| **Forms** | ❌ | ✅ |
| **Headers/footers removal** | ❌ | ✅ |
| **Reading order detection** | ❌ | ✅ |
| **Images extraction** | ✅ (embedded) | ✅ (with context) |
| **Images → text (OCR)** | ❌ | ✅ |
| **EPUB** | ✅ | ✅ |
| **Markdown output** | ✅ (via pymupdf4llm) | ✅ (native, higher quality) |
| **Install size** | ~25MB | ~3-5GB (PyTorch + models) |
| **Speed** | Instant | ~1-14s/page (CPU), ~0.2s/page (GPU) |

**Decision**: Use pymupdf unless you need OCR, equations, forms, or complex layout analysis.

If the user needs marker capabilities but the system lacks ~5GB free disk:
> "This document needs OCR/advanced extraction (marker-pdf), which requires ~5GB for PyTorch and models. Your system has [X]GB free. Options: free up space, provide a URL so I can fetch it with a web tool, or I can try pymupdf which works for text-based PDFs but not scanned documents or equations."

---

## pymupdf (lightweight)

```bash
pip install pymupdf pymupdf4llm
```

**Markdown, tables, metadata**:
```bash
python -c "import pymupdf4llm; print(pymupdf4llm.to_markdown('document.pdf'))"            # Markdown
python -c "import pymupdf4llm; print(pymupdf4llm.to_markdown('document.pdf', pages=[0,1,2,3,4]))"  # Pages 1-5
python -c "import pymupdf; d=pymupdf.open('document.pdf'); print(d.metadata, d.page_count)"   # Metadata
python -c "
import pymupdf
for page in pymupdf.open('document.pdf'):
    for t in page.find_tables():
        print(t.to_markdown())
"                                                                                    # Tables
```

**Inline**:
```bash
python3 -c "
import pymupdf
doc = pymupdf.open('document.pdf')
for page in doc:
    print(page.get_text())
"
```

---

## marker-pdf (high-quality OCR)

```bash
# Check disk space first (needs ~5GB free)
python -c "import shutil; print(shutil.disk_usage('.').free // 2**30, 'GB free')"

pip install marker-pdf
```

**CLI** (installed with marker-pdf):
```bash
marker_single document.pdf --output_dir ./output                      # Markdown + images
marker_single document.pdf --output_format json --output_dir ./output  # JSON
marker_single document.pdf --use_llm --output_dir ./output            # LLM-boosted accuracy
marker /path/to/folder --workers 4    # Batch
```

---

## Split, Merge & Search

pymupdf handles these natively with inline Python:

```python
# Split: extract pages 1-5 to a new PDF
import pymupdf
doc = pymupdf.open("report.pdf")
new = pymupdf.open()
for i in range(5):
    new.insert_pdf(doc, from_page=i, to_page=i)
new.save("pages_1-5.pdf")
```

```python
# Merge multiple PDFs
import pymupdf
result = pymupdf.open()
for path in ["a.pdf", "b.pdf", "c.pdf"]:
    result.insert_pdf(pymupdf.open(path))
result.save("merged.pdf")
```

```python
# Search for text across all pages
import pymupdf
doc = pymupdf.open("report.pdf")
for i, page in enumerate(doc):
    results = page.search_for("revenue")
    if results:
        print(f"Page {i+1}: {len(results)} match(es)")
        print(page.get_text("text"))
```

No extra dependencies needed — pymupdf covers split, merge, search, and text extraction in one package.

---

## Notes

- For URLs, try a web-fetch tool before local extraction
- pymupdf is the safe default — instant, no models, works everywhere
- marker-pdf is for OCR, scanned docs, equations, complex layouts — install only when needed
- `marker_single --help` lists all marker options
- marker-pdf downloads ~2.5GB of models to `~/.cache/huggingface/` on first use
- For Word docs: `pip install python-docx` (better than OCR — parses actual structure)
- For PowerPoint: use a pptx skill (python-pptx)
