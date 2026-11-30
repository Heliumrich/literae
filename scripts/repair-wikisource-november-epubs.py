#!/usr/bin/env python3
"""Repair the four verified French Wikisource exports before prepare-reader-epub.py."""

import argparse
from collections import Counter
from copy import deepcopy
import importlib.util
from pathlib import Path
import posixpath
import re
from urllib.parse import quote

from lxml import etree as E

spec = importlib.util.spec_from_file_location(
    'reader', Path(__file__).with_name('prepare-reader-epub.py'),
)
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)
X = '{' + reader.X + '}'
O = '{' + reader.OPF + '}'
N = '{http://www.daisy.org/z3986/2005/ncx/}'
EP = '{' + reader.EPUB + '}'
BOOKS = {
    'sales': 'Introduction_a_la_vie_devote__Boulenger_',
    'montfort': 'Traite_de_la_vraie_devotion_a_la_Sainte_Vierge',
    'trente': 'Catechisme_du_concile_de_Trente',
    'benoit': 'Regle_de_saint_Benoit__1689__Texte_entier',
}


def text(node):
    return ' '.join(''.join(node.itertext()).split())


def drop(node):
    parent = node.getparent()
    previous = node.getprevious()
    if node.tail:
        if previous is None:
            parent.text = (parent.text or '') + node.tail
        else:
            previous.tail = (previous.tail or '') + node.tail
    parent.remove(node)


def toc(nav):
    return nav.find(f'.//{X}nav[@{EP}type="toc"]/{X}ol')


def add_toc(nav, sections):
    listing = toc(nav)
    for li in list(listing):
        listing.remove(li)

    def add(rows, parent):
        for title, href, children in rows:
            li = E.SubElement(parent, X + 'li')
            link = E.SubElement(li, X + ('a' if href else 'span'))
            if href:
                link.set('href', href)
            link.text = title
            if children:
                add(children, E.SubElement(li, X + 'ol'))

    add(sections, listing)


def replace_ncx(files, sections):
    root = E.fromstring(files['OPS/toc.ncx'])
    navmap = root.find(N + 'navMap')
    for point in list(navmap):
        navmap.remove(point)
    order = 0

    def add(rows, parent):
        nonlocal order
        for title, href, children in rows:
            branch = parent
            if href:
                order += 1
                identity = str(order)
                branch = E.SubElement(parent, N + 'navPoint', id='point-' + identity, playOrder=identity)
                E.SubElement(E.SubElement(branch, N + 'navLabel'), N + 'text').text = title
                E.SubElement(branch, N + 'content', src=href)
            add(children, branch)

    add(sections, navmap)
    maximum_depth = max(sum(a.tag == N + 'navPoint' for a in p.iterancestors()) + 1
                        for p in navmap.iter(N + 'navPoint'))
    root.find(f'{N}head/{N}meta[@name="dtb:depth"]').set('content', str(maximum_depth))
    reader.renumber_ncx(root)
    files['OPS/toc.ncx'] = reader.serialize(root)


def deduplicate(parent, key):
    seen = {}
    for node in list(parent):
        identity = node.get(key)
        if identity in seen:
            assert node.attrib == seen[identity].attrib, identity
            parent.remove(node)
        else:
            seen[identity] = node


def source_number(name):
    match = re.match(r'OPS/c(\d+)_', name)
    return int(match[1]) if match else None


def remove_catechism_tables(docs):
    # The table sits inside the transcluded section in the preliminaries and annexes.
    nested_tables = {*range(1, 7), 8, 56, 59}
    for name, doc in docs.items():
        number = source_number(name)
        if number is None or number in (0, 7, 57, 58):
            continue
        body = doc.find(X + 'body')
        first = body[0]
        # WSExport repeats the linked chapter summaries before the actual text.
        candidate = first[0] if number in nested_tables else first
        assert any(a.get('href') for a in candidate.iter(X + 'a')), name
        assert not any(reader.is_note(x) for x in candidate.iter()), name
        drop(candidate)


def repair_markup(book, docs):
    block = {X + key for key in ('p', 'div', 'ol', 'ul', 'blockquote')}
    counts = Counter()
    for name, doc in docs.items():
        for span in list(doc.iter(X + 'span')):
            if 'reference-text' in span.get('class', '').split() and any(x.tag in block for x in span.iterdescendants()):
                span.tag = X + 'div'
                counts['note_wrappers'] += 1
        if book == 'montfort':
            for h in doc.iter(*(X + f'h{level}' for level in range(1, 7))):
                for wrapper in h.iterdescendants(X + 'div'):
                    wrapper.tag = X + 'span'
                    wrapper.set('style', wrapper.get('style', '').rstrip(';') + '; display: block')
                    counts['heading_wrappers'] += 1
        if book == 'trente':
            for listing in doc.iter(X + 'dl'):
                if len(listing) and all(child.tag == X + 'dd' for child in listing):
                    listing.tag = X + 'div'
                    for child in listing:
                        child.tag = X + 'div'
                    counts['blocks_without_terms'] += 1
        for marker in list(doc.iter(X + 'sup')):
            if 'mw-ref-follow' not in marker.get('class', '').split():
                continue
            href = marker[0].get('href')
            assert marker.get('id') is None and href.startswith('#cite_note'), (name, href)
            target = doc.xpath('//*[@id=$id]', id=href[1:])
            primary = doc.xpath('//*[local-name()="sup" and @id]/*[@href=$href]', href=href)
            assert len(primary) == 1 and len(target) == 1
            assert target[0].xpath('.//*[@typeof="mw:Cite/Follow"]')
            drop(marker)
            counts['continuation_calls'] += 1
    assert counts['continuation_calls'] == (2 if book in ('benoit', 'montfort') else 0), counts
    return counts


