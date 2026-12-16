import { lazy, Suspense } from "react";
import { Router } from "./lib/router.jsx";
import { Layout } from "./components/Layout.jsx";
import { ExperienceProvider } from "./lib/experienceContext.jsx";
import { ProductProvider } from "./lib/productContext.jsx";
import { EnquiryProvider } from "./lib/enquiryContext.jsx";
import { CartProvider } from "./lib/cartContext.jsx";
import Home from "./pages/Home.jsx";
import Experiences from "./pages/Experiences.jsx";
import AllExperiences from "./pages/AllExperiences.jsx";
import Campaigns from "./pages/Campaigns.jsx";
import Shop from "./pages/Shop.jsx";
import Cart from "./pages/Cart.jsx";
import About from "./pages/About.jsx";
import HowItWorksPage from "./pages/HowItWorksPage.jsx";
import Faq from "./pages/Faq.jsx";
import Reviews from "./pages/Reviews.jsx";
import Plan from "./pages/Plan.jsx";
import NotFound from "./pages/NotFound.jsx";

// The dashboard is loaded only when someone opens /admin, so it adds nothing
// to the public site's download.
const Admin = lazy(() => import("./pages/Admin.jsx"));

// One page per section. The router is in lib/router.jsx (History API, no
// extra dependency). The team dashboard lives at /admin (src/pages/Admin.jsx).
const routes = {
  "/": Home,
  "/experiences": Experiences,
  "/experiences/all": AllExperiences,
  "/campaigns": Campaigns,
  "/shop": Shop,
  "/cart": Cart,
  "/about": About,
  "/how-it-works": HowItWorksPage,
  "/faq": Faq,
  "/reviews": Reviews,
  "/plan": Plan,
  "/admin": Admin,
};

export default function App() {
  return (
    <ExperienceProvider>
      <EnquiryProvider>
        <ProductProvider>
        <CartProvider>
          <Router routes={routes} notFound={NotFound}>
            {(Page) =>
              Page === Admin ? (
                // The dashboard has its own shell: no public navbar, footer or cart.
                <Suspense fallback={<p role="status" className="p-8 text-forest-800">Loading…</p>}>
                  <Page />
                </Suspense>
              ) : (
                <Layout>
                  <Page />
                </Layout>
              )
            }
          </Router>
        </CartProvider>
        </ProductProvider>
      </EnquiryProvider>
    </ExperienceProvider>
  );
}
