"""Inspect the moved test PDFs created by the offline delivery cases. Uses PyMuPDF."""
import hashlib
import json
import re
import sys
from pathlib import Path
from urllib.parse import unquote

import pymupdf as pdf


def check(file):
    edition = file.name == 'edition.pdf'
    expected = ['岸'] * 3 if edition else ['水尺', '船篷', '校本']
    with pdf.open(file) as doc:
        text = ''.join(page.get_text() for page in doc)
        images = [im for page in doc for im in page.get_image_info()]
        assert len(images) == (3 if edition else 1) and all(im['width'] > 0 and im['height'] > 0 for im in images)
        fonts = {font[0]: font[3].split('+')[-1] for page in doc for font in page.get_fonts()}
        math = [name for fid, name in fonts.items() if 'KaTeX_' in name and doc.extract_font(fid)[3]]
        assert len(set(math)) >= 2
        assert len(doc) >= (10 if edition else 2)
        if edition:
            assert 'DELIVERYSNAP' in text and 'NEWERDRAFT' not in text
            assert 'DELIVERYLAST' in doc[-1].get_text()
            assert re.findall(r'SHIPROW(\d{3})', text) == [f'{i:03}' for i in range(130)]
            assert re.findall(r'SHIPCODE(\d{3})', text) == [f'{i:03}' for i in range(180)]
            assert 'LONGCODE' + 'A' * 320 + 'CODEEND' in ''.join(text.split())
        else:
            assert '中文船离开' in text and '62.0' in text and '校本复核。' in doc[-1].get_text()

        # The named Chromium destinations are in PDF coordinates relative
        # to the content box. Check each one against the actual glyphs.
        links = [(i, link, unquote(link.get('nameddest', ''))) for i, page in enumerate(doc) for link in page.get_links()]
        refs = [(i, link, name[3:]) for i, link, name in links if name.startswith('fn-')]
        backs = [(i, link) for i, link, name in links if name.startswith('fnref')]
        assert [key for i, link, key in refs] == expected and len(backs) == len(refs)
        visits = []
        for (p, link, key), (q, back) in zip(refs, backs):
            assert link.get('page') == q and back.get('page') == p
            assert link.get('to') and back.get('to')
            assert not link.get('uri') and not back.get('uri')
            body = doc[p]
            inline = [r for r in body.search_for('[' + key + ']') if r.intersects(link['from'])]
            definition = doc[q].search_for('[' + key + ']')[-1]
            assert len(inline) == 1
            left = definition.x0
            assert abs(inline[0].x0 - back['to'].x - left) < 2
            assert abs(inline[0].y0 - (body.rect.height - back['to'].y + left)) < 6
            assert abs(definition.y0 - (doc[q].rect.height - link['to'].y + left)) < 6
            assert abs(definition.y0 - back['from'].y0) < 6
            visits.append([p + 1, q + 1, back['page'] + 1])
        return dict(sha256=hashlib.sha256(file.read_bytes()).hexdigest(), pages=len(doc),
                    images=len(images), embedded_math=sorted(set(math)), visits=visits,
                    rows=130 if edition else 2, code_lines=180 if edition else 0)


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) < 2:
        raise SystemExit("Run without -O and supply a path to 交稿.pdf or edition.pdf")
    for arg in sys.argv[1:]:
        print(json.dumps(check(Path(arg)), ensure_ascii=True))
