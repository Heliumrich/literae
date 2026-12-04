#!/usr/bin/env python3
"""Mark verse numerals in a web EPUB without changing the printed text."""

import argparse
import re
from pathlib import Path
from zipfile import ZipFile

from lxml import etree


XHTML = "{http://www.w3.org/1999/xhtml}"
MARKER = "data-tts-ignore"
PREFIX = "data-tts-verse-prefix"
GLAIRE_CHAPTER = re.compile(r"(?:^|/)p\d{3}-\d{3}\.xhtml$")
GLAIRE_NUMBER = re.compile(r"^(\s*)([0-9]{1,3}\.)(?=\s|$)")


def has_class(name):
    return f"contains(concat(' ', normalize-space(@class), ' '), ' {name} ')"


def mark_glaire_paragraph(paragraph):
    if PREFIX in paragraph.attrib or paragraph.xpath(f".//*[{has_class('verse-number')}]"):
        return False
    # Some numerals follow a br or begin in an inline element.
    for node in paragraph.xpath(".//text()"):
        if not node.strip():
            continue
        match = GLAIRE_NUMBER.match(node)
        if not match:
            return False
        paragraph.set(PREFIX, match[2])
        return True
    return False


def process(source, target, glaire):
    marked = 0
    with ZipFile(source) as original, ZipFile(target, "w") as output:
        for item in original.infolist():
            data = original.read(item)
            if item.filename.endswith(".xhtml") and "/literae-notes/" not in item.filename:
                root = etree.fromstring(data)
                text_before = list(root.itertext())
                count = 0
                for marker in root.xpath(f"//*[{has_class('verse-number')}]"):
                    if MARKER not in marker.attrib:
                        marker.set(MARKER, "")
                        count += 1
                if glaire and GLAIRE_CHAPTER.search(item.filename) and root.xpath(f"//*[{has_class('chapter-heading')}]"):
                    for paragraph in root.iter(XHTML + "p"):
                        count += mark_glaire_paragraph(paragraph)
                if count:
                    assert "".join(text_before) == "".join(root.itertext()), item.filename
                    data = etree.tostring(root, encoding="UTF-8", xml_declaration=True)
                marked += count
            output.writestr(item, data)
    return marked


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source", type=Path)
    cli.add_argument("target", type=Path)
    cli.add_argument("--glaire", action="store_true", help="Repérer aussi les numéros en texte brut des chapitres Glaire 1905.")
    args = cli.parse_args()
    if args.source.resolve() == args.target.resolve():
        cli.error("Les deux chemins doivent être distincts.")
    print(f"{process(args.source, args.target, args.glaire)} numéros marqués.")


if __name__ == "__main__":
    main()
