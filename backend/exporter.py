"""
Turns the Markdown the AI writes (headings, lists, bold, tables) into a Word document.

markdown-it reads the Markdown and gives us a flat list of "tokens", like
heading_open, inline, heading_close, bullet_list_open, ... We walk through them
and build the same thing in Word with python-docx.
"""
import io

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt
from markdown_it import MarkdownIt

_markdown = MarkdownIt("commonmark").enable("table")  # tables are a common Markdown extra


def _add_inline(paragraph, inline_token):
    """Add the text inside a heading / paragraph / table cell, keeping bold and italics."""
    bold = italic = False
    for child in inline_token.children or []:
        kind = child.type
        if kind == "strong_open":
            bold = True
        elif kind == "strong_close":
            bold = False
        elif kind == "em_open":
            italic = True
        elif kind == "em_close":
            italic = False
        elif kind in ("text", "code_inline"):
            run = paragraph.add_run(child.content)
            run.bold = bold or None
            run.italic = italic or None
            if kind == "code_inline":
                run.font.name = "Menlo"
        elif kind == "softbreak":
            paragraph.add_run(" ")
        elif kind == "hardbreak":
            paragraph.add_run().add_break()
        # link_open / link_close: we keep the link's text and drop the address


def _list_style(document, lists):
    """Word style for a list item: bullets or numbers, indented deeper when nested."""
    base = "List Number" if lists[-1] == "ordered" else "List Bullet"
    depth = min(len(lists), 3)
    name = base if depth == 1 else f"{base} {depth}"
    return name if name in document.styles else base


def markdown_to_docx(markdown_text):
    """Return the bytes of a .docx file."""
    document = Document()
    document.styles["Normal"].font.size = Pt(11)

    tokens = _markdown.parse(markdown_text)
    lists = []        # e.g. ["bullet", "ordered"] while inside a numbered list in a bullet list
    table = None      # rows of cells while we're inside a table: [[(text_token, is_header)]]
    quote = False

    i = 0
    while i < len(tokens):
        token = tokens[i]
        kind = token.type

        if kind == "heading_open":
            level = int(token.tag[1])  # "h2" -> 2
            _add_inline(document.add_heading(level=min(level, 9)), tokens[i + 1])
            i += 2  # skip the inline token we just used

        elif kind == "bullet_list_open":
            lists.append("bullet")
        elif kind == "ordered_list_open":
            lists.append("ordered")
        elif kind in ("bullet_list_close", "ordered_list_close"):
            lists.pop()

        elif kind == "blockquote_open":
            quote = True
        elif kind == "blockquote_close":
            quote = False

        elif kind == "paragraph_open" and table is None:
            if lists:
                style = _list_style(document, lists)
            elif quote:
                style = "Quote"
            else:
                style = None
            _add_inline(document.add_paragraph(style=style), tokens[i + 1])
            i += 2

        elif kind in ("fence", "code_block"):
            for line in token.content.rstrip("\n").split("\n"):
                document.add_paragraph().add_run(line).font.name = "Menlo"

        elif kind == "hr":
            document.add_paragraph("―" * 20)

        # ----- tables: collect all cells first, then build the Word table at the end -----
        elif kind == "table_open":
            table = []
        elif kind == "tr_open":
            table.append([])
        elif kind in ("th_open", "td_open"):
            table[-1].append((tokens[i + 1], kind == "th_open"))
            i += 2
        elif kind == "table_close":
            _add_table(document, table)
            table = None

        i += 1

    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def _add_table(document, rows):
    if not rows:
        return
    columns = max(len(row) for row in rows)
    word_table = document.add_table(rows=len(rows), cols=columns)
    word_table.style = "Table Grid"  # thin borders around every cell (in Word)
    _add_borders(word_table)          # ...and written on the table itself, for Pages / Google Docs
    for r, row in enumerate(rows):
        for c, (inline_token, is_header) in enumerate(row):
            paragraph = word_table.cell(r, c).paragraphs[0]
            _add_inline(paragraph, inline_token)
            if is_header:
                for run in paragraph.runs:
                    run.bold = True
    document.add_paragraph()  # a little space after the table


def _add_borders(word_table):
    borders = OxmlElement("w:tblBorders")
    for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
        edge = OxmlElement(f"w:{side}")
        edge.set(qn("w:val"), "single")
        edge.set(qn("w:sz"), "4")        # 1/2 pt
        edge.set(qn("w:color"), "999999")
        borders.append(edge)
    word_table._tbl.tblPr.append(borders)
