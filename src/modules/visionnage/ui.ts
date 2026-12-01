/**
 * Visionnage : briques d'interface façon Netflix (rangées défilantes,
 * cartes, aperçu au survol, fenêtres).
 */

import { esc } from "../../core/ui";
import { isNew, isUpcoming, norm, type Title, type Video, fmtViews, ago } from "./data";

// ---------- Icônes ----------

const svg = (d: string, size = 24, fill = false, extra = "") =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" ${fill ? `fill="currentColor"` : `fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`} aria-hidden="true" ${extra}><path d="${d}"/></svg>`;

export const I = {
  play: (s = 24) => svg("M6 3.5v17a1 1 0 0 0 1.5.86l14-8.5a1 1 0 0 0 0-1.72l-14-8.5A1 1 0 0 0 6 3.5z", s, true),
  info: (s = 24) => svg("M12 2.5a9.5 9.5 0 1 0 0 19a9.5 9.5 0 1 0 0-19M12 11v6M12 7.5v.01", s),
  plus: (s = 20) => svg("M12 5v14M5 12h14", s),
  check: (s = 20) => svg("M5 12.5l4.5 4.5L19 7.5", s),
  down: (s = 20) => svg("M6 9.5l6 6 6-6", s),
  left: (s = 28) => svg("M15 5l-7 7 7 7", s),
  right: (s = 28) => svg("M9 5l7 7-7 7", s),
  close: (s = 22) => svg("M6 6l12 12M18 6L6 18", s),
  search: (s = 22) => svg("M10.5 3.5a7 7 0 1 0 0 14a7 7 0 1 0 0-14M21 21l-5.5-5.5", s),
  gear: (s = 22) => svg("M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3a1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5a1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8a1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5a1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z", s),
  reload: (s = 20) => svg("M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7", s),
  external: (s = 18) => svg("M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5", s),
  back: (s = 22) => svg("M19 12H5M11 6l-6 6 6 6", s),
  muted: (s = 20) => svg("M11 5L6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6", s),
  sound: (s = 20) => svg("M11 5L6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13", s),
  edit: (s = 16) => svg("M4 20h4L19 9l-4-4L4 16zM14 6l4 4", s),
  youtube: (s = 26) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><path fill="#ff0033" d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2C.5 9.1.5 12 .5 12s0 2.9.5 4.8a3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1c.5-1.9.5-4.8.5-4.8s0-2.9-.5-4.8z"/><path fill="#fff" d="M9.7 15.5l5.9-3.5-5.9-3.5z"/></svg>`,
};

// ---------- Cartes ----------

/** Image avec repli lisible si elle ne charge pas. */
export const img = (src: string, alt: string, cls = "") =>
  `<img class="${cls}" src="${esc(src)}" alt="${esc(alt)}" loading="lazy" draggable="false" referrerpolicy="no-referrer"/>`;

const q = (...parts: (string | undefined)[]) => esc(norm(parts.filter(Boolean).join(" ")));

/** Carte d'un film : affiche verticale, ou image paysage si on en a une. */
export function titleCard(t: Title, opts: { landscape?: boolean } = {}): string {
  const land = opts.landscape && t.backdrop;
  const badge = isUpcoming(t) ? `<span class="vn-ribbon soon">Bientôt</span>` : isNew(t) ? `<span class="vn-ribbon">Nouveau</span>` : "";
  return `<button class="vn-card ${land ? "vn-land" : "vn-poster"}" data-t="${esc(t.id)}" data-q="${q(t.title, t.genre, t.director)}" aria-label="${esc(t.title)}">
    ${img(land ? t.backdrop! : t.poster, t.title)}
    ${land ? `<span class="vn-land-title">${esc(t.title)}</span>` : ""}
    <span class="vn-fallback"><span>${esc(t.title)}</span></span>
    ${badge}
  </button>`;
}

export function top10Card(t: Title, rank: number): string {
  return `<div class="vn-top" data-q="${q(t.title, t.genre, t.director)}">
    <span class="vn-num ${rank === 10 ? "ten" : ""}" aria-hidden="true">${rank}</span>
    ${titleCard(t)}
  </div>`;
}

export function videoCard(v: Video): string {
  return `<div class="vn-vid" data-q="${q(v.title, v.channel)}">
    <button class="vn-card vn-land vn-video" data-v="${esc(v.id)}" aria-label="${esc(v.title)}">
      ${img(v.thumb, v.title)}
      <span class="vn-fallback"><span>${esc(v.title)}</span></span>
      ${v.duration ? `<span class="vn-dur">${esc(v.duration)}</span>` : ""}
      <span class="vn-vid-play">${I.play(22)}</span>
    </button>
    <div class="vn-vid-meta">
      <div class="vn-vid-title" title="${esc(v.title)}">${esc(v.title)}</div>
      <div class="vn-vid-sub">${esc(v.channel)}${v.views !== undefined ? ` · ${fmtViews(v.views)}` : ""}${v.published ? ` · ${ago(v.published)}` : ""}</div>
    </div>
  </div>`;
}

