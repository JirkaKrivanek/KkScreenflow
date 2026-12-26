# Pravidla projektu Kk Screenflow

## Spolupráce

- Před zahájením implementace každého úkolu zkontroluj stav Gitu ve všech worktrees, místní větve a jejich vztah k cílové větvi i případné odložené změny ve stashi. Ověř, že žádný worktree nemá necommitnuté změny včetně nesledovaných souborů a že žádná vedlejší větev neobsahuje commity chybějící v cílové větvi. Pokud najdeš změny mimo cílovou větev nebo stav nemůžeš ověřit, popiš nález uživateli před implementací a dohodni s ním postup. Uveď také případný rozdíl cílové větve vůči jejímu upstreamu.
- Po dokončení a ověření změn se před závěrečnou odpovědí interaktivně zeptej, zda máš pro změny z daného úkolu vytvořit commit, pokud už uživatel o commitu nerozhodl. Neukončuj tah, dokud uživatel výslovně neodpoví. Commit vytvoř pouze s jeho výslovným souhlasem.
- Po dokončení každého úkolu v tomto projektu před závěrečnou odpovědí ověř aktuální kód a lokálně nasaď plugin do DaVinci Resolve Studio podle skillu `publish-resolve-plugin`. Ověř, že nainstalovaná kopie odpovídá ověřenému balíčku.
- V závěrečné odpovědi vždy uveď očekávanou verzi pluginu v Resolve a konkrétní postup, jak ji aktivovat. Podle typu změny popiš opětovné načtení rozhraní, zavření a znovuotevření okna pluginu nebo restart Resolve.
- Při změnách funkcí, ovládání, verze, požadavků, instalace nebo sestavení aktualizuj anglický `README.md`. Před zveřejněním na GitHubu ověř odkazy a shodu popisu s publikovanou verzí. Změny README zveřejni společně s odpovídajícími změnami projektu.
- Když chybí informace, kterou potřebuješ k rozhodnutí, zeptej se uživatele interaktivně. Popiš, na co se ptáš, proč na odpovědi záleží a jak se podle ní práce změní.
- Máš-li více otázek, pokládej je interaktivně po jedné. Vyčkej na výslovnou odpověď, než položíš další nebo provedeš práci, která na ní závisí.

## Architektura a rozhraní

- Kód pluginu čleň do samostatných modulů podle odpovědnosti. Každý modul má jasně vymezenou roli.
- Čleň rozhraní po funkcích. Svelte komponenty vykreslují obrazovky. Stav a logika obrazovky patří do jejího modulu. Opakovaně použitelné ovládací prvky sdílejí komponenty a styly.
- Hlavní proces Electronu spravuje okna, systémové operace a uložené uživatelské nastavení. `preload` vystavuje rozhraní potřebné pro konkrétní funkce. Renderer běží s izolovaným kontextem, v sandboxu a bez přístupu k Node.js.
- Texty rozhraní čti z jazykových slovníků. Jazyk a vzhled spravuj ve sdíleném reaktivním stavu, aby se změny projevily ihned v otevřeném okně.
- Používej společné proměnné a ovládací prvky z `ui/theme.css` v tmavém i světlém režimu. Stav ovládacích prvků vyjadřuj i textem, ikonou nebo obrysem. Návrhové reference jsou ve složce `design/`.
- U všech editačních polí při fokusu pouze jemně zvýrazni stávající okraj společným stylem z `ui/theme.css`. Kolem pole nepřidávej vnější rámeček.
- Rozložení definuj podle účelu obrazovky. Správce projektů má na velkých monitorech omezenou šířku, zatímco pracovní plochy s časovou osou, náhledem a inspektorem mohou využít celou šířku okna.
- Vytvářej UI stavebnicově. Komponenty přijímají obsah, stav a akce od nadřazené obrazovky. Obsah a obal musí jít použít samostatně, aby například vlastnosti objektu šly vykreslit v inspektoru i v kontextovém popupu.
- Chyby operací hlásí společné oznámení v pravém dolním rohu nad obrazovkou i dialogy. Závažné chyby a oznámení s rozhodnutím zůstávají do zavření. Drobné a snadno opakovatelné chyby mohou zmizet po časovém limitu. Stav validace patří k příslušnému poli nebo položce.
- Pro aplikační dialogy používej společnou komponentu uvnitř okna Electronu. Systémové pickery a další nativní systémové výzvy mohou využít rozhraní operačního systému.
- Zavírací křížek patří vždy do pravého horního rohu hlavičky aplikačního dialogu.
- Při návrhu každého dialogu se interaktivně zeptej, zda má jít zavřít kliknutím na ztmavené okolí a co má kliknutí udělat. Doporučenou volbu vysvětli podle povahy dialogu a dopadu na případný rozpracovaný vstup.
- Jako výchozí návrh doporuč u prostého oznámení kliknutím mimo provést OK. U formulářů a potvrzení doporuč kliknutí ignorovat. Pokud uživatel zavření povolí, doporuč Storno nebo Ne. Kliknutí mimo dialog nikdy nepotvrzuje akci se změnou dat.
- Průběhové dialogy ignorují kliknutí mimo rám i klávesu Escape. Zavírá je volající po skončení operace. Volající může dodat tlačítko pro přerušení s vlastním popiskem a akcí.
