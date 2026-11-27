import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import SeedPage from "./SeedPage";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SeedPage />
  </StrictMode>,
);
