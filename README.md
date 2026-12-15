# CivicSetu

Citizens clean up waste, photograph it before and after, and earn **Green Credits** once an admin verifies the cleanup. They can spend credits on tree planting and civic rewards, join communities and NGOs, share cleanups on a public feed and raise helpdesk tickets. Admins review cleanups (with AI help), manage users and communities, and follow platform analytics.

| Layer | Technology |
|---|---|
| Frontend | HTML, CSS, JavaScript (ES modules, no framework, no build step) |
| Backend | Node.js 18+, Express 5 |
| Database | MongoDB with Mongoose |
| Sign-in | Firebase Authentication for citizens; email and password (JWT) for admins |
| AI | Google Gemini 2.5 Flash, a YOLOv8 Python service, Sightengine (detects AI-made photos) |
| Other services | Cloudinary (images), Nodemailer (Gmail), OpenWeather (air quality), node-cron |
| Browser libraries (CDN) | Lucide icons, Chart.js, SparkMD5 (duplicate-photo check) |

---

## 1. Folder structure

```
CivicSetu-v2/
├── client/                 Everything the browser loads (served by Express)
│   ├── *.html              One page per route: index (landing), dashboard, upload, feed …
│   ├── admin/*.html        Admin portal pages
│   ├── css/                base → animations → components → layout → pages, plus one file per big page
│   ├── js/core/            api.js (fetch wrapper), auth.js, ui.js (helpers), i18n.js, firebase.js
│   ├── js/components/      Shared pieces: layout (sidebar + header), adminLayout, charts, feedCard, chatbot …
│   └── js/pages/           One script per page (admin pages in js/pages/admin/)
├── server/
│   ├── src/server.js       Express app: /api routes + serves client/
│   ├── src/routes/         URL → controller
│   ├── src/controllers/    Request handling
│   ├── src/models/         Mongoose schemas
│   ├── src/utils/          AI verification, credit calculator, mail, helpers
│   └── scripts/            create-admin, seed, sync-impact
└── ai-service/             FastAPI + YOLOv8 waste detection (optional)
```

Every page works the same way. The HTML holds the page shell. Its script calls `initLayout('page')` (or `initAdminLayout`), which builds the sidebar and header and checks the login. The script then loads data with `api.get(...)` and renders it as HTML strings. Clicks are handled by one delegated listener per list, using `data-*` attributes.

---

## 2. Setup

### Requirements
- Node.js 18 or newer
- MongoDB, either local (`mongodb://localhost:27017/civicsetu`) or an Atlas connection string
- Optional: Python 3.10+ for the AI service

### Install and configure
```bash
cd server
npm install
cp .env.example .env        # then edit .env
```
Only **`MONGODB_URI`** and **`JWT_SECRET`** are required to start. Every other service is optional and falls back gracefully when it is missing:

| Not configured | What happens |
|---|---|
| Firebase | Citizens cannot sign in (the admin portal still works) |
| Cloudinary | Photos are saved in `server/uploads/` |
| Gemini | Verification uses the local YOLO service; the chatbot gives a fixed reply |
| YOLO service | Verification uses Gemini only, or the admin decides manually |
| Mail | Emails are skipped; “Email this user” in the admin portal says so |
| OpenWeather | The air-quality widget says the service is not configured |

Admin → **Settings** shows which services this server has ready.

### Create an admin and fill the reward store
```bash
npm run create-admin -- admin@civicsetu.in "StrongPassword123" "Admin Name"
npm run seed            # reward store items (replaces existing ones)
```
Running `create-admin` again with an existing email resets that account's password and makes it an admin.

### Run
```bash
npm run dev             # with auto-restart (nodemon)
# or
npm start
```
Open **http://localhost:5000** for the citizen site and **http://localhost:5000/admin/login** for the admin portal.

### AI service (optional)
```bash
cd ai-service
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python app.py                                          # http://localhost:8000
```
Set `AI_SERVICE_URL=http://localhost:8000` in `server/.env` (this is the default).

