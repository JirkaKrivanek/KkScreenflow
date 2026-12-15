# Kk Screenflow

Kk Screenflow je plugin pro **DaVinci Resolve Studio** na tvorbu videonávodů ze záznamu obrazovky. V jednom projektu načasuješ zvýraznění kliknutí, přiblížení obrazu i mluvený komentář. Z téhož záznamu pak můžeš v Resolve vytvořit časové osy pro několik jazyků.

**Verze 0.33.1** · [Stáhnout projekt jako ZIP](https://github.com/JirkaKrivanek/KkScreenflow/archive/refs/heads/main.zip) · [Podrobná specifikace](specification.md)

## Instalace

1. Rozbal stažený ZIP a otevři složku [`src/`](src/). Obsahuje hotový plugin. K jeho použití stačí DaVinci Resolve Studio s vestavěným Electronem.
2. Podle svého systému vytvoř cílovou složku z tabulky a zkopíruj do ní **obsah** `src/`. Soubor `manifest.xml` musí ležet přímo ve složce `com.kkscreenflow.resolve`.
3. Spusť DaVinci Resolve Studio. Pokud už běží, po první instalaci ho restartuj. Plugin otevřeš přes **Workspace → Workflow Integrations → Kk Screenflow**.

| Systém | Cílová složka |
| --- | --- |
| macOS | `/Library/Application Support/Blackmagic Design/DaVinci Resolve/Workflow Integration Plugins/com.kkscreenflow.resolve` |
| Windows | `%PROGRAMDATA%\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\com.kkscreenflow.resolve` |

Pro přístup k Media Poolu potřebuje plugin soubor `WorkflowIntegration.node`. Hledá ho vedle `main.js` a ve vzorovém pluginu `Developer/Workflow Integrations/Examples/SamplePlugin/` v instalaci Resolve Studio. Použij modul odpovídající verzi Resolve a architektuře počítače.

## První videonávod

1. V Resolve otevři projekt a přidej záznam obrazovky do **Media Poolu**.
2. V Kk Screenflow zvol **Nový projekt**, vyber nadřazenou složku a zadej název. Tlačítkem **Klip** vyber záznam z Media Poolu.
3. V náhledu najdi příslušný snímek a přidej událost. Můžeš zvýraznit kliknutí, přiblížit část obrazu, zpomalit nebo zmrazit záběr a přidat voiceover.
4. Pro vícejazyčný komentář nastav v projektu jazyky a hlasy. V okně **Překlady a voiceovery** zkontroluj texty, připrav překlady a vygeneruj nahrávky. Po úpravě textu můžeš přegenerovat jen změněné nahrávky.
5. Zvol **Vytvořit časovou osu**. Vyber samostatnou osu pro každý jazyk, společný obraz s jazykovými zvukovými stopami nebo hlavní video a samostatné zvukové osy. Výsledek můžeš dál upravovat v Resolve.

Projekt se ukládá do zvolené složky. Při dalším otevření vyber složku obsahující `project.json`. Zdrojové video zůstává na původním místě.

## Volitelné funkce AI

V **Nastavení → Poskytovatelé AI** ulož vlastní API klíč pro OpenAI, Google nebo ElevenLabs. V části **Modely AI** vyber modely a hlasy. Při použití AI se údaje potřebné pro danou operaci odesílají zvolenému poskytovateli. Ten může použití účtovat.

Při korektuře a překladu uvidíš název modelu i úroveň přemýšlení. Při generování hlasu se zobrazuje model právě zpracovávané nahrávky. Vlevo od lišty je procento dokončení, vpravo uplynulý čas celé dávky ve formátu `MM:SS`.

## Vývoj

Pro sestavení potřebuješ Node.js 20 nebo novější a npm. V kořeni projektu spusť následující příkazy.

```sh
npm ci
npm run build
npm test
node skills/publish-resolve-plugin/scripts/publish.cjs --dry-run
```

Zdrojové komponenty Svelte a jazykové slovníky najdeš v [`ui/`](ui/). Sestavení zapíše výsledné soubory do [`src/`](src/). Hlavní proces Electronu je v [`src/main.js`](src/main.js) a [`src/main/`](src/main/). Poslední příkaz zkontroluje balíček a vypíše instalační cestu bez zápisu.

Další informace najdeš v [návodu k lokálnímu nasazení](specification.md#lokální-nasazení-z-projektu), [testech](tests/) a [licencích přibalených závislostí](src/THIRD_PARTY_NOTICES.txt).
