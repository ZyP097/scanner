# Ce se câștigă de fapt pe Arbitrum

Măsurat pe 29 decembrie 2026, din datele publice ale rețelei. Sunt câștigurile altora, nu o promisiune pentru acest bot.

## Pe scurt

- **Toți boții de arbitraj la un loc** au păstrat 2.049 $ pe zi în medie, 1.624 $ în ziua mediană, după gas și oferte. Sunt circa 270 de operatori; primii 10 iau 61%, iar jumătate dintre ei câștigă sub 0,10 $ pe zi.
- **Pe tokenurile și DEX-urile acestui bot**, plafonul este mic: cine ar fi luat *toate* diferențele peste pragul nostru de 0,50 $ ar fi rămas cu 6 $ în ziua mediană și cu 679 $ în cea mai agitată zi.
- **Hotărăște viteza.** Din cele 80 de diferențe peste prag, 79 au fost luate în același bloc sau în următorul, adică în cel mult o jumătate de secundă. Un server obișnuit nu ajunge la ele.
- **Lichidările Aave** au mișcat mult mai mult, dar numai în zilele de prăbușire: circa 490.000 $ pentru toți lichidatorii, aproape tot între 3 și 5 decembrie. În restul lunii, aproape nimic.

## Arbitrajul: 11 zile întregi

| Zi | Tranzacții | Câștig brut | Oferte pentru ordine | Rămas după gas și oferte | Pe fondurile noastre | Peste pragul nostru |
| --- | --- | --- | --- | --- | --- | --- |
| 25 noiembrie | 9.861 | 797 $ | 364 $ | 301 $ | 21 $ | 4 diferențe, 11 $ |
| 29 noiembrie | 7.681 | 2.888 $ | 1.165 $ | 1.624 $ | 10 $ | 1 diferență, 1 $ |
| 3 decembrie | 28.640 | 11.634 $ | 2.656 $ | 8.589 $ | 902 $ | 48 de diferențe, 679 $ |
| 7 decembrie | 13.634 | 1.445 $ | 401 $ | 896 $ | 21 $ | 11 diferențe, 14 $ |
| 11 decembrie | 8.858 | 2.512 $ | 761 $ | 1.650 $ | 6 $ | 1 diferență, 2 $ |
| 15 decembrie | 11.035 | 3.415 $ | 1.214 $ | 2.088 $ | 23 $ | 3 diferențe, 8 $ |
| 17 decembrie | 13.831 | 2.890 $ | 578 $ | 2.156 $ | 24 $ | 4 diferențe, 6 $ |
| 20 decembrie | 7.302 | 2.960 $ | 598 $ | 2.264 $ | 83 $ | 4 diferențe, 69 $ |
| 23 decembrie | 8.643 | 1.850 $ | 525 $ | 1.231 $ | 4 $ | 1 diferență, 2 $ |
| 26 decembrie | 3.826 | 1.458 $ | 352 $ | 1.059 $ | 5 $ | 1 diferență, 2 $ |
| 28 decembrie | 6.444 | 1.413 $ | 653 $ | 684 $ | 9 $ | 2 diferențe, 5 $ |

„Peste pragul nostru” înseamnă diferențe pe care motorul le-ar fi acceptat: cel puțin 0,50 $ după comisionul Aave, gas și oferta plătită de câștigător.

Jumătate dintre arbitraje au un câștig brut sub 2 cenți. Tranzacțiile eșuate ale boților ar mai scădea circa 190 $ pe zi din total; această cifră vine dintr-un eșantion mic.

### Cât oferă câștigătorii

La diferențele cu câștig brut peste 1 $, pe toate DEX-urile (2.447 de tranzacții):

| Dacă oferi din câștig | Ai fi depășit oferta a |
| --- | --- |
| 10% | 55% dintre câștigători |
| 30% | 62% |
| 50% (implicit la noi) | 74% |
| 70% | 83% |
| 90% | 93% |

Oferta nu ajunge singură. Multe diferențe au fost luate de tranzacții așezate imediat după cea care a mutat prețul, cu o ofertă aproape zero. Cei care concurează direct dau cam jumătate din câștig.

## Împrumutul fără comision

Uniswap V4 și Morpho împrumută fără comision; Aave cere 0,05%. În 77 de minute alese din cele mai agitate ore ale săptămânii, fără comision ar fi fost 173 de diferențe peste gas, adică 15 $ în total; cu Aave ar fi fost 73, adică 7 $ în total. Cele care au ținut cel puțin o secundă valorau 0,89 $ fără comision și 0,25 $ cu Aave. În 101 minute obișnuite: 0,52 $ și 0,13 $.

Schimbarea ar costa contracte noi și un audit nou, deci nu am făcut-o. Prototipul testat este pe ramura `cercetare-comision`.

## Alte tokenuri și DEX-uri

