// Client entry (replaces TanStack Start's default, which hydrates immediately).
// The locale files are separate chunks, so the browser first loads the language
// the server rendered this page in; the first client render then matches the
// HTML. English is the fallback language, so it is fetched afterwards when idle.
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

function loadFallbackWhenIdle() {
  const load = () => void loadLanguageResources("en").catch(() => {});
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(load);
  else window.setTimeout(load, 2000);
}

const rendered = renderedDocumentLanguage() ?? "ar";

loadLanguageResources(rendered)
  // Hydrate even if the chunk fails to load (network blip): keys beat a dead page.
  .catch((error) => console.error("[i18n] locale chunk failed to load", error))
  .finally(() => {
    hydrate();
    if (rendered !== "en") loadFallbackWhenIdle();
  });
