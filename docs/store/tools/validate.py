import csv, io, os, re
T = r'D:/dev/anvecon/pdf/docs/store/listingData-template.csv'
O = r'D:/dev/anvecon/pdf/docs/store/import/listingData-9P8PTXBZ2ZX7-1152921505702613248.csv'
def load(p):
    raw = open(p,'rb').read()
    return raw, list(csv.reader(io.StringIO(raw[3:].decode('utf-8'), newline='')))
traw, t = load(T); oraw, o = load(O)
print('BOM', oraw[:3]==b'\xef\xbb\xbf', 'rows', len(t), len(o), 'endsNL', traw.endswith(b'\n'), oraw.endswith(b'\n'))
assert len(t)==len(o) and all(len(r)==18 for r in o)
assert all(a[:4]==b[:4] for a,b in zip(t,o)), 'field/ID/type/default differ'
# untouched cells
for a,b in zip(t,o):
    for i,(x,y) in enumerate(zip(a,b)):
        if x and x!=y: print('changed prefilled', a[0], i)
# bare-LF outside quotes check: lines split
print('record separators CRLF:', oraw.count(b'\r\n'), 'template', traw.count(b'\r\n'))
hdr = o[0]; F = {r[0]: r for r in o if r[0]}
lim = {'Description':10000,'ReleaseNotes':1500,'ShortDescription':1000,'Title':256,'ShortTitle':50,'CopyrightTrademarkInformation':200,'AdditionalLicenseTerms':10000,'DevStudio':255}
bad = 0
for ci in range(4,18):
    lang = hdr[ci]; g = lambda f: F[f][ci]
    for f in ['Description','ReleaseNotes','Title','ShortTitle','ShortDescription','DevStudio','CopyrightTrademarkInformation','AdditionalLicenseTerms','DesktopScreenshot1']:
        if not g(f): print('EMPTY', lang, f); bad+=1
    for f,L in lim.items():
        if len(g(f))>L: print('TOO LONG', lang, f, len(g(f))); bad+=1
    feats=[g(f'Feature{i}') for i in range(1,21)]
    if not all(feats): print('feature gap', lang)
    mf=max(len(x) for x in feats)
    terms=[g(f'SearchTerm{i}') for i in range(1,8)]
    words=sum(len(x.split()) for x in terms); mt=max(len(x) for x in terms)
    if mf>200 or mt>30 or words>21: print('LIMIT', lang, mf, mt, words); bad+=1
    caps=[g(f'DesktopScreenshotCaption{i}') for i in range(1,6)]
    mc=max(len(c) for c in caps)
    shots=[g(f'DesktopScreenshot{i}') for i in range(1,31)]
    filled=[s for s in shots if s]
    for s in filled:
        if not os.path.isfile(os.path.join(os.path.dirname(O), s.replace(chr(92),'/'))): print('MISSING IMG', s); bad+=1
    md = [f for f in F if any(k in F[f][ci] for k in ('**','`','# ','\n- '))]
    if md: print('markdown left', lang, md); bad+=1
    print(f"{lang:11} desc={len(g('Description')):5} news={len(g('ReleaseNotes')):4} short={len(g('ShortDescription')):3} feats=20 maxfeat={mf:3} terms={len([x for x in terms if x])} maxterm={mt:2} words={words:2} shots={len(filled)} ({filled[0]}) maxcap={mc}")
print('problems', bad)
