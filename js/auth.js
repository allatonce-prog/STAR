// ============================================================
// STERLEIGH POS - Authentication Service
// ============================================================
const AuthService = {
  currentUser: null,
  currentUserData: null,

  async login(email, password) {
    try {
      const cred = await auth.signInWithEmailAndPassword(email, password);
      const data = await this.getUserData(cred.user.uid);
      this.currentUser = cred.user;
      this.currentUserData = data;
      if (!data) {
        // Auth account exists but no Firestore user document found
        await auth.signOut();
        return { ok: false, error: 'Account found but not configured in the system. Please ask your Super Admin to add your user profile in Firestore.' };
      }
      return { ok: true, user: cred.user, data };
    } catch (err) {
      return { ok: false, error: this._msg(err.code) };
    }
  },

  async logout() {
    await auth.signOut();
    window.location.href = this._root() + 'index.html';
  },

  async getUserData(uid) {
    try {
      const doc = await db.collection(APP.col.users).doc(uid).get();
      return doc.exists ? { id: doc.id, ...doc.data() } : null;
    } catch { return null; }
  },

  // Guard: redirect if not authed or wrong role
  requireAuth(expectedRole = null) {
    return new Promise(resolve => {
      auth.onAuthStateChanged(async user => {
        if (!user) { window.location.href = this._root() + 'index.html'; return; }
        const data = await this.getUserData(user.uid);
        if (!data) { window.location.href = this._root() + 'index.html'; return; }
        if (expectedRole && data.role !== expectedRole) { this._route(data); return; }
        this.currentUser = user;
        this.currentUserData = data;
        resolve({ user, data });
      });
    });
  },

  _route(data) {
    if (!data || !data.role) {
      window.location.href = this._root() + 'index.html';
      return;
    }
    const r = this._root();
    if (data.role === APP.roles.CASHIER)    window.location.href = r + 'pages/cashier/index.html';
    else if (data.role === APP.roles.ADMIN) window.location.href = r + 'pages/admin/index.html';
    else                                    window.location.href = r + 'pages/superadmin/index.html';
  },

  _root() {
    const p = window.location.pathname;
    if (p.includes('/pages/')) return '../../';
    return './';
  },

  _msg(code) {
    const m = {
      'auth/user-not-found':    'No account with this email.',
      'auth/wrong-password':    'Wrong password.',
      'auth/invalid-email':     'Invalid email address.',
      'auth/user-disabled':     'Account is disabled.',
      'auth/too-many-requests': 'Too many attempts. Try later.',
      'auth/invalid-credential':'Invalid email or password.',
      'auth/invalid-login-credentials': 'Invalid email or password.'
    };
    return m[code] || `Error: ${code}`;
  }
};
