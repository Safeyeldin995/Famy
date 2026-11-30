// Vitest (web projects): register both locales before any test runs, like the server does.
import { registerAllLanguages } from "./serverResources";

registerAllLanguages();
