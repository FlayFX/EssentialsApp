// Démo web : un compte Spotify fictif (playlist en cours, playlists, file d'attente).
const art = (hue: number, label: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,55%)"/><stop offset="1" stop-color="hsl(${(hue + 50) % 360},70%,35%)"/></linearGradient></defs><rect width="120" height="120" fill="url(#g)"/><text x="12" y="104" font-family="sans-serif" font-weight="800" font-size="22" fill="white">${label}</text></svg>`)}`;

const SONGS: [string, string, number][] = [
  ["Blinding Lights", "The Weeknd", 200], ["Nuit étoilée", "Les Lumières", 214], ["Midnight City", "M83", 243], ["Electric Dreams", "Neon Club", 263],
  ["Ocean Drive", "Blue Waves", 228], ["Danse avec moi", "Clara Vega", 187], ["Route 66", "The Drivers", 242], ["Lo-fi café", "Chill Room", 145],
  ["Starboy", "The Weeknd", 230], ["Bassline", "DJ Koda", 356], ["Petit matin", "Clara Vega", 171], ["Gold Rush", "The Drivers", 201],
  ["Pluie d'automne", "Mélo", 199], ["Rêverie", "Les Lumières", 305], ["Synthwave 84", "Neon Club", 251], ["Lettre à Paris", "Mélo", 222],
  ["Après minuit", "Nova", 196], ["Sunset Boulevard", "Blue Waves", 233],
];
const tracks = SONGS.map(([name, artist, s], i) => ({
  uri: `spotify:track:demo${i}`, name, duration_ms: s * 1000, artists: [{ name: artist }],
  album: { name: "Démo", images: [{ url: art((i * 47) % 360, "") }] },
}));
const PL = "spotify:playlist:demo-nuit";
let current = 0;

const routes: [RegExp, (m: RegExpMatchArray, body: any) => unknown][] = [
  [/^\/me\/player\/queue/, () => ({ currently_playing: tracks[current], queue: tracks.slice(current + 1, current + 11) })],
  [/^\/me\/player\/devices/, () => ({ devices: [{ id: "pc", name: "Ce PC", type: "Computer", is_active: true }] })],
  [/^\/me\/player\/play/, (_m, body) => {
    const uri = body?.offset?.uri ?? body?.uris?.[0];
    const i = tracks.findIndex((t) => t.uri === uri);
    if (i >= 0) current = i;
    return null;
  }],
  [/^\/me\/player\/recently-played/, () => ({ items: [{ context: { type: "playlist", uri: PL } }] })],
  [/^\/me\/player/, () => ({ is_playing: true, item: tracks[current], context: { type: "playlist", uri: PL } })],
  [/^\/playlists\/demo-nuit\/(items|tracks)/, () => ({ items: tracks.map((t, i) => ({ item: t, added_at: new Date(Date.now() - ((i * 37) % 18) * 86400000 * (i % 3 ? 9 : 1)).toISOString() })), next: null })],
  [/^\/playlists\/demo-nuit/, () => ({ id: "demo-nuit", name: "Nuit électrique", uri: PL, images: [{ url: art(265, "Nuit") }], owner: { display_name: "Toi" }, tracks: { total: tracks.length } })],
  [/^\/me\/playlists/, () => ({ items: [{ id: "demo-nuit", name: "Nuit électrique", uri: PL, images: [{ url: art(265, "Nuit") }], owner: { display_name: "Toi" }, tracks: { total: tracks.length } }] })],
  [/^\/search/, () => ({ playlists: { items: [] }, tracks: { items: tracks.slice(0, 5) } })],
];

localStorage.setItem("essentials.data.spotify.clientId", JSON.stringify("demo"));
localStorage.setItem("essentials.data.spotify.tokens", JSON.stringify({ access: "demo", refresh: "demo", expires: Date.now() + 365 * 864e5 }));

const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith("https://api.spotify.com/v1")) return realFetch(input, init);
  const path = url.slice("https://api.spotify.com/v1".length);
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  for (const [re, fn] of routes) {
    const m = path.match(re);
    if (m) {
      const r = fn(m, body);
      return r == null ? new Response(null, { status: 204 }) : new Response(JSON.stringify(r), { status: 200, headers: { "Content-Type": "application/json" } });
    }
  }
  return new Response(JSON.stringify({ error: { message: "Démo : non disponible" } }), { status: 404 });
};
