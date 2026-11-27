/* Adviseurstools.nl — rekenbibliotheek normen (ATNormen)
 * Bron: data/normen.json. NIET hier waarden aanpassen: wijzig data/normen.json en draai
 *   python3 scripts/maak-normen.py
 * Gebruik in een tool:  ATNormen.maxHypotheek({...}), ATNormen.woonquote(...), enz.
 */
(function (root) {
  'use strict';
  var D = /*@DATA*/null;
  var L = D.leennormen;

  function normjaar(datum) {
    var d = datum ? new Date(datum) : new Date();
    var grens = new Date(D.standaard_normjaar.tot_en_met + 'T23:59:59');
    return d <= grens ? D.standaard_normjaar.jaar : D.standaard_normjaar.daarna;
  }
  function jaarOf(j) { j = String(j || normjaar()); return L.financieringslast[j] ? j : normjaar(); }
  // toetsrente in procenten, afgerond op 3 decimalen
  function rond3(p) { return Math.round((+p || 0) * 1000) / 1000; }
  function kolom(toetsrentePct) {
    var r = rond3(toetsrentePct), g = L.rentekolommen.bovengrenzen;
    for (var i = 0; i < g.length; i++) if (r <= g[i] + 1e-9) return i;
    return g.length;
  }
  function rij(T, inkomen) {
    var inc = T.incomes, i = 0;
    for (var k = 0; k < inc.length; k++) if ((inkomen || 0) >= inc[k]) i = k;
    return T.matrix[i];
  }
  /** Financieringslastpercentage (bv. 26.8) volgens de Trhk-tabel van het normjaar. */
  function woonquote(jaar, inkomen, toetsrentePct, opt) {
    opt = opt || {};
    var t = opt.box3 ? (opt.aow ? '4' : '3') : (opt.aow ? '2' : '1');
    return rij(L.financieringslast[jaarOf(jaar)][t], inkomen)[kolom(toetsrentePct)];
  }
  /** Jaar van de NHG-beheertabel (Financieringslasttabel Beheer, V&N bijlage 5): een jaartal ('2026'/'2027') of een toetsdatum
   *  (t/m 31-12-2026 → 2026, vanaf 1-1-2027 → 2027, zoals normjaar); leeg = normjaar van vandaag. Buiten de beschikbare jaren: dichtstbijzijnde. */
  function beheerJaar(j) {
    var T = D.nhg.beheer.tabellen, ks = Object.keys(T).sort();
    if (j instanceof Date || (typeof j === 'string' && /^\d{4}-\d{2}-\d{2}/.test(j))) { var d = dagVan(typeof j === 'string' ? j.slice(0, 10) : j); j = d ? normjaar(d) : null; }
    j = String(j || normjaar());
    if (T[j]) return j;
    return +j < +ks[0] ? ks[0] : ks[ks.length - 1];
  }
  function beheerTabellen(jaar) { return D.nhg.beheer.tabellen[beheerJaar(jaar)]; }
  /** NHG-beheer: situatie 'paar_werk', 'alleen_aow', ... (prefix 'b3_' voor box 3); jaar of toetsdatum (zie beheerJaar). */
  function beheerquote(situatie, inkomen, toetsrentePct, jaar) {
    var T = beheerTabellen(jaar)[situatie];
    if (!T) throw new Error('Onbekende beheersituatie: ' + situatie);
    return rij(T, inkomen)[kolom(toetsrentePct)];
  }
  /** Beheerregels die per jaar verschillen (V&N 2027 D.6.3.5 partneralimentatie < 3 jaar, D.6.5 oplopende erfpachtcanon). */
  function beheerRegels(jaar) { var P = D.nhg.beheer.regels.per_jaar || {}; return P[beheerJaar(jaar)] || {}; }
  /** Meldingen voor de beheertoets bij de regels die per jaar verschillen (V&N 2027 D.6.5 erfpacht, D.6.3.5 partneralimentatie); leeg in 2026. */
  function beheerRegelMeldingen(jaar) {
    var r = beheerRegels(jaar), j = beheerJaar(jaar), m = [];
    if (r.erfpacht_oplopend_gemiddelde_jaren) m.push('Oplopende erfpachtcanon (niet door indexatie of herziening): reken met de gemiddelde canon over de eerste ' + r.erfpacht_oplopend_gemiddelde_jaren + ' jaar (NHG V&N ' + j + ' D.6.5).');
    if (r.partneralimentatie_korter_dan_3_jaar_telt) m.push('Ontvangen partneralimentatie telt bij beheer mee zolang er recht op is, ook als dat korter is dan 3 jaar (NHG V&N ' + j + ' D.6.3.5).');
    return m;
  }
  /** Toetsrente: RVP korter dan 10 jaar → minimaal 5%, anders de werkelijke rente. */
  function toetsrente(rentePct, rvpJaren) {
    var t = L.toetsrente;
    return rond3((rvpJaren || 0) < t.rvp_grens_jaren ? Math.max(t.minimum, rentePct) : rentePct);
  }
  /** Contante waarde van € 1 per maand (annuïteit), maandrente = jaarrente / 12. */
  function annuiteitFactor(rentePct, maanden) {
    var r = (rentePct || 0) / 100 / 12, n = maanden || L.toetsrente.toetslooptijd_maanden;
    return r > 0 ? (1 - Math.pow(1 + r, -n)) / r : n;
  }
  function studieschuldFactor(toetsrentePct) { return L.studieschuld_bruteringsfactor[kolom(toetsrentePct)]; }
  /** Alleenstaandenbedrag (buiten de toetslast). */
  function alleenstaandenbedrag(jaar, toetsinkomen, aowTabel, aantalAanvragers) {
    if ((aantalAanvragers || 1) > 1) return 0;
    var a = L.alleenstaandenbedrag[jaarOf(jaar)];
    return toetsinkomen > (aowTabel ? a.grens_aow : a.grens) ? a.bedrag : 0;
  }
  var LABELCODE = { G: 'EFG', F: 'EFG', E: 'EFG', D: 'CD', C: 'CD', B: 'AB', A: 'AB', 'A+': 'A+/A++', 'A++': 'A+/A++', 'A+++': 'A+++', 'A++++': 'A++++', 'A++++G': 'A++++ garantie', GEEN: 'geen' };
  function labelCode(label) { label = String(label || '').toUpperCase().replace(/\s/g, ''); return LABELCODE[label] || (L.energielabel_aankoop[label] !== undefined ? label : 'EFG'); }
  function labelAankoop(label) { return L.energielabel_aankoop[labelCode(label)] || 0; }
  function energiebesparend(label) { return L.energiebesparende_voorzieningen[labelCode(label)] || 0; }
  function nhg(jaar) { return D.nhg[jaarOf(jaar)]; }

  /**
   * Maximale hypotheek volgens de leennormen.
   * opt: {jaar, toetsinkomen, rente, rvp, aow, box3Bedrag (vast box 3-deel) of box3Aandeel (0..1), studieschuldMnd, kredietLimiet,
   *       erfpachtMnd, overigeLastenMnd, alimentatieBetaaldJaar, label, verduurzaming, aanvragers}
   * Betaalde partneralimentatie gaat van het toetsinkomen af (NHG V&N C.7.14.2).
   * Volledig box 3: tabel 3/4 en verplichtingen volledig van die ruimte af; gemengd: box 3-deel gebruteerd met q1/q3.
   * Label-, verduurzamings- en alleenstaandenbedrag blijven buiten de toetslast.
   */
  function maxHypotheek(o) {
    var jaar = jaarOf(o.jaar), tr = toetsrente(o.rente, o.rvp == null ? 30 : o.rvp);
    var ink = Math.max(0, (o.toetsinkomen || 0) - (o.alimentatieBetaaldJaar || 0));
    var q1 = woonquote(jaar, ink, tr, { aow: o.aow }), q3 = woonquote(jaar, ink, tr, { aow: o.aow, box3: true });
    // box 3: bij voorkeur als VAST bedrag (box3Bedrag; extra leenruimte valt in box 1). box3Aandeel (0..1) blijft voor
    // oudere aanroepen; box3Aandeel 1 = volledig box 3.
    var B3 = Math.max(0, o.box3Bedrag || 0);
    var s3 = Math.min(1, Math.max(0, o.box3Aandeel || 0));
    // Volledig box 3 (geen aftrekbare rente): tabel 3/4, verplichtingen volledig van die ruimte af (niet gebruteerd).
    // Gemengd: tabel 1/2, het box 3-deel van de last gebruteerd met q1/q3.
    var vol3 = s3 >= 1;
    var maxLast = ink * (vol3 ? q3 : q1) / 100 / 12;
    var fBr = vol3 ? 1 : studieschuldFactor(tr);
    // funderingMnd: financieringslast van de indicatieve herstelkosten (NHG V&N 2027 C.7.16.3, zie fundering()), niet gebruteerd
    var verpl = (o.studieschuldMnd || 0) * fBr + (o.kredietLimiet || 0) * L.krediet_maandlast_pct_limiet / 100
      + (o.erfpachtMnd || 0) + (o.overigeLastenMnd || 0) * fBr + (o.funderingMnd || 0);
    var beschikbaar = Math.max(0, maxLast - verpl);
    var verh = q3 > 0 ? q1 / q3 : 1, factorLast = vol3 ? 1 : (1 - s3) + s3 * verh;
    var opInkomen = (B3 > 0 && !vol3) ? Math.max(0, beschikbaar * annuiteitFactor(tr) - B3 * (verh - 1))
      : beschikbaar * annuiteitFactor(tr) / factorLast;
    var lab = labelAankoop(o.label), verd = Math.min(o.verduurzaming || 0, o.verduurzaming ? energiebesparend(o.label) : 0);
    var alleen = alleenstaandenbedrag(jaar, ink, o.aow, o.aanvragers || 1);
    return { jaar: jaar, toetsrente: tr, kolom: L.rentekolommen.labels[kolom(tr)], woonquote: q1, woonquoteBox3: q3,
      toetsinkomen: ink, maxMaandlast: maxLast, verplichtingenMnd: verpl, funderingMnd: o.funderingMnd || 0, opInkomen: opInkomen,
      labelBedrag: lab, verduurzamingBedrag: verd, alleenstaandenbedrag: alleen,
      totaal: opInkomen + lab + verd + alleen };
  }

  /**
   * Maximale hypotheek volgens de NHG-beheercriteria (V&N D.6) — alleen voor een bestaande lening met NHG.
   * opt: {jaar of toetsdatum (beheertabel van dat jaar, zie beheerJaar; leeg = normjaar van vandaag),
   *       inkomen, rente (huidige gewogen rente, %), aanvragers (1|2), aow (alle aanvragers AOW),
   *       zonderWerk, box3Aandeel (0..1), verplichtingenMnd (werkelijk, niet gebruteerd),
   *       lastPerEuro (werkelijke maandlast per € 1 hoofdsom; leeg = 50% aflossingsvrij + 50% annuïtair 30 jaar)}
   * Pensioen telt alleen als de AOW binnen 36 maanden ligt (beheerAowBinnen): reken dan ook met het inkomen vanaf AOW en aow:true
   * en neem de laagste uitkomst. Geen vrijgestelde bedragen; vermogenscorrectie (D.6.5) niet inbegrepen.
   */
  function maxHypotheekBeheer(o) {
    var tr = rond3(o.rente), r = tr / 100 / 12, R = D.nhg.beheer.regels.aanname_zonder_leningdelen;
    var sit = ((o.aanvragers || 1) > 1 ? 'paar' : 'alleen') + '_' + (o.aow ? 'aow' : (o.zonderWerk ? 'zonderwerk' : 'werk'));
    var s3 = Math.min(1, Math.max(0, o.box3Aandeel || 0));
    var bj = beheerJaar(o.jaar || o.toetsdatum);
    var q1 = beheerquote(sit, o.inkomen, tr, bj), q3 = beheerquote('b3_' + sit, o.inkomen, tr, bj);
    var q = s3 >= 1 ? q3 : q1, maxLast = (o.inkomen || 0) * q / 100 / 12;
    var lpe = o.lastPerEuro || (R.aflossingsvrij_aandeel * r + (1 - R.aflossingsvrij_aandeel) / annuiteitFactor(tr, R.annuitair_looptijd_maanden));
    var factorLast = s3 >= 1 ? 1 : (1 - s3) + s3 * (q3 > 0 ? q1 / q3 : 1);
    var beschikbaar = Math.max(0, maxLast - (o.verplichtingenMnd || 0));
    return { jaar: bj, tabel: sit, toetsrente: tr, kolom: L.rentekolommen.labels[kolom(tr)], woonquote: q, woonquoteBox3: q3,
      maxMaandlast: maxLast, lastPerEuro: lpe, aanname5050: !o.lastPerEuro, totaal: beschikbaar / (lpe * factorLast) };
  }

  /**
   * NHG-beheer, 36-maandentelling (V&N D.6.3.4: pensioen/AOW telt alleen als de consument de AOW-leeftijd "binnen 3 jaar" bereikt).
   * beheerMaanden: kalendermaanden van de toetsdatum tot de AOW-datum; een begonnen maand telt als hele maand
   * (zelfde dag van de maand = precies 36 → telt; 36 maanden + 1 dag = 37 → telt niet). Alleen de datum telt, niet het tijdstip.
   * beheerAowBinnen: true als de AOW-datum ná de toetsdatum ligt en uiterlijk 36 kalendermaanden later (= beheerMaanden ≤ 36);
   * met looptijdMaanden valt een AOW-moment op of na het einde van de looptijd weg.
   */
  function dagVan(d) {
    if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) { var p = d.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
    d = d instanceof Date ? d : new Date(d); return isNaN(d) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function beheerMaanden(toetsdatum, aowDatum) {
    var a = dagVan(toetsdatum), b = dagVan(aowDatum); if (!a || !b) return null;
    return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()) + (b.getDate() > a.getDate() ? 1 : 0);
  }
  function beheerAowBinnen(aowDatum, toetsdatum, looptijdMaanden) {
    var a = dagVan(toetsdatum), b = dagVan(aowDatum); if (!a || !b || b <= a) return false;
    if (looptijdMaanden != null && b >= new Date(a.getFullYear(), a.getMonth() + looptijdMaanden, a.getDate())) return false;
    return beheerMaanden(a, b) <= D.nhg.beheer.regels.pensioen_binnen_maanden;
  }

  /**
   * Funderingsrisico (NHG V&N 2027 C.7.16.3, C.5.2): bij een hoog funderingsrisico gaat de financieringslast van de indicatieve
   * herstelkosten (annuïtair 30 jaar tegen de AFM-toetsrente) af van de maximaal toegestane financieringslast.
   * o: {jaar|toetsdatum, nhg (true = lening met NHG), klasse ('' | 'ABC' | 'D' | 'E'; funderingsrisico-inschatting taxatierapport),
   *     uitkomst ('' nog niet bekend | 'hoog' verkennend 'hoog' / uitgebreid 'onvoldoende' of 'slecht' | 'laag' laag of gemiddeld | 'direct' direct herstel),
   *     herstelkosten (€, gemiddelde van de bandbreedte), eigenMiddelen (€ beschikbaar voor toekomstig herstel; boven € 25.000 mag eraf),
   *     soort ('aankoop' (standaard, ook verhogen/oversluiten) | 'zuiver' (zuiver oversluiten: beperkte toets) | 'oha' | 'beheer'),
   *     toepassen (alleen bij soort 'oha': de geldverstrekker mag zelf bepalen, D.4.2.2 / C.7.16.3)}
   * Uitkomst: {regel (regel van toepassing in dit jaar), telt, bedrag, maandlast, onderzoekVerplicht, meldingen[]}. Leeg = geen effect.
   */
  function fundering(o) {
    o = o || {};
    var jaar = beheerJaar(o.jaar || o.toetsdatum), R = (D.nhg[jaar] || {}).funderingsrisico, kl = String(o.klasse || '').toUpperCase();
    var hk = Math.max(0, +o.herstelkosten || 0), uit = o.uitkomst || '', m = [];
    var res = { jaar: jaar, regel: !!R, telt: false, bedrag: 0, maandlast: 0, onderzoekVerplicht: false, meldingen: m };
    if (!kl && !hk) return res;
    if (!R) { m.push('De NHG-regels voor funderingsrisico gelden vanaf 1 januari 2027 (V&N 2027 C.7.16.3); bij normjaar ' + jaar + ' geen effect.'); return res; }
    var DE = R.onderzoek_verplicht_klassen.indexOf(kl) >= 0;
    res.onderzoekVerplicht = DE;
    if (DE) m.push('Funderingsrisico-inschatting ' + kl + ': een verkennend funderingsonderzoek (of uitgebreid onderzoek) is verplicht (NHG V&N 2027 C.5.2' + (o.soort === 'oha' ? ', D.4.1' : '') + ').');
    if (!o.nhg) { m.push('Zonder NHG is dit geen NHG-eis; de geldverstrekker kan eigen beleid hebben. Geen effect op het maximum.'); return res; }
    if (o.soort === 'beheer') { m.push('NHG-beheercriteria: met funderingsrisico wordt geen rekening gehouden (V&N 2027 D.6.2); een uitzondering kan bij NHG worden aangevraagd (D.6.7).'); return res; }
    if (o.soort === 'zuiver') { m.push('Zuiver oversluiten: alleen een beperkte toets (V&N 2027 D.2.4); de herstelkosten tellen niet mee.'); return res; }
    if (!DE) { if (hk) m.push('Risicoklasse A, B, C of geen inschatting: geen aanvullende eisen, de herstelkosten tellen niet mee.'); return res; }
    if (uit === 'laag') { m.push('Uitkomst onderzoek laag of gemiddeld: geen aanvullende eisen (geen hoog funderingsrisico).'); return res; }
    if (uit === 'direct') { m.push('Direct funderingsherstel: geldt als kwaliteitsverbetering (bouwdepot, marktwaarde na herstel); de herstelkosten worden niet apart getoetst (C.7.16.3).'); return res; }
    if (!hk) { m.push('Vul de indicatieve herstelkosten in (taxatierapport, onderdeel Fundering: gemiddelde van de bandbreedte of het bedrag van NWWI).'); return res; }
    var vrij = Math.max(0, (+o.eigenMiddelen || 0) - R.eigen_middelen_vrijstelling);
    res.bedrag = Math.max(0, hk - vrij);
    res.maandlast = res.bedrag / annuiteitFactor(L.toetsrente.minimum, R.looptijd_maanden);
    var eur = function (v) { return '€ ' + Math.round(v).toLocaleString('nl-NL'); };
    var oms = 'indicatieve herstelkosten ' + eur(res.bedrag) + (vrij ? ' (na aftrek van ' + eur(vrij) + ' eigen middelen boven ' + eur(R.eigen_middelen_vrijstelling) + ')' : '') +
      ' → financieringslast ' + eur(res.maandlast) + ' p/m (annuïtair ' + (R.looptijd_maanden / 12) + ' jaar, AFM-toetsrente ' + String(L.toetsrente.minimum).replace('.', ',') + '%)';
    if (o.soort === 'oha' && !o.toepassen) { res.maandlastOptioneel = res.maandlast; res.maandlast = 0; res.bedrag = 0; m.push('Ontslag hoofdelijke aansprakelijkheid: de geldverstrekker mag zelf bepalen of de herstelkosten meetellen (V&N 2027 C.7.16.3, D.4.2.2); nu niet meegeteld (' + oms + ').'); return res; }
    res.telt = true;
    m.push((uit === 'hoog' ? 'Hoog funderingsrisico' : 'Uitkomst onderzoek nog niet bekend, voorzichtig gerekend als hoog funderingsrisico') + ': ' + oms + ', in mindering op de maximaal toegestane financieringslast (NHG V&N 2027 C.7.16.3).');
    if (uit === 'hoog') m.push('Bij een hoog funderingsrisico is een hybride taxatie niet mogelijk (C.5.1).');
    return res;
  }
  /** Standaard Energiebespaarbudget (NHG V&N 2027 C.6.1.2): label E/F/G, geen appartementsrecht, lening met NHG → minimaal € 20.000
   *  (of het lagere maximum) lenen voor energiebesparende voorzieningen, tenzij de consument de 'Verklaring geen gebruik verduurzamingsbudget' tekent.
   *  o: {jaar, nhg, label, appartement, verduurzaming (bedrag of true)} → {regel, geldt, bedrag, melding} */
  function ebbStandaard(o) {
    o = o || {}; var jaar = beheerJaar(o.jaar || o.toetsdatum), R = (D.nhg[jaar] || {}).ebb_standaard;
    var lab = String(o.label || '').toUpperCase().replace(/\s/g, ''), efg = labelCode(lab) === 'EFG' && lab !== '' && lab !== 'GEEN';
    var res = { jaar: jaar, regel: !!R, geldt: false, bedrag: 0, melding: '' };
    if (!R || !o.nhg || !efg || o.appartement) return res;
    res.geldt = true; res.bedrag = R.bedrag;
    res.melding = 'NHG ' + jaar + ' (V&N C.6.1.2): bij energielabel E, F of G (geen appartementsrecht) is een lening met NHG alleen mogelijk als minimaal € ' +
      R.bedrag.toLocaleString('nl-NL') + ' voor energiebesparende voorzieningen wordt geleend (of het lagere maximum volgens de leennormen), tenzij de consument de \'Verklaring geen gebruik verduurzamingsbudget\' tekent. Bouwdepot; niet binnen 2 jaar begonnen = aflossen.';
    return res;
  }
  /** Financieel kwetsbaar huishouden bij de Financieringslasttabel Beheer (NHG V&N D.4.2.2, D.5.5.4, D.6.2), per normjaar:
   *  2026 (V&N 2026-1): 2 kinderen en (gezamenlijk) toetsinkomen tot € 25.000, of 3+ kinderen en toetsinkomen tot € 30.000;
   *  2027: 4 of meer kinderen, ongeacht het toetsinkomen. toetsinkomen = (gezamenlijk) toetsinkomen van de beheertoets.
   *  Geeft de meldtekst of '' (ook als het toetsinkomen voor 2026 ontbreekt). */
  function kwetsbaarKinderen(jaar, kinderen, toetsinkomen) {
    var j = beheerJaar(jaar), H = D.nhg[j] || {}, k = +kinderen || 0, eind = ': stel vast of naast de financieringslast voldoende ruimte is voor de basisuitgaven van het gezin (extra beoordeling bij de beheertabel; deze huishoudsituaties zijn financieel extra kwetsbaar).';
    var g = H.kwetsbaar_kinderen_vanaf;
    if (g) return k >= g ? 'NHG (V&N ' + j + ' D.4.2.2, D.5.5.4, D.6.2): huishouden met ' + g + ' of meer kinderen, ongeacht het toetsinkomen' + eind : '';
    var T = ((H.kwetsbaar || {}).drempels_toetsinkomen || []).filter(function (d) { return k >= d.kinderen_vanaf; })
      .sort(function (a, b) { return b.kinderen_vanaf - a.kinderen_vanaf; })[0];
    if (!T || toetsinkomen == null || isNaN(+toetsinkomen) || +toetsinkomen >= T.inkomen_tot) return '';
    return 'NHG (V&N ' + j + '-1 D.4.2.2, D.5.5.4, D.6.2): huishouden met ' + (T.kinderen_vanaf >= 3 ? T.kinderen_vanaf + ' of meer' : T.kinderen_vanaf) + ' kinderen en een (gezamenlijk) toetsinkomen tot € ' +
      T.inkomen_tot.toLocaleString('nl-NL') + eind;
  }

  /** HTML-meldingen (zelfde opmaak in elke tool) voor funderingsrisico en standaard EBB. fund = fundering(), ebb = ebbStandaard(),
   *  effect = verlaging van het maximum door de herstelkosten (€, optioneel). Leeg als er niets te melden is. */
  function nhg2027Html(fund, ebb, effect) {
    var box = function (kl, titel, inhoud) {
      var c = { info: ['#eaf2fb', '#1f4e79', '#4a7fb5'], let: ['#fff6e5', '#5a3b00', '#b9771f'] }[kl];
      return '<div class="nhg27-melding" role="note" style="margin-top:10px;padding:10px 12px;border-left:4px solid ' + c[2] + ';background:' + c[0] + ';color:' + c[1] +
        ';border-radius:6px;font-size:13px;line-height:1.5;text-align:left"><strong>' + titel + '</strong> ' + inhoud + '</div>';
    };
    var eur = function (v) { return '€ ' + Math.round(v).toLocaleString('nl-NL'); }, h = '';
    if (fund && fund.meldingen && fund.meldingen.length) {
      var lijst = fund.meldingen.map(function (x) { return '<li>' + x + '</li>'; }).join('');
      if (fund.telt && effect > 0) lijst += '<li><strong>Effect: maximum ca. ' + eur(effect) + ' lager</strong> (' + eur(fund.maandlast) + ' p/m minder toegestane financieringslast).</li>';
      h += box(fund.telt || fund.onderzoekVerplicht ? 'let' : 'info', 'Funderingsrisico (NHG V&N ' + fund.jaar + ')', '<ul style="margin:4px 0 0 18px;padding:0">' + lijst + '</ul>');
    }
    if (ebb && ebb.geldt) h += box('info', 'Standaard Energiebespaarbudget (NHG V&N ' + ebb.jaar + ' C.6.1.2)', ebb.melding);
    return h;
  }

  // ── AOW ──
  function aowDatum(geboortedatum) {
    var g = new Date(geboortedatum); if (isNaN(g)) return null;
    var r = D.aow.regels, extra = g <= new Date(r[0].geboren_tm + 'T23:59:59') ? r[0] : r[1];
    return new Date(g.getFullYear() + extra.leeftijd_jaren, g.getMonth() + extra.maanden, g.getDate());
  }
  // ── Fiscaal ──
  function fisc(jaar) { var f = D.fiscaal[String(jaar || '2026')] || D.fiscaal['2026']; return f; }
  function box1Belasting(inkomen, aow, jaar) {
    var b = fisc(jaar).box1, s = b.schijven, t = b.tarieven.slice(); if (aow) t[0] = b.tarief_schijf1_aow;
    var bel = 0, ondergrens = 0;
    for (var i = 0; i < t.length; i++) { var bov = i < s.length ? s[i] : Infinity; if (inkomen > ondergrens) bel += (Math.min(inkomen, bov) - ondergrens) * t[i] / 100; ondergrens = bov; }
    return bel;
  }
  function aftrekTarief(inkomen, aow, jaar) {
    var b = fisc(jaar).box1; if (inkomen > b.schijven[0]) return b.max_aftrektarief; return aow ? b.tarief_schijf1_aow : b.tarieven[0];
  }
  function eigenwoningforfait(woz, jaar) {
    var e = fisc(jaar).eigenwoningforfait;
    if (woz > e.villataks_grens) return e.villataks_basis + (woz - e.villataks_grens) * e.villataks_pct / 100;
    for (var i = 0; i < e.staffel.length; i++) if (woz <= e.staffel[i][0]) return woz * e.staffel[i][1] / 100;
    return 0;
  }
  function overdrachtsbelasting(waarde, opt, jaar) {
    opt = opt || {}; var o = fisc(jaar).overdrachtsbelasting;
    if (opt.soort === 'niet-woning') return waarde * o.niet_woning_pct / 100;
    if (!opt.hoofdverblijf) return waarde * o.overig_woning_pct / 100;
    if (opt.leeftijd >= o.starter_leeftijd[0] && opt.leeftijd <= o.starter_leeftijd[1] && !opt.eerderVrijstelling && waarde <= o.starter_max_woningwaarde) return 0;
    return waarde * o.woning_pct / 100;
  }

  root.ATNormen = {
    data: D, versie: D.versie, normjaar: normjaar, kolom: kolom, kolomLabel: function (tr) { return L.rentekolommen.labels[kolom(tr)]; },
    woonquote: woonquote, beheerquote: beheerquote, beheerJaar: beheerJaar, beheerTabellen: beheerTabellen, beheerRegels: beheerRegels, beheerRegelMeldingen: beheerRegelMeldingen,
    fundering: fundering, ebbStandaard: ebbStandaard, nhg2027Html: nhg2027Html, kwetsbaarKinderen: kwetsbaarKinderen, labelCode: labelCode, toetsrente: toetsrente, annuiteitFactor: annuiteitFactor,
    studieschuldFactor: studieschuldFactor, alleenstaandenbedrag: alleenstaandenbedrag, labelAankoop: labelAankoop,
    energiebesparend: energiebesparend, nhg: nhg, maxHypotheek: maxHypotheek, maxHypotheekBeheer: maxHypotheekBeheer, beheerMaanden: beheerMaanden, beheerAowBinnen: beheerAowBinnen, aowDatum: aowDatum,
    box1Belasting: box1Belasting, aftrekTarief: aftrekTarief, eigenwoningforfait: eigenwoningforfait,
    overdrachtsbelasting: overdrachtsbelasting, fiscaal: fisc
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ATNormen;
})(typeof window !== 'undefined' ? window : globalThis);
