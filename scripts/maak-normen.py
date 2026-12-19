#!/usr/bin/env python3
"""Centrale normen: één bron (data/normen.json) → API, rekenbibliotheek en alle tools.

Gebruik na het aanpassen van data/normen.json:
    python3 scripts/maak-normen.py
Alleen bepaalde tools bijwerken (bijv. tijdens het ombouwen van een tool):
    python3 scripts/maak-normen.py --alleen tools/a.html tools/b.html

Wat het doet:
1. Controleert data/normen.json (tabellen compleet, inkomens oplopend, 12 rentekolommen).
2. Schrijft de openbare API: api/normen.json en api/normen-<jaar>.json.
3. Schrijft de rekenbibliotheek assets/normen.js (window.ATNormen) voor pagina's op de site.
4. Werkt elke tool bij die een blok <script id="at-normen">…</script> bevat: de bibliotheek
   met de actuele normen wordt daarin gezet, zodat de tool een losstaand HTML-bestand blijft.
"""
import fcntl, glob, json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BRON = os.path.join(ROOT, 'data', 'normen.json')
LIB = os.path.join(ROOT, 'scripts', 'normen-lib.js')


def fout(msg):
    sys.exit('FOUT in data/normen.json: ' + msg)


def controleer(n):
    ln = n['leennormen']
    nk = len(ln['rentekolommen']['bovengrenzen']) + 1
    if len(ln['rentekolommen']['labels']) != nk:
        fout('aantal kolomlabels klopt niet')
    if len(ln['studieschuld_bruteringsfactor']) != nk:
        fout('aantal bruteringsfactoren klopt niet')
    for jaar, tabs in ln['financieringslast'].items():
        for t in '1234':
            T = tabs.get(t) or fout(f'tabel {t} ontbreekt voor {jaar}')
            inc = T['incomes']
            if inc != sorted(inc) or len(inc) != len(T['matrix']):
                fout(f'tabel {jaar}/{t}: inkomens niet oplopend of aantal rijen klopt niet')
            for r in T['matrix']:
                if len(r) != nk or any(not (0 < v < 100) for v in r):
                    fout(f'tabel {jaar}/{t}: rij met {len(r)} waarden of waarde buiten 0–100')
        for k in ('alleenstaandenbedrag',):
            if jaar not in ln[k]:
                fout(f'{k} ontbreekt voor {jaar}')
        if jaar not in n['nhg']:
            fout(f'NHG ontbreekt voor {jaar}')
    bt = n['nhg']['beheer']['tabellen']  # per jaar: tabellen[jaar][situatie]
    sleutels = None
    for bj, tabs in bt.items():
        if not re.fullmatch(r'\d{4}', bj):
            fout(f'nhg.beheer.tabellen: sleutel {bj} is geen jaartal (verwacht tabellen[jaar][situatie])')
        if sleutels is not None and set(tabs) != sleutels:
            fout(f'beheertabellen {bj}: andere situaties dan de andere jaren')
        sleutels = set(tabs)
        for k, T in tabs.items():
            inc = T['incomes']
            if inc != sorted(inc) or len(inc) != len(T['matrix']) or any(len(r) != nk or any(not (0 < v < 100) for v in r) for r in T['matrix']):
                fout(f'beheertabel {bj}/{k} onvolledig of niet oplopend')
    for jaar in ln['financieringslast']:
        if jaar not in bt:
            fout(f'beheertabellen ontbreken voor {jaar}')


def beheer_jaar(n, jaar):
    """Beheer voor één normjaar in api/normen-<jaar>.json: tabellen[situatie] en bron van dat jaar."""
    b = n['nhg']['beheer']
    r = dict(b['regels']); pj = r.pop('per_jaar', {}); r.update(pj.get(jaar, {}))
    return {'jaar': jaar, 'bron': b['bron'][jaar] if isinstance(b['bron'], dict) else b['bron'],
            'regels': r, 'tabellen': b['tabellen'][jaar]}


