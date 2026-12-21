# Assistant d'inscription TEDO (telc B1/B2) : guide

L'assistant surveille TEDO et, **dès l'ouverture des inscriptions**, remplit tout le formulaire **en quelques secondes**.
Le **paiement** par carte bancaire est toujours fait **par vous**. Le clic final (« Payer 210 € et m'inscrire ») peut être fait par vous ou par l'assistant (option, voir C).

---

## A. Installation (une fois)

1. Installez **Node.js** (version « LTS ») : https://nodejs.org
2. Installez **Google Chrome**.
3. Dans le dossier `tedo-assistant`, double-cliquez sur **`Installer.bat`**. Attendez le message « Installation terminée ».

## B. Créer votre compte TEDO (une fois, AVANT l'ouverture) : très important

Avec un compte connecté, **le site ne demande plus de code e-mail** pendant l'inscription. Tout devient automatique et beaucoup plus rapide.

1. Double-cliquez sur **`Lancer.bat`**. La page de l'assistant s'ouvre.
2. Cliquez sur **1. Me connecter à mon compte TEDO**. Une fenêtre Chrome s'ouvre sur TEDO.
3. Si vous n'avez pas de compte, cliquez sur **« Créer un compte »**. Sinon, connectez-vous (code reçu par e-mail).
4. Cochez **« Se souvenir de moi »** si la case apparaît.
5. Vérifiez qu'en haut à droite il est écrit **« Mon espace »** et non plus « Connexion ».

Utilisez toujours **ce navigateur ouvert par l'assistant** : c'est lui qui garde votre connexion.

## C. Préparer vos informations (une fois)

Sur la page de l'assistant, remplissez :

- **Mon examen** : B1 ou B2, et Complet / Oral seul / Écrit seul. Pour Oral ou Écrit seul : la date et le numéro de l'examen précédent, plus le relevé de notes.
- **Mes informations** : exactement comme sur votre passeport.
  - Pays **en français**, comme sur le site : `Tunisie`.
  - Téléphone : les 8 chiffres suffisent, l'assistant ajoute `+216`.
- **Mes documents** (PDF, JPEG ou PNG, **10 Mo maximum**) :
  - **Passeport** : il doit être **valide encore au moins 6 mois**. Préparez la copie couleur, le numéro et la date d'expiration.
  - ou **Acte de naissance** : un seul fichier, et la date de délivrance.
- **Option conseillée** : cochez « J'ai lu le règlement… cocher automatiquement les 4 cases ». Lisez d'abord le règlement sur le site.
- **Option clic final** : cochez aussi « Cliquer aussi automatiquement sur le bouton final ». L'assistant clique alors lui-même sur « Payer 210 € et m'inscrire » et vous n'avez plus qu'à payer. Attention : vos informations doivent être parfaitement justes, car il n'y a plus de relecture avant l'envoi.

Cliquez sur **Enregistrer mes informations**. Le message doit dire « Tout est enregistré et complet ».

## D. S'entraîner (10 minutes, fortement conseillé)

1. Cochez **Mode DÉMO**, puis enregistrez.
2. Cliquez sur **2. Démarrer la surveillance**. Une copie d'entraînement s'ouvre. Au bout de 15 secondes, une session « s'ouvre » et tout se remplit seul.
3. Cliquez sur **Arrêter**, **décochez Mode DÉMO**, puis enregistrez.

## E. Le jour J

1. **Avant l'heure d'ouverture** : lancez `Lancer.bat`, vérifiez que vous êtes connectée (« Mon espace »), puis cliquez sur **2. Démarrer la surveillance**.
   - L'assistant vérifie TEDO **toutes les 5 secondes**, et **toutes les 1,5 seconde** autour de l'heure d'ouverture annoncée. Cette heure s'affiche si TEDO l'a publiée.
   - Ordinateur **branché**, **sans mise en veille**, connecté à Internet. Laissez la fenêtre noire et Chrome ouverts.
2. **À l'ouverture** : l'assistant ouvre directement le formulaire, avec votre épreuve déjà choisie, et le remplit en **2 à 4 secondes**.
3. **Sans l'option clic final** : alarme « Tout est rempli ». Regardez rapidement le récapitulatif, puis cliquez **vous-même** sur **« Payer 210 € et m'inscrire »** (encadré en vert).
   **Avec l'option clic final** : alarme « Inscription envoyée. PAYEZ MAINTENANT ». La page de paiement est déjà ouverte.
4. **Payez tout de suite** sur la page de paiement sécurisée. **Ayez votre carte bancaire prête**, autorisée pour les paiements en ligne et avec un plafond suffisant.

### Si vous n'êtes pas connectée
Le site demande vos nom et e-mail. L'assistant les remplit, puis une **alarme** vous demande le **code reçu par e-mail**. Tapez-le dans la page TEDO et cliquez sur « Vérifier » : l'assistant continue tout seul.
(Option Gmail : l'assistant peut lire ce code lui-même. Voir la section F.)

### Si quelque chose bloque
- Une **alarme** indique l'étape concernée. Corrigez le champ en rouge, cliquez sur « Suivant », et l'assistant reprend.
- Vous voyez une session ouverte et rien ne se passe ? Cliquez sur **Remplir maintenant**, ou cliquez vous-même sur la session dans Chrome : l'assistant prend le relais.
- Vous pouvez **toujours** finir à la main dans Chrome.

## F. Option : lire le code dans Gmail (seulement si vous ne vous connectez pas avant)

1. Activez la validation en deux étapes Google.
2. Allez sur https://myaccount.google.com/apppasswords, créez un mot de passe « TEDO » et collez-le dans l'assistant.
3. Cliquez sur « Tester la connexion Gmail ».
4. Supprimez ce mot de passe après l'inscription.

## Confidentialité
Vos informations restent **sur votre ordinateur**, dans le dossier `data/`. Elles ne sont envoyées qu'à TEDO, au moment de l'inscription. Supprimez `data/` ensuite si vous le souhaitez.

## Important
L'assistant augmente fortement vos chances, mais **aucun outil ne peut garantir une place**. Si les places partent en quelques secondes, d'autres peuvent être plus rapides.
