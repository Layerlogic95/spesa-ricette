# Spesa Ricette

App separata dall'app Casa: ha una porta sua (**8095**) e non compare nella barra laterale di Home Assistant.

## Aprire l'app
- Dal telefono a casa: `http://IP-DI-HOME-ASSISTANT:8095`
- Fuori casa con Tailscale: `http://IP-TAILSCALE-DI-HOME-ASSISTANT:8095`
- App Android: scarica `SpesaRicette.apk` dalla pagina Releases del repository.

## Opzioni
| Opzione | A cosa serve |
|---|---|
| `anthropic_api_key` | Chiave API di Claude (console.anthropic.com). Senza chiave l'app usa 18 ricette di riserva. Ogni generazione costa pochi centesimi. |
| `model` | Modello Claude. `claude-haiku-5-5` è il più economico. |
| `access_code` | Codice chiesto dall'app al primo accesso. Consigliato. |
| `update_hour` | Ora del giorno in cui aggiornare i prodotti (0-23). |
| `migros` | Legge prodotti e prezzi da migros.ch. |
| `openfoodfacts` | Legge i prodotti di tutte le catene da Open Food Facts (senza prezzi). |
| `max_off_pages` | Pagine da 100 prodotti per catena da Open Food Facts. |

## Da dove arrivano i dati
- **Migros**: dal sito migros.ch, con i prezzi. Non è un'API ufficiale: se Migros la cambia, la raccolta può smettere di funzionare (l'app continua con gli ultimi dati).
- **Coop, Denner, Aldi, Lidl, Volg**: nomi e marche dei prodotti da Open Food Facts, banca dati aperta e compilata dagli utenti. Prezzi stimati.
- La prima raccolta parte 20 secondi dopo l'avvio e dura circa 15-20 minuti.
