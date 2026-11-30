#!/usr/bin/env python3
"""Repair the verified Wikisource export of La Douleur (Paris, 1911).

Use the repaired source for both EPUB variants. This step keeps the cover,
navigation, credits and note text. See the Wikisource chapters IV and V and the
appendix for the four calls and the two paragraph continuations.
"""

import argparse
import json
from pathlib import Path
from zipfile import ZipFile

from lxml import etree


XHTML = "{http://www.w3.org/1999/xhtml}"
PREFIX = "La_Douleur__Blanc_de_Saint_Bonnet__"

# Exactly these EPUB export markers have no visible call in the Wikisource text.
FOLLOW_CALLS = {
    f"OPS/c7_{PREFIX}Chapitre_IV.xhtml": {"#cite_note-p64-1", "#cite_note-p67-3"},
    f"OPS/c8_{PREFIX}Chapitre_V.xhtml": {"#cite_note-p77-1"},
    f"OPS/c35_{PREFIX}Appendice.xhtml": {"#cite_note-p290-6"},
}
JOIN_PARAGRAPHS = {
    f"OPS/c7_{PREFIX}Chapitre_IV.xhtml": ("cite_note-p67-3", " métier de la guerre"),
    f"OPS/c8_{PREFIX}Chapitre_V.xhtml": ("cite_note-p77-1", " de cette femme"),
}
EXPECTED_CHANGES = {"follow_calls": 4, "paragraph_joins": 2, "note_wrappers": 5}


def append_text(parent, previous, value):
    if value is None:
        return
    if previous is None:
        parent.text = (parent.text or "") + value
    else:
        previous.tail = (previous.tail or "") + value


def remove(node):
    parent = node.getparent()
    append_text(parent, node.getprevious(), node.tail)
    parent.remove(node)


def join_paragraph(root, note_id, continuation_start):
    note = root.find(f".//{XHTML}li[@id='{note_id}']")
    follow = note.find(f".//{XHTML}span[@typeof='mw:Cite/Follow']")
    previous = follow.getprevious()
    if (
        previous is None or previous.tag != XHTML + "p" or previous.tail
        or not (follow.text or "").startswith(continuation_start)
    ):
        raise ValueError(f"Continuation de note inattendue ({note_id}).")

    # The page break split this sentence across two markup elements. Only the
    # continuation of this sentence goes back in its paragraph.
    append_text(previous, previous[-1] if len(previous) else None, follow.text)
    for child in list(follow):
        if child.tag == XHTML + "p":
            break
        previous.append(child)
    for child in list(follow):
        follow.addprevious(child)
    remove(follow)


def repair(source, output):
    changes = dict.fromkeys(EXPECTED_CHANGES, 0)
    entries = []
    with ZipFile(source) as archive:
        for entry in archive.infolist():
            name = entry.filename
            data = archive.read(entry)
            if not name.endswith(".xhtml"):
                entries.append((entry, data))
                continue
            root = etree.fromstring(data)
            markers = [
                node for node in root.iter(XHTML + "sup")
                if "mw-ref-follow" in node.get("class", "").split()
            ]
            targets = [
                node[0].get("href") for node in markers
                if len(node) == 1 and node[0].tag == XHTML + "a" and node.get("id") is None
            ]
            expected = FOLLOW_CALLS.get(name, set())
            if len(targets) != len(markers) or len(markers) != len(expected) or set(targets) != expected:
                raise ValueError(f"Appels de continuation inattendus dans {name}.")
            for node in markers:
                remove(node)
            changes["follow_calls"] += len(markers)
            expected_text = "".join(root.itertext())

            if name in JOIN_PARAGRAPHS:
                join_paragraph(root, *JOIN_PARAGRAPHS[name])
                changes["paragraph_joins"] += 1

            wrappers = [
                node for node in root.iter(XHTML + "span")
                if "reference-text" in node.get("class", "").split()
                and node.find(f".//{XHTML}p") is not None
            ]
            for node in wrappers:
                node.tag = XHTML + "div"
            changes["note_wrappers"] += len(wrappers)

            if markers or wrappers or name in JOIN_PARAGRAPHS:
                if any(
                    element.find(f".//{XHTML}p") is not None
                    for element in root.iter(XHTML + "span")
                ):
                    raise ValueError(f"Paragraphe encore imbriqué dans un span de {name}.")
                data = etree.tostring(root.getroottree(), encoding="UTF-8", xml_declaration=True)
                if "".join(etree.fromstring(data).itertext()) != expected_text:
                    raise ValueError(f"Texte ou ordre de lecture modifié dans {name}.")
            entries.append((entry, data))

    if changes != EXPECTED_CHANGES:
        raise ValueError(f"Structure différente de l’export vérifié de La Douleur ({changes}).")
    with ZipFile(output, "x") as archive:
        for entry, data in entries:
            archive.writestr(entry, data)
    return changes


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    print(json.dumps(repair(args.source, args.output), ensure_ascii=False))
