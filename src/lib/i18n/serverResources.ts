// Server and test side: both languages are registered synchronously at startup,
// so SSR can render either language for any request. The browser instead loads
// only the rendered language's chunk (see src/client.tsx).
import en from "./locales/en";
import ar from "./locales/ar";
import { registerLanguageResources } from "./index";

registerLanguageResources({ en, ar });
