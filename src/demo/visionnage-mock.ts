/**
 * Démo web : faux catalogue pour Visionnage (format des flux iTunes) et
 * fausses tendances pour l'app YouTube (format de l'API YouTube), avec des
 * affiches et vignettes dessinées en SVG (aucune image distante). Chaînes et
 * vidéos inventées.
 */

interface Film { t: string; d: string; g: string; gid: string; r: string; s: string; h: [number, number] }

const FILMS: Film[] = [
  { t: "Dune : Deuxième partie", d: "Denis Villeneuve", g: "Science-fiction et fantastique", gid: "4413", r: "2025-11-14", h: [28, 18], s: "Paul Atréides s'unit à Chani et aux Fremen pour mener la révolte contre ceux qui ont anéanti sa famille. Face à un choix entre l'amour de sa vie et le destin de l'univers, il doit empêcher un terrible futur que lui seul peut prévoir." },
  { t: "Le Comte de Monte-Cristo", d: "Matthieu Delaporte, Alexandre de La Patellière", g: "Action et aventure", gid: "4401", r: "2025-10-02", h: [205, 230], s: "Victime d'un complot, le jeune Edmond Dantès est arrêté le jour de son mariage pour un crime qu'il n'a pas commis. Après quatorze ans de détention au château d'If, il parvient à s'évader et revient, riche et méconnaissable, pour se venger." },
  { t: "Le Robot sauvage", d: "Chris Sanders", g: "À voir en famille", gid: "4410", r: "2025-11-20", h: [150, 40], s: "Après un naufrage, un robot se retrouve sur une île sauvage. Pour survivre, il doit s'adapter à son environnement et nouer des liens avec les animaux, jusqu'à adopter un oisillon orphelin." },
  { t: "Conclave", d: "Edward Berger", g: "Drames captivants", gid: "4406", r: "2025-09-18", h: [0, 30], s: "À la mort du pape, le cardinal Lawrence est chargé d'organiser le conclave. Enfermé avec les cardinaux du monde entier, il découvre un secret qui pourrait ébranler les fondations de l'Église." },
  { t: "Gladiator II", d: "Ridley Scott", g: "Action et aventure", gid: "4401", r: "2025-08-28", h: [32, 12], s: "Des années après la mort de Maximus, Lucius est contraint d'entrer dans le Colisée. Il doit puiser dans son passé pour trouver la force de rendre à Rome sa gloire perdue." },
  { t: "The Substance", d: "Coralie Fargeat", g: "Films d'horreur", gid: "4408", r: "2025-07-10", h: [330, 60], s: "Une star déchue se voit proposer une substance révolutionnaire qui promet de créer une version plus jeune et plus belle d'elle-même. Une seule règle : partager le temps, équitablement." },
  { t: "Un p'tit truc en plus", d: "Artus", g: "Comédies", gid: "4404", r: "2025-06-05", h: [45, 190], s: "Pour échapper à la police, un fils et son père en cavale trouvent refuge dans une colonie de vacances pour jeunes adultes en situation de handicap, en se faisant passer pour un pensionnaire et son éducateur." },
  { t: "L'Amour ouf", d: "Gilles Lellouche", g: "Drames captivants", gid: "4406", r: "2025-10-23", h: [350, 210], s: "Les années 80, dans le nord de la France. Jackie et Clotaire grandissent entre les bancs du lycée et les docks. Elle étudie, il traîne. Puis leurs destins se croisent, et c'est l'amour fou." },
  { t: "Vaiana 2", d: "David G. Derrick Jr.", g: "À voir en famille", gid: "4410", r: "2025-11-27", h: [185, 160], s: "Après avoir reçu un appel inattendu de ses ancêtres, Vaiana repart vers les mers lointaines d'Océanie avec un nouvel équipage, pour une aventure comme elle n'en a jamais connu." },
  { t: "Nosferatu", d: "Robert Eggers", g: "Films d'horreur", gid: "4408", r: "2025-05-22", h: [220, 260], s: "Une histoire gothique d'obsession entre une jeune femme hantée et le terrifiant vampire qui s'est épris d'elle, semant l'horreur sur son passage." },
  { t: "Mission: Impossible – The Final Reckoning", d: "Christopher McQuarrie", g: "Action et aventure", gid: "4401", r: "2025-11-06", h: [15, 0], s: "Ethan Hunt et l'équipe de l'IMF affrontent leur mission la plus périlleuse : retrouver une intelligence artificielle capable de contrôler le monde avant qu'elle ne tombe entre de mauvaises mains." },
  { t: "Anora", d: "Sean Baker", g: "Comédies", gid: "4404", r: "2025-04-17", h: [300, 330], s: "Anora, jeune strip-teaseuse de Brooklyn, rencontre le fils d'un oligarque russe et l'épouse sur un coup de tête. Quand la nouvelle arrive en Russie, ses parents débarquent à New York pour faire annuler le mariage." },
  { t: "Superman", d: "James Gunn", g: "Science-fiction et fantastique", gid: "4413", r: "2025-10-16", h: [215, 0], s: "Clark Kent tente de concilier son héritage kryptonien et son éducation humaine dans le Kansas, tout en incarnant la vérité, la justice et un idéal que certains jugent dépassé." },
  { t: "Les Quatre Fantastiques : Premiers pas", d: "Matt Shakman", g: "Science-fiction et fantastique", gid: "4413", r: "2025-12-04", h: [200, 25], s: "Dans un monde rétro-futuriste inspiré des années 60, la première famille de Marvel doit concilier vie de famille et défense de la Terre face à Galactus, dévoreur de planètes." },
  { t: "Jurassic World : Renaissance", d: "Gareth Edwards", g: "Action et aventure", gid: "4401", r: "2025-09-25", h: [95, 40], s: "Cinq ans après les événements de Dominion, une équipe d'experts part en mission secrète sur une île interdite pour prélever l'ADN des trois plus grandes créatures de la Terre." },
  { t: "Black Dog", d: "Guan Hu", g: "Drames captivants", gid: "4406", r: "2025-03-13", h: [40, 70], s: "De retour dans sa ville natale aux portes du désert de Gobi, un ancien détenu se lie d'amitié avec un chien errant noir. Ensemble, ces deux âmes solitaires vont reprendre la route." },
  { t: "Zootopie 2", d: "Jared Bush, Byron Howard", g: "À voir en famille", gid: "4410", r: "2025-11-26", h: [170, 280], s: "Judy Hopps et Nick Wilde se lancent sur la piste d'un mystérieux reptile qui bouleverse la ville de Zootopie. Pour résoudre l'affaire, ils devront passer sous couverture dans des quartiers inconnus." },
  { t: "Heretic", d: "Scott Beck, Bryan Woods", g: "Thrillers à couper le souffle", gid: "4416", r: "2025-06-26", h: [10, 45], s: "Deux jeunes missionnaires frappent à la porte d'un homme charmant mais énigmatique. Leur visite tourne au jeu du chat et de la souris dans une maison piégée." },
  { t: "Le Mélange des genres", d: "Michel Leclerc", g: "Comédies", gid: "4404", r: "2025-05-08", h: [320, 50], s: "Une policière infiltrée dans un collectif féministe se retrouve à défendre un comédien accusé à tort. Une comédie vive sur les malentendus de notre époque." },
  { t: "Companion", d: "Drew Hancock", g: "Thrillers à couper le souffle", gid: "4416", r: "2025-08-07", h: [190, 340], s: "Un week-end entre amis dans une maison isolée vire au cauchemar lorsqu'un secret sur l'une des invitées est révélé." },
  { t: "Sinners", d: "Ryan Coogler", g: "Films d'horreur", gid: "4408", r: "2025-07-31", h: [18, 280], s: "Deux frères jumeaux retournent dans leur ville natale du Mississippi pour un nouveau départ. Ils découvrent qu'un mal bien plus grand les y attend." },
  { t: "F1 le film", d: "Joseph Kosinski", g: "Action et aventure", gid: "4401", r: "2025-11-12", h: [5, 210], s: "Un ancien pilote prodige des années 90 sort de sa retraite pour faire équipe avec un jeune talent au sein de l'écurie la plus faible du championnat." },
  { t: "Flow, le chat qui n'avait plus peur de l'eau", d: "Gints Zilbalodis", g: "À voir en famille", gid: "4410", r: "2025-02-20", h: [190, 120], s: "Un chat solitaire voit sa maison dévastée par une grande inondation. Il trouve refuge sur un bateau peuplé d'animaux et va devoir s'entendre avec eux." },
  { t: "Emilia Pérez", d: "Jacques Audiard", g: "Drames captivants", gid: "4406", r: "2025-01-30", h: [330, 15], s: "Avocate sous-payée, Rita reçoit une offre inattendue : aider le chef d'un cartel à disparaître pour devenir la femme qu'il a toujours rêvé d'être." },
  { t: "Mickey 17", d: "Bong Joon-ho", g: "Science-fiction et fantastique", gid: "4413", r: "2025-12-11", h: [165, 200], s: "Mickey est un « remplaçable », un employé envoyé en mission sur une planète glacée et recréé à chaque fois qu'il meurt. Jusqu'au jour où sa dix-septième version rencontre la dix-huitième." },
  { t: "Le Panache", d: "Jennifer Devoldère", g: "Comédies", gid: "4404", r: "2025-03-27", h: [25, 300], s: "Colin, un adolescent bègue, intègre un nouveau lycée. Son professeur de théâtre lui propose de jouer Cyrano de Bergerac. Le début d'une aventure qui va tout changer." },
];

