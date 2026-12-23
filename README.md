# Repertoar

Mobilna aplikacija (PWA) za seznam pesmi, ki jih znam igrati na harmoniko.

## Funkcije

- **Seznam pesmi** z iskanjem, filtri (Glasbena šola / Sam / Drugo / Se učim / Priljubljene) in razvrščanjem
- **YouTube link** za vsako pesem: predvajanje direktno v aplikaciji ali v YouTube aplikaciji
- **Kje sem se naučil**: Glasbena šola, sam ali drugo, z dodatnimi podrobnostmi
- **Naključna pesem**: izbira iz vseh pesmi ali samo iz izbrane skupine
- **Izvoz ene ali več pesmi**: v datoteko `.json`; na telefonu se odpre meni za deljenje (Viber, WhatsApp, e-pošta, Drive …)
- **Uvoz**: iz datoteke `.json` s predogledom, kjer izbereš, katere pesmi dodaš; podvojene so prepoznane
- **Uvoz seznama iz Beležk**: prilepiš besedilo, vsaka vrstica je ena pesem (`Naslov – Izvajalec https://youtu.be/…`)
- **Varnostna kopija** celotnega repertoarja
- **Harmonika**: trivrstna diatonična harmonika (B-Es-As in druge uglasitve) za igranje s tipkovnico ali na dotik
- **Test tipk**: preveri, koliko tipk hkrati zazna naprava
- Deluje **brez interneta**, podatki ostanejo na telefonu

## Namestitev na telefon

1. Odpri stran aplikacije v brskalniku (GitHub Pages).
2. **Android (Chrome):** meni ⋮ → *Namesti aplikacijo* / *Dodaj na začetni zaslon*.
   **iPhone (Safari):** gumb Deli → *Dodaj na začetni zaslon*.

## Vklop GitHub Pages

Repository → **Settings → Pages** → *Source: Deploy from a branch* → izberi vejo in mapo `/ (root)` → **Save**.
Čez minuto ali dve je aplikacija na `https://zrepnik.github.io/harmonika_Zan/`.

## Harmonika

| Del | Tipke (slovenska tipkovnica) |
|---|---|
| Prva, zunanja vrsta (B) | `Y` … `-` |
| Druga, srednja vrsta (Es) | `A` … `Č` |
| Tretja, notranja vrsta (As) | `Q` … `P` |
| Basi in akordi | `1` … `6` |
| Meh | preslednica (drži = razteg) |

Načelo razporeda (tonika na stisk, dominanta na razteg, isti ton na 5. stopnji) je preverjeno, začetna oktava in število gumbov pa še ne. Pomožnih gumbov in dodatnih basov še ni.

Na zaslonu so vrste od leve proti desni B, Es, As, nizki toni so zgoraj, visoki spodaj.

Tone popraviš na vrhu `js/harmonika.js` v razdelku *RAZPORED*.

## Struktura

```
index.html             – zgradba aplikacije
css/styles.css         – izgled
js/app.js              – vsa logika (shranjevanje, uvoz/izvoz, naključna izbira …)
js/harmonika.js        – harmonika: razpored tonov, zvok, igranje in test tipk
sw.js                  – service worker za delovanje brez interneta
manifest.webmanifest   – podatki za namestitev na telefon
icons/                 – ikone
```

## Posodabljanje

Po spremembi datotek povečaj `VERSION` v `sw.js` (npr. `repertoar-v4`), da telefon naloži novo različico.

## Format izvozne datoteke

```json
{
  "app": "repertoar",
  "version": 1,
  "songs": [
    { "title": "Na Golici", "artist": "Avsenik", "youtube": "https://youtu.be/…",
      "source": "sola", "learnedNote": "", "key": "B-dur", "genre": "polka",
      "status": "znam", "favorite": true, "notes": "" }
  ]
}
```

`source`: `sola` | `sam` | `drugo` · `status`: `znam` | `ucim`
