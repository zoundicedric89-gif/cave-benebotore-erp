# Guide Précis : Base de Données, GitHub, Hébergement en Ligne & Application (PWA)
## CAVE BENEBOTORE PALING-WENDE SARL

---

## 1. Commandes exactes de la base de données PostgreSQL

### A. Créer la base et appliquer le schéma complet (local ou serveur VPS)
```bash
# 1. Se connecter à PostgreSQL et créer la base
psql -U postgres -c "CREATE DATABASE cave_benebotore;"

# 2. Créer un utilisateur dédié sécurisé
psql -U postgres -c "CREATE USER cave_admin WITH ENCRYPTED PASSWORD 'VOTRE_MOT_DE_PASSE_FORT';"
psql -U postgres -c "GRANT ALL PRIVILEGES ON DATABASE cave_benebotore TO cave_admin;"

# 3. Appliquer les 27 tables + contraintes (dont Propriétaire UNIQUE)
psql "postgresql://cave_admin:VOTRE_MOT_DE_PASSE_FORT@localhost:5432/cave_benebotore" -f backend/database/schema_postgresql.sql

# 4. Charger les données de base (3 caves, fiscalité BF, casiers 12/24, plan SYSCOHADA)
psql "postgresql://cave_admin:VOTRE_MOT_DE_PASSE_FORT@localhost:5432/cave_benebotore" -f backend/database/seed_postgresql.sql
```

### B. Avec Supabase ou Neon (PostgreSQL gratuit en ligne)
1. Créez un projet PostgreSQL sur **Supabase** (https://supabase.com) ou **Neon** (https://neon.tech).
2. Copiez la chaîne de connexion **`DATABASE_URL`** (`postgresql://...`).
3. Exécutez simplement :
```bash
# Sur Windows PowerShell :
$env:DATABASE_URL="postgresql://USER:PASS@HOST:5432/postgres"
$env:PG_SSL="true"
$env:OWNER_EMAIL="directeur@cave-benebotore.bf"
$env:OWNER_PASSWORD="VOTRE_MOT_DE_PASSE_DIRECTEUR_TRES_FORT"
npm run db:seed
```
> Dès que `DATABASE_URL` est défini, le backend bascule automatiquement de SQLite local vers **PostgreSQL centralisé**. **Tout produit créé par le Directeur Général est immédiatement visible dans toutes les caves et tous les comptes employés connectés.**

### C. Sauvegarde et restauration PostgreSQL (à automatiser tous les jours)
```bash
# Sauvegarde compressée quotidienne
pg_dump "$DATABASE_URL" -Fc -f "backup_cave_$(date +%Y-%m-%d).dump"

# Restauration en cas d'incident
pg_restore -d "$DATABASE_URL" --clean --if-exists "backup_cave_2026-12-26.dump"
```

---

## 2. Envoyer le projet (`backend/` + `frontend/`) sur votre compte GitHub

```powershell
# 1. Créer un dépôt vide privé sur https://github.com/new
#    Nom suggéré : cave-benebotore-erp

# 2. Dans le dossier du projet :
git init
git add .
git commit -m "Initial commit: ERP multi-caves CAVE BENEBOTORE PALING-WENDE SARL"
git branch -M main
git remote add origin https://github.com/VOTRE_COMPTE_GITHUB/cave-benebotore-erp.git
git push -u origin main
```

*(Pour sécurité maximale, créez le dépôt GitHub en **Privé**. Le fichier `.gitignore` exclut déjà `.env`, `node_modules/` et les bases locales `.sqlite`.)*

---

## 3. Héberger l'application en ligne (Lien web accessible partout)

### Option recommandée (1 clic avec `render.yaml`)
1. Connectez-vous sur **https://render.com** avec votre compte GitHub.
2. Cliquez sur **New + → Blueprint**.
3. Sélectionnez votre dépôt `cave-benebotore-erp`.
4. Render crée automatiquement **les 3 services** :
   - **Base PostgreSQL** (`cave-benebotore-db`)
   - **Backend API** (`cave-benebotore-api`)
   - **Frontend PWA** (`cave-benebotore-app`)
5. Renseignez la variable secrète `OWNER_PASSWORD` demandée par Render.
6. À la fin du déploiement, vous obtenez votre **lien public en ligne** :
   - Application : `https://cave-benebotore-app.onrender.com`
   - Lien d'inscription à partager à vos employés : `https://cave-benebotore-app.onrender.com/register`

### Alternative : Vercel (Frontend) + Render/Railway (Backend) + Supabase (PostgreSQL)
- Importez `frontend/` sur **Vercel** avec la variable `VITE_API_URL=https://votre-api.onrender.com`.

---

## 4. Installer le logiciel sous forme d'application (PC, Android & iPhone)

Le frontend inclut déjà un **Manifest PWA** (`manifest.json`), une icône dédiée et un **Service Worker** (`sw.js`) :
- **Sur PC (Chrome / Edge)** : ouvrez le lien en ligne → cliquez sur le bouton doré **« Installer l'appli »** en haut à droite (ou l'icône d'installation dans la barre d'adresse). Le logiciel s'ouvre dans sa propre fenêtre comme une vraie application Windows !
- **Sur Android (Chrome)** : ouvrez le lien → menu `⋮` → **« Installer l'application »**.
- **Sur iPhone / iPad (Safari)** : ouvrez le lien → bouton **Partager** → **« Sur l'écran d'accueil »**.

---

## 5. Fonctionnement de la sécurité Propriétaire / Employés
1. Vous partagez le lien `/register` à vos employés (via WhatsApp, email, etc.).
2. N'importe qui peut remplir sa demande d'inscription, **mais son compte reste bloqué en statut `PENDING` (En attente)** : il ne voit ni les produits, ni les prix, ni les stocks, ni les ventes.
3. **Seul le compte Propriétaire / Directeur Général** (garanti **unique** par la contrainte PostgreSQL `uq_single_owner_director`) peut :
   - Voir la liste des demandes dans **« Utilisateurs & Sessions »**.
   - Valider ou refuser chaque employé, choisir son rôle (Gérant, Caissier, Magasinier, Comptable, Auditeur) et lui affecter sa cave.
   - Voir **en temps réel tous les comptes connectés** (appareil, IP, heure) et les **déconnecter à distance**.
