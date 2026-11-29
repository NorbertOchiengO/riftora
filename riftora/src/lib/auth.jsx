import { createContext, useCallback, useRef, useContext, useEffect, useMemo, useState } from "react";
import { supabase } from "./supabase.js";

/**
 * Staff authentication for the /admin dashboard.
 *
 * The browser only knows who is signed in and what their staff_profiles row
 * says. That is used to decide which tabs to SHOW. Every read and write is
 * still checked by the database (RLS + column grants), so hiding a tab here
 * is a convenience, never the security boundary.
 */
const AuthContext = createContext(null);

// An invitation (or password-reset) link arrives as /admin#...&type=invite. supabase-js removes the
// hash while it signs the person in, so remember it once, at load time.
const NEEDS_PASSWORD = typeof window !== "undefined" && /[#&]type=(invite|recovery)\b/.test(window.location.hash);

const PROFILE_COLUMNS =
  "user_id, role, display_name, is_active, can_manage_bookings, can_manage_enquiries, can_manage_experiences, can_manage_shop, can_manage_operations";

export function AuthProvider({ children }) {
  const needsPassword = useRef(NEEDS_PASSWORD);
  const [state, setState] = useState({ status: "loading", session: null, profile: null, error: null });

  const loadProfile = useCallback(async (session) => {
    if (!session) {
      setState({ status: "signed-out", session: null, profile: null, error: null });
      return;
    }
    const { data, error } = await supabase
      .from("staff_profiles")
      .select(PROFILE_COLUMNS)
      .eq("user_id", session.user.id)
      .maybeSingle();
    if (error) {
      setState({ status: "error", session, profile: null, error: "We couldn't check your access. Please try again." });
      return;
    }
    if (!data || !data.is_active) {
      setState({ status: "no-access", session, profile: null, error: null });
      return;
    }
    setState({ status: needsPassword.current ? "set-password" : "ready", session, profile: data, error: null });
  }, []);

  useEffect(() => {
    if (!supabase) {
      setState({ status: "unconfigured", session: null, profile: null, error: null });
      return;
    }
    let cancelled = false;
    supabase.auth.getSession().then(({ data }) => {
      if (!cancelled) loadProfile(data?.session ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      // Token refreshes keep the same user: no need to reload the profile.
      if (event === "TOKEN_REFRESHED") return;
      if (!cancelled) loadProfile(session ?? null);
    });
    return () => {
      cancelled = true;
      sub?.subscription?.unsubscribe();
    };
  }, [loadProfile]);

  const signIn = useCallback(async (email, password) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    // Deliberately vague: never reveal whether the email exists.
    return error ? "That email and password didn't match." : null;
  }, []);

  /** First sign-in from an invitation: choose a password, then continue to the dashboard. */
  const setPassword = useCallback(async (password) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return "We couldn't save that password. Try a longer one.";
    needsPassword.current = false;
    try { window.history.replaceState(null, "", window.location.pathname + window.location.search); } catch { /* ignore */ }
    setState((st) => ({ ...st, status: "ready" }));
    return null;
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setState({ status: "signed-out", session: null, profile: null, error: null });
  }, []);

  const value = useMemo(() => {
    const p = state.profile;
    const isOwner = p?.role === "owner";
    return {
      ...state,
      signIn,
      signOut,
      setPassword,
      isOwner,
      can: {
        bookings: isOwner || !!p?.can_manage_bookings,
        enquiries: isOwner || !!p?.can_manage_enquiries,
        experiences: isOwner || !!p?.can_manage_experiences,
        shop: isOwner || !!p?.can_manage_shop,
        operations: isOwner || !!p?.can_manage_operations,
        reviews: isOwner,
        staff: isOwner,
      },
    };
  }, [state, signIn, signOut, setPassword]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