const enc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Coupe un titre en lignes courtes pour l'affiche. */
function lines(t: string, max = 13): string[] {
  const out: string[] = [];
  let cur = "";
  t.split(/\s+/).forEach((w) => {
    if ((cur + " " + w).trim().length > max && cur) {
      out.push(cur);
      cur = w;
    } else cur = (cur + " " + w).trim();
  });
  if (cur) out.push(cur);
  return out.slice(0, 4);
}

/** Affiche de film dessinée (dégradé, formes, titre). */
function poster(f: Film, i: number): string {
  const [a, b] = f.h;
  const ls = lines(f.t.toUpperCase());
  const size = ls.some((l) => l.length > 10) ? 40 : 50;
  const shapes = [
    `<circle cx="300" cy="230" r="150" fill="hsl(${a},80%,62%)" opacity=".55"/><circle cx="300" cy="230" r="90" fill="hsl(${a},90%,75%)" opacity=".5"/>`,
    `<path d="M0 420 L140 250 L230 340 L330 190 L400 280 L400 600 L0 600Z" fill="hsl(${b},45%,12%)" opacity=".9"/><circle cx="110" cy="150" r="60" fill="hsl(${a},90%,70%)" opacity=".7"/>`,
    `<rect x="70" y="80" width="260" height="330" rx="130" fill="hsl(${a},70%,55%)" opacity=".35"/><rect x="120" y="140" width="160" height="230" rx="80" fill="hsl(${b},70%,60%)" opacity=".45"/>`,
    `<path d="M200 60 L360 420 L40 420Z" fill="hsl(${a},75%,58%)" opacity=".45"/><path d="M200 160 L300 420 L100 420Z" fill="hsl(${b},80%,65%)" opacity=".5"/>`,
  ][i % 4];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600">
<defs><linearGradient id="g" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="hsl(${a},65%,32%)"/><stop offset=".65" stop-color="hsl(${b},60%,14%)"/><stop offset="1" stop-color="#050505"/></linearGradient>
<linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".85"/></linearGradient></defs>
<rect width="400" height="600" fill="url(#g)"/>${shapes}<rect width="400" height="600" fill="url(#f)"/>
<text x="200" y="44" text-anchor="middle" font-family="Arial" font-size="14" letter-spacing="3" fill="#fff" opacity=".75">${enc(f.d.split(",")[0].toUpperCase())}</text>
${ls.map((l, k) => `<text x="200" y="${560 - (ls.length - 1 - k) * (size + 4) - 26}" text-anchor="middle" font-family="Arial Black, Arial" font-weight="900" font-size="${size}" fill="#fff">${enc(l)}</text>`).join("")}
<text x="200" y="580" text-anchor="middle" font-family="Arial" font-size="12" letter-spacing="4" fill="#fff" opacity=".6">AU CINÉMA ET EN VOD</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Dates de la démo décalées pour que les dernières sorties soient toujours récentes. */
const SHIFT = Date.now() - new Date("2025-12-11").getTime() - 20 * 86400_000;
const shifted = (iso: string) => new Date(new Date(iso).getTime() + SHIFT).toISOString().slice(0, 10);

function entry(f: Film, i: number) {
  const r = shifted(f.r);
  return {
    "im:name": { label: f.t },
    "im:image": [{ label: poster(f, i), attributes: { height: "170" } }],
    summary: { label: f.s },
    link: [{ attributes: { rel: "alternate", type: "text/html", href: `https://tv.apple.com/fr/movie/${i}` } }],
    id: { label: `https://itunes.apple.com/fr/movie/id${1000 + i}`, attributes: { "im:id": String(1000 + i) } },
    "im:artist": { label: f.d },
    category: { attributes: { "im:id": f.gid, term: f.g, label: f.g } },
    "im:releaseDate": { label: `${r}T00:00:00-07:00`, attributes: { label: r } },
  };
}

const CHANNELS = ["Cuisine Facile", "Tech Décrypté", "Le Labo Science", "Voyages en Van", "Rire & Chansons TV", "Foot Replay", "Studio Musique", "Gaming Nation"];
const VIDEOS = [
  "J'ai testé le pire hôtel de Paris (honnêtement)", "Le nouveau smartphone pliable : 2 semaines avec", "Pourquoi le ciel est bleu ? L'explication complète",
  "Road trip en Islande : 10 jours en van aménagé", "Les 50 meilleurs buts de la saison", "Live acoustique : session sous la pluie",
  "Recette du gratin dauphinois de ma grand-mère", "On a construit une maison en 48 h", "Le jeu le plus attendu de l'année : premières minutes",
  "Sketch : quand tes parents découvrent les réseaux", "Comment fonctionne vraiment un trou noir", "Résumé du match : une fin de folie",
  "Je cuisine uniquement avec un barbecue pendant 7 jours", "Les secrets d'un aéroport la nuit", "Mon setup de bureau 2026 (petit budget)",
  "Concert complet au bord du lac", "On teste les gadgets les plus bizarres d'internet", "24 h dans un train de nuit en Europe",
];

/** Démo : vidéos par catégorie (identifiants YouTube). Tout est inventé. */
const BY_CAT: Record<string, { channels: string[]; titles: string[] }> = {
  "10": {
    channels: ["Studio Musique", "Les Sessions du Toit", "Pop Studio FR", "Chorale du Dimanche"],
    titles: ["Session live : nouvelle chanson en acoustique", "Le clip officiel tourné en un seul plan", "Reprise piano-voix d'un classique des années 80",
      "Concert complet au bord du lac", "Les coulisses de l'enregistrement de l'album", "Freestyle en studio avec l'orchestre", "Ma playlist pour travailler (2 h)", "Duo surprise dans le métro"],
  },
  "20": {
    channels: ["Gaming Nation", "Speedrun Café", "La Guilde du Pixel", "Partie Rapide"],
    titles: ["Le jeu le plus attendu de l'année : premières minutes", "Speedrun record du monde en direct", "On finit le jeu sans jamais sauter",
      "Les 10 secrets cachés que personne n'a trouvés", "Tournoi entre abonnés : la finale", "J'ai construit une ville entière en 30 jours", "Test complet : vaut-il son prix ?", "Mode coop : la mission impossible"],
  },
  "24": {
    channels: ["Rire & Chansons TV", "Les Copains d'Abord", "Défi du Jour", "Studio Sketch"],
    titles: ["Sketch : quand tes parents découvrent les réseaux", "On a construit une maison en 48 h", "J'ai testé le pire hôtel de Paris (honnêtement)",
      "On teste les gadgets les plus bizarres d'internet", "Caméra cachée au supermarché", "24 h sans téléphone : le défi", "Le quiz le plus difficile de France", "Imitations en chaîne"],
  },
  "17": {
    channels: ["Foot Replay", "Vélo Passion", "Basket Fr Highlights", "Courir Mieux"],
    titles: ["Résumé du match : une fin de folie", "Les 50 meilleurs buts de la saison", "L'étape de montagne la plus dure du Tour",
      "Panier au buzzer : les meilleures fins de match", "Préparer son premier marathon", "Dans les vestiaires avant la finale", "Le geste technique de la semaine", "Analyse tactique : pourquoi ça a marché"],
  },
  "28": {
    channels: ["Tech Décrypté", "Le Labo Science", "Ciel & Étoiles", "Bricolo Numérique"],
    titles: ["Le nouveau smartphone pliable : 2 semaines avec", "Comment fonctionne vraiment un trou noir", "Pourquoi le ciel est bleu ? L'explication complète",
      "Mon setup de bureau 2026 (petit budget)", "On démonte une voiture électrique", "Les secrets d'un aéroport la nuit", "Construire un robot avec 20 €", "L'expérience qui a changé la physique"],
  },
};

/** Démo : vidéos « déjà regardées » pour la rangée Reprendre de l'app YouTube. */
export function demoYoutubeRecent() {
  const t = Date.now();
  return [
    { id: "demo-r1", title: "Road trip en Islande : 10 jours en van aménagé", channel: "Voyages en Van", thumb: thumb(3, "Road trip en Islande"), at: t - 40 * 60_000 },
    { id: "demo-r2", title: "Recette du gratin dauphinois de ma grand-mère", channel: "Cuisine Facile", thumb: thumb(6, "Gratin dauphinois"), at: t - 5 * 3600_000 },
    { id: "demo-r3", title: "Comment fonctionne vraiment un trou noir", channel: "Le Labo Science", thumb: thumb(10, "Trou noir"), at: t - 26 * 3600_000 },
    { id: "demo-r4", title: "Live acoustique : session sous la pluie", channel: "Studio Musique", thumb: thumb(5, "Live acoustique"), at: t - 3 * 86400_000 },
  ];
}

function thumb(i: number, title: string): string {
  const h = (i * 47) % 360;
  const words = lines(title.toUpperCase(), 18).slice(0, 2);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h},75%,45%)"/><stop offset="1" stop-color="hsl(${(h + 60) % 360},70%,18%)"/></linearGradient></defs>
