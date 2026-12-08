"""Build data/fieldplan/TX/swftl.json: the Texas A&M AgriLife Extension Soil, Water and Forage Testing Laboratory
(SWFTL) N, P2O5 and K2O recommendation tables ("updated on 3-30-2012") for row/grain, fiber, oil and forage crops
and vegetable, nut and fruit crops (read for potatoes), parsed from the lab's PDFs, plus the formulas of the lab's online
calculators.

Usage:
    python -I tools/build_swftl.py <swftl_dir> [out.json] [--calc <recscalc app.min.js>] [--cotton <cotton N app.min.js>]
                                                 [--lime <limestone app.min.js>]

<swftl_dir> holds the 15 PDFs {row,fiber,oil,forage,veg}{N,P,K}.pdf from
https://soiltesting.tamu.edu/soiltesting/wp-content/uploads/sites/13/2023/05/ and their text extracts
<name>.table.txt (pdftotext -table) and <name>.raw.txt (pdftotext -raw); a missing extract is made with pdftotext
(xpdf/Poppler, on PATH). -table keeps each crop on one line with its numbers; -layout puts the crop names and the
numbers in separate blocks on some pages, so -table is parsed and -raw is the independent cross-check.
The --calc/--cotton/--lime scripts are the SpreadsheetConverter scripts (assets/js/app.min.js) of the calculators
linked from https://soiltesting.tamu.edu/ag-calculator/ ; when given, their formulas and per-crop parameters are
written too and every table value is compared with the Recommendations Calculator's formula.

Parsing rules (checked, see the md hand-over note):
  * A table is split into column blocks (N: 0-20, 25-75, 80-150 ppm; P: 0-60; K: 0-80, 90-175, forage 180-230);
    each block lists the crops over one or more pages, every crop name printed on every page.
  * A crop's numbers stop after its first 0 (blank = 0); a crop that reached 0 has blank later blocks.
  * fiberN page 1 is printed one row low (KENAF's numbers sit on the next crop's line and the last crop's numbers
    on a line of their own); a page with a number line that has no crop name is re-assigned in order to the crops
    still due numbers on that page.
  * The -raw text also holds clipped (not printed) duplicate rows, e.g. "WHEAT (80 100 BU/A) GRAZING & GRAIN";
    rows whose name is not printed on the -table page are left out of the cross-check.
  * rowN.pdf carries one stray "Forage Crops" comment page (bermudagrass); it is skipped.
  * The vegetable tables (vegN/P/K, "Texas Vegetable, Nut and Fruit Production", 50 crops, added 2026-12-07 for
    potatoes; the same columns and methods) have a title line with neither "Crop" nor "Recommendations", so a line
    with "Production" also counts as title; vegK's second block prints its columns on the "updated on ...:
    soiltesting.tamu.edu" line, so that prefix is dropped before the column numbers are read.
"""
import json, os, re, subprocess, sys

GROUPS = ['row', 'fiber', 'oil', 'forage', 'veg']
NUTS = ['N', 'P', 'K']
TITLE = {'row': 'Texas Grain and Row Crops', 'fiber': 'Texas Fiber Crop', 'oil': 'Oil Crops', 'forage': 'Forage Crops',
         'veg': 'Texas Vegetable, Nut and Fruit Production'}
BASE = 'https://soiltesting.tamu.edu/soiltesting/wp-content/uploads/sites/13/2023/05/'
INT = re.compile(r'^\d+$')
READ = '2026-12-02'

args = sys.argv[1:]
opts = {}
for k in ('--calc', '--cotton', '--lime'):
    if k in args:
        i = args.index(k)
        opts[k] = args[i + 1]
        del args[i:i + 2]
src_dir = args[0]
out_path = args[1] if len(args) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data',
                                                      'fieldplan', 'TX', 'swftl.json')
warnings = []


def warn(msg):
    warnings.append(msg)
    print('WARN', msg)


def norm(s):
    return re.sub(r'\s+', ' ', s).strip()


def text(name, mode):
    p = os.path.join(src_dir, f'{name}.{mode}.txt')
    if not os.path.exists(p):
        subprocess.run(['pdftotext', '-' + mode, os.path.join(src_dir, name + '.pdf'), p], check=True)
    return open(p, encoding='utf-8', errors='replace').read()


def split_label(tokens):
    k = len(tokens)
    while k > 0 and INT.match(tokens[k - 1]):
        k -= 1
    return ' '.join(tokens[:k]), [int(x) for x in tokens[k:]]


