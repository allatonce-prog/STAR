# STERLEIGH POS — Firebase Setup Guide

## 🔥 Step 1: Create Firebase Project

1. Go to [console.firebase.google.com](https://console.firebase.google.com)
2. Click **Add project** → name it `sterleigh-pos` (or any name)
3. Disable Google Analytics (optional) → **Create project**

---

## 🔑 Step 2: Enable Authentication

1. In the Firebase console, go to **Authentication → Sign-in method**
2. Enable **Email/Password**
3. Click **Save**

---

## 🗄️ Step 3: Set Up Firestore

1. Go to **Firestore Database → Create database**
2. Choose **Start in production mode**
3. Select your nearest region → **Done**

### Apply Security Rules

1. Click **Rules** tab in Firestore
2. Copy the contents of `firestore.rules` and paste them
3. Click **Publish**

---

## ⚙️ Step 4: Get Firebase Config

1. Go to **Project Settings** (gear icon)
2. Scroll to **Your apps** → click **Web** icon (`</>`)
3. Register app name: `sterleigh-pos-web`
4. Copy the `firebaseConfig` object

---

## 📝 Step 5: Update config.js

Open `js/config.js` and replace the placeholder values:

```javascript
const FIREBASE_CONFIG = {
  apiKey:            "YOUR_REAL_API_KEY",
  authDomain:        "your-project-id.firebaseapp.com",
  projectId:         "your-project-id",
  storageBucket:     "your-project-id.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId:             "YOUR_APP_ID"
};
```

---

## 👤 Step 6: Create the First Super Admin Account

### 6a. Create Auth Account
1. Go to **Authentication → Users → Add user**
2. Enter email & password for the Super Admin
3. Copy the **User UID** shown

### 6b. Create Firestore User Document
1. Go to **Firestore → users collection** (create it if not exists)
2. Add a document with ID = the UID from above
3. Set these fields:

| Field | Type | Value |
|---|---|---|
| `name` | string | `Super Admin` (or real name) |
| `email` | string | the email you used |
| `role` | string | `superAdmin` |
| `superAdminId` | string | **same as the UID** |
| `isActive` | boolean | `true` |

---

## 🚀 Step 7: Run the App

Since this is a static PWA, serve it with a local server:

### Option A: VS Code Live Server
- Install the **Live Server** extension
- Right-click `index.html` → **Open with Live Server**

### Option B: Python
```bash
cd "e:\STERLEIGH POS"
python -m http.server 3000
# Open: http://localhost:3000
```

### Option C: Node.js
```bash
cd "e:\STERLEIGH POS"
npx serve .
# Open the URL shown
```

---

## 👥 Step 8: Create Branches & Users

Once logged in as **Super Admin**:

1. **Categories** → Add product categories (e.g., Wiring, Switches, Outlets, Lighting)
2. **Branches** → Create branches with name and address
3. **Products & Prices** → Add your product catalog
4. Create **Admin** and **Cashier** accounts via Firebase Authentication, then add their Firestore user documents:

| Field | Value |
|---|---|
| `name` | User's name |
| `email` | User's email |
| `role` | `admin` or `cashier` |
| `branchId` | Branch document ID |
| `superAdminId` | Super Admin's UID |
| `isActive` | `true` |

---

## 🛒 Suggested Product Categories for Electrical Hardware

- Wiring & Cables
- Switches & Outlets
- Circuit Breakers
- Lighting (Bulbs, LED)
- Conduits & Fittings
- Tools & Accessories
- Extension Cords
- Panels & Boxes

---

## 📋 Role Summary

| Role | What they can do |
|---|---|
| **Cashier** | Browse products, manage cart, checkout, process payments, print receipts |
| **Admin** | View stock levels, Stock In, Stock Out, view movement history |
| **Super Admin** | Everything: prices, products, branches, reports, dashboard, user overview |

---

## 📱 PWA Installation

When accessing from a browser:
- **Chrome/Edge Desktop**: Click the install icon in the address bar
- **Android**: Tap the "Add to Home Screen" banner
- **iOS Safari**: Tap Share → Add to Home Screen