/** Cartes grises animées pendant le chargement. */
export const skeletonCards = (n = 8, cls = "vn-poster") =>
  Array.from({ length: n }, () => `<div class="vn-card ${cls} vn-skel" aria-hidden="true"></div>`).join("");

// ---------- Rangée défilante ----------

export function row(opts: { key: string; title: string; body: string; extra?: string; cls?: string; explore?: boolean; sub?: string }): string {
  return `<section class="vn-row ${opts.cls ?? ""}" data-row="${opts.key}">
    <h2 class="vn-row-title"><span>${esc(opts.title)}</span>${opts.explore ? `<button class="vn-explore" data-explore="${opts.key}">Tout explorer <span>${I.right(14)}</span></button>` : ""}${opts.extra ?? ""}</h2>
    ${opts.sub ? `<p class="vn-row-sub">${opts.sub}</p>` : ""}
    <div class="vn-slider">
      <button class="vn-handle prev" aria-label="Précédents" tabindex="-1">${I.left(34)}</button>
      <div class="vn-track">${opts.body}</div>
      <button class="vn-handle next" aria-label="Suivants" tabindex="-1">${I.right(34)}</button>
      <ul class="vn-pages" aria-hidden="true"></ul>
    </div>
  </section>`;
}

/**
 * Défilement d'une rangée : flèches au survol, indicateur de pages,
 * glisser à la souris (avec élan) et molette horizontale (ou Maj + molette).
 */
export function wireSlider(slider: HTMLElement): () => void {
  const track = slider.querySelector<HTMLElement>(".vn-track")!;
  const prev = slider.querySelector<HTMLElement>(".prev")!;
  const next = slider.querySelector<HTMLElement>(".next")!;
  const pages = slider.querySelector<HTMLElement>(".vn-pages")!;
  let pageCount = -1;

  const update = () => {
    const max = track.scrollWidth - track.clientWidth;
    slider.classList.toggle("at-start", track.scrollLeft <= 4);
    slider.classList.toggle("at-end", track.scrollLeft >= max - 4);
    slider.classList.toggle("no-scroll", max <= 4);
    const n = max <= 4 ? 0 : Math.ceil(track.scrollWidth / track.clientWidth - 0.05);
    if (n !== pageCount) {
      pageCount = n;
      pages.innerHTML = n > 1 ? Array.from({ length: n }, () => "<li></li>").join("") : "";
    }
    const cur = max <= 0 ? 0 : Math.round((track.scrollLeft / max) * (n - 1));
    pages.querySelectorAll("li").forEach((li, i) => li.classList.toggle("on", i === cur));
  };

  const page = (dir: number) => track.scrollBy({ left: dir * track.clientWidth * 0.86, behavior: "smooth" });
  prev.onclick = () => page(-1);
  next.onclick = () => page(1);

  // Glisser à la souris, avec élan au lâcher.
  let down = false, dragged = false, startX = 0, startLeft = 0, lastX = 0, lastT = 0, vel = 0, raf = 0;
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === "touch" || e.button !== 0) return;
    cancelAnimationFrame(raf);
    down = true;
    dragged = false;
    startX = lastX = e.clientX;
    startLeft = track.scrollLeft;
    lastT = performance.now();
    vel = 0;
  };
  const onMove = (e: PointerEvent) => {
    if (!down) return;
    const dx = e.clientX - startX;
    if (!dragged && Math.abs(dx) > 6) {
      dragged = true;
      track.classList.add("dragging");
      track.setPointerCapture(e.pointerId);
      slider.dispatchEvent(new CustomEvent("vn-drag", { bubbles: true }));
    }
    if (!dragged) return;
    track.scrollLeft = startLeft - dx;
    const t = performance.now();
    const dt = Math.max(1, t - lastT);
    vel = 0.8 * ((e.clientX - lastX) / dt) + 0.2 * vel;
    lastX = e.clientX;
    lastT = t;
  };
  const onUp = () => {
    if (!down) return;
    down = false;
    if (!dragged) return;
    track.classList.remove("dragging");
    let v = vel * 16;
    const glide = () => {
      if (Math.abs(v) < 0.4) return;
      track.scrollLeft -= v;
      v *= 0.93;
      raf = requestAnimationFrame(glide);
    };
    raf = requestAnimationFrame(glide);
    setTimeout(() => (dragged = false), 0);
  };
  // Un glisser ne doit pas ouvrir la carte sous la souris.
  const onClick = (e: MouseEvent) => {
    if (dragged) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  const onWheel = (e: WheelEvent) => {
    if (e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      track.scrollBy({ left: e.deltaY * 1.5, behavior: "smooth" });
    }
  };
  // Molette sur les flèches : défile la rangée.
  const onHandleWheel = (e: WheelEvent) => {
    e.preventDefault();
    track.scrollBy({ left: (e.deltaY || e.deltaX) * 1.5, behavior: "smooth" });
  };

  track.addEventListener("pointerdown", onDown);
  track.addEventListener("pointermove", onMove);
  track.addEventListener("pointerup", onUp);
  track.addEventListener("pointercancel", onUp);
  track.addEventListener("click", onClick, true);
  track.addEventListener("wheel", onWheel, { passive: false });
  prev.addEventListener("wheel", onHandleWheel, { passive: false });
  next.addEventListener("wheel", onHandleWheel, { passive: false });
  track.addEventListener("scroll", update, { passive: true });
  const ro = new ResizeObserver(update);
  ro.observe(track);
  update();
  (slider as HTMLElement & { vnUpdate?: () => void }).vnUpdate = update;
  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
  };
}

