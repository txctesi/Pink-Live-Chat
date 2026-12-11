# Pink Chat Overlay

Aplicație Windows care îți arată **chatul tău de live** de pe **TikTok, YouTube, Twitch și Kick**, într-un singur flux, peste jocuri și aplicații full screen. Seamănă cu chatul din XSplit:

```
[TikTok]  Pink Family   salut din TikTok ✨
[YouTube] Ana           ce melodie e asta?
[Twitch]  PinkFan       💜
```

- Pornește singură când intri live pe oricare cont și dispare când termini. Cât timp nu ești live, nu apare nimic pe ecran.
- Vezi **doar chatul conturilor tale**. Un cont apare în aplicație numai după ce dovedești că e al tău.
- Implicit, overlay-ul e **ascuns de la captură**: tu îl vezi, dar OBS, XSplit și Live Studio nu îl prind pe stream. Se poate dezactiva din setări.
- Click-urile trec prin overlay, deci nu te încurcă în joc.
- **Bara de vieweri**, opțională, în dreapta sus: logo-ul fiecărei platforme pe care ești live și numărul de vieweri.
- **Alerte de cadouri** în centrul ecranului, pentru TikTok, Twitch și Kick. Durata și mărimea se aleg din setări. Cadourile trimise unul după altul de același om se adună într-o singură alertă („Rose ×10”).

## Pentru utilizatori

1. Instalează `Pink-Chat-Overlay-Setup-x.y.z.exe` sau dezarhivează varianta portabilă `Pink-Chat-Overlay-x.y.z-win-x64.zip` (la fel ca Pinkie Studio) și pornește `Pink Chat Overlay.exe`. Dacă Windows afișează SmartScreen la prima pornire a unui fișier descărcat, apasă **More info → Run anyway**.
2. Se deschide fereastra de setări. La **Adaugă un cont**:
   - **Twitch / Kick**: apeși **Conectează**, te loghezi în browser și aprobi. Aplicația primește doar numele contului, iar accesul se revocă imediat.
   - **YouTube / TikTok**: scrii canalul sau username-ul și apeși **Generează cod**. Pui codul `PINK-XXXXXX` în descrierea canalului YouTube sau în bio-ul TikTok, salvezi și apeși **Verifică**. După verificare poți șterge codul.
3. Apasă **Mesaje de test** ca să vezi cum arată overlay-ul.
4. Ca să muți chatul, alerta și bara de vieweri, apasă **Ctrl+Alt+P** (sau **Mută ferestrele** în setări). Toate devin mutabile deodată: le tragi unde vrei, apoi apeși **Gata** sau Esc. Pozițiile se păstrează; **Poziții implicite** le readuce la locul de start. Dimensiunea, transparența, mărimea textului, câte mesaje se văd și cât stau le setezi din fereastra de setări.
5. **Ctrl+Alt+O** pornește sau oprește overlay-ul. Combinațiile de taste se pot schimba din setări.

Aplicația stă în tray, lângă ceas. Click pe iconiță deschide setările, iar click dreapta deschide meniul (inclusiv **Ieșire**).

**Jocurile** trebuie să ruleze în **Borderless / Windowed Fullscreen**. Peste un joc în fullscreen exclusiv nu poate apărea nicio fereastră. XSplit reușește prin injectare în joc, ceea ce declanșează anti-cheat-ul (Easy Anti-Cheat, BattlEye), de aceea aplicația nu face asta.

## Cum funcționează

```
aplicația ──(token instalare)──► pinkie.ro/bot/overlay/api   cine e live? (doar conturile verificate)
aplicația ──────────────────────► platformele                chatul, citit direct
```

