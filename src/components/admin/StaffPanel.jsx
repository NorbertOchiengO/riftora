import { useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { useAuth } from "../../lib/auth.jsx";
import { callStaffFunction } from "../../lib/opsApi.js";
import { ABtn, Card, FormField, inputCls, useToast, StatusBadge, fmtDateTime, ConfirmDialog, Notice, PanelHeader, Spinner, ago, useRows } from "./ui.jsx";

const COLUMNS = "user_id, role, display_name, is_active, can_manage_bookings, can_manage_enquiries, can_manage_experiences, can_manage_shop, can_manage_operations";
const FLAGS = [
  ["can_manage_bookings", "Bookings"],
  ["can_manage_enquiries", "Enquiries"],
  ["can_manage_experiences", "Experiences"],
  ["can_manage_shop", "Shop"],
  ["can_manage_operations", "Operations"],
];

export function StaffPanel() {
  const { profile } = useAuth();
  const { rows, error, reload } = useRows(() => supabase.from("staff_profiles").select(COLUMNS).order("role"));

  return (
    <section className="space-y-4">
      <PanelHeader title="Team management" count={rows?.length} />
      <Notice tone="info">
        Owners can see everything and approve reviews. Staff only see the areas you switch on. Invite people by email below; they
        choose their own password. Owner accounts are created in Supabase only, never here.
      </Notice>
      <InviteSection onChanged={reload} />
      {error && <Notice tone="error">{error}</Notice>}
      {!error && rows === null && <p className="text-forest-700">Loading…</p>}
      <ul className="space-y-3">
        {rows?.map((p) => (
          <li key={p.user_id}><StaffRow person={p} isSelf={p.user_id === profile.user_id} onChanged={reload} /></li>
        ))}
      </ul>
      <ChangeLog />
    </section>
  );
}

function StaffRow({ person: p, isSelf, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const owner = p.role === "owner";
  const [confirm, setConfirm] = useState(false);

  async function patch(change) {
    setBusy(true);
    setErr(null);
    const { data, error } = await supabase.from("staff_profiles").update(change).eq("user_id", p.user_id).select("user_id");
    setBusy(false);
    if (error || !data?.length) setErr(error?.message?.includes("last active owner") ? "At least one active owner is required." : "That change wasn't saved.");
    else onChanged();
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-lg font-semibold text-forest-900">
            {p.display_name || "Unnamed"} {isSelf && <span className="text-sm font-medium text-forest-700">(you)</span>}
          </p>
          <p className="break-all font-mono text-xs text-forest-700">{p.user_id}</p>
          <p className="mt-1 text-sm capitalize text-forest-800">{p.role}{!p.is_active && " · deactivated"}</p>
        </div>
        {!owner && !isSelf && (
          <ABtn tone={p.is_active ? "clay" : "forest"} disabled={busy} onClick={() => (p.is_active ? setConfirm(true) : patch({ is_active: true }))}>
            {p.is_active ? "Deactivate" : "Reactivate"}
          </ABtn>
        )}
      </div>
      {owner ? (
        <p className="mt-3 text-sm text-forest-700">Owners have every permission.</p>
      ) : (
        <fieldset className="mt-3">
          <legend className="text-xs font-bold uppercase tracking-wider text-forest-700">Can manage</legend>
          <div className="mt-2 flex flex-wrap gap-4">
            {FLAGS.map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-sm font-semibold text-forest-800">
                <input type="checkbox" className="h-5 w-5 accent-forest-800" checked={!!p[k]} disabled={busy || isSelf} onChange={(e) => patch({ [k]: e.target.checked })} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {err && <div className="mt-3"><Notice tone="error">{err}</Notice></div>}
      <ConfirmDialog open={confirm} title="Deactivate this person?" tone="clay" confirmLabel="Deactivate" busy={busy} onCancel={() => setConfirm(false)} onConfirm={async () => { await patch({ is_active: false }); setConfirm(false); }}>
        <p>{p.display_name || "This person"} will lose dashboard access immediately. Their past work is kept, and you can reactivate them later.</p>
      </ConfirmDialog>
    </Card>
  );
}

function ChangeLog() {
  const { rows, error } = useRows(() => supabase.from("audit_log").select("id, actor_name, action, summary, created_at").order("id", { ascending: false }).limit(25));
  return (
    <Card>
      <h3 className="mb-3 text-lg font-bold text-forest-900">Change log</h3>
      {error && <Notice tone="error">{error}</Notice>}
      {rows === null && !error && <Spinner />}
      {rows?.length === 0 && <p className="text-sm text-forest-700">Nothing recorded yet.</p>}
      <ul className="divide-y divide-forest-800/10">
        {rows?.map((a) => (
          <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2 text-sm">
            <span className="min-w-0 text-forest-900">{a.summary}</span>
            <span className="text-xs text-forest-700">{a.actor_name ?? "System"} · {ago(a.created_at)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const PRESETS = [
  ["booking", "Booking Staff", "Manages booking requests."],
  ["enquiry", "Enquiry Staff", "Handles customer enquiries."],
  ["operations", "Operations Staff", "Runs departures, manifests, guides and checklists."],
  ["custom", "Custom", "Choose exactly which areas they can manage."],
];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function InviteSection({ onChanged }) {
  const toast = useToast();
  const { rows, error, reload } = useRows(() => supabase.rpc("invitations_overview"));
  const [f, setF] = useState({ fullName: "", email: "", preset: "booking", perms: {} });
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const [row, setRow] = useState(null); // invitation id being acted on
  const [cancel, setCancel] = useState(null);

  async function send(e) {
    e.preventDefault();
    const fe = {};
    if (!f.fullName.trim()) fe.fullName = "Enter their full name.";
    if (!EMAIL.test(f.email.trim())) fe.email = "Enter a valid email address.";
    if (f.preset === "custom" && !FLAGS.some(([k]) => f.perms[k])) fe.permissions = "Choose at least one area.";
    setErrs(fe);
    if (Object.keys(fe).length) return;
    setBusy(true);
    try {
      const r = await callStaffFunction("staff-invite", { action: "invite", email: f.email.trim(), fullName: f.fullName.trim(), preset: f.preset, permissions: f.preset === "custom" ? f.perms : undefined });
      toast.success(r.existingAccount ? "They already have an account. We've emailed them to sign in." : "Invitation sent.");
      setF({ fullName: "", email: "", preset: "booking", perms: {} });
      reload(); onChanged();
    } catch (err) {
      if (err.fieldErrors) setErrs(err.fieldErrors); else toast.error(err.message);
    }
    setBusy(false);
  }
  async function act(action, inv) {
    setRow(inv.id);
    try {
      await callStaffFunction("staff-invite", { action, invitationId: inv.id });
      toast.success(action === "resend" ? "Invitation re-sent." : "Invitation cancelled.");
      reload(); onChanged();
    } catch (err) { toast.error(err.message); }
    setRow(null); setCancel(null);
  }

  const pending = (rows ?? []).filter((r) => r.state === "pending" || r.state === "expired");
  const history = (rows ?? []).filter((r) => r.state === "accepted" || r.state === "cancelled");
  return (
    <Card>
      <form onSubmit={send} noValidate className="space-y-4">
        <h3 className="font-display text-lg font-semibold text-forest-900">Invite a team member</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField id="inv-name" label="Full name" error={errs.fullName} required><input id="inv-name" maxLength={120} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} className={inputCls(errs.fullName)} /></FormField>
          <FormField id="inv-email" label="Email" error={errs.email} required><input id="inv-email" type="email" autoComplete="off" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className={inputCls(errs.email)} /></FormField>
        </div>
        <fieldset>
          <legend className="text-sm font-semibold text-forest-800">Role</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {PRESETS.map(([k, label, hint]) => (
              <label key={k} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${f.preset === k ? "border-forest-800 bg-forest-800/5" : "border-forest-800/20"}`}>
                <input type="radio" name="inv-preset" className="mt-1 accent-forest-800" checked={f.preset === k} onChange={() => setF({ ...f, preset: k })} />
                <span><span className="block text-sm font-bold text-forest-900">{label}</span><span className="block text-xs text-forest-700">{hint}</span></span>
              </label>
            ))}
          </div>
          {errs.preset && <p role="alert" className="mt-1 text-sm text-clay-700">{errs.preset}</p>}
        </fieldset>
        {f.preset === "custom" && (
          <fieldset>
            <legend className="text-xs font-bold uppercase tracking-wider text-forest-700">Can manage</legend>
            <div className="mt-2 flex flex-wrap gap-4">
              {FLAGS.map(([k, label]) => (
                <label key={k} className="flex items-center gap-2 text-sm font-semibold text-forest-800"><input type="checkbox" className="h-5 w-5 accent-forest-800" checked={!!f.perms[k]} onChange={(e) => setF({ ...f, perms: { ...f.perms, [k]: e.target.checked } })} />{label}</label>
              ))}
            </div>
            {errs.permissions && <p role="alert" className="mt-1 text-sm text-clay-700">{errs.permissions}</p>}
          </fieldset>
        )}
        <ABtn type="submit" loading={busy}>Send invitation</ABtn>
        <p className="text-xs text-forest-700">They'll get an email with a link to set a password and sign in. They only see the areas you chose here.</p>
      </form>

      <div className="mt-6 border-t border-forest-800/10 pt-4">
        <h3 className="mb-2 text-lg font-bold text-forest-900">Invitations</h3>
        {error && <Notice tone="error">{error}</Notice>}
        {rows === null && !error && <Spinner />}
        {rows && pending.length === 0 && <p className="text-sm text-forest-700">No pending invitations.</p>}
        <ul className="divide-y divide-forest-800/10">
          {pending.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 text-sm">
                <p className="font-semibold text-forest-900">{i.full_name} <span className="font-normal text-forest-700">· {i.email}</span></p>
                <p className="text-xs text-forest-700">{i.state === "expired" ? "Expired" : "Expires"} {fmtDateTime(i.expires_at)} · sent {i.send_count} time{i.send_count === 1 ? "" : "s"}{i.existing_account ? " · existing account" : ""}</p>
              </div>
              <div className="flex items-center gap-2"><StatusBadge status={i.state} />
                <ABtn tone="quiet" size="sm" loading={row === i.id} onClick={() => act("resend", i)}>Resend</ABtn>
                <ABtn tone="clay" size="sm" disabled={row === i.id} onClick={() => setCancel(i)}>Cancel</ABtn></div>
            </li>
          ))}
        </ul>
        {history.length > 0 && (
          <details className="mt-3"><summary className="cursor-pointer text-sm font-semibold text-forest-800">History ({history.length})</summary>
            <ul className="mt-2 divide-y divide-forest-800/10 text-sm">
              {history.map((i) => <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{i.full_name} · {i.email}</span><span className="flex items-center gap-2"><StatusBadge status={i.state} /><span className="text-xs text-forest-700">{fmtDateTime(i.created_at)}</span></span></li>)}
            </ul></details>
        )}
      </div>
      <ConfirmDialog open={!!cancel} title="Cancel this invitation?" tone="clay" confirmLabel="Cancel invitation" busy={row === cancel?.id} onCancel={() => setCancel(null)} onConfirm={() => act("cancel", cancel)}>
        <p>{cancel?.full_name} won't be able to use the invitation link, and their dashboard access is switched off. This can't be undone, but you can invite them again.</p>
      </ConfirmDialog>
    </Card>
  );
}
