INFINITY MANAGER v3
1. Avvia con doppio clic su "avvia_gestionale.bat" oppure: python avvia_server_lan.py (serve sempre il server: i file aperti col doppio clic non funzionano). L’indirizzo predefinito è http://localhost:8081.
2. Al primo avvio il terminale mostra una sola volta i PIN di admin, cassa1, sala1, eventi. Annotali.
3. Apri http://localhost:8080 , accedi al Backoffice, apri i QR Tavoli e stampali.
4. Gli scontrini (riepiloghi non fiscali) sono nella cartella "scontrini".
- Non condividere credenziali.db e secret.key. Se cancelli secret.key vanno ristampati i QR.
- PIN persi: cancella credenziali.db e riavvia (gli operatori aggiunti vanno ricreati).

QR e iPhone/Safari
- Il telefono deve essere collegato alla stessa rete Wi-Fi del PC.
- Nel pannello QR viene mostrato il link LAN corretto, ad esempio http://192.168.x.x:8081/.
- Non usare localhost dal telefono: localhost indica il telefono stesso.
- Se Safari non apre il link, controlla che la rete non sia una rete ospiti/isolate e consenti Python alla rete privata di Windows sulla porta 8081.
- Il menu QR è servito via HTTP LAN e non richiede installazione o app: Safari lo apre direttamente dalla fotocamera.

Email dipendenti
- L’indirizzo viene controllato nel formato e verificando che il dominio sia raggiungibile.
- Dopo la creazione viene generato un link personale valido 24 ore; il dipendente imposta il proprio PIN dalla pagina di attivazione.
- Il link è monouso e nel database viene salvato solo l’hash del token e, dopo l’attivazione, l’hash del PIN.
- Senza un provider SMTP/SMS configurato il gestionale copia il link e apre una mail precompilata: l’Admin deve premere Invia.
- Per l’invio automatico occorre configurare un provider reale e una URL pubblica HTTPS con `INFINITY_PUBLIC_URL`.
