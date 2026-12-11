# Road to 1M

Version anglaise : bouton EN en haut, ou `?lang=en` dans l’adresse.

Casino à jetons fictifs (100 000 → 1 000 000) et poker Texas Hold'em en ligne.

## Lancer sur ton PC
Il faut Node.js 20 ou plus. Aucune installation de paquets.

    npm start

Puis ouvre http://localhost:3000

## Règles
- Par adresse IP : une bankroll casino (100 000), rendue 10 minutes après avoir tout perdu (après le million on continue, le hall of fame garde le record), et 100 000 jetons poker par jour.
- Deux personnes sur le même Wi-Fi partagent donc la bankroll, le pseudo et les jetons poker.
- Poker : tables publiques de 6, placement au hasard, blindes 500/1 000.

## Mise en ligne (Render + Supabase)
1. Dans l'éditeur SQL de Supabase :

       create table app_state (id text primary key, data jsonb not null);
       alter table app_state enable row level security;
       grant select, insert, update on app_state to service_role;

2. Mettre ce dossier dans un dépôt GitHub.
3. Sur Render : "Web Service", commande de démarrage `npm start`.
4. Variables d'environnement : `SUPABASE_URL` et `SUPABASE_SERVICE_KEY` (clé secrète, à ne jamais mettre dans le code).

Sans ces variables, la sauvegarde va dans `data.json`, effacé à chaque redéploiement sur Render.
Hébergé ailleurs que sur Render : définir `IP_HEADER` avec l'en-tête où ton hébergeur met l'IP du visiteur.

## Admin

Page `/admin` : joueurs en ligne et bannissement. Elle reste désactivée tant que la variable d’environnement `ADMIN_KEY` (8 caractères minimum) n’est pas définie.
