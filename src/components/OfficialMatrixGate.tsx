import { useEffect, useState, type FormEvent, type ReactNode } from "react";
// Expects src/lib/supabaseClient.ts (included). If your app already has a
// Supabase client file, point this import at it instead.
import { supabase } from "../lib/supabaseClient";
import { fetchRegionalUser, fetchValidator, type Validator } from "../lib/officialMatrixApi";
import "./OfficialMatrixLogin.css";

type Props = {
  /**
   * The Official Matrix content, shown only after the signed-in email is
   * verified against the validators list. Pass a function to receive the
   * verified validator (name and email).
   */
  children: ReactNode | ((validator: Validator) => ReactNode);
  /** Called when "Back to Dashboard Area" is clicked. */
  onBack?: () => void;
  /** Contact shown under the card. */
  contactEmail?: string;
  /** true = ask for sign-in once per browser tab even if a Supabase session already exists. */
  requireFreshSignIn?: boolean;
  /** Show a slim "Signed in as ... / Sign out" bar above the matrix. */
  showSignOut?: boolean;
  /** Hook for your access-log insert (runs right after a successful sign-in). */
  onSignedIn?: (email: string) => void | Promise<void>;
  /** Tab name in the card header. Default: "Official Matrix Tab". */
  tabLabel?: string;
  /** Card heading. Default: "Official Matrix Access". */
  title?: string;
  /** Text under the heading. */
  description?: string;
  /** Short area name used in messages, e.g. "the Official Matrix". */
  areaName?: string;
  /** Also let Regional Office emails (regional_focal_persons) in, locked to their own region. */
  allowRegional?: boolean;
};

const UNLOCK_KEY = "ncpp_matrix_unlocked";

