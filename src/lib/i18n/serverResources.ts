// Server and test side: both languages are registered synchronously at startup,
// so SSR can render either language for any request. The browser instead loads
// only the rendered language's chunk (see src/client.tsx).
//
// This is an explicit call, not a side-effect import: package.json declares
// "sideEffects": false, so a bare `import "./serverResources"` would be dropped
// from the production bundle.
import en from "./locales/en";
import ar from "./locales/ar";
import { registerLanguageResources } from "./index";

export function registerAllLanguages(): void {
  registerLanguageResources({ en, ar });
}
