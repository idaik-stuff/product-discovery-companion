import { useEffect, useState } from "react";
import { SpellingProvider } from "./spelling.tsx";
import { MergeReviewPage } from "./pages/MergeReview.tsx";
import { ProductPage, ProductsPage } from "./pages/Products.tsx";
import { ProductTreePage } from "./pages/ProductTree.tsx";
import { PrioritizePage } from "./pages/Prioritize.tsx";
import { IdeatePage } from "./pages/Ideate.tsx";
import { WallPage } from "./pages/Wall.tsx";
import { C4Page } from "./pages/C4.tsx";
import { MvpPage } from "./pages/Mvp.tsx";
import { SolutionPage } from "./pages/Solution.tsx";
import { AssumptionsPage } from "./pages/Assumptions.tsx";
import { MapPage } from "./pages/Map.tsx";
import { TestsPage } from "./pages/Tests.tsx";
import { IntentPageView } from "./pages/Intent.tsx";
import { SessionPage } from "./pages/Session.tsx";
import { SettingsPage } from "./pages/Settings.tsx";

/** Minimal hash routes: #/, #/products/:id, #/products/:id/tree, #/sessions/:id, #/sessions/:id/merge, #/settings */
export function useHashRoute(): string[] {
  const read = () => window.location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const [parts, setParts] = useState(read);
  useEffect(() => {
    const onChange = () => setParts(read());
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return parts;
}

export function App() {
  const [section, id, sub, extra] = useHashRoute();
  let page;
  if (section === "products" && id && sub === "tree") page = <ProductTreePage productId={id} />;
  else if (section === "products" && id && sub === "prioritize") page = <PrioritizePage productId={id} focusNodeId={extra ?? null} />;
  else if (section === "products" && id && sub === "wall") page = <WallPage productId={id} />;
  else if (section === "products" && id && sub === "ideate") page = <IdeatePage productId={id} />;
  else if (section === "products" && id && sub === "c4") page = <C4Page productId={id} />;
  else if (section === "products" && id && sub === "mvp") page = <MvpPage productId={id} />;
  else if (section === "products" && id && sub === "assumptions") page = <AssumptionsPage productId={id} initialSolutionId={extra ?? null} />;
  else if (section === "products" && id && sub === "map") page = <MapPage productId={id} initialSolutionId={extra ?? null} />;
  else if (section === "products" && id && sub === "tests") page = <TestsPage productId={id} initialSolutionId={extra ?? null} />;
  else if (section === "products" && id && sub === "intent") page = <IntentPageView productId={id} documentId={extra ?? null} />;
  else if (section === "solutions" && id) page = <SolutionPage solutionId={id} />;
  else if (section === "products" && id) page = <ProductPage productId={id} />;
  else if (section === "sessions" && id && sub === "merge") page = <MergeReviewPage sessionId={id} />;
  else if (section === "sessions" && id) page = <SessionPage sessionId={id} />;
  else if (section === "settings") page = <SettingsPage />;
  else page = <ProductsPage />;

  return (
    <div className="app">
      <header className="topbar">
        <a href="#/" className="brand">
          Discovery Companion
        </a>
        <a href="#/settings">Settings</a>
      </header>
      <main>
        <SpellingProvider>{page}</SpellingProvider>
      </main>
    </div>
  );
}
