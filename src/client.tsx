// Client entry (replaces TanStack Start's default, which hydrates immediately).
// Arabic ships with the app; English is a separate chunk. For a page the server
// rendered in English, load that chunk first so the first client render matches
// the HTML. Arabic pages hydrate at once.
import { StrictMode, startTransition } from "react";
import { hydrateRoot } from "react-dom/client";
import { StartClient } from "@tanstack/react-start/client";
import { loadLanguageResources, renderedDocumentLanguage } from "./lib/i18n";

function hydrate() {
  startTransition(() => {
    hydrateRoot(
      document,
      <StrictMode>
        <StartClient />
      </StrictMode>,
    );
  });
}

const rendered = renderedDocumentLanguage() ?? "ar";

if (rendered === "ar") {
  hydrate();
} else {
  loadLanguageResources(rendered)
    // Hydrate even if the chunk fails to load (network blip): keys beat a dead page.
    .catch((error) => console.error("[i18n] locale chunk failed to load", error))
    .finally(hydrate);
}