<rect width="640" height="360" fill="url(#g)"/><circle cx="520" cy="120" r="140" fill="#fff" opacity=".12"/><circle cx="470" cy="210" r="70" fill="hsl(${(h + 180) % 360},90%,60%)" opacity=".6"/>
${words.map((w, k) => `<text x="34" y="${250 + k * 50}" font-family="Arial Black, Arial" font-weight="900" font-size="40" fill="#fff" stroke="#000" stroke-width="2" paint-order="stroke">${enc(w)}</text>`).join("")}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function visionnageMock(url: string): string {
  if (url.includes("googleapis.com/youtube")) {
    // Démo : une clé « demo-erreur » montre l'état d'erreur de l'app YouTube.
    if (url.includes("key=demo-erreur")) throw "Le service a répondu 400 : API key not valid. Please pass a valid API key.";
    if (url.includes("maxResults=1&")) return JSON.stringify({ items: [] });
    const cat = url.match(/videoCategoryId=(\d+)/)?.[1] ?? "";
    const set = BY_CAT[cat];
    const titles = set ? set.titles : VIDEOS;
    const channels = set ? set.channels : CHANNELS;
    const off = Number(cat || 0) % 7;
    return JSON.stringify({
      items: titles.map((t, i) => ({
        id: `demo${cat}-${i}`,
        snippet: { title: t, channelTitle: channels[i % channels.length], publishedAt: new Date(Date.now() - (i + 1) * 5 * 3600_000).toISOString(), thumbnails: { high: { url: thumb(i + off, t) } } },
        statistics: { viewCount: String(Math.round(3_400_000 / (i + 1) + 12_345)) },
        contentDetails: { duration: `PT${(i * 7) % 40 + 4}M${(i * 13) % 60}S` },
      })),
    });
  }
  if (url.includes("themoviedb.org")) throw "Démo : TMDB n'est pas simulé (le catalogue iTunes est utilisé).";
  const genre = url.match(/genre=(\d+)/)?.[1];
  const all = FILMS.map((f, i) => ({ f, i }));
  // Démo : chaque genre reçoit ses films, complétés pour remplir la rangée.
  const list = genre
    ? [...all.filter((x) => x.f.gid === genre), ...all.filter((x) => x.f.gid !== genre).sort((a, b) => ((a.i * 7 + Number(genre)) % 13) - ((b.i * 7 + Number(genre)) % 13))].slice(0, 12)
    : all;
  return JSON.stringify({ feed: { entry: list.map((x) => entry(x.f, x.i)) } });
}