# ---------------------------------------------------------------- -table pages
def parse_table_page(page):
    """-> (kind, title, cols, rows) with rows = [(label, vals)] in print order (vals [] when blank);
    kind 'data' or 'comments' or None."""
    lines = page.split('\n')
    title = ' '.join(norm(l) for l in lines if 'Recommendations' in l or ('Crop' in l or 'Production' in l) and 'updated' not in l)
    if 'Additional comments' in page:
        return 'comments', title, None, lines
    if '/acre' not in page:
        return None, title, None, None
    hi = next(i for i, l in enumerate(lines) if '____' in l)
    cols = None
    for l in lines[hi + 1:]:
        if l.strip():
            # vegK p. 5 prints its columns on the "updated on ...: soiltesting.tamu.edu" line
            cols = [int(x) for x in re.sub(r'^updated on [\d-]+: soiltesting\.tamu\.edu', '', l.strip()).split()]
            break
    start = next(i for i, l in enumerate(lines) if '/acre' in l) + 1
    rows, orphans = [], []
    for l in lines[start:]:
        if not l.strip():
            continue
        if l[0] != ' ':
            lab, vals = split_label(l.split())
            rows.append([norm(lab), vals])
        else:
            toks = l.split()
            if not all(INT.match(t) for t in toks):
                raise SystemExit('unexpected indented text: ' + l)
            orphans.append((len(rows), [int(t) for t in toks]))
    return 'data', title, cols, (rows, orphans)


def parse_raw_page(page, cols, labels):
    """value rows in content order (hidden rows dropped) and the printed labels seen."""
    seq, seen, hidden = [], [], []
    skipped_header = False
    for l in page.split('\n'):
        toks = l.split()
        if not toks:
            continue
        lab, vals = split_label(toks)
        lab = norm(lab)
        if not lab and not skipped_header and vals == cols:
            skipped_header = True
            continue
        if not vals and re.search(r'ppm or mg/kg|Recommendations|Mehlich III by ICP only|updated on|Soil, Water|'
                                  r'applicable for|used by laboratory|^Texas |Crops?$', lab):
            continue  # page furniture
        if lab and (lab not in labels or lab in seen):
            # clipped row: a name not printed on the page, or a second copy of a printed one
            if vals or re.search(r'\(|BU/A|LBS|TON', lab):
                hidden.append((lab, vals))
            continue
        if lab:
            seen.append(lab)
        if vals:
            seq.append(vals)
    return seq, seen, hidden


tables = {n: {} for n in NUTS}
comments = {}
raw_checked = {}
hidden_rows = {}

