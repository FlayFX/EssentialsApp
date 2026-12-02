#!/usr/bin/env python3
"""Écrit les manifestes winget (schéma 1.9) d'une version d'EssentialsApp.

    python3 packaging/winget/render.py <version> <sha256> <dossier>

Crée <dossier>/f/FlayFX/EssentialsApp/<version>/ avec les 4 fichiers :
version, installer, defaultLocale fr-FR, locale en-US.

Le SHA-256 est celui de EssentialsApp_<version>_x64-setup.exe tel qu'il est
publié sur GitHub Releases (après signature SignPath si elle est active).
Le workflow winget.yml le calcule et fournit les manifestes en artefact.
Sur Windows : (Get-FileHash .\\EssentialsApp_<version>_x64-setup.exe).Hash
"""

import os
import re
import sys

ID = "FlayFX.EssentialsApp"
REPO = "https://github.com/FlayFX/EssentialsApp"
SCHEMA = "1.9.0"
HEADER = "# Créé avec packaging/winget/render.py\n# yaml-language-server: $schema=https://aka.ms/winget-manifest.{kind}.{schema}.schema.json\n\n"

VERSION_MANIFEST = """PackageIdentifier: {id}
PackageVersion: {version}
DefaultLocale: fr-FR
ManifestType: version
ManifestVersion: {schema}
"""

INSTALLER_MANIFEST = """PackageIdentifier: {id}
PackageVersion: {version}
Platform:
- Windows.Desktop
MinimumOSVersion: 10.0.17763.0
InstallerType: nullsoft
Scope: user
InstallModes:
- interactive
- silent
- silentWithProgress
InstallerSwitches:
  Silent: /S
  SilentWithProgress: /P
UpgradeBehavior: install
Installers:
- Architecture: x64
  InstallerUrl: {repo}/releases/download/v{version}/EssentialsApp_{version}_x64-setup.exe
{sha_note}  InstallerSha256: {sha}
ManifestType: installer
ManifestVersion: {schema}
"""

FR_MANIFEST = """PackageIdentifier: {id}
PackageVersion: {version}
PackageLocale: fr-FR
Publisher: FlayFX
PublisherUrl: https://github.com/FlayFX
PublisherSupportUrl: {repo}/issues
PrivacyUrl: {repo}/blob/main/docs/store/privacy-policy.md
Author: FlayFX
PackageName: EssentialsApp
PackageUrl: {repo}
License: MIT
LicenseUrl: {repo}/blob/main/LICENSE
Copyright: Copyright (c) FlayFX
ShortDescription: La boîte à outils tout-en-un pour ton PC, légère et modulaire.
Description: |-
  EssentialsApp rassemble dans une seule app légère les petits outils de tous les jours :
  moniteur et nettoyage du PC, recherche de fichiers instantanée, mixeur audio par app,
  captures d'écran annotées, historique du presse-papiers, setups en un clic qui lancent
  et placent tes apps, Spotify, Claude, réseaux sociaux et sites de streaming intégrés.
  Tu installes seulement les apps qui te servent, tu ranges les modules sur ton Accueil
  et tu choisis parmi 10 thèmes. Open source (MIT), mises à jour automatiques signées.
Moniker: essentialsapp
Tags:
- boite-a-outils
- productivite
- moniteur-systeme
- recherche-de-fichiers
- capture-ecran
- presse-papiers
- mixeur-audio
- tauri
- open-source
ReleaseNotesUrl: {repo}/releases/tag/v{version}
ManifestType: defaultLocale
ManifestVersion: {schema}
"""

EN_MANIFEST = """PackageIdentifier: {id}
PackageVersion: {version}
PackageLocale: en-US
Publisher: FlayFX
PublisherUrl: https://github.com/FlayFX
PublisherSupportUrl: {repo}/issues
PrivacyUrl: {repo}/blob/main/docs/store/privacy-policy.md
Author: FlayFX
PackageName: EssentialsApp
PackageUrl: {repo}
License: MIT
LicenseUrl: {repo}/blob/main/LICENSE
Copyright: Copyright (c) FlayFX
ShortDescription: An all-in-one, modular desktop toolbox for your PC.
Description: |-
  EssentialsApp gathers the small tools you use every day in one light app:
  PC monitor and cleaner, instant file search, per-app audio mixer, annotated
  screenshots, clipboard history, one-click setups that launch and place your apps,
  Spotify, Claude, social networks and streaming sites built in.
  Install only the apps you need, arrange modules on your Home and pick one of 10 themes.
  Open source (MIT), signed automatic updates. The interface is in French.
Tags:
- toolbox
- productivity
- system-monitor
- file-search
- screenshot
- clipboard
- audio-mixer
- tauri
- open-source
ReleaseNotesUrl: {repo}/releases/tag/v{version}
ManifestType: locale
ManifestVersion: {schema}
"""


def main() -> int:
    if len(sys.argv) != 4:
        print(__doc__)
        return 2
    version, sha, out = sys.argv[1], sys.argv[2].upper(), sys.argv[3]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        print(f"Version invalide : {version}")
        return 2
    if not re.fullmatch(r"[0-9A-F]{64}", sha):
        print(f"SHA-256 invalide : {sha}")
        return 2
    # SHA à zéro = manifeste d'exemple, pas encore soumis.
    sha_note = "  # À REMPLACER par le vrai SHA-256 (artefact winget-manifests du workflow Winget).\n" if set(sha) == {"0"} else ""
    values = {"sha_note": sha_note, "id": ID, "version": version, "sha": sha, "repo": REPO, "schema": SCHEMA}
    folder = os.path.join(out, "f", "FlayFX", "EssentialsApp", version)
    os.makedirs(folder, exist_ok=True)
    files = {
        f"{ID}.yaml": ("version", VERSION_MANIFEST),
        f"{ID}.installer.yaml": ("installer", INSTALLER_MANIFEST),
        f"{ID}.locale.fr-FR.yaml": ("defaultLocale", FR_MANIFEST),
        f"{ID}.locale.en-US.yaml": ("locale", EN_MANIFEST),
    }
    for name, (kind, body) in files.items():
        text = HEADER.format(kind=kind, schema=SCHEMA) + body.format(**values)
        with open(os.path.join(folder, name), "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
    print(folder)
    return 0


if __name__ == "__main__":
    sys.exit(main())
