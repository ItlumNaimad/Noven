# Noven Photo — Architektura i Specyfikacja MVP (Issue #66)

> **Wersja:** 0.1.0 (Sprint 6 Wave 0)  
> **Pakiet:** `@noven/photo` (`apps/noven-photo`)  
> **Identyfikator Tauri:** `app.noven.photo`  
> **Domena:** Team 4 (`noven-photo-frontend`, `noven-photo-backend`)  
> **Design System:** Google Stitch `PHOTO-01..04` (`projects/5170718755008260504`)

---

## 1. Architektura i Pozycja w Monorepo

**Noven Photo** to samodzielna aplikacja desktopowa **Tauri v2 + SolidJS** przeznaczona do szybkiej obróbki assetów graficznych, ikon, tekstur i zrzutów ekranu w ekosystemie Noven (App + IDE + Photo).

- **Frontend:** `apps/noven-photo` (`@noven/photo` `0.1.0`), port developerski `5175`, współdzieli `@noven/ui-tokens`.
- **Backend:** `apps/noven-photo/src-tauri` (`noven-photo` / `noven_photo_lib`), współdzieli `crates/noven-core` (ścieżki `NOVEN_HOME`, locki, kontrakty).
- **Izolacja:** Aplikacja nie modyfikuje `apps/noven-app` ani `apps/noven-ide` w ramach rdzenia edytora; integracja odbywa się przez kontrakt CLI oraz kontener `.nvphoto`.

---

## 2. Silnik Hybrydowy (Canvas 2D + Rust `image`)

1. **Kompozytor HTML5 Canvas 2D (Frontend — 60 FPS):**
   - Operacje na warstwach w pamięci (widoczność, krycie `0..1`, `blendMode`: `normal | multiply | screen | overlay`, transformacje przesunięcia `x/y`).
   - Interaktywne rysowanie, pędzel, gumka, wypełnienie, kształty, tekst, zaznaczenie prostokątne i magic wand.
   - Podgląd siatki pikseli (Pixel Grid) dla zoomu oraz checkerboard dla kanału alfa.
   - Obsługa schowka RGBA (`Ctrl+V` / `Ctrl+C`).
2. **Backend natywny Rust (`image` + `zip` — Native I/O):**
   - Natywny odczyt/zapis formatów: `PNG`, `WebP`, `JPEG`, `ICO` (oraz pomocniczo `BMP`).
   - Pakowanie i rozpakowywanie kontenera `.nvphoto` v1 (bezstratne ZIP/deflate).
   - Operacje deterministyczne na pełnej rozdzielczości: `Trim` (wykrycie granic alfa), `Resize` (`Nearest` / `Lanczos`), generowanie `preview.png`.
   - Warstwa gotowa pod przyszłą integrację z lokalnym runtime ONNX.

---

## 3. Dwuetapowe Usuwanie Tła (Background Removal)

| Etap | Nazwa | Rozmiar / Koszt | Metoda i Parametry |
| :--- | :--- | :--- | :--- |
| **Etap 1 (MVP)** | Algorytmiczne (0 MB offline) | 0 MB, natychmiastowe, bez sieci | `Magic Wand` (BFS flood-fill, `tolerance`, `feather`, `contiguous`, `antiAlias`), `Color-Key / Chroma Erase`, `Eraser` |
| **Etap 2 (Phase 2)** | Opcjonalny lokalny model ONNX | ~44 MB (on-demand download) | `RMBG-1.4` zapisywany w `%APPDATA%/noven/models/rmbg-1.4.onnx` (lub `$NOVEN_HOME/models/rmbg-1.4.onnx`); pełne wykonanie lokalne |

> Zasada MVP: usuwanie tła w Etapie 1 musi działać w 100% offline bez pobierania dodatkowych modeli.

---

## 4. Asset Speedpack MVP — Narzędzia i Skróty

