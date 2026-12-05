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
const artistId = (n: string) => n.toLowerCase().replace(/[^a-z]/g, "");
const tracks = SONGS.map(([name, artist, s], i) => ({
  id: `demo${i}`, uri: `spotify:track:demo${i}`, name, duration_ms: s * 1000, explicit: i % 7 === 3,
  artists: [{ id: artistId(artist), name: artist, uri: `spotify:artist:${artistId(artist)}` }],
  album: { id: `alb${i % 6}`, uri: `spotify:album:alb${i % 6}`, name: ["After Hours", "Horizons", "Synth City", "Coastline", "Été", "Night Shift"][i % 6], images: [{ url: art((i * 47) % 360, ""), width: 120 }], artists: [{ id: artistId(artist), name: artist }], release_date: "2024-05-10", album_type: "album" },
}));
const playlistsDemo = [
  ["demo-nuit", "Nuit électrique", 265], ["chill", "Chill du dimanche", 160], ["sport", "Sport à fond", 10], ["focus", "Focus profond", 210],
  ["rap", "Rap FR du moment", 330], ["roadtrip", "Road trip", 40], ["retro", "Années 80", 290], ["jazz", "Jazz du soir", 30],
].map(([id, name, hue]) => ({ id, name, uri: `spotify:playlist:${id}`, images: [{ url: art(Number(hue), String(name).split(" ")[0]), width: 300 }], owner: { display_name: "Toi" }, tracks: { total: tracks.length } }));
const artistsDemo = [...new Map(tracks.map((t) => [t.artists[0].id, t.artists[0]])).values()].map((a, i) => ({ ...a, images: [{ url: art((i * 61) % 360, a.name.split(" ")[0]), width: 300 }], followers: { total: 120000 + i * 53211 } }));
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
  [/^\/me\/player\/recently-played/, () => ({ items: [{ track: tracks[0], context: { type: "playlist", uri: PL } }, { track: tracks[1], context: { type: "playlist", uri: "spotify:playlist:chill" } }, { track: tracks[2], context: { type: "album", uri: "spotify:album:alb2" } }, { track: tracks[3], context: { type: "playlist", uri: "spotify:playlist:focus" } }] })],
  [/^\/me\/player\/(pause|play|next|previous|seek|volume|shuffle|repeat)/, (m) => { if (m[1] === "next") current = (current + 1) % tracks.length; if (m[1] === "previous") current = Math.max(0, current - 1); return null; }],
  [/^\/me\/player/, () => ({ is_playing: true, item: tracks[current], progress_ms: 74000, shuffle_state: false, repeat_state: "off", device: { name: "EssentialsApp (PC)", volume_percent: 62 }, context: { type: "playlist", uri: PL } })],
  [/^\/playlists\/[a-z-]+\/(items|tracks)/, () => ({ items: tracks.map((t, i) => ({ item: t, added_at: new Date(Date.now() - ((i * 37) % 18) * 86400000 * (i % 3 ? 9 : 1)).toISOString() })), next: null })],
  [/^\/playlists\/([a-z-]+)/, (m) => ({ ...(playlistsDemo.find((p) => p.id === m[1]) ?? playlistsDemo[0]), description: "Une playlist de démonstration." })],
  [/^\/me\/playlists/, () => ({ items: playlistsDemo })],
  [/^\/me\/tracks/, (_m, body) => (body ? null : { items: tracks.slice(0, 12).map((t, i) => ({ track: t, added_at: new Date(Date.now() - i * 86400000).toISOString() })), next: null })],
  [/^\/me\/top\/artists/, () => ({ items: artistsDemo })],
  [/^\/me\/top\/tracks/, () => ({ items: tracks.slice(0, 6) })],
  [/^\/albums\/(\w+)/, (m) => { const t = tracks.find((x) => x.album.id === m[1]) ?? tracks[0]; return { ...t.album, total_tracks: 3, tracks: { items: tracks.filter((x) => x.album.id === t.album.id) } }; }],
  [/^\/artists\/(\w+)\/top-tracks/, (m) => ({ tracks: tracks.filter((t) => t.artists[0].id === m[1]).concat(tracks.slice(0, 3)) })],
  [/^\/artists\/(\w+)\/albums/, (m) => ({ items: [...new Map(tracks.filter((t) => t.artists[0].id === m[1]).map((t) => [t.album.id, t.album])).values()] })],
  [/^\/artists\/(\w+)/, (m) => artistsDemo.find((a) => a.id === m[1]) ?? artistsDemo[0]],
  [/^\/search/, () => ({ playlists: { items: playlistsDemo.slice(0, 4) }, tracks: { items: tracks.slice(0, 5) }, artists: { items: artistsDemo.slice(0, 5) }, albums: { items: [...new Map(tracks.map((t) => [t.album.id, t.album])).values()] } })],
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
