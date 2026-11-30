// Sign-in with Clerk. Signed-in players' bot games are saved to their match
// history; guests can do everything else.
//
// Set VITE_CLERK_PUBLISHABLE_KEY (in frontend/.env.local, or on the host at
// build time) to turn sign-in on. Without it the site works as before; the
// profile icon still shows, and says sign-in isn't set up.

import { useEffect, useRef, useState } from "react";
import { ClerkProvider, SignInButton, UserButton, useAuth, useUser } from "@clerk/react";

import { saveProfileName, setTokenGetter } from "./api.js";

const PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
const authEnabled = Boolean(PUBLISHABLE_KEY);

export function AuthProvider({ children }) {
  if (!authEnabled) return children;
  return (
    <ClerkProvider publishableKey={PUBLISHABLE_KEY}>
      <TokenBridge />
      <ProfileSync />
      {children}
    </ClerkProvider>
  );
}

// api.js isn't a React component, so it can't call useAuth itself. This hands
// it Clerk's getToken while someone is signed in, and takes it back on sign-out.
function TokenBridge() {
  const { isSignedIn, getToken } = useAuth();
  // Also set during render, so it's in place before any component's effects
  // react to the sign-in by calling the API (e.g. loading saved progress).
  setTokenGetter(isSignedIn ? getToken : null);
  useEffect(() => {
    setTokenGetter(isSignedIn ? getToken : null);
    return () => setTokenGetter(null);
  }, [isSignedIn, getToken]);
  return null;
}

// The name a player shows on the leaderboard: their Clerk username, or first
// name and last initial ("Ada L."). Never their email address.
function displayName(user) {
  if (user.username) return user.username;
  const initial = user.lastName ? `${user.lastName[0]}.` : "";
  return [user.firstName, initial].filter(Boolean).join(" ") || "Player";
}

// Sends the signed-in player's display name to the server, so the leaderboard
// can show it. Again whenever they change it in their Clerk profile.
function ProfileSync() {
  const { isSignedIn, user } = useUser();
  const name = isSignedIn && user ? displayName(user) : null;
  useEffect(() => {
    if (name) saveProfileName(name).catch((error) => console.warn("Couldn't save your name:", error));
  }, [name, user?.id]);
  return null;
}

// True once Clerk has loaded and someone is signed in. Always false when
// sign-in is off. (authEnabled never changes while the page is open, so the
// hook below is called on every render or never, as React requires.)
export function useSignedIn() {
  return authEnabled ? useClerkSignedIn() : false;
}

function useClerkSignedIn() {
  const { isLoaded, isSignedIn } = useAuth();
  return Boolean(isLoaded && isSignedIn);
}

// The header's profile icon in the top-right corner: Sign in for guests, the
// Clerk profile menu (their avatar) once signed in.
export function AccountButton() {
  return authEnabled ? <ClerkAccountButton /> : <SignInUnavailable />;
}

const PersonIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="5.5" r="2.75" />
    <path d="M2.75 14C2.75 10.9 5.1 9 8 9C10.9 9 13.25 10.9 13.25 14" />
  </svg>
);

// The same 26px square as the theme switch.
const USER_BUTTON_APPEARANCE = { elements: { avatarBox: { width: "26px", height: "26px" } } };

function ClerkAccountButton() {
  const { isLoaded, isSignedIn } = useAuth();
  // Keep the icon's place while Clerk loads, so the corner doesn't jump.
  if (!isLoaded) {
    return <button type="button" className="sign-in" aria-label="Loading your profile" disabled><PersonIcon /></button>;
  }
  if (isSignedIn) return <UserButton appearance={USER_BUTTON_APPEARANCE} />;
  return (
    <SignInButton mode="modal">
      <button type="button" className="sign-in" aria-label="Sign in" title="Sign in to save your games">
        <PersonIcon />
      </button>
    </SignInButton>
  );
}

// Without a Clerk key the icon still shows; clicking it explains why there's
// no sign-in. Clicking anywhere else or pressing Escape closes the note.
function SignInUnavailable() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (event) => {
      if (event.type === "keydown" ? event.key === "Escape" : !ref.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div className="account-menu" ref={ref}>
      <button type="button" className="sign-in" aria-label="Profile" aria-expanded={open}
              title="Profile" onClick={() => setOpen((o) => !o)}>
        <PersonIcon />
      </button>
      {open && (
        <p className="account-note" role="status">
          Sign-in isn't set up on this site yet, so games can't be saved. You can still play everything as a guest.
        </p>
      )}
    </div>
  );
}
