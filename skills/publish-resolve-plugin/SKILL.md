---
name: publish-resolve-plugin
description: Zkontroluje a lokálně nasadí aktuální obsah src projektu Kk Screenflow do Workflow Integration Plugins v DaVinci Resolve Studio. Použij při žádosti o instalaci nebo aktualizaci pluginu na tomto počítači, případně o ověření připravenosti k nasazení.
---

# Lokální nasazení Kk Screenflow

1. Pracuj v projektu, který obsahuje `specification.md` a `src/manifest.xml` s ID `com.kkscreenflow.resolve`. Projdi aktuální změny, v Gitu také nové soubory v `ui/` a `src/`, a ověř chování přiměřeně rozsahu změny. Pokud se změnilo `ui/`, číslo verze v `src/package.json` nebo vývojářské závislosti, spusť `npm run build` (nejprve `npm ci`, pokud závislosti chybí nebo se změnil zámek). Ověř soubory `src/renderer.js`, `src/renderer.css`, `src/frame-index.cjs`, `src/websocket.cjs` a `src/THIRD_PARTY_NOTICES.txt`. Sestavení zapíše číslo verze a čas do výsledného rozhraní. `src/` je celý instalační balíček se sestaveným Svelte a relativními odkazy z `index.html`.
2. Z kořene projektu spusť `node skills/publish-resolve-plugin/scripts/publish.cjs --dry-run`. Skript zkontroluje vstupní soubory, zpracuje kořen pro aktuální OS a vypíše přesný cíl. K ověření kopie použij `--stage <nový adresář uvnitř systémového adresáře pro dočasné soubory>`. Pokyny pro první instalaci a umístění vývojářského vzorku jsou v `specification.md`.
3. Pokud uživatel požádal o provedení lokálního nasazení a kontroly prošly, spusť stejný skript s `--install`. Skript pracuje s jedinou složkou pluginu, připraví a ověří úplnou kopii před výměnou a při selhání výměny obnoví předchozí složku. Při blokovaném zápisu dodrž pravidla prostředí pro oprávnění. Má-li instalaci provést uživatel, předej příkaz a cestu.
4. Sděl skutečný výsledek, cílovou cestu a ověření, která proběhla. Pro změny rozhraní může uživatel použít ikonu pro opětovné načtení ve Správci projektů. Pro změny hlavního procesu doporuč zavřít a znovu otevřít plugin přes `Workspace → Workflow Integrations → Kk Screenflow`. Při první registraci nebo změně položky v nabídce je potřeba restart Resolve. Spuštění a ukončení Resolve ponech uživateli, pokud o ně výslovně nepožádal.
