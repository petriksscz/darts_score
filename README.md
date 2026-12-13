# Darts Scorer – 501 Double Out s českým hlasovým ovládáním

Webová aplikace pro zapisování skóre při skutečném hraní šipek 1v1.
React 19 + TypeScript + Vite, čisté CSS, Vitest. Bez backendu, bez registrace, stav se ukládá do `localStorage`.

**Živá verze:** https://petriksscz.github.io/darts_score/ (nasazuje se automaticky po každém pushi do `main`).

```bash
npm install
npm run dev        # vývoj (http://localhost:5173)
npm test           # automatické testy herní logiky, checkoutu a hlasu
npm run build      # produkční build do dist/ (statický web, lze nahrát kamkoli)
```

> Mikrofon funguje jen na `https://` nebo `localhost`.

## Architektura

```
src/
  domain/              ČISTÁ herní logika – žádné React/DOM závislosti
    darts.ts           model polí terče (S/D/T, 25, Bull)
    scoring.ts         platné součty návštěvy (179, 163… nejsou možné) – počítáno algoritmicky
    checkout.ts        checkout algoritmus + nahrávky (setup), bogey čísla
    match.ts           engine 501 DO: validace, bust, legy, sety, střídání, replay
    stats.ts           statistiky počítané ze záznamů návštěv
    format.ts          formáty zápasu (best of legs / sets)
    types.ts
  state/
    gameReducer.ts     aplikační vrstva: jeden vstupní bod pro hlas i klávesnici, deduplikace
    persistence.ts     localStorage (verzované, ověřené replayem)
    useGameStore.ts
  voice/
    czechNumbers.ts    čeština → číslo („pětašedesát“, „sto čtyřicet“, „65“…)
    commands.ts        promluva → příkaz, ochrana proti konverzaci
    speechRecognizer.ts obal Web Speech API (PTT / klepnutí / stálý poslech)
    useVoiceControl.ts
  components/          UI (scoreboard, klávesnice, hlasový panel, dialogy, statistiky)
```

### Klíčová rozhodnutí
* **Event sourcing** – jediný zdroj pravdy je seznam neměnných událostí `VisitEvent`.
  Stav zápasu = `replay(config, events)`. „Zpět“ = odebrání posledního záznamu, takže
  statistiky, legy i sety se vždy přepočítají přesně a nemohou se rozbít.
* **Každý zápis je jedna transakce** – `validateVisit` nikdy nemění stav; buď vrátí
  hotovou událost, nebo chybu. Neplatný vstup skóre nezmění.
* **Žádný dvojí zápis** – každá hlasová promluva má unikátní id, reducer si pamatuje zpracovaná id.
  Push-to-talk = jedno stisknutí → maximálně jeden příkaz.
* **Checkout algoritmicky** – vygenerují se všechny legální cesty (≤3 šipky, končí D/Bull)
  a vybere se ta s nejnižší „profesionální“ cenou (preference doublů D16/D20/D18…,
  T20 > T19 > …, penalizace šipky navíc, robustnost při netrefení trebla).

## Pravidla
* Start 501 (nebo 301), max. 3 šipky na návštěvu, střídání hráčů.
* Bust: přehození, zůstatek 1, nebo nula bez doublu (např. z 159) → skóre zpět, tah končí.
* Zavření jen doublem nebo Bullem (D25). Přesné vynulování vyžaduje potvrzení + počet šipek.
* Legy: začínající hráč se střídá každý leg. Sety: střídá se začínající hráč setu, uvnitř setu legy.

## Hlasové ovládání
| Řeknete | Výsledek |
|---|---|
| „65“, „šedesát pět“, „pětašedesát“, „sto čtyřicet“ | zápis náhozu |
| „spočítej triple čtrnáct, sedmnáct, pět“ | sečte jednotlivé šipky (T14 + 17 + 5 = 64) |
| „T20 T20 D20“, „triple dvacet, pět, jedna“ | s double/triple/bull se sčítá i bez „spočítej“ |
| „nula“, „nic“ | 0 bodů |
| „konec“ (+ „jedna / dvě / tři“) | zavření legu (ověří se legálnost) |
| „přes“, „bust“ | bust |
| „zpět“ | vrátit poslední zápis |

Sčítání šipek: slovo „a“ (nebo „plus“) vždy odděluje šipky – „spočítej dvacet pět a sedmnáct a triple čtrnáct“
= 25 + 17 + 42. Bez „a“ je každé číselné slovo jedna šipka („dvacet pět“ = 20 + 5).
„bull“ = 50, „single bull“ / „pětadvacet“ = 25, „vedle“ = 0.
Po 3. šipce se součet zapíše hned, po 1–2 šipkách po 2,5 s ticha. Zavření doublem nebo bust se zapíše okamžitě
bez dotazu na počet šipek.

Režimy mikrofonu:
* **Držet (doporučeno)** – push-to-talk tlačítkem nebo mezerníkem. Mimo stisk aplikace neposlouchá.
* **Klepnout** – jedna promluva, pak se mikrofon sám vypne.
* **Stálý** – poslouchá stále, ale zapíše jen věty začínající „zapiš“ / „skóre“ („zapiš 65“).

Ochrana proti konverzaci: celá promluva musí být jen příkaz (věta „dal jsem šedesát“ se odmítne),
číslo 0–180, nemožné součty se odmítnou, nerozpoznaná řeč nic nezmění. Každý zápis je vidět
v liště s tlačítkem Zpět.

### Omezení rozpoznávání řeči
* Web Speech API: **Chrome / Edge** (zvuk se posílá na servery Google → vyžaduje internet),
  **Safari** (iOS/macOS, používá systémové rozpoznávání). **Firefox ho nepodporuje** – zbývá ruční zadávání.
* Hlučné prostředí (hospoda, turnaj) zhoršuje přesnost → doporučen režim „Držet“ a mluvit blízko zařízení.
* Alternativa do budoucna: offline rozpoznávání v prohlížeči (např. Vosk/whisper přes WebAssembly
  s českým modelem) – funguje bez internetu i ve Firefoxu, ale model má desítky MB a je pomalejší na mobilech.

## Klávesové zkratky
Číslice + Enter = zápis · Backspace = smazat · Esc = zrušit · Z / Ctrl+Z = zpět · mezerník (držet) = mluvit.
