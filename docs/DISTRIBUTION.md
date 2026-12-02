# Distribuer EssentialsApp sans le mur SmartScreen

Aujourd'hui, l'installateur `EssentialsApp_x.y.z_x64-setup.exe` n'est pas signé : Windows affiche « Windows a protégé votre ordinateur — éditeur inconnu ». Trois canaux, complémentaires, règlent ça :

| Canal | Ce que ça apporte | Coût | Automatisé dans le dépôt |
|---|---|---|---|
| **1. SignPath Foundation** | Signature Authenticode de l'app et de l'installateur : nom d'éditeur affiché, avertissement SmartScreen qui disparaît avec la réputation | Gratuit (projets open source, sur dossier) | Oui, dans `release.yml`, dès que les secrets existent |
| **2. winget** | `winget install FlayFX.EssentialsApp` pour les utilisateurs avancés ; pas de SmartScreen (winget vérifie le SHA-256) | Gratuit | Oui, `winget.yml` ouvre la PR de chaque nouvelle version (la 1re soumission est manuelle) |
| **3. Microsoft Store** | Installation en un clic, confiance maximale, visibilité | Gratuit pour les développeurs individuels depuis sept. 2025 | Non (soumission dans Partner Center) ; textes, politique de confidentialité et liste de contrôle prêts |

Ordre conseillé : **SignPath d'abord** (le Store exige un installateur signé, et winget fonctionne mieux avec), puis **winget**, puis **Store**.

---

## Ce qui est déjà fait dans le dépôt

- `.github/workflows/release.yml`
  - Sans configuration SignPath : **comportement identique à avant** (Windows, macOS et Linux compilés par tauri-action, installateur non signé, `latest.json`).
  - Avec SignPath : Windows sort de la matrice et passe par le job `windows-signed` :
    1. `tauri build --no-bundle` → `essentialsapp.exe` envoyé à SignPath et signé ;
    2. `tauri bundle --bundles nsis` avec l'exe signé → l'installateur est envoyé à SignPath et signé ;
    3. vérification `Get-AuthenticodeSignature` des deux fichiers ;
    4. `npx tauri signer sign` sur **l'installateur final signé** (la signature Authenticode modifie le fichier : le `.sig` des mises à jour doit être calculé après) ;
    5. job `publish-windows` : ajoute l'installateur et son `.sig` à la release et met à jour les entrées `windows-x86_64` / `windows-x86_64-nsis` de `latest.json`.
  - À la fin, si le secret `WINGET_TOKEN` existe, lance `winget.yml` (une release créée par `GITHUB_TOKEN` ne déclenche pas les autres workflows).
- `.github/workflows/winget.yml` : sur `release: published`, à la main, ou lancé par Release. Attend que l'installateur soit en ligne, calcule son SHA-256, fournit les manifestes remplis en artefact `winget-manifests`, puis (si `WINGET_TOKEN` existe) ouvre la PR vers `microsoft/winget-pkgs` avec [winget-releaser](https://github.com/vedantmgoyal9/winget-releaser) `v2`. Sans `WINGET_TOKEN` : s'arrête proprement.
- `packaging/winget/` : `render.py` (générateur des manifestes, schéma 1.9) et les manifestes d'exemple de la version actuelle dans `manifests/f/FlayFX/EssentialsApp/<version>/` (version, installer, defaultLocale **fr-FR**, locale **en-US**). Le SHA-256 y est à zéro : le vrai n'existe qu'une fois l'installateur publié (et signé).
- `packaging/signpath/artifact-configuration.xml` : la configuration d'artefact à coller dans SignPath.
- `docs/store/` : fiche Store FR + EN (`listing.md`), politique de confidentialité (`privacy-policy.md`), liste de contrôle Partner Center (`partner-center-checklist.md`).
- Installateur NSIS : `installMode: "currentUser"` (par utilisateur, sans UAC) et installation silencieuse `/S` (passive avec barre de progression : `/P`) — c'est ce que winget et le Store utilisent.

---

## 1. SignPath (signature Authenticode, gratuite)

