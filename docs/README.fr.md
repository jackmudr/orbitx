<div align="center">

<img src="../icons/icon128.png" width="84" height="84" alt="OrbitX Logo" />

# OrbitX

**Gestionnaire indépendant d'abonnements et statistiques quotidiennes de vues pour X (Twitter)**

[English](../README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Español](./README.es.md) · [Français](./README.fr.md)

</div>

---

OrbitX est une extension légère (Manifest V3) compatible avec Chrome, Edge, Brave, Arc, Opera et Firefox 128+ (Ordinateur & Android), axée sur la confidentialité pour gérer vos abonnements sur X et analyser les impressions quotidiennes de vos posts et réponses — **100 % en local, sans serveur distant, sans collecte de données**.

> **Avertissement :** OrbitX est un outil indépendant et n'est ni affilié ni approuvé par X Corp.

## Fonctionnalités

- **Suivi des désabonnements** : Enregistre une base locale de vos mutuels et détecte les désabonnements tout en distinguant les comptes restreints ou vidés.
- **Tri par ancienneté d'abonnement** : Triez les non-retours des plus anciens aux plus récents ou par nombre d'abonnés.
- **Audit des comptes Non-Blue** : Affichez tous les comptes non certifiés que vous suivez avec badges mutuel/non-retour et nettoyage par lot.
- **Suivi sans risque des comptes inactifs** : Enregistre des instantanés locaux sans requête supplémentaire pour repérer les comptes à 0 post ou inactifs.
- **Vues quotidiennes (Posts & Réponses)** : Comptabilise séparément les vues des posts et des réponses depuis 00:00 UTC ou sur les dernières 24 h, triées par vues décroissantes.
- **Brouillons de réponse IA optionnels (v1.1.0)** : Ajoute un bouton `✦ AI | ▾` près du bouton Répondre (`Alt+G` et `↻` pour regénérer). Remplit uniquement le brouillon sans **jamais publier automatiquement**. Permet de basculer entre **Google Gemini API** et le pont local **Antigravity CLI (`agy`)** à session persistante, avec choix du modèle, du niveau de réflexion et du style.
- **Désabonnement sécurisé & Export CSV** : Délai aléatoire de 3 à 7 s avec pause automatique en cas d'erreurs consécutives, plus export CSV sur chaque onglet.
- **7 langues** : Détection automatique du navigateur ou changement instantané depuis le panneau.

## Installation et compilation

### Chrome / Edge / Brave / Arc / Opera

1. Clonez ou téléchargez ce dépôt.
2. Ouvrez `chrome://extensions/` dans Chrome (ou Edge / Brave / Arc).
3. Activez le **Mode développeur** en haut à droite.
4. Cliquez sur **Charger l'extension non empaquetée** et sélectionnez le dossier `orbitx`.
5. Actualisez `https://x.com` puis cliquez sur le bouton flottant OrbitX à droite.

### Firefox 128+ (Ordinateur & Android)

1. Générez les archives avec Node.js (utilise `manifest.firefox.json` sans affecter Chrome) :
   ```bash
   node scripts/build.mjs
   ```
   Génère `orbitx-chrome-v1.1.0.zip` et `orbitx-firefox-v1.1.0.zip` dans le dossier parent.
2. **Test temporaire** : Ouvrez `about:debugging#/runtime/this-firefox` → **Charger un module complémentaire temporaire…** → sélectionnez `orbitx-firefox-v1.1.0.zip`.
3. **Installation permanente / Android** : Publiez `orbitx-firefox-v1.1.0.zip` sur [Firefox Add-ons (AMO)](https://addons.mozilla.org/developers/) (gratuit).

## Confidentialité

Toutes les données de suivi et de vues restent dans votre navigateur via `chrome.storage.local`. Si vous activez et autorisez la fonction IA optionnelle, seul le texte du post ciblé est envoyé à votre API Google Gemini ou à votre pont CLI local `127.0.0.1`. Voir [PRIVACY_POLICY.md](../PRIVACY_POLICY.md).
