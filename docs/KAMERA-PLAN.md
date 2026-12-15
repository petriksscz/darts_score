# Kamerové rozpoznávání šipek – analýza a plán

Stav: **Fáze 1, 2 hotové, fáze 3–5 ve zkušební verzi** (kamera, kalibrace, rozpoznání až 3 šipek s ručním potvrzením zápisu) – ověřeno na syntetických snímcích a v prohlížeči se syntetickým videem, **na skutečném terči zatím ne**.

Forma: **jen webová stránka** v mobilním prohlížeči (Chrome / Safari). Nic se neinstaluje,
žádná PWA ani aplikace z obchodu – stačí otevřít adresu.
Rozpoznávání šipek zatím **není** implementované. Nic z následujícího textu netvrdí opak.

## 1. Současný projekt (výchozí stav)

| Vrstva | Soubory | Co dělá | Co z toho kamera využije |
|---|---|---|---|
| Herní engine | `src/domain/match.ts`, `types.ts` | 501 DO, bust, legy/sety, střídání. Stav = `replay(config, events)` (event sourcing) | Beze změny. Kamera pošle jednu návštěvu jako každý jiný vstup |
| Model terče | `src/domain/darts.ts` | `Dart {segment, multiplier}`, popisky S/D/T/Bull | Výstup kamery bude `Dart[]` |
| Aplikační vrstva | `src/state/gameReducer.ts` | Jediný vstupní bod `GameCommand`. Deduplikace podle `commandId` | Kamera pošle `{type:'score', points, darts, endsOnDouble}` s unikátním id návštěvy: dvojí zápis je vyloučen stejně jako u hlasu |
| Hlas | `src/voice/*` | Web Speech API / diktování claude.ai, sčítání šipek | Stejný příkaz jako „spočítej T20 20 D10“ |
| UI | `src/components/*` | Scoreboard, MicBar, dialogy | Nová obrazovka `CameraScreen` + tlačítko v liště |

Klíčové zjištění: **herní logiku není potřeba měnit.** Hlasové sčítání šipek už dnes posílá
`points + darts + endsOnDouble`, takže reducer umí zavřít leg nebo vyhodnotit bust bez dialogu.
Kamera použije přesně tuto cestu.

## 2. Proveditelnost v mobilním prohlížeči (ověřeno k 12/2026)

