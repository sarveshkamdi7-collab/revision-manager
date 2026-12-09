// ============================================================
// Firebase configuration
// ------------------------------------------------------------
// 1. Create a project at https://console.firebase.google.com
// 2. Enable Google and Email/Password under Authentication > Sign-in method
// 3. Add a Web App and paste its config values below
// ============================================================
(function () {
    "use strict";

const firebaseConfig = {
  apiKey: "AIzaSyDgrx8EMwx_NPAQvwYhytL4-d6I-8byAB0",
  authDomain: "task-manager-cfb02.firebaseapp.com",
  projectId: "task-manager-cfb02",
  storageBucket: "task-manager-cfb02.firebasestorage.app",
  messagingSenderId: "220929107485",
  appId: "1:220929107485:web:69a9b18618dd45e13fc8f4",
  measurementId: "G-5JK9NRD4J3"
};

    // Firebase v10 modular CDN modules (no build step required)
    const FIREBASE_VERSION = "10.12.2";
    const GUEST_KEY = "sr_guest";

    // Exported for app.js: window.currentUser / bare currentUser stay in sync.
    let currentUser = null;
    window.currentUser = null;

    let auth = null;
    let app = null;
    let firebaseApi = null;
    let firebaseReady = null;
    let isGuestMode = localStorage.getItem(GUEST_KEY) === "1";
    let authMode = "signin";

    window.getCurrentUser = () => currentUser;
    window.isFirebaseConfigured = isConfigured;
    window.firebaseVersion = FIREBASE_VERSION;
    window.getFirebaseApp = () => app;
    window.whenFirebaseReady = () => ensureFirebase().then((ok) => ({ ok, app }));

    const el = (id) => document.getElementById(id);

    function isConfigured() {
        return Object.values(firebaseConfig).every(
            (value) => typeof value === "string" && value && !value.startsWith("YOUR_")
        );
    }

    function setCurrentUser(user) {
        currentUser = user;
        window.currentUser = user;
        document.dispatchEvent(new CustomEvent("auth:changed", { detail: user }));
    }

    function showOverlay() {
        const overlay = el("auth-overlay");
        if (overlay) overlay.hidden = false;
    }

    function hideOverlay() {
        const overlay = el("auth-overlay");
        if (overlay) overlay.hidden = true;
    }

    function setGuest(value) {
        isGuestMode = value;
        if (value) localStorage.setItem(GUEST_KEY, "1");
        else localStorage.removeItem(GUEST_KEY);
    }

    function showError(message) {
        const error = el("auth-error");
        if (error) error.textContent = message || "";
    }

    function clearError() {
        showError("");
    }

    function friendlyError(err) {
        const code = (err && err.code) || "";
        const messages = {
            "auth/invalid-email": "That email address is not valid.",
            "auth/missing-password": "Please enter a password.",
            "auth/weak-password": "Password should be at least 6 characters.",
            "auth/email-already-in-use": "That email is already registered. Try signing in.",
            "auth/invalid-credential": "Incorrect email or password.",
            "auth/wrong-password": "Incorrect email or password.",
            "auth/user-not-found": "No account found with that email.",
            "auth/too-many-requests": "Too many attempts. Please try again later.",
            "auth/popup-closed-by-user": "Google sign-in was cancelled.",
            "auth/popup-blocked": "Your browser blocked the sign-in popup. Allow popups and try again.",
            "auth/operation-not-allowed": "This sign-in method is not enabled in Firebase.",
            "auth/unauthorized-domain": "This domain is not authorized in Firebase Authentication.",
            "auth/network-request-failed": "Network error. Check your connection and try again."
        };
        return messages[code] || (err && err.message) || "Something went wrong. Please try again.";
    }

    function renderUser() {
        const user = currentUser;
        const visible = !!user || isGuestMode;
        const name = user
            ? (user.displayName || (user.email ? user.email.split("@")[0] : "Signed in"))
            : "Guest";
        const email = user ? (user.email || "Signed in") : "Local only";
        const initial = (name.trim()[0] || "?").toUpperCase();

        document.querySelectorAll("[data-auth-user]").forEach((block) => {
            block.hidden = !visible;

            const avatar = block.querySelector(".auth-avatar");
            const fallback = block.querySelector(".auth-avatar-fallback");
            const nameEl = block.querySelector(".auth-user-name");
            const emailEl = block.querySelector(".auth-user-email");
            const action = block.querySelector("[data-auth-action]");

            if (nameEl) nameEl.textContent = name;
            if (emailEl) emailEl.textContent = email;
            if (fallback) fallback.textContent = initial;

            if (avatar) {
                if (user && user.photoURL) {
                    avatar.src = user.photoURL;
                    avatar.hidden = false;
                    if (fallback) fallback.hidden = true;
                } else {
                    avatar.hidden = true;
                    avatar.removeAttribute("src");
                    if (fallback) fallback.hidden = false;
                }
            }

            if (action) {
                action.textContent = user ? "Logout" : "Sign In";
                action.dataset.authAction = user ? "logout" : "signin";
            }
        });
    }

    function setAuthMode(mode) {
        authMode = mode;

        document.querySelectorAll(".auth-tab").forEach((tab) => {
            const active = tab.dataset.authMode === mode;
            tab.classList.toggle("active", active);
            tab.setAttribute("aria-selected", active ? "true" : "false");
        });

        const submit = el("auth-submit");
        const password = el("auth-password");
        if (submit) submit.textContent = mode === "signup" ? "Create Account" : "Sign In";
        if (password) password.autocomplete = mode === "signup" ? "new-password" : "current-password";
        clearError();
    }

    function ensureFirebase() {
        if (auth) return Promise.resolve(true);
        if (!isConfigured()) return Promise.resolve(false);
        if (firebaseReady) return firebaseReady;

        firebaseReady = (async () => {
            try {
                const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
                const [appModule, authModule] = await Promise.all([
                    import(`${base}/firebase-app.js`),
                    import(`${base}/firebase-auth.js`)
                ]);

                app = appModule.initializeApp(firebaseConfig);
                auth = authModule.getAuth(app);
                firebaseApi = authModule;

                authModule.onAuthStateChanged(auth, (user) => {
                    setCurrentUser(user);
                    if (user) {
                        setGuest(false);
                        hideOverlay();
                    } else if (!isGuestMode) {
                        showOverlay();
                    }
                    renderUser();
                });

                return true;
            } catch (err) {
                console.error("Firebase initialization failed:", err);
                firebaseReady = null;
                return false;
            }
        })();

        return firebaseReady;
    }

    function configRequiredMessage() {
        return isConfigured()
            ? "Could not connect to Firebase. Check your connection and try again."
            : "Firebase is not configured. Add your project keys at the top of auth.js, or continue as a guest.";
    }

    async function signInWithGoogle() {
        clearError();
        const button = el("google-signin");
        if (!(await ensureFirebase())) {
            showError(configRequiredMessage());
            return;
        }

        try {
            if (button) button.disabled = true;
            const provider = new firebaseApi.GoogleAuthProvider();
            await firebaseApi.signInWithPopup(auth, provider);
        } catch (err) {
            showError(friendlyError(err));
        } finally {
            if (button) button.disabled = false;
        }
    }

    async function submitEmailAuth(event) {
        event.preventDefault();
        clearError();

        const email = (el("auth-email")?.value || "").trim();
        const password = el("auth-password")?.value || "";

        if (!email || !password) {
            showError("Enter both email and password.");
            return;
        }

        if (!(await ensureFirebase())) {
            showError(configRequiredMessage());
            return;
        }

        const submit = el("auth-submit");
        try {
            if (submit) submit.disabled = true;
            if (authMode === "signup") {
                await firebaseApi.createUserWithEmailAndPassword(auth, email, password);
            } else {
                await firebaseApi.signInWithEmailAndPassword(auth, email, password);
            }
            el("auth-form")?.reset();
        } catch (err) {
            showError(friendlyError(err));
        } finally {
            if (submit) submit.disabled = false;
        }
    }

    function enterGuest() {
        setGuest(true);
        setCurrentUser(null);
        hideOverlay();
        renderUser();
    }

    async function logout() {
        setGuest(false);
        if (auth) {
            try {
                await firebaseApi.signOut(auth);
            } catch (err) {
                console.warn("Firebase sign-out failed:", err);
            }
        }
        setCurrentUser(null);
        renderUser();
        showOverlay();
    }

    function wireEvents() {
        el("google-signin")?.addEventListener("click", signInWithGoogle);
        el("auth-form")?.addEventListener("submit", submitEmailAuth);
        el("auth-guest")?.addEventListener("click", enterGuest);

        document.querySelectorAll(".auth-tab").forEach((tab) => {
            tab.addEventListener("click", () => setAuthMode(tab.dataset.authMode));
        });

        document.addEventListener("click", (event) => {
            const actionBtn = event.target.closest("[data-auth-action]");
            if (!actionBtn) return;

            if (actionBtn.dataset.authAction === "logout") logout();
            else if (actionBtn.dataset.authAction === "signin") {
                setGuest(false);
                renderUser();
                showOverlay();
            }
        });
    }

    async function boot() {
        if (!isGuestMode) showOverlay();
        if (isGuestMode) hideOverlay();

        renderUser();
        wireEvents();

        const configNote = el("auth-config-note");
        if (configNote) configNote.hidden = isConfigured();

        await ensureFirebase();

        if (!currentUser && !isGuestMode) showOverlay();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }
})();
