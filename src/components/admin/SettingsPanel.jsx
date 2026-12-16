import { useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { useAuth } from "../../lib/auth.jsx";
import { Btn, Card, CardTitle, FormField, Notice, PageHeader, StatusBadge, inputCls, useToast } from "./ui.jsx";

export function SettingsPanel() {
  const { profile, session, can, isOwner } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(profile.display_name ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const bad = !name.trim() ? "Enter your name." : name.trim().length > 120 ? "Keep it under 120 characters." : null;

  async function save(e) {
    e.preventDefault();
    if (bad) { setErr(bad); return; }
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("update_my_profile", { p_display_name: name.trim() });
    setBusy(false);
    if (error) setErr("Your name wasn't saved."); else toast.success("Name updated. It shows after your next sign-in or refresh.");
  }
  const areas = [["Bookings", can.bookings], ["Enquiries", can.enquiries], ["Experiences & availability", can.experiences], ["Reviews", can.reviews], ["Team management", can.staff]];
  return (
    <section className="space-y-6">
      <PageHeader title="Settings" subtitle="Your profile and what your account can do." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle title="Your profile" />
          <form onSubmit={save} noValidate className="space-y-4">
            <FormField id="st-name" label="Display name" error={err}><input id="st-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} className={inputCls(err)} /></FormField>
            <p className="text-sm text-forest-700">Signed in as <strong className="break-all">{session.user.email}</strong></p>
            <Btn type="submit" tone="forest" loading={busy}>Save name</Btn>
          </form>
        </Card>
        <Card>
          <CardTitle title="Your access"><StatusBadge status={isOwner ? "confirmed" : "open"} className="capitalize" /></CardTitle>
          <p className="mb-3 text-sm text-forest-700">Role: <strong className="capitalize">{profile.role}</strong>. Only an owner can change permissions, and nobody can change their own.</p>
          <ul className="space-y-1.5 text-sm">{areas.map(([l, ok]) => <li key={l} className="flex justify-between gap-3 border-b border-forest-800/10 py-1.5"><span>{l}</span><span className={ok ? "font-bold text-forest-900" : "text-forest-700"}>{ok ? "Yes" : "No"}</span></li>)}</ul>
        </Card>
      </div>
      <Notice tone="info">To change your password, use Supabase's password reset for your account. Contact details and business information are managed in the site's code, not here.</Notice>
    </section>
  );
}
