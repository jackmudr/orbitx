<div align="center">

<img src="../icons/icon128.png" width="84" height="84" alt="OrbitX Logo" />

# OrbitX

**Gestionnaire indépendant d'abonnements et statistiques quotidiennes de vues pour X (Twitter)**

[English](../README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Español](./README.es.md) · [Français](./README.fr.md)

</div>

---

OrbitX est une extension Chrome légère (Manifest V3) axée sur la confidentialité pour gérer vos abonnements sur X et analyser les impressions quotidiennes de vos posts et réponses — **100 % en local, sans serveur distant, sans collecte de données**.

> **Avertissement :** OrbitX est un outil indépendant et n'est ni affilié ni approuvé par X Corp.

## Fonctionnalités

- **Suivi des désabonnements** : Enregistre une base locale de vos mutuels et détecte les désabonnements tout en distinguant les comptes restreints ou vidés.
- **Tri par ancienneté d'abonnement** : Triez les non-retours des plus anciens aux plus récents ou par nombre d'abonnés.
- **Audit des comptes Non-Blue** : Affichez tous les comptes non certifiés que vous suivez avec badges mutuel/non-retour et nettoyage par lot.
- **Suivi sans risque des comptes inactifs** : Enregistre des instantanés locaux sans requête supplémentaire pour repérer les comptes à 0 post ou inactifs.
- **Vues quotidiennes (Posts & Réponses)** : Comptabilise séparément les vues des posts et des réponses depuis 00:00 UTC ou sur les dernières 24 h, triées par vues décroissantes.
- **Désabonnement sécurisé & Export CSV** : Délai aléatoire de 3 à 7 s avec pause automatique en cas d'erreurs consécutives, plus export CSV sur chaque onglet.
- **7 langues** : Détection automatique du navigateur ou changement instantané depuis le panneau.

## Installation locale

1. Clonez ou téléchargez ce dépôt.
2. Ouvrez `chrome://extensions/` dans Chrome (ou Edge / Brave / Arc).
3. Activez le **Mode développeur** en haut à droite.
4. Cliquez sur **Charger l'extension non empaquetée** et sélectionnez le dossier `orbitx`.
5. Actualisez `https://x.com` puis cliquez sur le bouton flottant OrbitX à droite.

## Confidentialité

Toutes les données restent strictement dans votre navigateur via `chrome.storage.local`. Voir [PRIVACY_POLICY.md](../PRIVACY_POLICY.md).
