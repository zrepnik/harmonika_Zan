# Repertoar

Mobilna aplikacija (PWA) za seznam pesmi, ki jih znam igrati na harmoniko.

## Funkcije

- **Seznam pesmi** z iskanjem, filtri (Glasbena šola / Sam / Drugo / Se učim / Priljubljene) in razvrščanjem
- **Dodajanje z linkom**: prilepiš YouTube link, naslov in izvajalec se izpolnita sama
- **Kategorije** (polka, valček, instrumental …): pesem jih ima lahko več, seznam lahko po njih filtriraš
- **Original tonaliteta in tempo**: vpišeš ročno (tempo lahko tudi tapkaš) ali ju oceni domači strežnik
- **Prenos MP3** na napravo prek domačega strežnika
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

## Domači strežnik (MP3, tonaliteta, tempo)

Brskalnik do zvoka z YouTuba ne more, zato za to skrbi majhen strežnik v mapi `server/`.
Brez njega vse ostalo deluje normalno.

1. V mapi `server` ustvari datoteko `.env` z žetonom (dolgo naključno geslo, vsaj 16 znakov):

   ```bash
   echo "REPERTOAR_TOKEN=$(openssl rand -hex 24)" > .env
   ```

2. Zaženi strežnik:

   ```bash
   docker compose up -d --build
   ```

3. V aplikaciji odpri **Več → Domači strežnik** ter vpiši naslov in žeton.

**HTTPS:** stran na GitHub Pages teče prek https, zato mora biti na https tudi strežnik.
Najlažje s Tailscalom na strežniku in telefonu: `tailscale serve --bg 8080` da naslov `https://ime.….ts.net`.
Strežnik streže tudi samo aplikacijo, zato jo lahko odpreš kar na njegovem naslovu. Vsak naslov ima
svoj seznam pesmi, prenesi jih z varnostno kopijo.

**Če prenos neha delovati**, je YouTube verjetno kaj spremenil. Posodobi `yt-dlp`:

```bash
docker compose build --no-cache --pull && docker compose up -d
```

Tonaliteta in tempo sta oceni. Preveri ju po posluhu; tempo je lahko dvakrat prehiter ali prepočasen (gumba ÷2 in ×2).

Prenašanje z YouTuba je v nasprotju z njegovimi pogoji uporabe, posnetki pa so avtorsko zaščiteni.
Strežnik uporabljaj samo zase, za vajo, in ga ne odpiraj javnosti.

## Struktura

```
index.html             – zgradba aplikacije
css/styles.css         – izgled
js/youtube.js          – branje podatkov iz linka, povezava s strežnikom
js/app.js              – vsa logika (shranjevanje, uvoz/izvoz, naključna izbira …)
sw.js                  – service worker za delovanje brez interneta
manifest.webmanifest   – podatki za namestitev na telefon
icons/                 – ikone
server/                – domači strežnik (Python, yt-dlp, ffmpeg)
tests/                 – testi: node --test tests/*.test.js
```

## Posodabljanje

Po spremembi datotek povečaj `VERSION` v `sw.js` (npr. `repertoar-v3`), da telefon naloži novo različico.

## Format izvozne datoteke

```json
{
  "app": "repertoar",
  "version": 1,
  "songs": [
    { "title": "Na Golici", "artist": "Avsenik", "youtube": "https://youtu.be/…",
      "source": "sola", "learnedNote": "", "key": "B-dur", "tempo": 120, "genre": "polka, instrumental",
      "status": "znam", "favorite": true, "notes": "" }
  ]
}
```

`source`: `sola` | `sam` | `drugo` · `status`: `znam` | `ucim`
