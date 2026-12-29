# Ghidul dashboardului

Dashboardul are șase secțiuni. Pe iPad culcat și pe calculator meniul este în stânga; pe telefon și pe iPad în picioare, jos.

Eticheta violet de sus arată modul: **Simulare**, **Test pe rețea locală** sau, cu verde-albastru, **Live**. Tot ce poartă eticheta „simulare” este o estimare, nu bani câștigați.

## Acum

**Rigla** arată ce rămâne din cea mai bună diferență de preț, cost după cost: diferența, comisionul Aave, gasul, oferta pentru ordine și rezultatul. Linia albă este zero. Dacă ultima bară este la stânga ei, traseul ar fi pierdut bani.

**Bani reali** arată numai tranzacțiile live confirmate. **Starea sistemului** arată fiecare serviciu. „Strânge date” la analizatorul AI este normal la început.

## Piață

Traseele cele mai aproape de câștig, calculate cu schimburi reale pe starea rețelei. Atinge un rând pentru rigla lui și pentru toate detaliile.

| Coloană | Înțeles |
| --- | --- |
| Diferență | Cât rămâne după taxele DEX, ca procent din sumă |
| Impact | Cât strică prețul schimbul nostru |
| Lichiditate | Banii din cel mai mic fond de pe traseu |
| Net estimat | După toate costurile |
| Stare | „Sub cost”, „Câștig prea mic” sau „Peste prag” (pragul este „Profit net minim” din Setări) |

## Profit

**Realizat** înseamnă tranzacții live confirmate în rețea, cu banii regăsiți în soldul trezoreriei. Simulările au secțiunea lor și nu se adună niciodată la realizat.

Graficul **Cât lipsește până la profit** arată, minut cu minut, rezultatul celui mai bun traseu. Sub linia „prag 0” nu a existat nicio ocazie. Orice grafic se poate citi și ca tabel.

## Istoric

Sus, tranzacțiile trimise în rețea, cu hash și link către Arbiscan. Jos, oportunitățile analizate: atinge una ca să vezi de ce a fost respinsă și fiecare pas parcurs.

## AI

Analizatorul învață numai din diferențele de preț pe care le vede motorul și care acoperă comisionul Aave și gasul: când apar și cât țin. Trece prin trei stări:

- **Strânge date**: sub 20 de observații, nu estimează nimic.
- **Frecvențe observate**: spune câte diferențe asemănătoare au rezistat, cu limitele de încredere.
- **Model activ**: de la 200 de observații, dacă modelul greșește mai puțin decât media simplă pe date noi.

Nu poate schimba setări, limite sau cod și nu are acces la bani.

## Setări

Fără token vezi totul, dar nu poți schimba nimic. Cu tokenul de administrator (`ADMIN_TOKEN` de pe server) poți schimba limitele, tokenurile și DEX-urile permise, alertele și modul live. Tokenul rămâne numai în memoria paginii: la reîncărcare îl scrii din nou.

**Oferta pentru ordine.** Pe Arbitrum trece primul cine plătește mai mult. „Cât din câștig oferi pentru ordine” este partea din câștigul de peste profitul minim pe care o dă botul ca să fie primul, iar „Oferta maximă pentru o tranzacție” este plafonul ei. O ofertă mai mare câștigă mai des, dar lasă mai puțin. O tranzacție care ajunge a doua se anulează și pierde o mică parte din ea.

Cât timp modul live este pornit, nicio limită nu se poate relaxa: întâi oprești modul live.

**Oprire de urgență** apare și sus, pe orice pagină, cât timp ești administrator. Oprirea rămâne până repornești tu execuția.

> Dashboardul nu cere niciodată cheia portofelului sau fraza de recuperare. Dacă o pagină ți le cere, nu este aceasta.
