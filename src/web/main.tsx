/** The entry of the web app. The fonts and the styles come in before the app renders. */

// Only the weights that tokens.css names are loaded: --weight-regular (400) and --weight-semibold (600).
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/600.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/app.css";
import "./styles/setup.css";
import "./styles/game.css";
import "./styles/visualizations.css";
import "./styles/forms.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";

const container = document.getElementById("root");
if (container === null) {
  throw new Error("The page has no element with the id root.");
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
