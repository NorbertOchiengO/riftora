import { useCallback, useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { AuthProvider, useAuth } from "../lib/auth.jsx";
import { useSearchParams, Link } from "../lib/router.jsx";
import { Logo } from "../components/Logo.jsx";
import { buildNotifications, loadStats } from "../lib/adminData.js";
import { Btn, Card, FormField, Notice, ToastProvider, inputCls } from "../components/admin/ui.jsx";
import { Shell, allowedNav, useTheme } from "../components/admin/shell/Shell.jsx";
import { OverviewPage } from "../components/admin/OverviewPage.jsx";
import { BookingsPanel } from "../components/admin/BookingsPanel.jsx";
import { EnquiriesPanel } from "../components/admin/EnquiriesPanel.jsx";
import { ExperiencesPanel } from "../components/admin/ExperiencesPanel.jsx";
import { OperationsPanel } from "../components/admin/OperationsPanel.jsx";
import { ShopPanel } from "../components/admin/ShopPanel.jsx";
import { AvailabilityPanel } from "../components/admin/AvailabilityPanel.jsx";
import { CustomersPanel } from "../components/admin/CustomersPanel.jsx";
import { ReviewsPanel } from "../components/admin/ReviewsPanel.jsx";
import { ReportsPanel } from "../components/admin/ReportsPanel.jsx";
import { StaffPanel } from "../components/admin/StaffPanel.jsx";
import { SettingsPanel } from "../components/admin/SettingsPanel.jsx";

/**
 * Team dashboard. Sign-in is Supabase Auth; what a person can see or change is
 * decided by the database (staff_profiles + RLS), not by this file. Menu items
 * and pages are hidden for convenience only; hiding is never the security.
 */
const PAGES = {
  overview: OverviewPage,
  bookings: BookingsPanel,
  enquiries: EnquiriesPanel,
  experiences: ExperiencesPanel,
  shop: ShopPanel,
  operations: OperationsPanel,
  availability: AvailabilityPanel,
  customers: CustomersPanel,
  reviews: ReviewsPanel,
  reports: ReportsPanel,
  team: StaffPanel,
  settings: SettingsPanel,
};

function useNoIndex() {
  useEffect(() => {
    document.title = "Team dashboard | RIFTORA";
    const m = document.createElement("meta");
    m.name = "robots";
    m.content = "noindex, nofollow";
    document.head.appendChild(m);
    return () => m.remove();
  }, []);
}

export default function Admin() {
  useNoIndex();
  const [dark, toggle] = useTheme();
  return (
    <AuthProvider>
      <ToastProvider>
        <div className={`rift-admin min-h-screen bg-sand-100 text-forest-900 ${dark ? "dark" : ""}`}>
          <Gate dark={dark} onToggleTheme={toggle} />
        </div>
      </ToastProvider>
    </AuthProvider>
  );
}

function Centered({ children }) {
  return <main id="main" tabIndex={-1} className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-5 py-12 outline-none">{children}</main>;
}

function Gate({ dark, onToggleTheme }) {
  const auth = useAuth();
  switch (auth.status) {
    case "loading":
      return <Centered><p role="status" className="text-forest-800">Checking your access…</p></Centered>;
    case "unconfigured":
      return <Centered><Notice tone="warn">The site isn't connected to Supabase yet, so the dashboard can't sign anyone in. Set the two VITE_SUPABASE_ variables (see the README).</Notice></Centered>;
    case "signed-out":
      return <SignIn />;
    case "set-password":
      return <SetPassword />;
    case "error":
      return (
        <Centered>
          <Notice tone="error">{auth.error}</Notice>
          <div className="mt-4 flex gap-3"><Btn onClick={() => window.location.reload()}>Try again</Btn><Btn tone="quiet" onClick={auth.signOut}>Sign out</Btn></div>
        </Centered>
      );
    case "no-access":
      return (
        <Centered>
          <Card>
            <h1 className="text-2xl font-extrabold text-forest-900">No dashboard access</h1>
            <p className="mt-2 text-forest-800">You're signed in, but this account isn't on the RIFTORA team (or has been deactivated). Ask an owner to add you.</p>
            <div className="mt-4 flex gap-3"><Btn tone="quiet" onClick={auth.signOut}>Sign out</Btn><Link to="/" className="inline-flex items-center rounded-full px-4 py-2 text-sm font-semibold text-forest-800 underline">Back to the site</Link></div>
          </Card>
        </Centered>
      );
    default:
      return <Dashboard dark={dark} onToggleTheme={onToggleTheme} />;
  }
}

function SignIn() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (!email.trim() || !password) { setError("Enter your email and password."); return; }
    setBusy(true); setError(null);
    const msg = await signIn(email, password);
    setBusy(false);
    if (msg) { setError(msg); setPassword(""); }
  }
  return (
    <Centered>
      <Card className="p-6 sm:p-8">
        <Logo className="h-12" />
        <h1 className="mt-5 text-2xl font-extrabold text-forest-900">Team sign in</h1>
        <p className="mt-1 text-sm text-forest-700">For RIFTORA staff only.</p>
        <form onSubmit={submit} noValidate className="mt-5 space-y-4">
          <FormField id="admin-email" label="Email"><input id="admin-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls()} /></FormField>
          <FormField id="admin-password" label="Password"><input id="admin-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls()} /></FormField>
          {error && <Notice tone="error">{error}</Notice>}
          <Btn type="submit" tone="forest" loading={busy} className="w-full py-3">{busy ? "Signing in…" : "Sign in"}</Btn>
        </form>
        <p className="mt-5 text-xs text-forest-700">Forgot your password? Ask an owner to reset it in Supabase.</p>
      </Card>
    </Centered>
  );
}

