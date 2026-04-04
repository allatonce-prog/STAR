// ============================================================
// STERLEIGH POS - Firebase Configuration & App Constants
// ============================================================
const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyBLJju9II2xhLb1nWwdNKYEZW5x05JV40Y",
  authDomain:        "sterliy-290ad.firebaseapp.com",
  projectId:         "sterliy-290ad",
  storageBucket:     "sterliy-290ad.firebasestorage.app",
  messagingSenderId: "275211215909",
  appId:             "1:275211215909:web:04b7ed66ff907b8baa8bcc"
};

// Initialize Firebase (guard against duplicate init)
if (!firebase.apps || !firebase.apps.length) {
  firebase.initializeApp(FIREBASE_CONFIG);
}
const auth = firebase.auth();
const db   = firebase.firestore();

// ---- App-wide constants ----
const APP = {
  name: "STERLEIGH POS",
  currency: "₱",
  roles: { CASHIER: "cashier", ADMIN: "admin", SUPER_ADMIN: "superAdmin" },
  col: {
    users:          "users",
    branches:       "branches",
    products:       "products",
    inventory:      "inventory",
    transactions:   "transactions",
    stockMovements: "stockMovements",
    categories:     "categories",
    bodegaInventory: "bodegaInventory",
    voidRequests:   "voidRequests",
    expenses:        "expenses",
    auditLogs:       "auditLogs"
  }
};
