import csv, io, re, shutil, sys, os
TEMPLATE = r'C:/Users/IEM/Downloads/listingData-9P8PTXBZ2ZX7-1152921505702613248.csv'
STORE = r'D:/dev/anvecon/pdf/docs/store'
OUT = STORE + '/import'
LANGS = {'en-us':'en','tr-tr':'tr','ru-ru':'ru','uk-ua':'uk','az-latn-az':'az','kk-kz':'kk','uz-latn-uz':'uz',
         'de-de':'de','fr-fr':'fr','es-es':'es','it-it':'it','pt-br':'pt-BR','zh-hans-cn':'zh-CN','ja-jp':'ja'}
SHOTS = ['1-main','2-markup','3-print','4-scan','5-about']
CJK = re.compile(r'[\u3000-\u9fff\uff00-\uffef]')

def join(lines):
    out = ''
    for l in lines:
        l = l.strip()
        if not out: out = l
        elif CJK.search(out[-1:]) or CJK.search(l[:1]): out += l
        else: out += ' ' + l
    return out

def plain(s):
    return s.replace('**','').replace('`','')

def sections(path):
    secs = []; cur = None
    for line in open(path, encoding='utf-8').read().split('\n'):
        if line.startswith('## '):
            cur = []; secs.append(cur)
        elif cur is not None:
            cur.append(line.rstrip())
    return secs  # positional

def blocks(lines):
    bl, cur = [], []
    for l in lines:
        if l.strip(): cur.append(l)
        elif cur: bl.append(cur); cur = []
    if cur: bl.append(cur)
    return bl

def description(lines):
    paras = []
    for b in blocks(lines):
        if len(b) > 1 and not re.search(r'[a-zа-яёəöüçşğıіїєґқңүұһәө]', re.sub(r'[(（][^)）]*[)）]', '', b[0])) and not b[0].startswith(('-','>')) and len(b[0]) < 80:
            paras.append(b[0].strip() + '\n' + join(b[1:]))
        else:
            paras.append(join(b))
    return plain('\n\n'.join(paras))

def bulleted(lines):
    out = []
    for b in blocks(lines):
        items = []
        for l in b:
            if l.startswith('- '): items.append(['• ', [l[2:]]])
            elif items and l.startswith('  '): items[-1][1].append(l)
            else:
                if items and items[-1][0] == '': items[-1][1].append(l)
                else: items.append(['', [l]])
        out.append('\n'.join(p + join(ls) for p, ls in items))
    return plain('\n\n'.join(out))

def numbered(lines):
    items = []
    for l in lines:
        m = re.match(r'^\s*(\d+)\.\s+(.*)$', l)
        if m: items.append([m.group(2)])
        elif items and l.startswith('   ') and l.strip(): items[-1].append(l)
        elif l.strip() and items: raise SystemExit('unexpected line in numbered list: ' + l)
    return [plain(join(i)) for i in items]

def captions(lines):
    caps = {}
    for l in lines:
        m = re.match(r'^\|\s*`([^`]+)\.png`\s*\|\s*(.*?)\s*\|\s*$', l)
        if m: caps[m.group(1)] = plain(m.group(2))
    return [caps[s] for s in SHOTS]

data = {}
for col, code in LANGS.items():
    s = sections(f'{STORE}/listing-{code}.md')
    name = join([l for l in s[0] if l.strip()])
    # Store title: a name reserved in Partner Center (Manage app names); the app itself stays "Anvecon PDF".
    assert name.startswith('Anvecon PDF'), (code, name)
    data[col] = dict(
        title=name,
        short=plain(join([l for l in s[1] if l.strip()])),
        desc=description(s[2]),
        news=bulleted(s[3]),
        feats=numbered(s[4]),
        terms=numbered(s[5]),
        caps=captions(s[8]),
    )

raw = open(TEMPLATE, 'rb').read()
assert raw.startswith(b'\xef\xbb\xbf')
rows = list(csv.reader(io.StringIO(raw[3:].decode('utf-8'), newline='')))
hdr = rows[0]
colidx = {c: i for i, c in enumerate(hdr)}
missing = [c for c in LANGS if c not in colidx]
extra = [c for c in hdr[4:] if c not in LANGS]
print('missing langs', missing, 'extra cols', extra)

os.makedirs(OUT + '/images', exist_ok=True)
for s in SHOTS:
    shutil.copyfile(f'{STORE}/screenshots/en/{s}.png', f'{OUT}/images/en-{s}.png')
    shutil.copyfile(f'{STORE}/screenshots/tr/{s}.png', f'{OUT}/images/tr-{s}.png')

LICENSE = 'Licensed under the Apache License 2.0: https://github.com/anvecon/pdf/blob/main/LICENSE'
for r in rows[1:]:
    f = r[0]
    for col, d in data.items():
        i = colidx[col]; v = None
        if f == 'Description': v = d['desc']
        elif f == 'ReleaseNotes': v = d['news']
        elif f == 'Title': v = d['title']
        elif f == 'ShortTitle': v = 'Anvecon PDF'
        elif f == 'ShortDescription': v = d['short']
        elif f == 'DevStudio': v = 'Anvecon'
        elif f == 'CopyrightTrademarkInformation': v = 'Copyright © 2026 Anvecon'
        elif f == 'AdditionalLicenseTerms': v = LICENSE
        elif (m := re.fullmatch(r'Feature(\d+)', f)):
            n = int(m.group(1)); v = d['feats'][n-1] if n <= len(d['feats']) else None
        elif (m := re.fullmatch(r'SearchTerm(\d+)', f)):
            n = int(m.group(1)); v = d['terms'][n-1] if n <= len(d['terms']) else None
        elif (m := re.fullmatch(r'DesktopScreenshot(\d+)', f)):
            n = int(m.group(1))
            if n <= len(SHOTS): v = 'images\%s-%s.png' % ('tr' if col == 'tr-tr' else 'en', SHOTS[n-1])
        elif (m := re.fullmatch(r'DesktopScreenshotCaption(\d+)', f)):
            n = int(m.group(1)); v = d['caps'][n-1] if n <= len(SHOTS) else None
        if v is not None:
            if r[i] and r[i] != v: print('overwriting', f, col, repr(r[i]))
            r[i] = v

buf = io.StringIO(newline='')
w = csv.writer(buf, lineterminator='\r\n', quoting=csv.QUOTE_MINIMAL)
w.writerows(rows)
text = buf.getvalue()
if not raw.endswith(b'\n'): text = text[:-2]
outname = os.path.basename(TEMPLATE)
open(f'{OUT}/{outname}', 'wb').write(b'\xef\xbb\xbf' + text.encode('utf-8'))
shutil.copyfile(TEMPLATE, f'{STORE}/listingData-template.csv')
print('written', f'{OUT}/{outname}')
