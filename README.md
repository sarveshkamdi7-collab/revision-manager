<p align="center">
  <img src="docs/banner.svg" alt="RevisionTrack banner" width="100%" />
</p>

# RevisionTrack — Spaced Repetition Study & Task Manager

A lightweight, dependency-free study planner that schedules revisions using the proven **1 → 3 → 7 → 21 → 30 day** spaced-repetition pattern. Add topics, run recall sessions, rate your memory, and watch your daily streak grow. Works fully offline with `localStorage`, with optional Firebase login and per-user cloud sync.

<p>
  <a href="https://revision-manager-zeta.vercel.app"><strong>Live Demo →</strong></a>
  ·
  <a href="https://github.com/sarveshkamdi7-collab/revision-manager">Source Code</a>
</p>

> Try the live demo and click **“Continue as Guest”** — no account needed.

---

## Preview

| Dashboard — Dark | Dashboard — Light |
| --- | --- |
| ![Dashboard dark](docs/dashboard-dark.png) | ![Dashboard light](docs/dashboard-light.png) |

| Recall Session | Self-Rating |
| --- | --- |
| ![Revision session](docs/revision-session.png) | ![Self ratings](docs/revision-ratings.png) |

<p align="center">
  <img src="docs/mobile-dark.png" alt="Mobile view" width="320" />
</p>

---

## Features

- **Spaced repetition scheduling** — automatic next-review dates using `[1, 3, 7, 21, 30]` days.
- **Revision / Recall mode** — study due topics one at a time, reveal the answer, and self-rate: **Again · Hard · Good · Easy**.
- **Dashboard analytics** — total topics, due today, overdue, up-to-date, revisions logged, and **study streak**.
- **Smart lists** — search, subject filter, status tabs (All / Due / Up to Date), and sorting by urgency, recently revised, subject, or revision stage.
- **Undo-friendly delete** and **JSON import/export** with validation.
- **Dark & light themes** with automatic system preference detection.
- **Mobile-first controls** — bottom navigation and 44px+ tap targets.
- **Accessible** — keyboard navigation, focus return, `Escape` to close modals, `aria-live` status, and `prefers-reduced-motion` support.
- **Optional cloud sync** — Firebase Auth (Google + Email/Password) and Firestore under `users/{uid}/topics`.
- **Guest mode** — everything works locally; no sign-up required.

---

## How the schedule works

Each topic tracks a `revisionCount` (its current stage). When you rate a recall:

| Rating | Stage change | Next review |
| --- | --- | --- |
| **Again** | Reset to stage 0 | +1 day |
| **Hard** | Keep current stage | +1 day |
| **Good** | Advance 1 stage | Next interval |
| **Easy** | Advance 2 stages | Next interval |

Intervals: **1 → 3 → 7 → 21 → 30 days**. “Mark Revised Today” also advances one stage.

A **study streak** is stored locally under `sr_streak` and increments once per calendar day when you revise any topic.

---

## Tech stack

- **Vanilla HTML, CSS, JavaScript** — no build step, no framework.
- **Firebase v10 modular CDN** — Authentication + Firestore (optional).
- **localStorage** — offline-first data and theme persistence.
- **Vercel** — static hosting.

---

## Quick start (no build step)

### Option A — just open it

```bash
git clone https://github.com/sarveshkamdi7-collab/revision-manager.git
cd revision-manager
```

Then open `index.html` in your browser. Click **Continue as Guest**.

### Option B — run a local server (recommended)

```bash
npx serve .
# or
python -m http.server 5173
```

Open `http://localhost:5173` (or the port shown).

> A local server is recommended because browsers restrict some features on `file://` URLs.

That’s it — you can add topics and run recall sessions immediately. Login and cloud sync are optional.

---

## Enable login + cloud sync (optional)

The app works without any backend. To enable accounts and Firestore sync:

1. Go to [Firebase Console](https://console.firebase.google.com) and create a project.
2. **Authentication → Sign-in method**: enable **Google** and **Email/Password**.
3. **Firestore Database**: create a database (Production mode, pick a region).
4. **Project settings → Your apps**: add a **Web App** and copy its config.
5. Paste the config into the top of `auth.js`:

```js
const firebaseConfig = {
    apiKey: "YOUR_API_KEY",
    authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
    projectId: "YOUR_PROJECT_ID",
    storageBucket: "YOUR_PROJECT_ID.appspot.com",
    messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
    appId: "YOUR_APP_ID"
};
```

6. **Authentication → Settings → Authorized domains**: add `localhost` and your deployed domain (for example `revision-manager-zeta.vercel.app`).
7. In Firestore, add these security rules so users can only access their own topics:

```js
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid}/topics/{topicId} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}
```

8. Reload the app and sign in. If the account is new and the cloud is empty, a **“Sync to Cloud”** button appears to upload your local guest topics.

> Both `auth.js` and `app.js` use Firebase **v10.12.2** modular CDN builds — no npm install required.

---

## Deploy to Vercel

### From the dashboard

1. Push this repo to GitHub.
2. In Vercel, **Add New → Project → Import** the repository.
3. Framework preset: **Other**. Build command: *(leave empty)*. Output directory: *(leave empty / root)*.
4. Deploy.

### From the CLI

```bash
npx vercel deploy --prod --yes --project revision-manager --create-if-missing
```

If you rename the domain, remember to add it to Firebase **Authorized domains**.

---

## Project structure

```
revision-manager/
├── index.html                # Layout: sidebar, dashboard, modals, auth overlay
├── styles.css                # Theme variables, responsive layout, components
├── app.js                    # Topics, scheduling, recall sessions, streak, sync
├── auth.js                   # Firebase Auth, guest mode, auth:changed event
├── docs/                     # README images and banner
│   ├── banner.svg
│   ├── dashboard-dark.png
│   ├── dashboard-light.png
│   ├── revision-session.png
│   ├── revision-ratings.png
│   └── mobile-dark.png
└── .vercelignore             # Keeps node_modules out of deployments
```

---

## Data & privacy

Everything is stored in your browser by default:

| Key | Purpose |
| --- | --- |
| `sr_topics` | Guest topics |
| `sr_topics:<uid>` | Local cache for a signed-in user |
| `sr_theme` | Dark / light preference |
| `sr_guest` | Guest-mode flag |
| `sr_streak` | Consecutive study days |

In guest mode, nothing leaves your device. With Firebase configured, topics are synced to `users/{uid}/topics/{topicId}` in your own Firestore project.

You can export a JSON backup at any time from the sidebar and import it on another device.

---

## Roadmap ideas

- Realtime multi-device sync via Firestore listeners
- Daily study reminders / notifications
- Deck sharing and public topic sets
- Charts for retention and revision history
- PWA install + offline caching

---

## License

Released under the [MIT License](LICENSE).

Built by [Sarvesh Kamdi](https://github.com/sarveshkamdi7-collab).
