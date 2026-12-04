# Aumoha — Setup, Deployment & Maintenance Guide

This guide explains **everything** needed to connect your accounts, deploy the app online, start managing doctors/orders/SOS alerts, and maintain the platform with no coding background required.

---

## Part 1: How to Connect Your Services (Accounts & Keys)

Before deploying, collect your keys from these services and keep them handy. Template files with all key names are included in the repository:
- Backend keys: `backend/.env.example`
- Frontend keys: `frontend/.env.local.example`

### 1. Database — MongoDB Atlas (Required)
Stores all users, pets, vets, appointments, SOS alerts, community posts, and products.
1. Go to [mongodb.com/atlas](https://www.mongodb.com/cloud/atlas) and create a free/paid cluster.
2. Under **Database Access**, create a database user with a username and password.
3. Under **Network Access**, add IP `0.0.0.0/0` (so your cloud backend server can connect).
4. Click **Connect → Drivers → Node.js** and copy the connection string (`mongodb+srv://...`). Replace `<password>` with your database user password.
5. Put this into `MONGODB_URI` in the backend environment variables.

### 2. Login & Registration — Firebase Authentication (Required)
Powers Email/Password and Google Sign-In.
1. Go to [console.firebase.google.com](https://console.firebase.google.com/) and create a project.
2. Open **Build → Authentication → Sign-in method** and enable **Email/Password** and **Google**.
3. Under **Authentication → Settings → Authorized domains**, add your deployed frontend domain (e.g., `your-app.vercel.app` and your custom domain).
4. **Frontend keys**: Go to **Project Settings → Your Apps → Add Web App (`</>`)**, copy the 6 `firebaseConfig` values into `NEXT_PUBLIC_FIREBASE_*` in the frontend environment variables.
5. **Backend keys**: Go to **Project Settings → Service Accounts → Generate new private key** (downloads a `.json` file). Copy:
   - `project_id` → `FIREBASE_PROJECT_ID`
   - `client_email` → `FIREBASE_CLIENT_EMAIL`
   - `private_key` → `FIREBASE_PRIVATE_KEY` (keep the `\n` newlines inside quotes).

### 3. Payments — Razorpay (Required for Online Payments)
1. Log in to [dashboard.razorpay.com](https://dashboard.razorpay.com/).
2. Go to **Account & Settings → API Keys** and generate your **Key ID** and **Key Secret** (use Test Mode keys for testing, Live Mode keys when launching).
3. Put the Key ID into **both**:
   - Backend: `RAZORPAY_KEY_ID`
   - Frontend: `NEXT_PUBLIC_RAZORPAY_KEY_ID`
4. Put the Key Secret into Backend only: `RAZORPAY_KEY_SECRET`.

### 4. Video Consultations — Agora (Required for Video Calls)
1. Log in to [console.agora.io](https://console.agora.io/).
2. Create a project (choose **Secured mode: APP ID + Token**).
3. Copy **App ID** into both:
   - Backend: `AGORA_APP_ID`
   - Frontend: `NEXT_PUBLIC_AGORA_APP_ID`
4. Enable & copy **Primary Certificate** into Backend: `AGORA_APP_CERTIFICATE`.

### 5. Image Uploads — Cloudinary (Recommended)
Used when users/admins upload photos for SOS, community posts, or doctor profiles.
1. Sign up at [cloudinary.com](https://cloudinary.com/).
2. From the Dashboard, copy **Cloud Name**, **API Key**, and **API Secret** into `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` on the backend.

### 6. Confirmation Emails — SMTP / Resend / SendGrid (Recommended)
Sends booking confirmation, reschedule, and cancellation emails.
- **Easiest on cloud servers (Resend)**: Sign up at [resend.com](https://resend.com/), create an API key, and set `RESEND_API_KEY` + `SMTP_FROM` on the backend.
- **Or Gmail/Custom SMTP**: Set `SMTP_HOST`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USER`, `SMTP_PASS` (use an App Password for Gmail), and `SMTP_FROM`.

### 7. Admin Credentials (You Choose These)
Set on the backend:
- `ADMIN_EMAILS`: Comma-separated email addresses of your admins (for example: `you@yourdomain.com,manager@yourdomain.com`).
- `ADMIN_PASSWORD`: The secret passcode required to unlock `/admin`. Choose a strong passcode.

---

## Part 2: Easiest Way to Deploy Online (Step by Step)

You deploy two pieces from this single GitHub repository: the **Backend** (API server) and the **Frontend** (website/app).

### Step A: Deploy the Backend (Render.com)
1. Push this repository to your GitHub account.
2. Create an account on [render.com](https://render.com/) and click **New → Web Service**.
3. Connect your GitHub repo and configure:
   - **Root Directory**: `backend`
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `node dist/index.js`
4. Open the **Environment** tab and add every variable from `backend/.env.example` (initially set `CLIENT_URL=http://localhost:3000`, then update it after Step B).
5. Deploy. Once live, copy your backend URL (e.g., `https://aumoha-api.onrender.com`).
6. **Verify**: Open `https://aumoha-api.onrender.com/health` in your browser — it should show a healthy JSON response.

### Step B: Deploy the Frontend (Vercel.com)
1. Create an account on [vercel.com](https://vercel.com/) and click **Add New → Project**.
2. Import the same GitHub repository and configure:
   - **Root Directory**: `frontend`
   - **Framework Preset**: Next.js (auto-detected)
   - **Build Command**: `npm run build` (default)
3. Open **Environment Variables** and add every variable from `frontend/.env.local.example`, making sure:
   - `NEXT_PUBLIC_API_URL=https://aumoha-api.onrender.com/api` (your Render URL + `/api`)
4. Click **Deploy**. Copy your live frontend URL (e.g., `https://aumoha.vercel.app`).

### Step C: Connect Frontend & Backend Together
1. Go back to **Render → Backend Service → Environment** and set:
   - `CLIENT_URL=https://aumoha.vercel.app` (if you later attach a custom domain like `https://aumoha.com`, set `CLIENT_URL=https://aumoha.vercel.app,https://aumoha.com`).
2. Save (Render will automatically restart the backend with the new setting).
3. Add `aumoha.vercel.app` (and any custom domain) to **Firebase Console → Authentication → Settings → Authorized domains**.

---

## Part 3: How to Start Working With Your App (Daily Operations)

### 1. First Admin Login
1. Open your deployed website and sign in using an email you listed in `ADMIN_EMAILS`.
2. Complete the short onboarding screen (name, phone, role, address & PIN code).
3. Tap **Profile** (bottom-right) → tap **Admin** at the top right (or visit `/admin`).
4. Enter your `ADMIN_PASSWORD` passcode to unlock the Admin Control Center.

### 2. Adding & Approving Vets and Specialists
1. In Admin, open the **Vets & Specialists** tab.
2. Click **Add Vet / Specialist**:
   - **Always enter the doctor's Email Address** (without an email, their time slots cannot be booked and they cannot open the Doctor Dashboard).
   - Set their specialisation, fee, bio, online status, and time slots.
3. If a doctor profile is pending, approve it in **Pending Approvals** so it becomes visible in the public directory.
4. To give that doctor access to their own dashboard (`/provider`):
   - Open Admin → **Users & Roles**.
   - Enter the doctor's email (exact same email as their vet profile) and assign role **Doctor** (or **Expert**).
   - When the doctor logs in and visits **Profile**, they will see a **Doctor Dashboard** banner to toggle Online status, manage slots, accept instant calls, join video consultations, and send digital prescriptions.

### 3. Setting Up Marketplace & WhatsApp Checkout
1. In Admin → **Marketplace**, add or edit your products (Food, Toys, Medical).
2. Set your **Checkout WhatsApp Phone Number** so customers can check out via WhatsApp in addition to Razorpay online checkout.

### 4. Handling SOS & Community Updates
- **SOS tab**: View incoming emergency alerts with location/photo/audio, mark them as Dispatched/Resolved, or delete test alerts.
- **Community tab**: Create official feeding drives, adoption events, or awareness posts.

---

## Part 4: Running Locally on a Computer (Optional)

1. Install **Node.js 20+** and **Git**.
2. Copy `backend/.env.example` to `backend/.env` and fill in your keys.
3. Copy `frontend/.env.local.example` to `frontend/.env.local` and fill in your keys (`NEXT_PUBLIC_API_URL=http://localhost:5001/api`).
4. From the project root folder, run:
   ```bash
   npm install
   npm run install:all
   npm run dev
   ```
5. Open `http://localhost:3000` in your browser.

---

## Part 5: Easy Maintenance & Troubleshooting

| Need / Issue | What to Do |
|---|---|
| **Update code or text** | Push commits to GitHub `main` — Render and Vercel auto-redeploy automatically. |
| **Change Razorpay Test → Live** | Replace `RAZORPAY_KEY_ID` + `RAZORPAY_KEY_SECRET` (Render) and `NEXT_PUBLIC_RAZORPAY_KEY_ID` (Vercel), then redeploy Frontend. |
| **Frontend shows "Cannot connect"** | Check `NEXT_PUBLIC_API_URL` ends with `/api`, check `CLIENT_URL` on Render matches the exact frontend URL (no typo/space), and test `/health` on the backend URL. |
| **Google Sign-In fails on new domain** | Add the domain to **Firebase Console → Authentication → Settings → Authorized domains**. |
| **Doctor cannot log into `/provider`** | Check that the user's login email matches their Vet profile's `Email Address` and their role in Admin → **Users & Roles** is set to `doctor` or `expert`. |
| **Check server errors** | Open Render Dashboard → **Logs** (for backend API issues) or Vercel → **Logs** (for frontend). |
| **Database backups** | Enable automated snapshots in **MongoDB Atlas → Backup**. |