export function refreshSlider(slider: Element | null) {
  (slider as (HTMLElement & { vnUpdate?: () => void }) | null)?.vnUpdate?.();
}

// ---------- Fenêtres ----------

/** Fenêtre sombre façon Netflix, posée sur la page. */
export function vnModal(html: string, cls = ""): { el: HTMLElement; close: () => void; onClose: (fn: () => void) => void } {
  const wrap = document.createElement("div");
  wrap.className = `vn-modal-backdrop ${cls}`;
  wrap.innerHTML = `<div class="vn-modal" role="dialog" aria-modal="true">
    <button class="vn-modal-close" data-close aria-label="Fermer">${I.close(22)}</button>
    ${html}
  </div>`;
  const hooks: (() => void)[] = [];
  const close = () => {
    if (!wrap.isConnected) return;
    document.removeEventListener("keydown", onKey);
    hooks.forEach((h) => h());
    wrap.classList.add("out");
    setTimeout(() => wrap.remove(), 180);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && wrap === [...document.querySelectorAll(".vn-modal-backdrop")].pop()) close();
  };
  wrap.addEventListener("mousedown", (e) => {
    if (e.target === wrap) close();
  });
  wrap.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest("[data-close]")) close();
  });
  document.addEventListener("keydown", onKey);
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add("in"));
  return { el: wrap.querySelector<HTMLElement>(".vn-modal")!, close, onClose: (fn) => hooks.push(fn) };
}

/** Lecteur vidéo (bande-annonce iTunes ou YouTube intégré). */
export function playerModal(opts: { title: string; video?: string; youtube?: string; onFallback?: () => void; fallbackLabel?: string }) {
  const media = opts.youtube
    ? `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(opts.youtube)}?autoplay=1&rel=0&modestbranding=1" title="${esc(opts.title)}"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`
    : `<video src="${esc(opts.video ?? "")}" controls autoplay playsinline></video>`;
  const m = vnModal(`<div class="vn-player">${media}</div>
    <div class="vn-player-bar"><strong>${esc(opts.title)}</strong><span class="grow"></span>
      ${opts.onFallback ? `<button class="vn-link" data-fb>${esc(opts.fallbackLabel ?? "La vidéo ne se lance pas ? Ouvre-la sur YouTube")}</button>` : ""}</div>`, "vn-player-modal");
  m.el.querySelector<HTMLElement>("[data-fb]")?.addEventListener("click", () => {
    m.close();
    opts.onFallback?.();
  });
  m.el.querySelector("video")?.addEventListener("error", () => {
    const p = m.el.querySelector(".vn-player")!;
    p.innerHTML = `<div class="vn-player-error">La bande-annonce ne peut pas être lue ici.${opts.onFallback ? ` <button class="vn-btn grey small" data-fb2>Chercher sur YouTube</button>` : ""}</div>`;
    p.querySelector("[data-fb2]")?.addEventListener("click", () => (m.close(), opts.onFallback?.()));
  });
  m.onClose(() => m.el.querySelector("video")?.pause());
  return m;
}

// ---------- Aperçu au survol ----------

export interface PopHandlers {
  get(id: string): Title | undefined;
  inList(id: string): boolean;
  toggleList(t: Title): boolean;
  play(t: Title): void;
  details(t: Title): void;
}

/** Visuel 16:9 d'un film : image paysage, ou affiche sur fond flouté. */
export function mediaHtml(t: Title, large = false): string {
  if (t.backdrop) return `<img class="vn-media-img" src="${esc(t.backdrop)}" alt="" draggable="false"/>`;
  const src = large ? t.posterLarge : t.poster;
  return `<div class="vn-media-blur" style="background-image:url('${esc(src)}')"></div>
    <img class="vn-media-poster" src="${esc(src)}" alt="" draggable="false"/>`;
}