| Platformă | Chat | Observații |
|---|---|---|
| Twitch | IRC WebSocket, citire anonimă | fără token |
| Kick | WebSocket-ul public Pusher folosit de kick.com | ID-ul camerei de chat vine din `kick.com/api/v2/channels/<slug>`. Cheia Pusher o cere automat de la Kick (`web.kick.com/api/v1/realtime/connection`), cum face și kick.com; în **Avansat** poți pune una manual |
| YouTube | pagina `live_chat` + `youtubei/get_live_chat`, ca în browser | fără cotă API, view „Live chat” (nefiltrat) |
| TikTok | [TikTok-Live-Connector](https://github.com/zerodytrash/TikTok-Live-Connector) 2.5.0 | semnare prin Euler Stream, nivelul gratuit. Limitele se aplică pe IP, deci fiecare user le are pe ale lui. La limită, reîncearcă după 5 minute |

Serverul (Pink Live Bot) verifică statusul live o dată la 30 de secunde, cu cache comun pentru toți userii. Un live se consideră încheiat după 2 verificări „offline” la rând, ca să nu se închidă chatul la o sughițare a stream-ului.

**Alerte și vieweri:**

| Platformă | Alerte | Vieweri |
|---|---|---|
| TikTok | cadouri, cu poza și numele cadoului. Streak-urile se numără cumulat | în timp real, din conexiunea de chat |
| Twitch | bits (cu GIF-ul de cheer), abonamente, abonamente cadou („×5”, numărate o singură dată) | de la server, la 30 de secunde |
| Kick | abonamente, abonamente cadou, cadouri Kicks | de la server, la 30 de secunde |
| YouTube | — | de la server, la 30 de secunde |

Pentru Kick, numele evenimentelor de cadouri (Kicks) nu sunt documentate public, așa că trebuie confirmate pe un live real.

**Iconițele platformelor:** la prima pornire se descarcă iconița servită de fiecare platformă, la fel ca în bot. Dacă vrei logo-urile oficiale din kit-urile de brand, pune `twitch.png`, `youtube.png`, `kick.png` și `tiktok.png` în `%APPDATA%\Pink Chat Overlay\icons\`.

**Date locale** (`%APPDATA%\Pink Chat Overlay\`):
- `settings.json` conține setările;
- `install.bin` conține tokenul instalării, criptat cu DPAPI prin Electron `safeStorage`.

Aplicația nu salvează mesajele din chat.

## Pentru dezvoltare

Ai nevoie de Node.js 22+ pe Windows.

```bash
npm install
npm test          # parsere, setări, logica de pornire/oprire a chaturilor
npm start         # rulează aplicația
npm run dist      # în dist/: installer NSIS + arhivă portabilă .zip
npm run dist:zip  # doar arhiva portabilă
```

```
src/main/main.mjs            ferestre, tray, taste, polling server, IPC
src/main/server-api.mjs      client pentru pinkie.ro/bot/overlay/api
src/main/settings-store.mjs  setări (validate) + token criptat
src/main/icons.mjs           iconițele platformelor
src/main/chat/manager.mjs    câte un chat pentru fiecare cont live
src/main/chat/{twitch,kick,youtube,tiktok}.mjs
src/main/chat/parse.mjs      parsere pure (testate)
src/preload/*.cjs            punte minimă, cu contextIsolation + sandbox
src/renderer/                overlay + setări (HTML/CSS/JS, CSP strict, doar textContent)
```

**Fără Windows la îndemână:** urcă proiectul pe GitHub. Workflow-ul din `.github/workflows/build.yml` construiește installerul și arhiva portabilă pe un runner Windows: le găsești la **Actions → rularea respectivă → Artifacts**. Pentru un tag `v1.0.0` apar și ca GitHub Release, deci repo-ul public acoperă și cerința AGPL de a publica sursa.

Serverul e modulul `overlay.py` din Pink Live Bot. Instrucțiunile de configurare sunt în README-ul botului.

## Licență

**GNU AGPL-3.0**, pentru că aplicația include TikTok-Live-Connector (AGPL-3.0). Când distribui aplicația, trebuie să publici și codul sursă, de exemplu pe GitHub. Pune linkul repo-ului în `package.json` → `repository.url`, iar fereastra de setări va afișa automat linkul **Codul sursă**.

Twitch, YouTube, Kick și TikTok sunt mărci ale deținătorilor lor. Aplicația nu e afiliată acestor platforme.
