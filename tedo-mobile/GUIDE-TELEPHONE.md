# Assistant TEDO sur téléphone : mode d'emploi

L'assistant fonctionne directement dans le navigateur de votre téléphone, sur le site TEDO. Il surveille l'ouverture des inscriptions et remplit tout le formulaire en 2 à 3 secondes : informations, passeport et cases à cocher. Il peut aussi appuyer sur « Payer et m'inscrire ». **Le paiement par carte reste fait par vous.**

Vos informations et votre passeport restent **uniquement sur votre téléphone**.

---

## 1. Installation (une seule fois, environ 5 minutes)

### Sur Android
1. Installez **Firefox** depuis Google Play.
2. Dans Firefox, ouvrez le menu (les 3 points), puis **Modules complémentaires** et **Rechercher des modules**. Cherchez **Violentmonkey**, puis **Ajouter**.
3. Dans Firefox, ouvrez ce lien :
   **https://tedo-surveillant.wiemkoussani19.workers.dev/tedo-assistant.user.js**
   Violentmonkey affiche une page d'installation : appuyez sur **Installer** (ou **Confirmer l'installation**).
4. **Mettez Firefox comme navigateur par défaut** : Paramètres du téléphone, **Applications**, **Applications par défaut**, **Navigateur**, puis **Firefox**. Ainsi, toucher une notification ouvre TEDO directement avec l'assistant.

### Sur iPhone
1. Installez l'application gratuite **Userscripts** depuis l'App Store.
2. Ouvrez-la une fois et suivez ses instructions (choix du dossier des scripts).
3. Allez dans **Réglages**, puis **Safari**, **Extensions**, **Userscripts** : activez l'extension et autorisez-la sur **tous les sites web**.
4. Dans **Safari**, ouvrez ce lien :
   **https://tedo-surveillant.wiemkoussani19.workers.dev/tedo-assistant.user.js**
   Appuyez sur l'icône **aA** (ou la pièce de puzzle) dans la barre d'adresse, puis **Userscripts** et **Installer**.

> Utilisez toujours **ce navigateur-là** (Firefox sur Android, Safari sur iPhone) pour TEDO.

## 2. Préparer (une seule fois)

1. Dans ce navigateur, allez sur **https://tedo.app**. Un **bouton rond bleu « TEDO »** apparaît en bas à droite.
2. **Connectez-vous à votre compte TEDO** (« Connexion »). Le jour J, vous n'aurez ainsi aucun code e-mail à taper.
3. Appuyez sur le bouton **TEDO**, puis remplissez :
   - **Mon examen** : **B2**, examen complet ;
   - **Mes informations** : exactement comme sur le passeport ;
   - **Mes documents** : numéro et date d'expiration du passeport (encore valable 6 mois), puis choisissez la **photo ou le PDF du passeport** (10 Mo maximum) ;
   - **Options** : cochez les cases d'acceptation après avoir lu le règlement. Cochez aussi « Cliquer sur le bouton final » si vous voulez que l'assistant le fasse.
4. Appuyez sur **Enregistrer mes informations**. Le message doit dire « Tout est enregistré et complet ».

## 3. S'entraîner (fortement conseillé)

1. Ouvrez le **site d'entraînement**, qui est une copie du formulaire TEDO où rien n'est envoyé :
   **https://tedo-surveillant.wiemkoussani19.workers.dev/mock/**
2. Appuyez sur le bouton **TEDO**, enregistrez les mêmes informations (le site d'entraînement a sa propre mémoire), puis appuyez sur **Remplir maintenant**.
3. Regardez l'assistant tout remplir. L'alarme sonne à la fin.

Vous pouvez aussi vous entraîner « connectée » : sur le site d'entraînement, appuyez d'abord sur « Connexion ».

## 4. Le jour J

**Quand une notification ntfy arrive** (« INSCRIPTIONS OUVERTES » ou « PLACE B2 LIBÉRÉE ») :
1. **Touchez la notification.** TEDO s'ouvre et l'assistant cherche la session et remplit tout seul.
   (Si la notification s'ouvre dans un autre navigateur, ouvrez **tedo.app** dans Firefox ou Safari, puis bouton **TEDO** et **Remplir maintenant**.)
2. L'alarme sonne : vérifiez vite, puis appuyez sur **« Payer … et m'inscrire »**, sauf si l'option l'a déjà fait.
3. **Payez tout de suite** avec votre carte et validez auprès de votre banque.

**Si une date d'ouverture est annoncée**, quelques minutes avant l'heure :
1. Branchez le téléphone. Ouvrez **tedo.app** et vérifiez que vous êtes connectée (« Mon espace »).
2. Bouton **TEDO**, puis **Démarrer la surveillance**. Laissez la page ouverte, **l'écran allumé** et ne changez pas d'application.
3. À l'ouverture, l'assistant ouvre le formulaire et remplit tout en 2 à 3 secondes.

## Si quelque chose bloque
- **Une alarme vous dit quoi faire** (code e-mail à taper, champ à corriger). Faites-le, appuyez sur « Suivant », et l'assistant reprend.
- Vous pouvez toujours terminer à la main : vos informations sont déjà remplies.

## Limites, honnêtement
- Sur téléphone, **la surveillance ne marche que page ouverte et écran allumé**. Les téléphones mettent en pause les pages en arrière-plan. C'est pour ça que les notifications ntfy restent importantes.
- L'assistant a été testé sur une copie fidèle du formulaire. Il n'a pas encore pu être essayé sur une vraie inscription ouverte.
- Personne ne peut garantir une place : les places partent en quelques minutes.
