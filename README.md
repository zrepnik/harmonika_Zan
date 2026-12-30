# Repertoar

Mobilna aplikacija (PWA) za seznam pesmi, ki jih znam igrati na harmoniko.

## Funkcije

- **Seznam pesmi** z iskanjem, filtri (Glasbena šola / Sam / Drugo / Se učim / Priljubljene) in razvrščanjem
- **Dodajanje z linkom**: prilepiš YouTube link, naslov in izvajalec se izpolnita sama
- **Kategorije** (polka, valček, instrumental …): pesem jih ima lahko več, seznam lahko po njih filtriraš
- **Original uglasitev harmonike** (HEA, CFB, CisFisH …) s premikom posnetka na B-Es-As; po njej lahko razvrščaš in iščeš
- **MP3 iz telefona**: aplikacija iz posnetka oceni original tonaliteto in tempo (oboje lahko popraviš ročno)
- **Predvajalnik za vajo**: tonaliteto spreminjaš po poltonih (±12), tempo od 50 do 150 %, neodvisno drug od drugega; nastavitev se shrani pri pesmi
- **YouTube link** za vsako pesem: predvajanje direktno v aplikaciji ali v YouTube aplikaciji
- **Kje sem se naučil**: Glasbena šola, sam ali drugo, z dodatnimi podrobnostmi
- **Naključna pesem**: izbira iz vseh pesmi ali samo iz izbrane skupine
- **Izvoz ene ali več pesmi**: v datoteko `.json`; na telefonu se odpre meni za deljenje (Viber, WhatsApp, e-pošta, Drive …)
- **Uvoz**: iz datoteke `.json` s predogledom, kjer izbereš, katere pesmi dodaš; podvojene so prepoznane
- **Uvoz seznama iz Beležk**: prilepiš besedilo, vsaka vrstica je ena pesem (`Naslov – Izvajalec https://youtu.be/…`)
- **Varnostna kopija** celotnega repertoarja
- Deluje **brez interneta**, podatki ostanejo na telefonu

## Namestitev na telefon

1. Odpri stran aplikacije v brskalniku (GitHub Pages).
2. **Android (Chrome):** meni ⋮ → *Namesti aplikacijo* / *Dodaj na začetni zaslon*.
   **iPhone (Safari):** gumb Deli → *Dodaj na začetni zaslon*.

## Vklop GitHub Pages

Repository → **Settings → Pages** → *Source: Deploy from a branch* → izberi vejo in mapo `/ (root)` → **Save**.
Čez minuto ali dve je aplikacija na `https://zrepnik.github.io/harmonika_Zan/`.

## Posnetki

Posnetki se shranijo v brskalniku (IndexedDB) in ne zapustijo telefona. Varnostna kopija jih **ne** vsebuje,
zato originalne datoteke obdrži. Tonaliteta in tempo sta oceni, preveri ju na posluh; tempo je lahko
dvakrat prehiter ali prepočasen (gumba ÷2 in ×2).

## Struktura

```
index.html             – zgradba aplikacije
css/styles.css         – izgled
js/youtube.js          – branje podatkov iz linka
js/audio.js            – shranjevanje posnetkov in predvajalnik
js/analiza.js          – ocena tonalitete in tempa (Web Worker)
js/vendor/             – Signalsmith Stretch (MIT), spreminjanje višine in tempa
js/app.js              – vsa logika (shranjevanje, uvoz/izvoz, naključna izbira …)
sw.js                  – service worker za delovanje brez interneta
manifest.webmanifest   – podatki za namestitev na telefon
icons/                 – ikone
tests/                 – testi: node --test tests/*.test.js
```

## Posodabljanje

Po spremembi datotek povečaj `VERSION` v `sw.js` (npr. `repertoar-v7`), da telefon naloži novo različico.

## Format izvozne datoteke

```json
{
  "app": "repertoar",
  "version": 1,
  "songs": [
    { "title": "Na Golici", "artist": "Avsenik", "youtube": "https://youtu.be/…",
      "source": "sola", "learnedNote": "", "tuning": "HEA", "key": "H-dur", "tempo": 120, "genre": "polka, instrumental",
      "status": "znam", "favorite": true, "notes": "" }
  ]
}
```

`source`: `sola` | `sam` | `drugo` · `status`: `znam` | `ucim`