for g in GROUPS:
    for n in NUTS:
        name = g + n
        tpages = text(name, 'table').split('\f')
        rpages = text(name, 'raw').split('\f')
        if len(tpages) != len(rpages):
            raise SystemExit(f'{name}: page counts differ')
        blocks = []          # [(cols, {label: vals})] in block order
        order = []           # crop order as printed (first block)
        state = {}           # label -> 'open' | 'done' | 'text' after the previous block
        nvals = 0
        for pi, (tp, rp) in enumerate(zip(tpages, rpages)):
            kind, title, cols, body = parse_table_page(tp)
            if kind is None:
                continue
            if TITLE[g].split()[-2] not in title:
                warn(f'{name} p{pi + 1}: page titled "{title}" skipped (not {TITLE[g]})')
                continue
            if kind == 'comments':
                known = sorted(order, key=len, reverse=True)
                pend = ''
                for l in body:
                    if not l.strip() or l.startswith(('updated', 'Nitrogen Soil', 'Additional comments', 'Texas ')) \
                            or 'Soil, Water and Forage' in l or 'recommendations applicable' in l \
                            or 'used by laboratory' in l:
                        continue
                    if l[0] == ' ':
                        pend = (pend + ' ' + norm(l)).strip()
                        continue
                    nl = norm(l)
                    lab = next((k for k in known if nl.startswith(k) or norm(nl.replace(' ', '')).startswith(k.replace(' ', ''))), None)
                    if lab is None:
                        raise SystemExit(f'{name} p{pi + 1}: comment line with unknown crop: {l}')
                    # rest of the line after the label (labels may be printed with extra spaces)
                    rest = nl
                    for w in lab.split(' '):
                        rest = rest.lstrip()
                        if rest.startswith(w):
                            rest = rest[len(w):]
                        else:
                            raise SystemExit(f'label mismatch {lab!r} in {l!r}')
                    c = norm(pend + ' ' + rest)
                    pend = ''
                    if c:
                        comments.setdefault((n, g), {})[lab] = c
                if pend:
                    raise SystemExit(f'{name} p{pi + 1}: comment text with no crop: {pend}')
                continue
            rows, orphans = body
            labels = [r[0] for r in rows]
            # ---- block bookkeeping
            if not blocks or blocks[-1][0] != cols:
                if blocks:
                    prev_cols, prev = blocks[-1]
                    for lab in order:
                        v = prev.get(lab)
                        if state.get(lab) in ('done', 'text'):
                            continue
                        if v is None or not v:
                            state[lab] = 'text' if len(blocks) == 1 else state.get(lab, 'open')
                        elif v[-1] == 0 or len(v) < len(prev_cols):
                            state[lab] = 'done'
                        else:
                            state[lab] = 'open'
                blocks.append((cols, {}))
            cur = blocks[-1][1]
            for lab in labels:
                if len(blocks) == 1 and lab not in order:
                    order.append(lab)
                elif lab not in order:
                    raise SystemExit(f'{name} p{pi + 1}: crop {lab} not in first block')
            # ---- assignment (shifted pages)
            if orphans:
                seq, k = [], 0
                for i, (lab, vals) in enumerate(rows):
                    while k < len(orphans) and orphans[k][0] <= i:
                        seq.append(orphans[k][1]); k += 1
                    if vals:
                        seq.append(vals)
                seq += [o[1] for o in orphans[k:]]
                due = [lab for lab in labels if state.get(lab, 'open') == 'open']
                if len(due) != len(seq):
                    raise SystemExit(f'{name} p{pi + 1}: {len(seq)} number rows for {len(due)} crops')
                for r in rows:
                    r[1] = []
                byl = dict(zip(due, seq))
                for r in rows:
                    r[1] = byl.get(r[0], [])
                warn(f'{name} p{pi + 1}: numbers printed one row low; re-assigned in order to {len(due)} crops')
            for lab, vals in rows:
                if len(vals) > len(cols):
                    raise SystemExit(f'{name} p{pi + 1}: {lab}: {len(vals)} numbers for {len(cols)} columns')
                if lab in cur:
                    raise SystemExit(f'{name}: {lab} twice in one block')
                cur[lab] = vals
                nvals += len(vals)
            # ---- -raw cross-check: same numbers, same order, same printed crops
            tseq = [v for _, v in rows if v] if not orphans else seq
            rseq, rseen, hid = parse_raw_page(rp, cols, set(labels))
            if hid:
                hidden_rows.setdefault(name, []).extend(h[0] for h in hid)
            if rseq != tseq:
                # the raw order on shifted pages may differ; compare as multisets, then report
                if sorted(map(tuple, rseq)) != sorted(map(tuple, tseq)):
                    raise SystemExit(f'{name} p{pi + 1}: -raw numbers differ from -table\n{rseq}\n{tseq}')
                warn(f'{name} p{pi + 1}: -raw number rows in a different order (same rows)')
            if rseen != labels:
                raise SystemExit(f'{name} p{pi + 1}: -raw crop list differs\n{rseen}\n{labels}')
            raw_checked[name] = raw_checked.get(name, 0) + sum(len(v) for v in rseq)
        # ---- merge blocks into one row per crop
        allcols = [c for cols, _ in blocks for c in cols]
        out_rows = []
        for lab in order:
            vals, done, printed = [], False, False
            blank_after = None
            for cols, d in blocks:
                v = d.get(lab, [])
                if v:
                    printed = True
                    if done and any(v):
                        raise SystemExit(f'{name}: {lab} has numbers above 0 after reaching 0')
                if v and len(v) < len(cols) and v[-1] != 0:
                    blank_after = cols[len(v)]
                vals += v + [0] * (len(cols) - len(v)) if (v or done or printed) else [None] * len(cols)
                if v and (v[-1] == 0 or len(v) < len(cols)):
                    done = True
            if not printed:
                vals = None
            elif None in vals:
                raise SystemExit(f'{name}: {lab}: missing block')
            if vals:
                for a, b in zip(vals, vals[1:]):
                    if b > a:
                        warn(f'{name}: {lab}: value rises along the row {vals}')
                        break
            if blank_after is not None:
                warn(f'{name}: {lab}: printed numbers stop above 0 (last {vals[allcols.index(blank_after) - 1]} '
                     f'lb); blank cells from {blank_after} ppm read as 0')
            out_rows.append({'crop': lab, 'vals': vals, 'blankFrom': blank_after})
        tables[n][g] = {'cols': allcols, 'rows': out_rows, '_nvals': nvals}
        print(f'{name}: {len(out_rows)} crops, {len(allcols)} columns, {nvals} printed numbers, '
              f'-raw checked {raw_checked.get(name, 0)}')

# ---------------------------------------------------------------- yield goals
UNITS = [(r'BU/A', 'bu/A'), (r'BALES?/A', 'bales/A'), (r'LBS/ACRE|LBS/A', 'lb/A'), (r'WET TONS', 'wet t/A'),
         (r'TONS?/A', 't/A')]


