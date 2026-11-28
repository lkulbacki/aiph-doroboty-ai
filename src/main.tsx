import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { startConsentRuntime } from "./features/analytics/client";
import { App } from "./features/prototype/app";
import "./app/globals.css";

startConsentRuntime();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