### Marking NGOs
Any citizen can create a community. To list one on the **NGOs** page, open Admin → **Communities & NGOs** and click **Mark NGO**.

### Maintenance
`npm run sync-impact` recalculates every user's “waste cleaned” and “trees planted” from verified cleanups and completed tree requests. Run it if the numbers ever look wrong after manual database edits.

---

## 3. Main flows

**Cleanup → credits**
1. A citizen uploads before and after photos, the waste type, the weight and the location.
2. The browser hashes the photos with SparkMD5, and the server rejects duplicates.
3. The server asks Gemini and/or YOLO to verify the cleanup, and Sightengine checks for AI-made images. The results are stored as hints for the admin.
4. The cleanup waits in Admin → **Review Queue**.
5. The admin approves it, with optional custom credits, or rejects it with a reason. On approval, every participant is paid and a transaction is recorded for each one.
6. The admin can later correct the credits (every participant is adjusted by the difference) or delete the cleanup (credits and impact are taken back; a balance never goes below 0).

**Tree planting:** a citizen redeems a tree, and the admin moves the request forward: pending → sent to NGO → planting → completed. Steps only move forward. “Trees planted” goes up once, at completion.

**Helpdesk:** a citizen raises a ticket (`TKT-…`) and gets a confirmation email. They track it under **My Tickets**, and the admin moves it through open → in progress → resolved.

---

## 4. Pages

| Citizen | Admin |
|---|---|
| `/` landing and sign-in | `/admin/login` |
| `/dashboard` | `/admin/dashboard` |
| `/upload`, `/submissions` | `/admin/requests` review queue (cleanups + tickets) |
| `/feed` | `/admin/submissions` verified cleanups |
| `/analytics` | `/admin/tree-requests` |
| `/redeem` | `/admin/feed` moderation |
| `/community`, `/ngos` | `/admin/communities` (NGO toggle) |
| `/report-issue`, `/my-tickets` | `/admin/users` (credits, email, delete) |
| `/my-transactions`, `/profile` | `/admin/transactions`, `/admin/analytics` |
| `/about`, `/blockchain` (placeholder) | `/admin/settings` (service status, password) |

---

## 5. API overview

All routes are under `/api`. Protected routes need `Authorization: Bearer <token>`.

| Prefix | Purpose |
|---|---|
| `/auth` | Firebase sign-in exchange, admin login, `me`, change password |
| `/users` | Profile, avatar, stats, user search |
| `/submissions` | Upload cleanups, list my cleanups |
| `/trees` | Reward store and redemption |
| `/reports` | Helpdesk tickets |
| `/communities` | Create, join, leave, delete; `?ngo=true` lists NGOs |
| `/posts` | Feed: posts, likes, comments |
| `/analytics` | Dashboard numbers, leaderboard, charts, my transactions, AQI |
| `/chat` | Chatbot |
| `/admin/*` | Everything in the admin portal (admin role only) |
| `/health` | Health check |

---

## 6. Animations

All motion is plain CSS in `client/css/animations.css`, plus two small JS helpers in `js/core/ui.js`:

- `.animate-fade-up` and `.animate-scale-in`: a one-time entrance using `@keyframes`.
- `.stagger`: list items fade in one after another. Each child gets a `--i` index, and its delay is `calc(var(--i) * 70ms)`.
- `.reveal`: content fades in when scrolled into view. `initReveal()` uses an `IntersectionObserver` to add the `is-visible` class.
- `.hover-lift`: cards rise slightly on hover (`transform` + `box-shadow` transition).
- Count-up numbers: `runCountUps()` animates numbers from 0 with `requestAnimationFrame` and an ease-out curve.
- Expanding ticket cards use the `grid-template-rows: 0fr → 1fr` transition.

When the system asks for reduced motion (`prefers-reduced-motion`), these all become instant.
