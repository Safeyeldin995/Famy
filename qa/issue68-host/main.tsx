import { registerAllLanguages } from "@/lib/i18n/serverResources";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "@/styles.css";

registerAllLanguages();

const root = document.getElementById("root");
if (!root) throw new Error("Issue 68 harness root missing");
createRoot(root).render(<App />);