| Skrót | Narzędzie (`PhotoTool`) | Opis |
| :---: | :--- | :--- |
| `V` | `move` | Przesuwanie aktywnej warstwy i obiektów |
| `M` | `marquee` | Zaznaczenie prostokątne (`SelectionRect`) |
| `W` | `wand` | Magic Wand — BFS flood-fill po kolorze + tolerancja/feather/contiguous/anti-alias |
| `K` | `colorkey` | Color-Key / Chroma Erase — globalne lub lokalne wycinanie koloru |
| `B` | `brush` | Pędzel z rozmiarem, twardością i kolorem |
| `E` | `eraser` | Gumka pracująca bezpośrednio na kanale alfa |
| `G` | `fill` | Wypełnienie obszaru (Flood Fill / Bucket) |
| `I` | `eyedropper` | Pipeta pobierająca kolor RGBA z płótna |
| `U` | `shape` | Kształty wektorowo-rastrowe (`rect`, `ellipse`, `line`) |
| `T` | `text` | Warstwa / pieczęć tekstowa |
| `C` | `crop` | Kadrowanie dokumentu |

**Operacje przekształcania i presety płótna:**
- Rotate (`90° CW/CCW`, `180°`), Flip (`H` / `V`), Trim (do granic nietransparentnych pikseli `TrimBounds`), Resize (`nearest` / `lanczos`).
- Przełącznik Pixel Grid (przydatny przy ikonach i pixel arcie).
- Presety Power-of-Two & Studio: `64×64`, `128×128`, `256×256`, `512×512`, `1024×1024`, oraz `1440` px (`CanvasPreset`).
- Schowek systemowy: `Ctrl+V` (wklejenie obrazu RGBA jako nowa warstwa) oraz `Ctrl+C` (kopiowanie zaznaczenia/warstwy RGBA).

---

## 5. Kontener Projektowy `.nvphoto` v1

Plik `.nvphoto` to archiwum ZIP (`deflate`, bezstratne) o następującej strukturze:

```text
asset.nvphoto (ZIP)
├── manifest.json          # NvPhotoManifest (wersja, wymiary, metadane warstw, timestamp)
├── preview.png            # Spłaszczony podgląd RGBA do miniatur w App/IDE
└── layers/
    ├── <layer_id_1>.png   # Bezstratny bufor PNG (RGBA) dla każdej warstwy
    └── <layer_id_2>.png
```

---

## 6. UI Studio Anti-AI-Slop (`PHOTO-01..04`)

Zatwierdzony projekt z Google Stitch (`projects/5170718755008260504`) wymusza surowy, narzędziowy wygląd profesjonalnego studia bez dekoracyjnego „AI-slop”:

- **Otoczenie płótna (surround):** `#0b0b0e`
- **Panele boczne i paski narzędzi:** `#141418`
- **Kontrolki, inputy, przyciski:** `#1c1c22`
- **Obramowania (1px solid):** `#292933`
- **Jedyny akcent:** `#6366f1`
- **Promienie zaokrąglenia:** `4px–6px`
- **Typografia:** `Inter` (UI) + `JetBrains Mono` (wartości liczbowe, rozmiary, kody HEX, skróty)
- **Zakazy wizualne:** zero neonowych poświat (`box-shadow` glow), zero glassmorphism (`backdrop-filter: blur`), zero gradientów dekoracyjnych.

---

## 7. Kontrakt CLI i Integracja z Noven App / IDE

Aplikacja wspiera tryb pojedynczej instancji (`tauri-plugin-single-instance`) oraz parametry startowe (`PhotoLaunchContext`):

- `--open <path>` — otwarcie obrazu (`PNG`/`WebP`/`JPG`/`ICO`/`BMP`) lub projektu `.nvphoto`.
- `--new <WxH>` — utworzenie nowego dokumentu o podanych wymiarach (np. `--new 512x512`).
- `--project <id>` — powiązanie kontekstu sesji z projektem Noven App/IDE (zapisywanie assetów, odczyt ścieżki projektu).

---

## 8. Granice Domen Monorepo (Team 4)

| Domain ID | Posiadane Ścieżki | Rola | Lock Prefix |
| :--- | :--- | :--- | :--- |
| `noven-photo-frontend` | `apps/noven-photo/src/**`, `apps/noven-photo/public/**`, `apps/noven-photo/index.html`, `apps/noven-photo/vite.config.ts`, `apps/noven-photo/vitest.config.ts`, `apps/noven-photo/tsconfig*.json`, `apps/noven-photo/package.json` | Team 4 Frontend / Canvas | `apps/noven-photo/src/` |
| `noven-photo-backend` | `apps/noven-photo/src-tauri/**` | Team 4 Backend / Rust Image | `apps/noven-photo/src-tauri/` |