def goal_of(lab):
    """number/range and unit of the yield goal printed in the crop name."""
    g = {}
    m = re.search(r'(\d+) HAY CUTTINGS?-([\d.]+) TONS/A', lab)
    if m:
        return {'goal': float(m.group(2)), 'goalText': m.group(0).split('-', 1)[1], 'goalUnit': 't/A per cutting',
                'cuttings': int(m.group(1))}
    m = re.search(r'(\d+) HAY CUTTING-([\d.]+) TONS/A', lab)
    if m:
        return {'goal': float(m.group(2)), 'goalText': m.group(2) + ' TONS/A', 'goalUnit': 't/A per cutting',
                'cuttings': 1}
    m = re.search(r'([<>]?)([\d,.]+)(?:\s*-\s*|\s+TO\s+)?([\d,.]*)\s*(BU/A|BALES?/A|LBS/ACRE|LBS/A|WET TONS|TONS?/A)', lab)
    if not m:
        return g
    sign, a, b, u = m.groups()
    unit = next(v for k, v in UNITS if re.fullmatch(k, u))
    a, b = [float(s.replace(',', '')) if s else None for s in (a, b)]
    text_ = m.group(0)
    if sign == '<':
        g = {'goal': None, 'range': [None, a]}
    elif sign == '>':
        g = {'goal': None, 'range': [a, None]}
    elif b is not None:
        g = {'goal': None, 'range': [a, b]}
    else:
        g = {'goal': a}
    g['goalText'] = text_
    g['goalUnit'] = unit
    for k in ('goal',):
        if isinstance(g.get(k), float) and g[k] == int(g[k]):
            g[k] = int(g[k])
    if g.get('range'):
        g['range'] = [int(x) if isinstance(x, float) and x == int(x) else x for x in g['range']]
    return g


for n in NUTS:
    for g in GROUPS:
        t = tables[n][g]
        rows = []
        for r in t['rows']:
            o = {'crop': r['crop']}
            o.update({k: v for k, v in goal_of(r['crop']).items()})
            o.setdefault('goal', None)
            o.setdefault('goalText', None)
            for k in ('goal', 'cuttings'):
                if isinstance(o.get(k), float) and o[k] == int(o[k]):
                    o[k] = int(o[k])
            o['vals'] = r['vals']
            c = comments.get((n, g), {}).get(r['crop'])
            if r['vals'] is None:
                o['text'] = c
            elif c:
                o['comment'] = c
            if r['blankFrom'] is not None:
                o['blankFrom'] = r['blankFrom']
            rows.append(o)
        t['rows'] = rows

# ---------------------------------------------------------------- calculators

def calc_chain(path):
    t = open(path, encoding='utf-8', errors='replace').read()
    i = t.find('function calc(data)')
    j = t.find('};/*!Copyright', i)
    if i < 0 or j < 0:
        raise SystemExit('no calc() in ' + path)
    return t[i:j]


def recs_params(path):
    seg = calc_chain(path)
    arrs = {}
    for m in re.finditer(r'row1x([A-Z]+)(\d+)[A-Z]+(\d+)\[(\d+)\]=\((.*?)\);', seg):
        col, r0, idx, val = m.group(1), int(m.group(2)), int(m.group(4)), m.group(5)
        v = json.loads(val) if val.startswith('"') else (float(val) if re.fullmatch(r'-?[\d.]+(e-?\d+)?', val) else val)
        arrs.setdefault((col, m.group(2), m.group(3)), {})[r0 + idx] = v
    # sheet rows of each crop group, read from the lookup used for the group (the J51 branch)
    rng = {}
    for code, g in (('10', 'row'), ('9', 'forage'), ('5', 'oil'), ('8', 'fiber'), ('2', 'veg')):
        m = re.search(r'\(\(c1J51\)==\(' + code + r'\)\)\)\?\(lookup3vv_var\(\(c1J52\),row1xA(\d+)A(\d+),', seg)
        rng[g] = (int(m.group(1)), int(m.group(2)))
    out = {}
    for g, (r0, r1) in rng.items():
        names = arrs[('A', str(r0), str(r1))]
        rows = {}
        for r in range(r0, r1 + 1):
            nm = names.get(r)
            if not isinstance(nm, str) or not nm or 'Recommendations' in nm:
                continue
            rec = {}
            for (col, a, b), d in arrs.items():
                if col in 'EGHIJKLMNPR' and len(col) == 1 and int(a) <= r <= int(b) and r in d:
                    rec[col] = d[r]
            rows[norm(nm)] = rec
        out[g] = rows
    return out


def num(v):
    if isinstance(v, float):
        return int(v) if v == int(v) else v  # as written in the sheet (e.g. 2.7777777778)
    return v


