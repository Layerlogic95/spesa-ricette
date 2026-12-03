# Spesa Ricette

Scegli il supermercato svizzero e quanti pasti ti servono: l'app crea le ricette con i prodotti di quel negozio e la lista della spesa con il totale.

- **Add-on Home Assistant** (cartella `spesa_ricette`): server con raccolta prodotti e ricette, porta 8095.
- **App Android** (cartella `android`): scaricala da [Releases](../../releases/latest/download/SpesaRicette.apk).

## Installazione in Home Assistant
1. Impostazioni → Componenti aggiuntivi → Store → menu ⋮ → **Repository** → aggiungi `https://github.com/Layerlogic95/spesa-ricette`
2. Cerca **Spesa Ricette** → Installa.
3. Scheda Configurazione: imposta `access_code` (e se vuoi `anthropic_api_key`) → Salva → Avvia.
4. Apri `http://IP-DI-HOME-ASSISTANT:8095`.
