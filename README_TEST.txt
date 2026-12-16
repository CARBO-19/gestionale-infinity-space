INFINITY MANAGER v3
1. Avvia:  python avvia_server_lan.py   (serve sempre il server: i file aperti col doppio clic non funzionano)
2. Al primo avvio il terminale mostra una sola volta i PIN di admin, cassa1, sala1, eventi. Annotali.
3. Apri http://localhost:8080 , accedi al Backoffice, apri i QR Tavoli e stampali.
4. Gli scontrini (riepiloghi non fiscali) sono nella cartella "scontrini".
- Non condividere credenziali.db e secret.key. Se cancelli secret.key vanno ristampati i QR.
- PIN persi: cancella credenziali.db e riavvia (gli operatori aggiunti vanno ricreati).
