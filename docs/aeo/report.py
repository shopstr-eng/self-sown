"""Summarize manually reviewed consumer answers, never estimating missing values."""
import csv
import sys
from collections import Counter
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

root = Path(__file__).resolve().parent
phase = sys.argv[1] if len(sys.argv) == 2 else 'baseline'
if phase not in ('baseline', 'after'):
    sys.exit('Usage: python3 report.py baseline|after')
questions = {}
for line in (root / 'prompts.md').read_text().splitlines():
    if line.startswith(('| p0', '| p1', '| p2', '| p3', '| p4', '| p5', '| b0')):
        pid, prompt, *_ = map(str.strip, line.strip('|').split('|'))
        questions[pid] = prompt


def read_log(branded):
    filename = phase + ('-accuracy' if branded else '') + '.csv'
    with (root / filename).open(encoding='utf-8-sig', newline='') as f:
        rows = list(csv.DictReader(f))
    seen = set()
    for r in rows:
        key = (r['engine'], r['id'], r['sample'])
        if (key in seen or r['phase'] != phase or r['prompt'] != questions[r['id']]
                or r['id'].startswith('b') != branded or key[0] not in ('ChatGPT','Perplexity','Claude')
                or key[2] not in ('1','2','3') or None in r or None in r.values()):
            sys.exit(f'{filename}: check row {key}')
        seen.add(key)
        if not r['raw_answer'].strip():
            continue
        date.fromisoformat(r['date'])
        if not all(r[k].strip() for k in ('region','search_mode','source_urls')):
            sys.exit(f'{key}: add region, mode and sources (or none)')
        urls = r['source_urls'].split() if r['source_urls'].strip().lower() != 'none' else []
        r['domains'] = set()
        for url in urls:
            parsed = urlsplit(url)
            if parsed.scheme not in ('https', 'http') or not parsed.hostname:
                sys.exit(f'{key}: expected space-separated source URLs')
            r['domains'].add(parsed.hostname.removeprefix('www.'))
        if not branded:
            r['picks'] = [x.strip() for x in r['recommended_in_order'].split(';') if x.strip()]
            if r['mentioned'] not in ('yes','no',''):
                sys.exit(f'{key}: use yes/no or leave blank for review')
        # Keep exact answers isolated by phase and repetition for OpenAEO.
        target = root / 'exports' / phase / ('accuracy' if branded else 'answers') / (key[0]+'-'+key[2])
        target.mkdir(parents=True, exist_ok=True)
        (target / (key[1]+'.md')).write_text(r['raw_answer'])
    return [r for r in rows if r['raw_answer'].strip()]


def metric(label, rows, check):
    print(label, f'{sum(bool(check(r)) for r in rows)}/{len(rows)}' if rows else 'unmeasured')


answers = read_log(False)
print(phase, 'collected:', len(answers), '/ 60')
for label, field, goal in [('Overall',None,60), ('Barn2Door','group',36), ('free','group',12),
                           ('other','group',12)] + [(name,'engine',30) for name in sorted({r['engine'] for r in answers})]:
    subset = [r for r in answers if not field or r[field] == label]
    print('\n', label, 'collected:', len(subset), '/', goal)
    metric('Mentioned', [r for r in subset if r['mentioned']], lambda r: r['mentioned']=='yes')
    reviewed = [r for r in subset if r['picks']]
    metric('Recommended', reviewed, lambda r: 'Self-sown' in r['picks'])
    metric('Cited', subset, lambda r: any(d=='self-sown.com' or d.endswith('.self-sown.com') for d in r['domains']))
    if reviewed:
        print('Other recommendations by answer:', Counter(x for r in reviewed for x in set(r['picks'])-{'Self-sown','none'}).most_common())
    if subset:
        print('Source hosts by answer:', Counter(d for r in subset for d in r['domains']).most_common())
accuracy = read_log(True)
print('\nBranded answers:',len(accuracy),'/ 10')
metric('Accurate', [r for r in accuracy if r['accuracy'] in ('correct','partial','wrong')], lambda r:r['accuracy']=='correct')
for r in accuracy:
    print(r['id'],r['engine'],r['accuracy'] or 'unreviewed',r['error_and_correction'])
