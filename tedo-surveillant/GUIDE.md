# Surveillant TEDO 24h/24 : mise en ligne

Ce petit programme tourne **gratuitement** sur Cloudflare, **même quand le PC est éteint**. Chaque minute, il lit la liste **publique** des sessions TEDO et envoie une notification sur le téléphone de la cliente :

| Quand | Notification |
|---|---|
| TEDO annonce une date d'ouverture | « TEDO : date d'ouverture annoncée », avec le jour et l'heure (heure de Tunis) |
| La veille, 1 h, 15 min et 5 min avant | Rappels (15 et 5 min : priorité maximale, le téléphone sonne) |
| Les inscriptions s'ouvrent | « TEDO : INSCRIPTIONS OUVERTES », puis un second rappel 2 min après |
| Session ouverte, mais B2 déjà complet | « TEDO : session ouverte, B2 complet » (alerte douce) |
| Une place B2 se libère (annulation) | « TEDO : PLACE B2 LIBÉRÉE » (priorité maximale) |
| TEDO est injoignable | Une alerte au maximum toutes les 6 h |
| Chaque lundi | « Surveillant TEDO : actif », pour savoir qu'il tourne toujours |

Il ne contient **aucune donnée personnelle**. L'inscription elle-même se fait toujours avec l'assistant installé sur le PC.

---

## Étape 1 : le téléphone de la cliente (application ntfy, gratuite, sans compte)

1. Installer l'application **ntfy** :
   - Android : Google Play, chercher « ntfy » (éditeur : Philipp Heckel)
   - iPhone : App Store, chercher « ntfy »
2. Ouvrir l'application, appuyer sur **+** (S'abonner à un sujet).
3. Écrire exactement ce nom de sujet : **`tedo-zbfi33grbyjp`**. Laisser le serveur par défaut (ntfy.sh), puis valider.
4. **Autoriser les notifications** quand le téléphone le demande.
   - Android : dans les réglages de l'application ntfy, autoriser « Ignorer Ne pas déranger » pour les priorités maximales.

> Ce nom de sujet fonctionne comme un mot de passe : toute personne qui le connaît peut lire les notifications. Ne le publiez pas. Pour en changer, il suffit d'en choisir un autre, long et imprévisible, ici et à l'étape 3.

### Important : un compte ntfy gratuit est nécessaire pour l'envoi

Sans compte, ntfy.sh limite les messages **par adresse Internet**. Or les serveurs Cloudflare partagent leurs adresses avec des milliers d'autres programmes, et le quota est vite atteint (erreur « daily message quota reached »). Avec un compte, la limite compte pour nous seuls.

1. Créer un compte sur **https://ntfy.sh/signup** (gratuit). Ce compte sert seulement à l'envoi : c'est toi qui le crées, pas la cliente.
2. Aller dans **Compte** (Account), section **Jetons d'accès** (Access tokens), puis **Créer un jeton** (Create access token). Copier le jeton, qui commence par `tk_`.
3. L'enregistrer dans le surveillant :
   ```bash
   npx wrangler@3 secret put NTFY_TOKEN
   ```
   Coller le jeton, puis appuyer sur Entrée. Pas besoin de redéployer.

La cliente, elle, n'a pas besoin de compte : elle s'abonne seulement au sujet dans l'application.

## Étape 2 : un compte Cloudflare (gratuit)

Créer un compte sur **https://dash.cloudflare.com/sign-up**. Aucune carte bancaire n'est demandée pour Workers.

## Étape 3 : mettre en ligne (sur ton ordinateur, dans un terminal)

> Ton ordinateur a Node.js 18 : on utilise donc `wrangler@3` (la version 4 demande Node.js 20 ou plus).

```bash
cd ~/automation/tedo-surveillant

# 1. se connecter à Cloudflare (une page s'ouvre dans le navigateur : cliquer sur « Allow »)
npx wrangler@3 login

# 2. créer la petite mémoire, puis copier l'« id » affiché dans wrangler.toml
#    (à la place de REMPLACER_PAR_L_ID_KV)
npx wrangler@3 kv namespace create STATE

# 3. enregistrer le nom du sujet ntfy (coller : tedo-zbfi33grbyjp)
npx wrangler@3 secret put NTFY_TOPIC

# 4. publier
npx wrangler@3 deploy
```

À la fin, `npx wrangler@3 deploy` affiche une adresse du type `https://tedo-surveillant.<ton-nom>.workers.dev`.

> Si `npx wrangler@3 deploy` demande d'abord de choisir un sous-domaine workers.dev, accepte celui qu'il propose.

## Étape 4 : vérifier

1. **Test de notification** : ouvrir dans le navigateur
   `https://tedo-surveillant.<ton-nom>.workers.dev/test?key=tedo-zbfi33grbyjp`
   Le téléphone doit recevoir « Surveillant TEDO : test ».
2. **État actuel** : ouvrir `https://tedo-surveillant.<ton-nom>.workers.dev/status`.
   `"error": null` signifie que TEDO est bien lu. `upcoming` liste les ouvertures annoncées, et `open` les inscriptions ouvertes.
3. Dans la minute, le téléphone reçoit aussi « Surveillant TEDO : actif ».

C'est tout : il tourne maintenant 24h/24, sans rien laisser allumé.

---

## Option : notifications Telegram en plus

1. Sur Telegram, écrire à **@BotFather** et envoyer `/newbot`, puis suivre les questions. Il donne un **token**.
2. La cliente ouvre le bot créé et appuie sur **Démarrer** (ou lui envoie un message).
3. Ouvrir `https://api.telegram.org/bot<TOKEN>/getUpdates` et noter le nombre après `"chat":{"id":`.
4. Exécuter :
   ```bash
   npx wrangler@3 secret put TELEGRAM_TOKEN
   npx wrangler@3 secret put TELEGRAM_CHAT_ID
   ```
   Pas besoin de redéployer.

## Ce que la cliente fait quand elle reçoit une notification

- **« Date d'ouverture annoncée »** : elle note la date. Le jour même, elle allume le PC, lance `Lancer.bat` 10 à 15 minutes avant, vérifie « Mon espace » puis clique sur **2. Démarrer la surveillance**.
- **« INSCRIPTIONS OUVERTES »** sans annonce préalable : elle allume le PC tout de suite, lance l'assistant et clique sur **Remplir maintenant**.

## Limites (à lui dire honnêtement)

- Le surveillant vérifie **une fois par minute**. L'assistant sur le PC, lui, vérifie toutes les 1,5 à 5 secondes. Si TEDO ouvre **sans annonce**, chaque minute compte : le mieux reste alors de laisser le PC allumé avec la surveillance lancée.
- Si TEDO bloque un jour les serveurs Cloudflare, elle reçoit « site injoignable ». Dans ce cas, il faut laisser l'assistant tourner sur le PC.
- Offre gratuite Cloudflare : 100 000 exécutions par jour, alors que ce surveillant en utilise environ 1 440. La marge est très large.

## Changer le niveau surveillé

Dans `wrangler.toml`, la ligne `WANT = "B2"` indique le niveau voulu. Mettre `"B1"`, ou `"B2FULL"` pour l'examen complet uniquement, puis lancer `npx wrangler@3 deploy`.

## Modifier ou arrêter

- Après une modification de `worker.js` : `npm test`, puis `npx wrangler@3 deploy`.
- Pour tout arrêter : `npx wrangler@3 delete`.
