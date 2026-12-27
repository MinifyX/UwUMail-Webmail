import "@fontsource-variable/rubik";
import "@fontsource-variable/dm-sans";
import "./styles/app.css";
import "./i18n";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { loadNyuPoses } from "@uwusuite/design";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { applyUiFont } from "./lib/fonts";
import { releaseAttachments } from "./lib/queries";
import { applyStoredAppearance } from "./lib/theme";
import { useSettings } from "./state/settings";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 },
  },
});
releaseAttachments(queryClient);

// Theme, motion, accent and the chosen font before the first paint.
applyStoredAppearance();
applyUiFont(useSettings.getState().font);
useSettings.subscribe((state, previous) => {
  if (state.font !== previous.font) applyUiFont(state.font);
});

// Nyu's painted poses come from the server (/nyu/, filled only by the private image build); without
// them there is simply no Nyu. Not awaited: Nyu on screen appears once they have loaded.
void loadNyuPoses("/nyu/", { app: "brief" });

// The backend is loaded inside App, because it needs the session first.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
