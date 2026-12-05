# Logiciels tiers

## librespot (licence MIT)
Le lecteur Spotify intégré (`src-tauri/src/spotify_engine.rs`) utilise
[librespot](https://github.com/librespot-org/librespot) pour ouvrir la session
Spotify, jouer l'audio et apparaître comme appareil Spotify Connect.

## Spotifast (licence MIT)
L'intégration suit l'architecture de [Spotifast](https://github.com/crmne/spotifast)
(Carmine Paolino) : session de lecture séparée de l'API Web, connexion OAuth avec
l'identité de lecture de Spotify, état du lecteur poussé à l'interface, paroles
synchronisées via [LRCLIB](https://lrclib.net).

> Permission is hereby granted, free of charge, to any person obtaining a copy of
> this software and associated documentation files (the "Software"), to deal in
> the Software without restriction, including without limitation the rights to
> use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
> the Software, and to permit persons to whom the Software is furnished to do so,
> subject to the following conditions: The above copyright notice and this
> permission notice shall be included in all copies or substantial portions of the
> Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