function SetPassword() {
  const { setPassword, profile, signOut } = useAuth();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (pw.length < 10) { setError("Use at least 10 characters."); return; }
    if (pw !== pw2) { setError("The two passwords don't match."); return; }
    setBusy(true); setError(null);
    const msg = await setPassword(pw);
    setBusy(false);
    if (msg) setError(msg);
  }
  return (
    <Centered>
      <Card className="p-6 sm:p-8">
        <Logo className="h-12" />
        <h1 className="mt-5 text-2xl font-extrabold text-forest-900">Welcome{profile?.display_name ? `, ${profile.display_name}` : ""}</h1>
        <p className="mt-1 text-sm text-forest-700">Choose a password to finish setting up your team account.</p>
        <form onSubmit={submit} noValidate className="mt-5 space-y-4">
          <FormField id="new-password" label="New password" hint="At least 10 characters."><input id="new-password" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} className={inputCls()} /></FormField>
          <FormField id="new-password2" label="Repeat password"><input id="new-password2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} className={inputCls()} /></FormField>
          {error && <Notice tone="error">{error}</Notice>}
          <Btn type="submit" tone="forest" loading={busy} className="w-full py-3">Save password and continue</Btn>
        </form>
        <button type="button" onClick={signOut} className="mt-4 text-xs text-forest-700 underline">Not you? Sign out</button>
      </Card>
    </Centered>
  );
}

function Dashboard({ dark, onToggleTheme }) {
  const auth = useAuth();
  const [params] = useSearchParams();
  const { can, isOwner } = auth;
  const hasAny = isOwner || can.bookings || can.enquiries || can.experiences || can.shop || can.operations;
  const allowed = allowedNav(can).map((n) => n.id);
  const requested = params.get("tab") ?? "overview";
  const tab = PAGES[requested] ? requested : "overview";
  const permitted = allowed.includes(tab);

  const [notes, setNotes] = useState([]);
  const refreshNotes = useCallback(() => {
    loadStats(1).then((r) => { if (r.stats) setNotes(buildNotifications(r.stats, can)); });
  }, [can]);
  useEffect(() => {
    if (!hasAny) return undefined;
    refreshNotes();
    const t = setInterval(refreshNotes, 90000);
    return () => clearInterval(t);
  }, [hasAny, refreshNotes, tab]);

  if (!hasAny) {
    return (
      <Centered>
        <Card className="text-center">
          <ShieldAlert size={36} aria-hidden="true" className="mx-auto text-clay-600" />
          <h1 className="mt-3 text-2xl font-extrabold text-forest-900">Access restricted</h1>
          <p className="mt-2 text-forest-800">You're on the RIFTORA team, but no areas are switched on for your account yet. Ask an owner to give you access to bookings, enquiries or experiences.</p>
          <div className="mt-4 flex justify-center gap-3"><Btn tone="quiet" onClick={auth.signOut}>Sign out</Btn><Link to="/" className="inline-flex items-center rounded-full px-4 py-2 text-sm font-semibold text-forest-800 underline">Back to the site</Link></div>
        </Card>
      </Centered>
    );
  }
  const Page = PAGES[tab];
  return (
    <Shell profile={auth.profile} can={can} current={permitted ? tab : "overview"} notifications={notes} dark={dark} onToggleTheme={onToggleTheme} onSignOut={auth.signOut}>
      {permitted ? <Page key={tab} auth={auth} /> : (
        <Card className="text-center">
          <ShieldAlert size={32} aria-hidden="true" className="mx-auto text-clay-600" />
          <h1 className="mt-3 text-xl font-extrabold text-forest-900">You don't have access to this area</h1>
          <p className="mt-1 text-sm text-forest-700">Ask an owner if you need it.</p>
          <Link to="/admin" className="mt-4 inline-block text-sm font-bold text-forest-800 underline">Back to overview</Link>
        </Card>
      )}
    </Shell>
  );
}
