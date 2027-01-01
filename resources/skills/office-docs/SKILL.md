---
name: office-docs
description: Create, read, and edit Word, Excel, and PowerPoint files programmatically.
---
Produce and modify Office documents (docx/xlsx/pptx) with scripts, not by hand.

Prerequisite: the matching library for the task (python-docx for Word, openpyxl for Excel, python-pptx for PowerPoint). If the library is missing, say so and stop — do not fabricate output.

Steps:
1. Identify the task: create new, edit existing, or read/extract.
2. Word: build/modify paragraphs, headings, tables, and styles with python-docx.
3. Excel: write/read cells, formulas, and sheets with openpyxl; preserve formatting when editing.
4. PowerPoint: add/modify slides, shapes, and text with python-pptx.
5. Always re-open the saved file and read it back to verify the content round-trips correctly.

Verification: reopen the file and confirm the expected content/structure is present. Never claim success without reading the file back.

Limitations: heavy macros/VBA or complex template fidelity may need the real app. Grants no permissions.