def floor5(x):
    return 0 if x < 0 else int(x // 5 * 5)  # like Excel FLOOR(x, 5): no tolerance (500-2.7777777778*45 -> 370)


calculator = {
    'url': 'https://soiltesting.tamu.edu/ag-calculator/',
    'note': ('The lab\'s "Ag Based Calculators" page (soiltesting.tamu.edu/soiltesting/ag-calculator/ redirects here) '
             'links Excel sheets converted to web pages by SpreadsheetConverter (ssccust1.spreadsheethosting.com); '
             'their formulas are compiled into each page\'s assets/js/app.min.js, function calc(), read '
             + READ + '.'),
    'formulas': None,
}
calc_cmp = None
if opts:
    calculator['formulas'] = {}
if '--calc' in opts:
    P = recs_params(opts['--calc'])
    calculator['formulas']['recommendations'] = {
        'url': 'https://ssccust1.spreadsheethosting.com/1/04/5f7e723c5f4ea9/recscalc2023a/recscalc2023a.htm',
        'title': 'Soil Fertility Recommendation Calculator ("Obtain New Recommendations for other crops or yield '
                 'goals"), sheet recscalc2023a',
        'inputs': 'Nitrate-N ppm, Mehlich III P ppm, Mehlich III K ppm, one crop from one category list',
        'N': 'max(0, FLOOR(n0 - nSlope * 2 * nitrateN_ppm, 5))  [sheet: H63 = E63 - F63*2*E9; I63 = FLOOR, 0 if < 0]',
        'P': 'max(0, FLOOR(p0 - pSlope * P_ppm, 5))  [H64 = E64 - F64*E10]',
        'K': 'max(0, FLOOR(k0 - kSlope * K_ppm, 5))  [H65 = E65 - F65*E11]',
        'criticalP': 'pCrit, shown beside the result as the "Critical Value"',
        'criticalK': 'kCrit',
        'tables': ('the PDF tables follow the same lines and print 0 at and above the critical value '
                   '(checks.calculatorCompare)'),
        'rounding': 'FLOOR to a multiple of 5 lb for per-acre crops (0.1 for per-1000 sq ft crops)',
        'nitrateDepth': '2 lb N per ppm = 0-6 in sample (2 million lb soil per acre)',
        'paramCols': ['n0', 'nSlope', 'pCrit', 'p0', 'pSlope', 'kCrit', 'k0', 'kSlope'],
        'paramSheetCols': 'G, H, I, J, K, L, M, N of the hidden crop sheet (E = unit, P = N note, R = K note)',
        'params': {g: {k: [num(v.get(c)) for c in 'GHIJKLMN'] for k, v in rows.items()} for g, rows in P.items()},
        'kNotes': {g: {k: v['R'] for k, v in rows.items() if v.get('R')} for g, rows in P.items()},
    }
    # compare every table value with the calculator's formula
    calc_cmp = {'rule': ('table value = 0 at or above the critical value, else max(0, FLOOR(a - b*ppm, 5)) '
                         '(N: no critical value, b = 2*nSlope)'), 'same': 0, 'differ': [], 'missing': []}
    colfor = {'N': ('G', 'H', 2, None), 'P': ('J', 'K', 1, 'I'), 'K': ('M', 'N', 1, 'L')}
    for n in NUTS:
        a_, b_, f, c_ = colfor[n]
        for g in GROUPS:
            t = tables[n][g]
            for r in t['rows']:
                p = P[g].get(r['crop'])
                if p is None:
                    calc_cmp['missing'].append(f'{n} {g} {r["crop"]}')
                    continue
                if r['vals'] is None:
                    if p.get(a_) not in (0, None, ''):
                        calc_cmp['differ'].append({'t': n, 'group': g, 'crop': r['crop'], 'pdf': None,
                                                   'calc0': p.get(a_)})
                    continue
                model = [0 if c_ and x >= p[c_] else floor5(p[a_] - p[b_] * f * x) for x in t['cols']]
                if model == r['vals']:
                    calc_cmp['same'] += 1
                else:
                    calc_cmp['differ'].append({'t': n, 'group': g, 'crop': r['crop'],
                                               'pdf': r['vals'], 'calc': model})
    nd = len(calc_cmp['differ'])
    print(f'calculator check: {calc_cmp["same"]} rows equal, {nd} differ, {len(calc_cmp["missing"])} not in calculator')
if '--cotton' in opts:
    calc_chain(opts['--cotton'])  # proves the script was read; the chain is transcribed below
    calculator['formulas']['cottonN'] = {
        'url': ('https://ssccust1.spreadsheethosting.com/1/04/5f7e723c5f4ea9/Agrilfie%20Cotton%20N%20Calculator/'
                'Agrilfie%20Cotton%20N%20Calculator.htm'),
        'title': 'Cotton Nitrogen Fertilizer Calculator',
        'inputs': {'E13': 'yield goal, bales/acre', 'H17': 'soil test nitrate-N ppm, 0-6 in',
                   'H21': 'profile nitrate-N ppm, 6-12 in', 'H23': 'profile nitrate-N ppm, 6-18 in',
                   'H25': 'profile nitrate-N ppm, 6-24 in ("Enter data for only one depth below")',
                   'H29': 'irrigation water nitrate-N ppm (blank for dryland)', 'H31': 'planned irrigation, inches',
                   'H35': '% N in manure', 'H37': 'manure rate, dry tons/acre',
                   'H42': '% N in effluent', 'H44': 'effluent rate, acre-inches'},
        'steps': {
            'need': 'Q13 = bales * 50',
            'soil0_6': 'Q17 = ppm(0-6) * 2',
            'profile': ('S21 = ppm(6-12) * 2, or ppm(6-18) * 4, or ppm(6-24) * 6 - only the deepest layer entered '
                        'counts (R27 = MAX of the layer flags 1/2/3)'),
            'irrigation': 'S29 = ppm(water) * 0.23 * inches (0 if either is blank or 0)',
            'manure': 'R35 = (%N / 100) * dry tons * 2000 * 0.4 (40% available in the year)',
            'effluent': 'R42 = %N * 2264 * acre-inches * 0.5 (50% available in the year)',
            'result': 'K13 = max(0, FLOOR(Q13 - Q17 - S21 - S29 - R35 - R42, 5)); blank if no yield goal, 0 if 0'},
        'note': ('No cap on bales and no separate dryland rule; the irrigation credit is the cotton guide\'s '
                 '"ppm NO3-N x 0.23 x inches" (SCS-2009-1).'),
    }
if '--lime' in opts:
    calc_chain(opts['--lime'])
    calculator['formulas']['limestone'] = {
        'url': ('https://ssccust1.spreadsheethosting.com/1/04/5f7e723c5f4ea9/AgriLife%20limestone%20calculator/'
                'AgriLife%20limestone%20calculator.htm'),
        'title': 'Limestone Cost Calculator Based on ECCE',
        'steps': {'costPerTonECCE': 'price per ton / (ECCE% / 100)',
                  'lbProductPerTonECCE': '2000 / (ECCE% / 100)'},
        'note': ('Page text: AgriLife limestone recommendations "are always made based on a 100 ECCE quality '
                 'limestone". It converts a recommendation to a product rate; it does not compute a lime '
                 'requirement.'),
    }

# ---------------------------------------------------------------- keys (app crop -> table rows)
def prefix_rows(n, g, pre):
    rows = [r['crop'] for r in tables[n][g]['rows'] if r['crop'].startswith(pre)]
    if not rows:
        raise SystemExit(f'key prefix {pre!r} selects nothing in {n} {g}')
    return rows


KEYS = {
    'corn': ('row', 'CORN (', {'by': 'goal'},
             'Grain corn, one row per 10 bu/A from 70 to 270. Corn silage rows are SILAGE (CORN ...) in the forage '
             'tables.'),
    'sorghum': ('row', 'GRAIN SORGHUM (', {'by': 'goal'},
                'Grain sorghum, one row per 500 lb grain/A from 1000 to 10000. The 2500 lb K row reads 50, 25, then 0 '
                'from 20 ppm (as printed; the lab calculator gives the same).'),
    'cotton': ('fiber', 'COTTON (', {'by': 'goal'},
               'Cotton, 1 to 5 bales/A. The 1 and 1.5 bale rows are named dryland or limited irrigation and the 2.5 '
               'bale row full irrigation. The N rows are 50 lb N per bale at 0 ppm, as in the Cotton N Calculator '
               '(bales x 50). The 2023 Recommendations Calculator gives lower N for 1.5 bales and up and higher K '
               '(see checks.calculatorCompare). rowK also lists COTTON rows; its 3.5 bale row (120 lb K2O at 0 ppm) '
               'differs from fiberK (150), so use fiberK.'),
    'wheat': ('row', 'WHEAT (', {'by': 'range', 'variants': {'grain': ' GRAIN ONLY', 'grazing': ' GRAZING & GRAIN'}},
              'Winter wheat by bu/A range (20-29, 30-39, 40-59, 60-79, 80-100). Each range has a GRAIN ONLY row and a '
              'GRAZING & GRAIN (dual-purpose) row; the grazing rows carry more N and a topdress comment. The forage '
              'tables also have WHEAT (LIGHT/MODERATE/HEAVY GRAZING), WHEAT HAY, GREENCHOP and SILAGE rows.'),
    'peanut': ('oil', 'PEANUTS ,', {'by': 'variant', 'variants': {'dryland': 'PEANUTS , DRYLAND',
                                                                  'irrigated': 'PEANUTS , IRRIGATED'}},
               'Two rows with no yield goal: dryland and irrigated. The dryland K row is still 15 lb K2O at 175 ppm.'),
    'soybean': ('oil', 'SOYBEANS', {'by': 'single'}, 'One row, no yield goal.'),
    'rice': ('row', 'RICE (', {'by': 'range', 'variants': {'medium': 'RICE (MEDIUM HEIGHT VARIETIES',
                                                           'short': 'RICE (SHORT VARIETIES',
                                                           'tall': 'RICE (TALL VARIETIES'}},
             'Medium-height, short and tall varieties by lb/acre (<6,000, 6,000-10,000, >10,000). The N rows print no '
             'numbers, only the text "Follow the Texas Rice Production Guidelines" (vals null).'),
    'sunflower': ('oil', 'SUNFLOWERS', {'by': 'single'}, 'One row, no yield goal.'),
    'alfalfa': ('forage', 'ALFALFA (', {'by': 'variant', 'variants': {
                    'irrigated6': 'ALFALFA (IRRIGATED / 6 TON/A , ANNUALLY)',
                    'irrigated8to12': 'ALFALFA (IRRIGATED 8-12 TON/A , ANNUALLY)',
                    'dryland': 'ALFALFA (NON-IRRIGATED , ANNUALLY)',
                    'establishIrrigated': 'ALFALFA (IRRIGATED , ESTABLISHMENT)',
                    'establishDryland': 'ALFALFA (NON-IRRIGATED , ESTABLISHMENT)'}},
                'Five rows: irrigated 6 t/A, irrigated 8-12 t/A, non-irrigated, and two establishment rows. All N rows '
                'are 20 lb at 0 ppm. The P tables put the critical level at 60 ppm, not 50. MINIMUM REQUIREMENT: '
                'ALFALFA is a separate row.'),
    'bermuda': ('forage', 'IMPROVED AND HYBRID BERMUDA GRASS (', {'by': 'cuttings+goal', 'variants': {
                    'grazing': 'IMPROVED AND HYBRID BERMUDA GRASS, GRAZING'}},
                'Hybrid bermudagrass hay rows by cuttings (1-7) and t/A per cutting (1.5-3), plus "1 HAY CUTTING PLUS '
                'GRAZING" and two establishment rows. The N value covers the first cutting only. Each row\'s comment '
                'adds 75, 100, 125 or 150 lb N per later cutting (1.5, 2, 2.5 or 3 t), so the season N = vals + '
                'that amount x (cuttings - 1). The P and K values cover the season; the calculator\'s K note says to '
                'split-apply large K rates. Grazing is the separate row "IMPROVED AND HYBRID BERMUDA GRASS, '
                'GRAZING". Common bermuda, NK-37/Midland and "BERMUDA (COMMON, MIDLAND) GRASS" rows are separate.'),
    # vegetable tables (vegN/P/K pp. 2, 5, 7 / 2 / 2, 5); calculator rows 322-323 of the vegetable list (J51 = 2)
    'potato': ('veg', 'POTATOES (', {'by': 'variant', 'variants': {'early': 'POTATOES (EARLY VARIETY)',
                                                                    'late': 'POTATOES (LATE VARIETY)'}},
               'Irish potato: two rows, early and late variety, no yield goal. N 160 lb (early) or 200 lb (late) at 0 ppm '
               'nitrate-N, less 2 lb a ppm (0-6 in), none from 80 or 100 ppm; P2O5 and K2O are the same for both (250 lb '
               'at 0 ppm P, none from 60 ppm; 100 lb at 0 ppm K, none from 120 ppm in the table, 125 ppm in the '
               'calculator). The lab does not say which varieties are early or late. SWEET POTATOES is a separate row.'),
}
keys = {}
for app, (g, pre, how, note) in KEYS.items():
    k = {n: [g, pre] for n in NUTS}
    k['rows'] = {n: len(prefix_rows(n, g, pre)) for n in NUTS}
    k.update(how)
    for v in how.get('variants', {}).values():
        for n in NUTS:
            if not [r for r in tables[n][g]['rows'] if v in r['crop']]:
                raise SystemExit(f'variant {v!r} selects nothing for {app} {n}')
    k['note'] = note
    keys[app] = k

# ---------------------------------------------------------------- critical levels (first column at 0)
def crit(n, g, crop):
    t = tables[n][g]
    r = next(r for r in t['rows'] if r['crop'] == crop)
    if r['vals'] is None:
        return None
    for c, v in zip(t['cols'], r['vals']):
        if v == 0:
            return c
    return '>' + str(t['cols'][-1])


crit_levels = {}
for app, (g, pre, _, _) in KEYS.items():
    for n in ('P', 'K'):
        for crop in prefix_rows(n, g, pre):
            lab = None
            if '--calc' in opts and crop in P[g]:
                lab = num(P[g][crop]['I' if n == 'P' else 'L'])
            crit_levels.setdefault(app, {}).setdefault(n, {})[crop] = [crit(n, g, crop), lab]

# ---------------------------------------------------------------- output
UNIT = {'N': 'lb N/acre', 'P': 'lb P2O5/acre', 'K': 'lb K2O/acre'}
COLU = {'N': 'ppm nitrate-N (1 M KCl extract, Cd reduction), 0-6 in sample',
        'P': 'ppm P, Mehlich III by ICP', 'K': 'ppm K, Mehlich III by ICP'}
out = {
    'source': {
        'name': ('Texas A&M AgriLife Extension Soil, Water and Forage Testing Laboratory, laboratory nutrient '
                 'recommendations'),
        'updated': '2012-03-30',
        'index': 'https://soiltesting.tamu.edu/laboratory-nutrient-recommendations/',
        'files': {g + n: BASE + g + n + '.pdf' for g in GROUPS for n in NUTS},
        'read': READ,
        'method': ('Mehlich III (ICP) for P and K; nitrate-N by 1 M KCl extraction and Cd reduction; all '
                   'recommendations for a 0-6 in sample ("All recommendations are based on a 0-6″ sampling '
                   'depth and methods listed on this website")'),
        'note': ('Values are lb nutrient per acre at the printed soil-test column; the tables step in 5 lb and stop '
                 'after the first 0 (blank cells = 0). Between columns the lab\'s own calculator uses a straight '
                 'line FLOOR(a - b*ppm, 5) (calculator.formulas.recommendations), so interpolating linearly and '
                 'rounding down to 5 lb reproduces the lab. Copyright Texas A&M AgriLife: cite the lab on every '
                 'recommendation; the PDFs are not republished here.'),
        'fields': {
            'cols': 'soil-test columns, ppm',
            'rows[].crop': 'crop name as printed (spaces collapsed)',
            'rows[].goal': 'single yield goal in the name, else null',
            'rows[].range': 'yield-goal range [low, high] (null = open end) when the name gives one',
            'rows[].goalText/goalUnit': 'the printed goal and its unit (bu/A, lb/A, bales/A, t/A, wet t/A, t/A per cutting)',
            'rows[].cuttings': 'hay cuttings in the name (bermudagrass rows)',
            'rows[].vals': 'lb/acre at each column; null when the table prints no numbers',
            'rows[].text': 'the printed instruction when there are no numbers',
            'rows[].comment': 'the N table\'s "Additional comments which may appear on soil test reports" for the row',
            'rows[].blankFrom': 'ppm column from which the printed numbers stop above 0 (read as 0)',
        },
    },
    'tables': {n: {g: {'cols': tables[n][g]['cols'], 'colUnit': COLU[n], 'unit': UNIT[n],
                       'title': TITLE[g], 'rows': tables[n][g]['rows']} for g in GROUPS} for n in NUTS},
    'keys': keys,
    'critical': {'note': ('[table, lab] ppm per crop row: table = first printed column where the recommendation '
                          'is 0 (">175" = never within the table); lab = the Recommendations Calculator\'s '
                          '"Critical Value" (pCrit/kCrit), the level at and above which nothing is recommended. '
                          'The two differ where the line reaches 0 between columns, and for cotton K, whose '
                          'calculator rows differ from the 2012 tables.'), 'byCrop': crit_levels},
    'calculator': calculator,
    'related': {
        'micronutrients': ('Not found on soiltesting.tamu.edu: no published critical levels for S, Zn, Fe, Mn, Cu or B, '
                           'and the Recommendations Calculator covers only N, P2O5 and K2O. The methods page gives '
                           'S and B by Mehlich III (ICP; B by Mehlich III from 2025, hot-water B retired Jan 2025) '
                           'and Zn, Fe, Mn, Cu by DTPA (ICP), the only method AgriLife recognizes for them; the '
                           'routine test is pH, NO3-N, conductivity and Mehlich III P, K, Ca, Mg, Na, S, B, and '
                           '"R + Micronutrients" adds Zn, Fe, Cu, Mn (submittal form).'),
        'lime': ('No lime-requirement method or table on the site. "Soil Acidity and Liming" (SCS-2001-06, Redmon, '
                 'McFarland, Haby, Bade; on the lab\'s Publications page) says a buffer-pH test "should be used" to '
                 'predict the limestone needed, rates are for 100% ECCE limestone, and product rate = lime '
                 'requirement / (ECCE/100); it rates pH 6.1-6.5 slightly acid, 5.5-6.0 moderately, 5.1-5.5 '
                 'strongly, 4.5-5.0 very strongly acid. E-534 (8/99) says the lime requirement test is needed '
                 'below pH 5.2, or below pH 6 where alfalfa or other legumes are grown; the current submittal form '
                 'lists no lime-requirement test.'),
        'urls': ['https://soiltesting.tamu.edu/laboratory-methods/',
                 'https://soiltesting.tamu.edu/soiltesting/wp-content/uploads/sites/13/2023/05/soilwebform.pdf',
                 'https://soiltesting.tamu.edu/publications/',
                 'https://soiltesting.tamu.edu/soiltesting/wp-content/uploads/sites/13/2023/05/SCS-2001-06.pdf',
                 'https://soiltesting.tamu.edu/soiltesting/wp-content/uploads/sites/13/2023/05/E-534.pdf',
                 'https://soiltesting.tamu.edu/faq-soil/'],
    },
    'checks': {
        'rawNumbersChecked': raw_checked,
        'hiddenRawRows': {k: sorted(set(v)) for k, v in hidden_rows.items()},
        'warnings': warnings,
        'calculatorCompare': calc_cmp,
    },
}
os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
s = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
# one table row per line keeps the file small but readable
s = s.replace('},{"crop"', '},\n{"crop"')
open(out_path, 'w', encoding='utf-8', newline='\n').write(s + '\n')
print('wrote', os.path.normpath(out_path), len(s.encode('utf-8')), 'bytes')