1. **Demander l'adhésion** à SignPath Foundation : <https://signpath.org/apply> (formulaire du projet : dépôt public, licence MIT, releases construites par GitHub Actions). Conditions : <https://signpath.org/terms>. Il faut un projet actif, open source, sans malware, et accepter que le certificat soit au nom de « SignPath Foundation » avec le nom du projet.
2. Après acceptation, dans **SignPath** (<https://app.signpath.io>) :
   1. installer le connecteur **GitHub** pour `FlayFX/EssentialsApp` (Trusted Build System « GitHub.com ») ;
   2. créer le projet, slug par exemple `EssentialsApp` ;
   3. *Artifact configurations* › nouvelle configuration, coller `packaging/signpath/artifact-configuration.xml`, la mettre **par défaut** ;
   4. vérifier la *signing policy* (en général `release-signing`) ; avec SignPath Foundation, chaque demande peut devoir être **approuvée à la main** dans SignPath (2 demandes par version : l'app puis l'installateur) ;
   5. créer un **jeton d'API** pour un utilisateur CI (*Users* › *CI user* › *API token*), avec le rôle *Submitter* sur le projet.
3. Dans **GitHub** › Settings › Secrets and variables › Actions :
   - *Secrets* › `SIGNPATH_API_TOKEN` = le jeton ;
   - *Variables* › `SIGNPATH_ORGANIZATION_ID` (l'ID d'organisation, visible dans l'URL de SignPath), `SIGNPATH_PROJECT_SLUG` (ex. `EssentialsApp`), `SIGNPATH_SIGNING_POLICY_SLUG` (ex. `release-signing`).
4. Lancer **Actions › Release › Run workflow**. Le job `config` doit afficher « Signature Windows : SignPath ». Approuver les demandes dans SignPath si la politique l'exige (le job attend).
5. Vérifier : clic droit sur l'installateur téléchargé › Propriétés › **Signatures numériques**. SmartScreen peut encore avertir pendant quelques jours/semaines, le temps que la réputation du certificat se construise.

Pour revenir à l'ancien comportement : supprimer le secret `SIGNPATH_API_TOKEN` (ou une des trois variables).

> Limite : le désinstalleur `uninstall.exe` est créé par NSIS sur le PC au moment de l'installation et n'est pas signé à part. Si le Store le refuse, la solution est la signature intégrée de Tauri (`bundle.windows.signCommand`) appelée sur chaque binaire pendant le `tauri bundle`.

## 2. winget

1. **Première soumission, à la main** (winget-releaser ne sait que mettre à jour un paquet existant), sur un PC Windows, une fois une release publiée (et signée si SignPath est actif) :
   ```powershell
   winget install Microsoft.WingetCreate
   wingetcreate new https://github.com/FlayFX/EssentialsApp/releases/download/vX.Y.Z/EssentialsApp_X.Y.Z_x64-setup.exe
   ```
   Répondre avec les valeurs des manifestes d'exemple (`packaging/winget/manifests/…`) : identifiant **`FlayFX.EssentialsApp`**, éditeur FlayFX, licence MIT, portée *user*. Plus simple : lancer **Actions › Winget › Run workflow** avec le tag, télécharger l'artefact **winget-manifests** (manifestes complets avec le vrai SHA-256), les vérifier puis :
   ```powershell
   winget validate --manifest .\f\FlayFX\EssentialsApp\X.Y.Z\
   winget settings --enable LocalManifestFiles   # une fois, en administrateur
   winget install --manifest .\f\FlayFX\EssentialsApp\X.Y.Z\   # test local
   wingetcreate submit --token <ton_jeton> .\f\FlayFX\EssentialsApp\X.Y.Z\
   ```
   Une PR est ouverte sur <https://github.com/microsoft/winget-pkgs> ; les robots de validation testent l'installation silencieuse. Répondre aux éventuels commentaires des modérateurs.
2. Une fois la PR fusionnée, **automatiser les versions suivantes** :
   1. **forker** <https://github.com/microsoft/winget-pkgs> avec le compte qui ouvrira les PR (ex. FlayFX) ;
   2. créer un jeton GitHub **classic** avec le droit `public_repo` : <https://github.com/settings/tokens> ;
   3. GitHub › Settings › Secrets and variables › Actions › *Secrets* › `WINGET_TOKEN` = ce jeton.
3. Ensuite, chaque Release lance `winget.yml` à la fin : une PR « FlayFX.EssentialsApp X.Y.Z » est ouverte automatiquement.

## 3. Microsoft Store

1. Activer SignPath (étape 1) et publier au moins une version signée.
2. Créer le compte : <https://storedeveloper.microsoft.com> (individuel, gratuit).
3. Suivre [docs/store/partner-center-checklist.md](store/partner-center-checklist.md) : produit « EXE or MSI app », URL **versionnée** de l'installateur, paramètre silencieux `/S`, catégorie, classification IARC, captures, fiche de [listing.md](store/listing.md), politique de confidentialité ([privacy-policy.md](store/privacy-policy.md)).
4. À chaque nouvelle version : Partner Center › le produit › *Update* › Packages › nouvelle URL versionnée › soumettre. (Entre deux soumissions, l'app installée depuis le Store se met de toute façon à jour toute seule.)

---

## Liens

- SignPath Foundation : <https://signpath.org> · action GitHub : <https://github.com/signpath/github-action-submit-signing-request>
- winget-pkgs : <https://github.com/microsoft/winget-pkgs> · wingetcreate : <https://github.com/microsoft/winget-create> · schéma 1.9 : <https://github.com/microsoft/winget-pkgs/tree/master/doc/manifest/schema/1.9.0>
- Store, apps EXE/MSI : <https://learn.microsoft.com/windows/apps/publish/publish-your-app/msi/overview> · politiques : <https://learn.microsoft.com/windows/apps/publish/store-policies>
- Tauri, signature Windows : <https://v2.tauri.app/distribute/sign/windows/> · NSIS : <https://v2.tauri.app/distribute/windows-installer/>