export function metaLine(t: Title): string {
  const bits: string[] = [];
  if (isUpcoming(t)) bits.push(`<span class="vn-new">Bientôt disponible</span>`);
  else if (isNew(t)) bits.push(`<span class="vn-new">Nouveau</span>`);
  if (t.rating) bits.push(`<span class="vn-new">${Math.round(t.rating * 10)} % de bonnes notes</span>`);
  if (t.year) bits.push(`<span>${t.year}</span>`);
  bits.push(`<span class="vn-hd">HD</span>`);
  return bits.join("");
}

/**
 * Carte agrandie qui apparaît au-dessus d'une affiche après un court survol,
 * comme sur Netflix (lecture, ma liste, plus d'infos).
 */
export function wireHoverPreview(root: HTMLElement, h: PopHandlers): () => void {
  let timer = 0;
  let pop: HTMLElement | null = null;
  let suppressed = false;

  const close = () => {
    clearTimeout(timer);
    if (!pop) return;
    const p = pop;
    pop = null;
    p.classList.remove("in");
    setTimeout(() => p.remove(), 160);
  };

  const open = (card: HTMLElement) => {
    const t = h.get(card.dataset.t!);
    if (!t || !card.isConnected) return;
    close();
    const r = card.getBoundingClientRect();
    const bounds = root.getBoundingClientRect();
    const W = Math.min(Math.max(r.width * 1.5, 300), 380);
    const mediaH = (W * 9) / 16;
    let left = r.left + r.width / 2 - W / 2;
    left = Math.max(bounds.left + 12, Math.min(left, bounds.right - W - 12));
    let top = r.top + r.height / 2 - mediaH / 2 - 30;
    top = Math.max(8, Math.min(top, window.innerHeight - mediaH - 150));
    const saved = h.inList(t.id);
    const el = document.createElement("div");
    el.className = "vn-pop";
    el.style.cssText = `left:${left}px;top:${top}px;width:${W}px;transform-origin:${r.left + r.width / 2 - left}px ${r.top + r.height / 2 - top}px`;
    el.innerHTML = `<div class="vn-pop-media" data-a="details">${mediaHtml(t)}<div class="vn-pop-shade"></div><div class="vn-pop-title">${esc(t.title)}</div></div>
      <div class="vn-pop-info">
        <div class="vn-pop-btns">
          <button class="vn-circ white" data-a="play" title="Bande-annonce">${I.play(18)}</button>
          <button class="vn-circ" data-a="list" title="${saved ? "Retirer de ma liste" : "Ajouter à ma liste"}">${saved ? I.check(18) : I.plus(18)}</button>
          <span class="grow"></span>
          <button class="vn-circ" data-a="details" title="Plus d'infos">${I.down(18)}</button>
        </div>
        <div class="vn-meta">${metaLine(t)}</div>
        <div class="vn-pop-tags">${[t.genre, t.director].filter(Boolean).map((x) => esc(x!)).join('<i>•</i>')}</div>
      </div>`;
    el.addEventListener("mouseleave", close);
    el.addEventListener("click", (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>("[data-a]")?.dataset.a;
      if (a === "play") (close(), h.play(t));
      if (a === "details") (close(), h.details(t));
      if (a === "list") {
        const on = h.toggleList(t);
        const b = el.querySelector<HTMLElement>('[data-a="list"]')!;
        b.innerHTML = on ? I.check(18) : I.plus(18);
        b.title = on ? "Retirer de ma liste" : "Ajouter à ma liste";
      }
    });
    document.body.appendChild(el);
    pop = el;
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("in")));
  };

  const onOver = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || suppressed) return;
    const card = (e.target as HTMLElement).closest<HTMLElement>(".vn-card[data-t]");
    if (!card || card.classList.contains("vn-skel")) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => open(card), 520);
  };
  const onOut = (e: PointerEvent) => {
    const card = (e.target as HTMLElement).closest(".vn-card[data-t]");
    if (card && !card.contains(e.relatedTarget as Node)) clearTimeout(timer);
  };
  const onDrag = () => {
    close();
    suppressed = true;
    setTimeout(() => (suppressed = false), 400);
  };
  const onScroll = () => close();
  root.addEventListener("pointerover", onOver);
  root.addEventListener("pointerout", onOut);
  root.addEventListener("vn-drag", onDrag);
  document.addEventListener("scroll", onScroll, true);
  return () => {
    close();
    root.removeEventListener("pointerover", onOver);
    root.removeEventListener("pointerout", onOut);
    root.removeEventListener("vn-drag", onDrag);
    document.removeEventListener("scroll", onScroll, true);
  };
}