def main():
    alleen = None
    if '--alleen' in sys.argv:
        alleen = {os.path.abspath(x) for x in sys.argv[sys.argv.index('--alleen') + 1:]}
    slot = open(os.path.join(ROOT, 'data', '.normen.lock'), 'w')
    fcntl.flock(slot, fcntl.LOCK_EX)  # één tegelijk (API en bibliotheek schrijven)
    n = json.load(open(BRON, encoding='utf-8'))
    controleer(n)
    os.makedirs(os.path.join(ROOT, 'api'), exist_ok=True)
    compact = lambda o: json.dumps(o, ensure_ascii=False, separators=(',', ':'))
    open(os.path.join(ROOT, 'api', 'normen.json'), 'w', encoding='utf-8').write(compact(n))
    for jaar in n['leennormen']['financieringslast']:
        ln = n['leennormen']
        sub = {
            'versie': n['versie'], 'jaar': jaar, 'bron': ln['bron'].get(jaar),
            'rentekolommen': ln['rentekolommen'], 'tabelnamen': ln['tabelnamen'],
            'financieringslast': ln['financieringslast'][jaar], 'toetsrente': ln['toetsrente'],
            'studieschuld_bruteringsfactor': ln['studieschuld_bruteringsfactor'],
            'krediet_maandlast_pct_limiet': ln['krediet_maandlast_pct_limiet'],
            'alleenstaandenbedrag': ln['alleenstaandenbedrag'][jaar],
            'energielabel_aankoop': ln['energielabel_aankoop'],
            'energiebesparende_voorzieningen': ln['energiebesparende_voorzieningen'],
            'nhg': n['nhg'][jaar], 'nhg_beheer': beheer_jaar(n, jaar), 'pensioentoets': n.get('pensioentoets'), 'fiscaal': n['fiscaal'].get(jaar) or n['fiscaal'][max(n['fiscaal'])],
        }
        open(os.path.join(ROOT, 'api', f'normen-{jaar}.json'), 'w', encoding='utf-8').write(compact(sub))
    # api/normen-<jaar>.json van een normjaar dat niet meer in normen.json staat (bv. 2026) verwijderen
    for oud in glob.glob(os.path.join(ROOT, 'api', 'normen-[0-9][0-9][0-9][0-9].json')):
        if os.path.basename(oud)[7:11] not in n['leennormen']['financieringslast']:
            os.remove(oud)
            print('verwijderd: api/' + os.path.basename(oud))
    lib = open(LIB, encoding='utf-8').read().replace('/*@DATA*/null', compact(n))
    open(os.path.join(ROOT, 'assets', 'normen.js'), 'w', encoding='utf-8').write(lib)
    blok = re.compile(r'(<script id="at-normen">)(.*?)(</script>)', re.S)
    bijgewerkt = []
    for f in sorted(glob.glob(os.path.join(ROOT, 'tools', '*.html'))):
        if alleen is not None and os.path.abspath(f) not in alleen:
            continue
        s = open(f, encoding='utf-8').read()
        if 'id="at-normen"' not in s:
            continue
        s2 = blok.sub(lambda m: m.group(1) + '\n' + lib + '\n' + m.group(3), s, count=1)
        if s2 != s:
            open(f, 'w', encoding='utf-8').write(s2)
        bijgewerkt.append(os.path.basename(f))
    # Versleutelde pagina's (Project Jeroen, platformen): alleen met WACHTWOORD, ontsleuteld in het geheugen
    if alleen is None:
        versleuteld = [p for p in [os.path.join(ROOT, 'project-jeroen', 'index.html')] +
                       sorted(glob.glob(os.path.join(ROOT, 'platformen', '*', 'index.html')))
                       if 'id="versleuteld"' in open(p, encoding='utf-8').read()]
        if os.environ.get('WACHTWOORD'):
            for p in versleuteld:
                subprocess.run(['node', os.path.join(ROOT, 'scripts', 'beveilig-pagina.js'), 'normen', p,
                                os.path.join(ROOT, 'assets', 'normen.js')], check=True)
        elif versleuteld:
            print(f'LET OP: {len(versleuteld)} versleutelde pagina\'s niet bijgewerkt; draai met WACHTWOORD=... om ook die te verversen.')
    print(f'normen {n["versie"]}: API ({len(n["leennormen"]["financieringslast"])} normjaren), assets/normen.js, '
          f'{len(bijgewerkt)} tools bijgewerkt' + (': ' + ', '.join(bijgewerkt) if bijgewerkt else ''))


if __name__ == '__main__':
    main()