export default function OfficialMatrixGate({
  children,
  onBack,
  contactEmail = "cppd.cpcs@napolcom.gov.ph",
  requireFreshSignIn = false,
  showSignOut = true,
  onSignedIn,
  tabLabel = "Official Matrix Tab",
  title = "Official Matrix Access",
  description = "Sign in to view and manage the final, human-validated Community Service-Oriented Regional Report records.",
  areaName = "the Official Matrix",
  allowRegional = false,
}: Props) {
  // CPCS validator first; a Regional Office only where this area allows it.
  const findAccount = async () => (await fetchValidator()) ?? (allowRegional ? await fetchRegionalUser() : null);

  const [checking, setChecking] = useState(true);
  const [authed, setAuthed] = useState(false);
  const [userEmail, setUserEmail] = useState("");
  const [validator, setValidator] = useState<Validator | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Check for an existing session when the tab opens
  useEffect(() => {
    let active = true;

    async function restore() {
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      const unlocked =
        !requireFreshSignIn || sessionStorage.getItem(UNLOCK_KEY) === "1";

      if (data.session && unlocked) {
        // A saved session still has to belong to an authorized validator.
        const v = await findAccount();
        if (!active) return;
        if (v) {
          setValidator(v);
          setUserEmail(v.email);
          setAuthed(true);
        } else {
          await supabase.auth.signOut();
          setError(`This account is not authorized for ${areaName}.`);
        }
      }
      setChecking(false);
    }
    void restore();

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        sessionStorage.removeItem(UNLOCK_KEY);
        setAuthed(false);
        setValidator(null);
        setUserEmail("");
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [requireFreshSignIn]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError("Please enter your official email and password.");
      return;
    }

    setLoading(true);
    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    setLoading(false);

    if (signInError || !data.session) {
      const msg = signInError?.message ?? "";
      if (/email not confirmed/i.test(msg)) {
        setError(
          "This account has not been activated yet. Please contact the administrator.",
        );
      } else if (/invalid login credentials/i.test(msg)) {
        setError(
          "Invalid email or password. Please try again, or contact the administrator if you need access.",
        );
      } else {
        setError(msg ? `Sign-in failed: ${msg}` : "Sign-in failed. Please try again.");
      }
      return;
    }

    // Email verification: the signed-in email must be on the validators list.
    const v = await findAccount();
    if (!v) {
      await supabase.auth.signOut();
      setPassword("");
      setError(
        `This account is not authorized for ${areaName}. Contact the administrator.`,
      );
      return;
    }

    sessionStorage.setItem(UNLOCK_KEY, "1");
    setValidator(v);
    setUserEmail(v.email);
    setPassword("");
    await onSignedIn?.(v.email);
    setAuthed(true);
  }

  async function handleSignOut() {
    sessionStorage.removeItem(UNLOCK_KEY);
    await supabase.auth.signOut();
    setValidator(null);
    setAuthed(false);
  }

  if (checking) {
    return <div className="ncpp-login-loading">Checking access…</div>;
  }

  // ---- Signed in: show the real Official Matrix Tab ----
  if (authed && validator) {
    return (
      <>
        {showSignOut && (
          <div className="ncpp-login-bar">
            <span>Signed in as {validator.full_name} ({userEmail})</span>
            <button type="button" onClick={handleSignOut}>
              Sign out
            </button>
          </div>
        )}
        {typeof children === "function" ? children(validator) : children}
      </>
    );
  }

  // ---- Not signed in: login card ----
  return (
    <div className="ncpp-login">
      {onBack && (
        <button type="button" className="ncpp-login-back" onClick={onBack}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          Back to Dashboard Area
        </button>
      )}

      <section className="ncpp-login-card">
        <div className="ncpp-login-top">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#86e07a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 2.5 21.5 12 12 21.5 2.5 12z" />
          </svg>
          <span className="area">Dashboard Area</span>
          <span className="tab">{tabLabel}</span>
        </div>

        <div className="ncpp-login-body">
          <div className="ncpp-login-intro">
            <div className="lock">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#86e07a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="4" y="11" width="16" height="10" rx="2" />
                <path d="M8 11V7a4 4 0 0 1 8 0v4" />
              </svg>
            </div>
            <h2>{title}</h2>
            <p>{description}</p>
          </div>

          <form onSubmit={handleSubmit} noValidate>
            {error && (
              <p className="ncpp-login-error" role="alert">
                {error}
              </p>
            )}

            <div className="ncpp-login-field">
              <label htmlFor="matrix-email">OFFICIAL EMAIL</label>
              <div className="input-wrap">
                <svg className="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8fa6b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <path d="m3 7 9 6 9-6" />
                </svg>
                <input
                  id="matrix-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@napolcom.gov.ph"
                  autoComplete="username"
                />
              </div>
            </div>

            <div className="ncpp-login-field">
              <div className="label-row">
                <label htmlFor="matrix-password">PASSWORD</label>
                <a href={`mailto:${contactEmail}?subject=${encodeURIComponent(`${tabLabel} password reset`)}`}>
                  Forgot password?
                </a>
              </div>
              <div className="input-wrap">
                <svg className="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8fa6b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="8" cy="15" r="4" />
                  <path d="m11 12 9-9M16 7l3 3" />
                </svg>
                <input
                  id="matrix-password"
                  type={showPw ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className="pw"
                />
                <button
                  type="button"
                  className="toggle"
                  aria-label={showPw ? "Hide password" : "Show password"}
                  onClick={() => setShowPw((v) => !v)}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                </button>
              </div>
            </div>

            <button type="submit" className="ncpp-login-submit" disabled={loading}>
              {loading ? "SIGNING IN…" : "SIGN IN"}
              {!loading && (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12h14M12 5l7 7-7 7" />
                </svg>
              )}
            </button>
          </form>

          <div className="ncpp-login-notice">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#d9b45a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3 4 6v6c0 4.5 3.2 8 8 9 4.8-1 8-4.5 8-9V6z" />
              <path d="m9 12 2 2 4-4" />
            </svg>
            <p>
              Restricted to authorized NAPOLCOM personnel. Every sign-in and
              record access is logged for audit.
            </p>
          </div>
        </div>
      </section>

      <p className="ncpp-login-help">
        Need access? Contact the NAPOLCOM administrator at {contactEmail}
      </p>
    </div>
  );
}
