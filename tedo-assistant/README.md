# tedo-assistant (notes développeur)

Assistant local de pré-inscription telc sur https://tedo.app. Il remplit les étapes 1 à 4 et s'arrête au récapitulatif. Il ne clique jamais sur la confirmation finale ni sur le paiement.

- `server.js` : serveur local (127.0.0.1:3737) qui sert l'interface (`ui/`), une API et le site de démo (`/mock/`).
- `src/bot.js` : robot Playwright écrit d'après le code réel de tedo.app (bundle Angular, déc. 2026). Il surveille `GET https://api.tedo.app/web-api/open-sessions` (et `upcoming-sessions` pour `registrationOpenAt`), ouvre `/registration/<id>?level=..&type=..` et remplit les étapes exam → email (sautée si connectée) → info → documents → review, via les identifiants réels (#phoneNumber, #birthDate, #country, #birthCountry, #passportNumber, #passportExpDate, #birthCertIssueDate, #previous-exam-date, #previous-exam-id, #consent-regulations…). Il démarre aussi si l'utilisatrice clique elle-même sur une session.
- `src/gmail.js` : lecture IMAP optionnelle du code de vérification, avec un mot de passe d'application Google.
- `mock/index.html` : copie fidèle du formulaire actuel (mêmes identifiants, liste de pays, champ de code unique, 4 cases, bouton « Payer … et m'inscrire »).
- `test/mock-test.js` : test de bout en bout (`npm test`).

Si TEDO met à jour son site, il faut revérifier les identifiants : télécharger `main-*.js` et les `chunk-*.js`, puis chercher `formControlName`.

Livraison : zipper le dossier **sans** `node_modules/` ni `data/config.json` / `data/docs/*.pdf`. La cliente lance ensuite `Installer.bat`, puis `Lancer.bat`.
