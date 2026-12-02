# Microsoft Store — liste de contrôle Partner Center (app Win32 « EXE »)

EssentialsApp est publié sur le Store comme **app EXE/MSI** : le Store affiche la fiche et lance notre installateur NSIS, téléchargé depuis GitHub Releases. Pas de MSIX à fabriquer.

## Avant de commencer

- [ ] **Compte développeur individuel** sur <https://storedeveloper.microsoft.com> (gratuit pour les particuliers depuis septembre 2025 ; vérification d'identité).
- [ ] **Installateur signé** (Authenticode, certificat reconnu par le Microsoft Trusted Root Program). Le Store le vérifie pour les apps EXE/MSI : il faut donc d'abord activer **SignPath** (voir [DISTRIBUTION.md](../DISTRIBUTION.md#1-signpath-signature-authenticode-gratuite)). Le workflow Release signe `essentialsapp.exe` *et* `EssentialsApp_x.y.z_x64-setup.exe`.
  - Limite connue : le désinstalleur `uninstall.exe` est généré par NSIS pendant l'installation et n'est pas signé séparément. Si la certification le refuse, il faudra passer par la signature intégrée de Tauri (`bundle.windows.signCommand`), voir DISTRIBUTION.md.
- [ ] **Politique de confidentialité en ligne** : <https://github.com/FlayFX/EssentialsApp/blob/main/docs/store/privacy-policy.md>

## 1. Créer le produit

- [ ] Partner Center › *Apps and games* › **New product** › **EXE or MSI app**.
- [ ] Réserver le nom **EssentialsApp**.

## 2. Packages (*Packages*)

| Champ | Valeur |
|---|---|
| Package URL | `https://github.com/FlayFX/EssentialsApp/releases/download/vX.Y.Z/EssentialsApp_X.Y.Z_x64-setup.exe` — **URL versionnée** (jamais `latest`) : son contenu ne doit plus changer après soumission |
| Architecture | x64 |
| Installer parameters | `/S` (installation silencieuse NSIS) |
| Langue | Français (et anglais si tu fournis la fiche en anglais) |
| App type | EXE |

- [ ] Coches « l'installateur s'exécute sans droits administrateur » / « par utilisateur » : **oui**. Notre NSIS est configuré en `installMode: "currentUser"` (installation dans `%LOCALAPPDATA%`, pas d'UAC), voir `src-tauri/tauri.conf.json` › `bundle.windows.nsis`.
- [ ] Codes de retour : NSIS renvoie `0` en cas de succès ; garder les valeurs par défaut proposées par Partner Center.
- [ ] Mises à jour : l'app se met à jour toute seule (Tauri updater, signé). Pour une nouvelle version sur le Store, mettre à jour l'URL du package (nouvelle URL versionnée) et soumettre.

## 3. Propriétés (*Properties*)

- [ ] Catégorie : **Productivity** (sous-catégorie possible : *Utilities & tools* si proposée ; sinon Utilities & tools en catégorie principale).
- [ ] Lien de politique de confidentialité : l'URL ci-dessus.
- [ ] Site web : <https://github.com/FlayFX/EssentialsApp> · Assistance : <https://github.com/FlayFX/EssentialsApp/issues>
- [ ] Configuration requise : Windows 10 version 1809 (17763) ou plus récent, x64. Connexion Internet requise à l'installation si WebView2 n'est pas déjà présent (il l'est sur Windows 11).
- [ ] Déclarations : l'app n'a ni pub, ni achats intégrés, ni collecte de données.

## 4. Classification par âge (*Age ratings*)

- [ ] Remplir le questionnaire IARC. Réponses honnêtes à donner :
  - pas de violence, de contenu sexuel, de jeux d'argent ni d'achats ;
  - **oui** à « accès libre à Internet / navigateur web » : l'app affiche des sites web (réseaux sociaux, streaming) ;
  - **oui** à « les utilisateurs peuvent communiquer entre eux » : via les sites intégrés (WhatsApp, Discord…), pas via un service à nous.
- [ ] Classification attendue : probablement **12+ / PEGI 12** à cause du navigateur et des échanges entre utilisateurs (c'est l'IARC qui décide).

## 5. Fiche (*Store listings*)

- [ ] Textes FR et EN : [listing.md](listing.md).
- [ ] **Captures d'écran** (au moins 1, idéalement 4 à 6) : PNG, 1366 × 768 minimum (conseillé 1920 × 1080 ou 2560 × 1440), 16:9, pas de texte superposé trompeur. Suggestions : Accueil Bento clair, Moniteur, Recherche de fichiers, Setups, Social, un thème sombre.
- [ ] **Logos** : icône carrée 1:1 de 300 × 300 minimum (fichier source : `docs/brand/app-icon-1024.png`) ; image « box art » 2:3 (1080 × 1620) facultative mais recommandée.
- [ ] Mots-clés, points forts, nouveautés : dans listing.md.

## 6. Prix et disponibilité

- [ ] Gratuit · tous les marchés · visibilité publique · date : dès la certification.

## 7. Soumettre

- [ ] *Submit to the Store*. La certification vérifie : l'URL télécharge bien le fichier, la signature Authenticode, l'installation silencieuse avec `/S`, l'absence de logiciel indésirable, la fiche. Compter de quelques heures à quelques jours.
- [ ] En cas de refus : lire le rapport de certification (Partner Center › la soumission › *Certification report*).