def split_reading_document(name, doc, cuts):
    """Split one transclusion, relocating each note to the first part that cites it."""
    section = doc.find(f'{X}body/{X}section')
    flow, *lists = list(section)
    assert len(lists) <= 1 and all(x.tag == X + 'ol' for x in lists), name
    assert not (flow.text or '').strip(), name
    nodes = list(flow)
    parts = []
    targets = {}
    for index, (start, heading) in enumerate(cuts):
        stop = cuts[index + 1][0] if index + 1 < len(cuts) else len(nodes)
        output = name if index == 0 else name.replace('.xhtml', f'-partie-{index:02d}.xhtml')
        chunk = E.Element(doc.tag, attrib=doc.attrib, nsmap=doc.nsmap)
        chunk.append(deepcopy(doc.find(X + 'head')))
        body = E.SubElement(chunk, X + 'body', attrib=doc.find(X + 'body').attrib)
        new_section = E.SubElement(body, X + 'section', attrib=section.attrib)
        content = E.SubElement(new_section, X + 'div', attrib=flow.attrib)
        content.extend(nodes[start:stop])
        for el in content.iter():
            identity = el.get('id')
            if identity:
                assert identity not in targets, identity
                targets[identity] = output
        parts.append((output, heading, chunk, new_section))
    assert not len(flow), name

    owners = {}
    for output, _, _, new_section in parts:
        for anchor in new_section.iter(X + 'a'):
            destination = reader.resolve(anchor.get('href', ''), name)
            if destination and destination[0] == name and destination[1]:
                owners.setdefault(destination[1], (output, new_section))
    note_lists = {}
    for listing in lists:
        for note in list(listing):
            hit = next((owners[node.get('id')] for node in note.iter() if node.get('id') in owners), None)
            assert hit, (name, note.get('id'))
            output, destination = hit
            if output not in note_lists:
                note_lists[output] = E.SubElement(destination, X + 'ol', attrib=listing.attrib)
            note_lists[output].append(note)
            for node in note.iter():
                identity = node.get('id')
                if identity:
                    assert identity not in targets, identity
                    targets[identity] = output
    return parts, targets


def book_splits(book, docs, reading):
    if book == 'benoit':
        name = reading[1]
        flow = docs[name].find(f'{X}body/{X}section/{X}div')
        assert len(flow) == 1482 and text(flow[1476]) == 'TABLE' and text(flow[1477]) == 'DES CHAPITRES.'
        for node in list(flow)[1476:]:
            drop(node)
        beginnings = [i for i, el in enumerate(flow) if el.get('class') == 'ebook-t2' and text(el).startswith('CHAPITRE ')]
        assert len(beginnings) == 73 and re.match(r'CHAPITRE LXXIII\b', text(flow[beginnings[-1]]))
        assert text(flow[40]) == 'AVERTISSEMENT' and text(flow[121]) == 'PRÉFACE'
        yield name, [(0, 'Page de titre'), (40, 'Avertissement de Dom Claude de Vert'), (121, 'Prologue de la Règle')] + [
            (i, text(flow[i])) for i in beginnings
        ]
    elif book == 'montfort':
        for name in reading:
            if source_number(name) in (4, 5):
                flow = docs[name].find(f'{X}body/{X}section/{X}div')
                covers = [text(e) for e in flow if e.tag == X + 'h3']
                assert len(covers) == 1
                yield name, [(0, covers[0])] + [(i, text(e)) for i, e in enumerate(flow) if e.tag == X + 'h4']


