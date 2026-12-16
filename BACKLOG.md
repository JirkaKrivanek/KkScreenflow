# Fronta úkolů Kk Screenflow

## Hotovo ve verzi 0.35.0 — rámeček zařízení v projektovém inspektoru a ve výsledné timeline

- Přidat ikonovou záložku **Rámeček** do projektového inspektoru. Záložka používá stávající předvolbu poslední otevřené záložky.
- Nastavení rámečku ukládat s projektem. Přidat šířku a barvu lemu displeje (anglicky *bezel width* a *bezel color*) a dva nezávislé poloměry rohů. Vnější poloměr určuje obrys zařízení, vnitřní poloměr tvar otvoru displeje. Nulový poloměr dává ostré rohy příslušného obrysu. Vnější a vnitřní linka mají každá vlastní barvu a šířku. Při nulové šířce se příslušná linka nevykreslí. Barvy se vybírají v dialogu.
- První jednoduchý vzhled odvodit od stříbrného iPadu Pro 13″ (M4). Použít tenkou stříbrnou vnější linku, širší černý lem, zaoblené vnější i vnitřní rohy a vnitřní linku s nulovou šířkou. Apple uvádí tělo o rozměrech 281,6 × 215,5 × 5,1 mm a displej 2752 × 2064 px při 264 ppi. Výchozí proporce odvodit z poměru těla k displeji. Šířku stříbrné linky a oba poloměry doladit podle vzhledu zařízení. [Technické údaje Apple](https://support.apple.com/en-ie/119891)
- Při generování timeline zmenšit a umístit zdrojové video do otvoru displeje, masku videa řídit vnitřním poloměrem a sestavit rámeček ve Fusion. Zachovat poměr stran zdroje a ověřit umístění videa na výšku i na šířku.
- Kliky převádět ze souřadnic zdrojového videa stejnou transformací jako obraz. Klik a jeho cíl se musejí překrývat i u okrajů displeje a během animovaného zoomu. Zoom aplikovat na složený obraz jako celek, včetně rámečku a obou linek.
- Ověřit výslednou timeline v Resolve na klipech s kliky uprostřed i u rohů a s animovaným přiblížením a oddálením. Porovnat umístění proti původnímu záznamu. Ověřit různé kombinace vnějšího a vnitřního poloměru, nulovou šířku každé linky a projekty vytvořené před přidáním rámečku.
