# CAVE BENEBOTORE PALING-WENDE SARL — Logiciel de Gestion & Facturation

Application web complète (**Frontend React + PWA installable** et **Backend API Node.js/Express + PostgreSQL**) conçue pour la distribution et la commercialisation de boissons au **Burkina Faso** (multi-caves, emballages 12/24 trous, cassés/manquants, facturation sécurisée, trésorerie, comptabilité SYSCOHADA, fiscalité paramétrable, paie et contrôle exclusif du Directeur Général).

## Structure du dépôt

```text
├── backend/                     # API REST sécurisée (Node.js / Express / PostgreSQL)
│   ├── database/
│   │   ├── schema_postgresql.sql
│   │   └── seed_postgresql.sql
│   ├── src/
│   │   ├── config/              # env & double moteur PostgreSQL / SQLite local
│   │   ├── middleware/          # Auth, RBAC, isolation multi-caves
│   │   ├── routes/              # Tous les 18 modules métier
│   │   ├── services/            # Auth, séquences, audit, SECeF adapter, SYSCOHADA
│   │   └── scripts/             # migrate.js & seed.js
│   └── .env.example
├── frontend/                    # Interface web moderne & PWA installable (React / Vite)
│   ├── public/                  # manifest.json, sw.js, icônes PWA
│   ├── src/
│   │   ├── pages/               # Dashboard, Ventes, Factures, Stocks, Emballages, Admin DG...
│   │   └── components/          # Layout, Modales, Impression A4 / Ticket 80 mm PDF
│   ├── vercel.json
│   └── .env.example
├── render.yaml                  # Blueprint hébergement cloud 1-clic (DB + API + Front)
└── GUIDE_BDD_ET_DEPLOIEMENT.md  # Commandes BDD, GitHub, hébergement & appli PWA
```

## Démarrage rapide en local (Windows)

```powershell
# 1. Installer les dépendances (si ce n'est pas déjà fait)
npm run install:all

# 2. Initialiser la base locale et les données de démonstration
npm run db:seed

# 3. Lancer le Backend (terminal 1) -> http://localhost:4000
npm run dev:backend

# 4. Lancer le Frontend (terminal 2) -> http://localhost:5173
npm run dev:frontend
```

## Compte Propriétaire / Directeur Général (démo locale)
- **Email** : `directeur@cave-benebotore.bf`
- **Mot de passe** : `ChangezMoi!2026`

> ⚠️ **Obligatoire en production** : définissez `OWNER_PASSWORD` et `JWT_SECRET` dans vos variables d'environnement serveur et changez le mot de passe immédiatement.

## Avertissement réglementaire (Burkina Faso)
- Les taux fiscaux (TVA 18 %, TSB, IS 27,5 %, BIC, CSBE paramétrable) doivent être validés par votre expert-comptable selon la loi de finances en vigueur.
- Le statut de facturation électronique est honnêtement affiché comme **`NON CERTIFIÉE SECeF/DGI`** tant que l'homologation officielle (MCF physique ou SFE/SYGMEF) n'a pas été finalisée auprès de la DGI.