| Schopnost | Android Chrome | iOS Safari (prohlížeč) | (pro srovnání) iOS ikona na ploše |
|---|---|---|---|
| `getUserMedia` zadní kamera (HTTPS) | ano | ano (`playsinline`, `muted`) | funguje, ale historicky nestabilní (zamrzání, opakované dotazy na povolení) – [WebKit 185448](https://bugs.webkit.org/show_bug.cgi?id=185448), [WebKit 275527](https://bugs.webkit.org/show_bug.cgi?id=275527) |
| Screen Wake Lock (nezhasínat) | ano | ano (16.4+) | opraveno až v iOS 18.4 ([MDN](https://developer.mozilla.org/docs/Web/API/Screen_Wake_Lock_API)) |
| Kamera na pozadí / zamčený telefon | ne | ne | ne |
| Web Worker + OffscreenCanvas | ano | ano (Safari 16.4+) | ano |

Důsledky pro návrh:
* Při skrytí stránky (zamčení, přepnutí aplikace) prohlížeč kameru zastaví. Aplikace to musí
  poznat, zastavit rozpoznávání a po návratu kameru znovu spustit. Během hry držíme Wake Lock.
* Aplikace se spouští jako běžná stránka v prohlížeči (na iOS v Safari) – tím se vyhneme
  chybám kamery v režimu „přidat na plochu“.
* Vše běží lokálně, žádné snímky se neposílají na server.

## 3. Hlavní technický kompromis: kde stojí telefon

Profesionální autoscorery používají **3 kamery z boku terče**, protože z čelního pohledu
je hrot zakrytý vlastní šipkou (díváte se na letku). S jedním telefonem:

* **Nedávejte telefon přímo před terč.** Hrot není vidět a telefon může dostat zásah.
* **Doporučené umístění:** šikmo z boku nebo zespodu, zhruba 30–50° od osy terče,
  50–100 cm od něj. Šipka je pak vidět jako protáhlá čára a hrot je její konec u terče.
  Šikmý pohled vyrovná homografie (perspektivní transformace).

Reálné očekávání podle literatury: jednokamerový systém DeepDarts dosáhl 94,7 % správného
součtu na vlastním datasetu z čelního pohledu, ale jen 84 % na datasetu s různými úhly
kamery ([arXiv 2105.09880](https://arxiv.org/abs/2105.09880)). Jedna kamera tedy nikdy nebude
100 %, a proto je potvrzení a oprava šipky povinnou součástí rozhraní, ne doplňkem.

## 4. Volba technologií

| Možnost | Výhody | Nevýhody | Rozhodnutí |
|---|---|---|---|
| **Vlastní TS zpracování obrazu ve Web Workeru** (šedotón, rozdíl snímků, prahování, morfologie, komponenty, PCA) | Desítky kB, okamžitý start, plně testovatelné ve Vitestu, běží i offline | Pokročilé algoritmy (fit elipsy, feature matching) je nutné napsat | **Základ (fáze 2–5)** |
| OpenCV.js | Hotové algoritmy | WASM přibližně 6–8 MB, na mobilu pomalé první načtení ([zdroj](https://answers.opencv.org/question/229032/opencv_jswasm-is-too-large)) | Jen pokud vlastní automatická detekce terče nebude stačit; načítat líně |
| TensorFlow.js / ONNX Runtime Web (model keypointů jako DeepDarts / YOLO) | Nejlepší přesnost hrotu při zakrytí | Potřebuje model natrénovaný na **vašem** terči a světle (stovky anotovaných fotek), 5–20 MB, vyšší spotřeba | **Fáze 9** (volitelná), až budou data z vašeho terče |
| WebRTC `getUserMedia` | Jediná cesta ke kameře v prohlížeči | – | Ano |
| Canvas 2D | Překryv terče a šipek | – | Ano |

Výkon a baterie: analyzujeme zmenšený obraz (cca 480–640 px) jen 4–8× za sekundu, ne každý
snímek videa. Plné rozlišení se použije až pro upřesnění hrotu jedné nalezené šipky.

## 5. Architektura integrace

```
src/vision/                 čistá matematika a zpracování obrazu (bez DOM, testováno ve Vitestu)
  boardGeometry.ts          rozměry terče (mm), pořadí čísel, bod → Dart + vzdálenost k drátu   [HOTOVO]
  homography.ts             DLT homografie, aplikace, inverze                                    [HOTOVO]
  calibration.ts            5 bodů → homografie, kontrola (zrcadlo, chyba), uložení, posun kamery [HOTOVO]
  refine.ts                 zpřesnění podle hran (kroužky triple/double + dráty výsečí), ICP     [HOTOVO]
  image.ts                  šedotón, gradient, korelace a odhad posunu, uložení otisku            [HOTOVO, dál fáze 3]
  dartDetector.ts           stavový automat: klid → pohyb → ustálení → nová šipka → hrot          [fáze 3–5]
  synthetic.ts              generátor testovacích snímků (perspektiva, světlo, šum; šipky fáze 3) [HOTOVO]
src/camera/
  useCamera.ts              stream, chyby, zastavení při skrytí, restart                          [HOTOVO]
  useWakeLock.ts            nezhasínat displej                                                     [HOTOVO]
  frame.ts                  snímek z videa, otisk scény, přepočet obrazovka ↔ video              [HOTOVO]
  useCalibration.ts         uložená kalibrace, přepočet na jiné rozlišení                          [HOTOVO]
  useMoveMonitor.ts         každé 2 s kontrola posunu kamery                                       [HOTOVO]
  visionWorker.ts           Web Worker: snímek → detekce (mimo hlavní vlákno)                      [fáze 5]
src/components/camera/
  CameraScreen.tsx          živý obraz, stav, skóre, návštěva, ovládání                            [HOTOVO, fáze 1]
  CalibrationGuide.tsx      nákres + text kroku kalibrace (průvodce je v CameraScreen, s lupou)  [HOTOVO]
  drawOverlay.ts            síť terče, body, nalezené hrany                                        [HOTOVO]
tests/vision-fixtures/      vaše fotky + JSON anotace (kde je hrot, jaká hodnota) → report přesnosti [fáze 8]
```

### Zápis do hry (bez dvojího započítání)
* Kamera sestaví návštěvu `Dart[]` a po 3 šipkách, po zavření doublem nebo bustu, případně
  po ručním „Potvrdit kolo“, pošle **jeden** příkaz `score` s `commandId = camera-visit-<n>`.
  Reducer ho podle id zpracuje maximálně jednou.
* Zápis z jiného zdroje (hlas, ruka) během rozpracované kamerové návštěvy tuto návštěvu zahodí,
  takže se nic nesečte dvakrát.
* Nejistá šipka (blízko drátu, nejasný hrot, překryv) se **nezapíše sama**. Zobrazí se
  „? T20 / 20“ a čeká na potvrzení nebo opravu klepnutím na digitální terč.

### Detekce šipky (plán fáze 3–5)
1. Referenční snímek terče (bez nové šipky) v souřadnicích terče (po homografii).
2. Detekce pohybu: rozdíl po sobě jdoucích zmenšených snímků. Ruka nebo šipka v letu = pohyb.
3. Ustálení: N snímků bez pohybu, pak rozdíl proti referenci → maska změny.
4. Maska → souvislé oblasti → největší nová oblast = šipka. Hlavní osa (PCA). Širší konec
   je letka, užší konec u terče je **hrot**.
5. Hrot → homografie → milimetry → `boardGeometry.scoreAt` → `Dart` + vzdálenost k drátu → jistota.
6. Reference se aktualizuje (šipka se stane součástí pozadí), takže se další šipka hledá jen
   v nových pixelech a stejná šipka se nezapočítá dvakrát.
7. Vytažení šipek: velká změna a pak návrat k prázdnému terči znamená konec návštěvy a novou referenci.
8. Posun kamery: korelace hran terče proti kalibraci. Při poklesu se rozpoznávání zastaví
   a vyzve se k nové kalibraci.

## 6. Fáze a stav

| Fáze | Obsah | Stav |
|---|---|---|
| 1 | Kamera, živý obraz, Wake Lock, zastavení při skrytí, chyby | **Hotovo** – ověřeno v desktopovém Chromiu s testovací kamerou; na telefonu zatím neověřeno |
| 2 | Kalibrace: 5 bodů (Bull, vnější hrana D20, D6, D3, D11) s lupou → homografie → automatické zpřesnění podle hran → síť přes video, uložení, detekce posunu | **Hotovo** – syntetické testy (chyba < 1 mm i při ťuknutí 25 px vedle, šeru, šumu, silné perspektivě) a prohlížeč se syntetickým videem; skutečný terč neověřen |
| 3 | Detekce šipky (rozdíl snímků, stíny, hrot, model kamery) + syntetické testy | **Zkušební verze** – viz přesnost níže |
| 4 | Hrot → bodová hodnota | **Jádro hotové a otestované** (`scoreAt`) |
| 5 | Tři šipky v kole, vytažení šipek, oprava | **Zkušební verze** – panel návštěvy, volba u nejistých, „Zapsat N“ ručně |
| 6 | Automatický zápis do scoreboardu, výběr režimu Ruka/Hlas/Kamera | Plánováno |
| 7 | Optimalizace pro mobil (výkon, Web Worker, rozložení na šířku) – **bez instalace, jen web** | Plánováno |
| 8 | Testy přesnosti na vašich fotkách, report úspěšnosti | Čeká na fotky |
| 9 | (volitelně) ML model hrotu natrénovaný na vašich datech | Až bude dataset |

### Kalibrace – jak funguje a omezení
* Uživatel ťukne 5 bodů (lupa ukazuje detail pod prstem). Zrcadlové pořadí (6 ↔ 11) a body mimo tvar terče se odmítnou.
* Z 5 bodů nejde spolehlivě poznat jeden špatně ťuknutý bod (perspektiva chybu „spolkne“), proto
  aplikace hned hledá v obraze skutečné hrany: 4 kruhové hrany (triple a double) na 60 paprscích a hranice výsečí
  (černá ↔ krémová) a homografii proloží stovkami bodů. Ukáže, který bod byl ťuknut vedle.
* Předpoklad: standardní barvy (červeno-zelené kroužky, černo-krémové výseče). Jiné barvy, silné odlesky nebo
  terč částečně mimo záběr → zpřesnění se nepovede a zůstane ruční kalibrace (aplikace to řekne).
* Prahy kontrastu a detekce posunu jsou výchozí odhady – doladím je na vašich fotkách.

### Rozpoznávání šipek – přesnost (syntetika, ne skutečný terč!)
Test: 4 polohy telefonu (vpravo dole, vlevo dole, nad terčem, silně zboku), 3D šipky různých barev,
stíny od lampy, šum kamery a komprese videa (4:2:0), 144 šipek na běh, 4 různé náhodné sady:
* nalezeno 95–99 % šipek, správná hodnota 87–90 %, medián chyby hrotu 0,6–0,9 mm,
* **tichá chyba** (špatná hodnota bez varování) 0–3,5 %; ostatní chyby jsou označené jako nejisté
  („hrot u drátu“, „hrot u jiné šipky“, „hrot špatně vidět“, „nejasný tvar šipky“) a čekají na volbu,
* výkon v prohlížeči: ~10 snímků/s, 4–12 ms na snímek (desktop; telefon neověřen).
Hlavní slabiny: tenký ocelový hrot na krémovém poli (málo kontrastu), silně boční pohled, stíny.
**Doporučení:** kruhové LED světlo kolem terče (odstraní stíny) a telefon co nejvíc zepředu/zdola.

## 7. Co budu potřebovat od vás

Pro fázi 2–3 potřebuji fotky z telefonu **v pozici, kde bude během hry stát**:
1. Prázdný terč (3 fotky: denní světlo, umělé světlo, večer).
2. Terč s 1 šipkou, se 2 a se 3 šipkami. Ke každé fotce napište, kam šipky skutečně padly
   (např. „T20, S5, D16“). Ideálně 20–30 fotek, víc je lépe.
3. Krátké video (10–20 s): hod, ustálení, další hod, vytažení šipek.