def repair(book, source, target):
    files, opf_name, opf, docs = reader.load(source)
    assert opf_name == 'OPS/content.opf' and source.resolve() != target.resolve()
    manifest, spine = opf.find(O + 'manifest'), opf.find(O + 'spine')
    deduplicate(manifest, 'id')
    deduplicate(spine, 'idref')
    entries = {'OPS/' + el.get('href'): el for el in manifest}
    paths_by_id = {item.get('id'): path for path, item in entries.items()}
    reading = [paths_by_id[ref.get('idref')] for ref in spine]
    assert reading[1].startswith('OPS/c0_' + BOOKS[book]), reading[:2]
    nav = docs['OPS/nav.xhtml']
    labels = {}
    for a in toc(nav).iter(X + 'a'):
        labels.setdefault('OPS/' + a.get('href'), text(a))
    counts = repair_markup(book, docs)
    removed = set()
    if book == 'trente':
        remove_catechism_tables(docs)
        by_number = {source_number(name): name for name in reading if source_number(name) is not None}
        exercise, application = by_number[8], by_number[56]
        # Wikisource transcludes the Sunday index twice, even under « Exercice ».
        assert text(docs[exercise].find(X + 'body')) == text(docs[application].find(X + 'body'))
        removed.update(by_number[n] for n in (7, 8, 57, 58))
        # Retain the engraved frontispiece and the epigraph, with one clean cover.
        prelims = docs[by_number[1]]
        for index in (62, 64):
            image, = [img for img in prelims.iter(X + 'img') if img.get('src', '').startswith(f'images/c{index}_')]
            paragraph, = image.iterancestors(X + 'p')
            link = image.getparent()
            assert link.tag == X + 'a' and not text(link)
            drop(paragraph if not text(paragraph) and len(list(paragraph.iter(X + 'img'))) == 1 else link)
        # The root contains only repeated tables, titles and a Wikisource widget.
        # The following stage replaces it with the short bibliographic notice.
        docs[reading[1]].find(X + 'body').clear()

    # Rename image files to their real format so reading applications can decode them.
    rename = {}
    for name, entry in entries.items():
        mime = entry.get('media-type')
        ext = {'image/jpeg': '.jpg', 'image/png': '.png'}.get(mime)
        if ext and '_utm_' in name:
            new = name.split('_utm_', 1)[0].rsplit('.jpg', 1)[0].rsplit('.png', 1)[0] + ext
            assert new not in files
            rename[name] = new
            entry.set('href', posixpath.relpath(new, 'OPS'))
            files[new] = files.pop(name)

    origins, fragments, sections = {}, {}, {}
    for name, cuts in book_splits(book, docs, reading):
        parts, ids = split_reading_document(name, docs[name], cuts)
        fragments[name] = ids
        sections[name] = []
        prior_entry = entries[name]
        prior_ref = spine.find(f'{O}itemref[@idref="{prior_entry.get("id")}"]')
        for i, (output, heading, document, _) in enumerate(parts):
            href = posixpath.relpath(output, 'OPS')
            docs[output] = document
            origins[output] = name
            sections[name].append((heading, href, []))
            if i:
                item_id = prior_entry.get('id') + f'-partie-{i:02d}'
                entry = E.Element(
                    O + 'item', id=item_id, href=href, attrib={'media-type': 'application/xhtml+xml'},
                )
                manifest.insert(manifest.index(prior_entry) + i, entry)
                spine.insert(spine.index(prior_ref) + i, E.Element(O + 'itemref', idref=item_id))

    if book == 'trente':
        for name in removed:
            item = entries[name]
            spine.remove(spine.find(f'{O}itemref[@idref="{item.get("id")}"]'))
            manifest.remove(item)
            docs.pop(name)
            files.pop(name)
        groups = {
            10: ('Le Symbole des Apôtres', 22), 23: ('Les sacrements', 36),
            37: ('Les commandements', 46), 47: ('L’oraison dominicale', 55),
        }
        rows = []
        active = None
        for name in reading:
            if name in removed:
                continue
            n = source_number(name)
            if n in groups:
                title, last = groups[n]
                active = []
                rows.append((title, None, active))
            label = labels[name]
            if 10 <= (n or 0) <= 55:
                label = f'{n - 9}. {label}'
            entry = (label, posixpath.relpath(name, 'OPS'), [])
            (active if active is not None else rows).append(entry)
            if active is not None and n == last:
                active = None
        add_toc(nav, rows)
        replace_ncx(files, rows)
    elif sections:
        rows = []
        for name in reading:
            parts = sections.get(name)
            if not parts:
                rows.append((labels[name], posixpath.relpath(name, 'OPS'), []))
            elif book == 'benoit':
                rows.extend(parts[:3])
                rows.append(('Chapitres', None, parts[3:]))
            else:
                title, href, _ = parts[0]
                rows.append((title, href, parts[1:]))
        add_toc(nav, rows)
        replace_ncx(files, rows)

    for name, doc in docs.items():
        origin = origins.get(name, name)
        # The rebuilt navigation already points at the final split documents.
        for node in doc.xpath('//*[@href or @src]'):
            for attribute in ('href', 'src'):
                value = node.get(attribute)
                if not value:
                    continue
                dest = reader.resolve(value, origin)
                if not dest:
                    continue
                path, fragment = dest
                new_path = rename.get(path, fragments.get(path, {}).get(fragment, path))
                if new_path != path or origin != name and path == origin:
                    ref = posixpath.relpath(new_path, posixpath.dirname(name))
                    node.set(attribute, ref + ('#' + quote(fragment, safe=":._-") if fragment else ''))
        files[name] = reader.serialize(doc)
    files[opf_name] = reader.serialize(opf)
    reader.write(target, files)
    return {**counts, 'reading_parts': len(spine), 'renamed_images': len(rename)}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('book', choices=BOOKS)
    parser.add_argument('source', type=Path)
    parser.add_argument('target', type=Path)
    args = parser.parse_args()
    print(args.book, repair(args.book, args.source, args.target))
