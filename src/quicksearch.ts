/**
 * Recherche sur le Bureau : petite fenêtre transparente ouverte par le
 * raccourci de recherche quand l'app n'est pas au premier plan.
 * Ce qui ouvre une page est envoyé à la fenêtre principale.
 */

import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/plus-jakarta-sans/800.css";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import "./bento.css";
import { applyTheme, currentTheme } from "./core/themes";
import { setNavigate } from "./core/registry";
import { attachSearch, openSearch } from "./shared/search";

applyTheme(currentTheme());

const hide = () => invoke("quicksearch_hide");
const navigate = (route: string) => invoke("quicksearch_navigate", { route });
setNavigate(navigate);

attachSearch(null, navigate, { standalone: true, onClose: hide });
openSearch();

const win = getCurrentWindow();
// Réouverture par le raccourci : barre vide et prête à taper.
win.listen("open-search", () => openSearch());
// Clic ailleurs : la fenêtre se cache, comme la recherche de Windows.
win.onFocusChanged(({ payload: focused }) => {
  if (!focused) hide();
});
