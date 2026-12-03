// Point d'entrée de la démo web : faux cœur natif, puis l'app normale.
import "./tauri-mock";
import "./spotify-mock";
import "../main";

const banner = document.createElement("div");
banner.className = "demo-banner";
banner.textContent = "Démo web · données fictives · les fonctions du PC sont dans l'app Windows";
document.body.appendChild(banner);