Am căutat și în afara listei noastre: 74 de minute de scanare, pe cel mult 813 fonduri și 136 de tokenuri, plus reconstruirea arbitrajelor din 48 de ore (13.618 tranzacții).

- Scanarea a găsit 4 diferențe peste gas, de 2 cenți cu totul. Toate dispăruseră la prima verificare, după un sfert de secundă.
- În cele 48 de ore, diferențele care ar fi putut sta deschise peste 3 secunde au adunat cel mult 0,25 $ pe oră, pentru toată rețeaua.
- DEX-urile pe care nu le urmărim (Uniswap V4, Metric, Aero, Fluid) au volum mare, dar și aceeași concurență.

De aceea nu am adăugat nimic în listă.

## Lichidările Aave V3

Când garanția cuiva nu mai acoperă împrumutul, oricine îi poate plăti o parte din datorie și primește garanție cu un bonus, de obicei 5–10%.

| | 29 noiembrie – 28 decembrie |
| --- | --- |
| Lichidări | 5.613, pentru datorii de 20,3 milioane $ |
| Câștigul tuturor lichidatorilor | circa 694.000 $ la prețurile oracolului, circa 490.000 $ după schimbul garanției (estimat) |
| Din care între 3 și 5 decembrie | peste 99,9% |
| Ziua mediană | 0,42 $, pentru toți la un loc |
| Primii 3 operatori | 42% |

Aici un bot mai lent a avut timp, spre deosebire de arbitraj:

| Lichidări încă deschise după | Număr | Valoare după schimbul garanției | Operatori | Operatorul median, la prețul oracolului |
| --- | --- | --- | --- | --- |
| 2 secunde | 2.515 | circa 133.000 $ | 40 | 25 $ |
| 4–5 secunde | 1.874 | circa 50.000 $ | 34 | 12 $ |

Primii trei au luat aproape două treimi din fiecare rând. Toate sunt din 3–5 decembrie, [cel mai mare val de lichidări din istoria Aave](https://governance.aave.com/t/market-report-aave-during-the-4-5-december-crash/26674). În cele aproape cinci luni dinainte, între 7 iulie și 28 noiembrie, au fost 1.593 de lichidări, pentru datorii de circa 4 milioane $ cu totul (estimat).

Botul de față nu face lichidări.

## Ce înseamnă pentru bot

- Pe un server obișnuit, așteptarea realistă de la arbitrajul de pe aceste fonduri este aproape zero. Motorul rămâne util ca simulator și ca bază pentru altceva.
- Mai multe tokenuri sau DEX-uri nu rezolvă problema vitezei: pe toată rețeaua, 92% din câștig se ia în același bloc sau în următorul.
- Analizatorul numără acum numai diferențele care acoperă gasul. Înainte le număra și pe cele de sub un cent, care rămân deschise secunde întregi fiindcă nu le vrea nimeni, și ar fi crezut că are șanse de peste 80%.
- Singurul loc unde s-a găsit timp pentru un bot mai lent sunt lichidările din zilele de prăbușire. Sunt rare, iar cei mai mulți participanți au rămas cu zeci de dolari.
- Un audit extern costă de obicei mii de dolari. Cifrele de mai sus nu îl acoperă.

## Cum am măsurat

- **Arbitrajul:** toate evenimentele de schimb din 11 zile complete (UTC), fondurile DEX-urilor recunoscute. S-au păstrat tranzacțiile care trec prin cel puțin două fonduri și se întorc la tokenul de pornire. Gasul și oferta vin din confirmările tranzacțiilor. Câștigul nu depășește niciodată ce au pierdut fondurile. Am refăcut totalurile separat și am verificat de mână trei tranzacții în explorator.
- **Lichidările:** toate evenimentele de lichidare Aave V3 din 30 de zile, cu prețurile oracolului din blocul respectiv. „Deschisă după N secunde” înseamnă că poziția era deja lichidabilă cu atâta timp înainte să o ia cineva.
- **Vechimea unei diferențe** se socotește de la ultima schimbare a oricărui fond folosit. Fondurile cu preț dat de un oracol nu se pot data așa și sunt lăsate deoparte; ele au 27% din tranzacții.

## Ce nu știm

- Dacă luna aceasta seamănă cu următoarele. O singură zi, 3 decembrie, a adus 38% din câștigul celor 11.
- Cine sunt operatorii. Contractele au fost grupate după expeditorul comun.
- Câte arbitraje lipsesc: posibil până la 10% din număr.

Scripturile sunt pe ramurile [`cercetare-licitatie`](https://github.com/ZyP097/scanner/tree/cercetare-licitatie/cercetare), [`cercetare-lichidari`](https://github.com/ZyP097/scanner/tree/cercetare-lichidari/cercetare), [`cercetare-comision`](https://github.com/ZyP097/scanner/tree/cercetare-comision/cercetare) și [`cercetare-tokenuri`](https://github.com/ZyP097/scanner/tree/cercetare-tokenuri/cercetare).
