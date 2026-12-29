# Politica de actualizare a contractelor

**Contractele nu au proxy și nu pot fi modificate după publicare.** Codul auditat este codul care rulează, pentru totdeauna. Nimeni, nici administratorul, nu îl poate înlocui la aceeași adresă.

Un proxy ar fi adăugat un drept foarte periculos (cine îl controlează poate schimba totul) pentru un avantaj mic: contractul nu ține bani între tranzacții și nu are utilizatori care să depindă de adresa lui.

## Ce se poate schimba fără o versiune nouă

Numai de administrator: limitele, listele de tokenuri și adaptoare, destinația profitului, rolurile, oprirea și pornirea. Maximele din cod (slippage 2%, abatere 10%, 5 schimburi, termen de 10 minute) nu se pot depăși.

Administratorul se schimbă în doi pași, la cel puțin 48 de ore distanță.

## Un DEX nou sau un router nou

Se scrie și se publică un adaptor nou, se testează pe fork, se auditează și se aprobă cu `approveAdapter`. Contractul principal rămâne același. Adaptorul vechi se scoate cu `revokeAdapter`.

## O versiune nouă a contractului principal

1. Codul nou trece prin toate testele, analiza statică și auditul extern.
2. Se oprește LIVE din dashboard, apoi contractul vechi, cu `pause()`.
3. Se publică și se configurează contractul nou, care pornește oprit.
4. Se schimbă `CONTRACT_ADDRESS`, `AUDIT_REPORT_URL` și `AUDIT_CODEHASH` pe server.
5. Se retrage rolul de executor din contractul vechi, cu `revokeRole`, și se verifică dacă a rămas vreun token în el.
6. Se reia activarea din [LANSARE.md](LANSARE.md), de la prima verificare.

Contractul vechi rămâne oprit și poate fi consultat în istoric.
