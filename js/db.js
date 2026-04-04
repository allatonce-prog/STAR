// ============================================================
// STERLEIGH POS - Firestore Database Service Layer
// ============================================================
const DB = {

  // ---- PRODUCTS ----
  async getProducts(superAdminId) {
    const s = await db.collection(APP.col.products)
      .where('superAdminId','==',superAdminId).where('isActive','==',true).get();
    return s.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>a.name.localeCompare(b.name));
  },
  async addProduct(data) {
    return db.collection(APP.col.products).add({...data,isActive:true,
      createdAt:firebase.firestore.FieldValue.serverTimestamp(),
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
  },
  async updateProduct(id, data) {
    return db.collection(APP.col.products).doc(id)
      .update({...data, updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
  },
  async deleteProduct(id) {
    return db.collection(APP.col.products).doc(id)
      .update({isActive:false, updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
  },

  // ---- CATEGORIES ----
  async getCategories(superAdminId) {
    const s = await db.collection(APP.col.categories)
      .where('superAdminId','==',superAdminId).get();
    return s.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>a.name.localeCompare(b.name));
  },
  async addCategory(data) {
    return db.collection(APP.col.categories).add({...data,
      createdAt:firebase.firestore.FieldValue.serverTimestamp()});
  },
  async deleteCategory(id) {
    return db.collection(APP.col.categories).doc(id).delete();
  },

  // ---- INVENTORY ----
  async getInventory(branchId) {
    const s = await db.collection(APP.col.inventory).where('branchId','==',branchId).get();
    return s.docs.map(d=>({id:d.id,...d.data()}));
  },
  async getInventoryItem(productId, branchId) {
    const s = await db.collection(APP.col.inventory)
      .where('productId','==',productId).where('branchId','==',branchId).limit(1).get();
    return s.empty ? null : {id:s.docs[0].id,...s.docs[0].data()};
  },
  async updateStock(productId, branchId, delta) {
    const existing = await this.getInventoryItem(productId, branchId);
    const ref = db.collection(APP.col.inventory);
    if (existing) {
      const newQty = Math.max(0, existing.quantity + delta);
      await ref.doc(existing.id).update({quantity:newQty,lastUpdated:firebase.firestore.FieldValue.serverTimestamp()});
      return newQty;
    } else {
      const qty = Math.max(0, delta);
      await ref.add({productId,branchId,quantity:qty,lastUpdated:firebase.firestore.FieldValue.serverTimestamp()});
      return qty;
    }
  },

  // ---- STOCK MOVEMENTS ----
  async addMovement(data) {
    return db.collection(APP.col.stockMovements).add({...data,
      createdAt:firebase.firestore.FieldValue.serverTimestamp()});
  },
  async getMovements(branchId, start, end, limit=50, lastDoc=null) {
    let q = db.collection(APP.col.stockMovements)
      .where('branchId','==',branchId)
      .orderBy('createdAt', 'desc');
    
    if (start) q = q.where('createdAt', '>=', firebase.firestore.Timestamp.fromDate(start));
    if (end) q = q.where('createdAt', '<=', firebase.firestore.Timestamp.fromDate(end));
    
    if (lastDoc) q = q.startAfter(lastDoc);
    q = q.limit(limit);

    const snap = await q.get();
    const data = snap.docs.map(d=>({id:d.id,...d.data()}));
    return { data, lastVisible: snap.docs[snap.docs.length-1] };
  },
  async getAllMovements(superAdminId, limit=50, lastDoc=null) {
    let q = db.collection(APP.col.stockMovements)
      .where('superAdminId', '==', superAdminId)
      .orderBy('createdAt', 'desc');
    
    if (lastDoc) q = q.startAfter(lastDoc);
    q = q.limit(limit);

    const snap = await q.get();
    const data = snap.docs.map(d=>({id:d.id,...d.data()}));
    return { data, lastVisible: snap.docs[snap.docs.length-1] };
  },

  // ---- BODEGA (CENTRAL WAREHOUSE) ----
  async getBodegaInventory(superAdminId) {
    const s = await db.collection(APP.col.bodegaInventory).where('superAdminId','==',superAdminId).get();
    return s.docs.map(d=>({id:d.id,...d.data()}));
  },
  async getBodegaItem(productId, superAdminId) {
    const doc = await db.collection(APP.col.bodegaInventory).doc(`${superAdminId}_${productId}`).get();
    return doc.exists ? {id:doc.id,...doc.data()} : null;
  },
  async updateBodegaStock(productId, superAdminId, delta, type='RECEPTION', reference='') {
    const docRef = db.collection(APP.col.bodegaInventory).doc(`${superAdminId}_${productId}`);
    const existing = await this.getBodegaItem(productId, superAdminId);
    let newQty;
    if (existing) {
      newQty = Math.max(0, existing.quantity + delta);
      await docRef.update({quantity:newQty,lastUpdated:firebase.firestore.FieldValue.serverTimestamp()});
    } else {
      newQty = Math.max(0, delta);
      await docRef.set({productId,superAdminId,quantity:newQty,lastUpdated:firebase.firestore.FieldValue.serverTimestamp()});
    }
    // Log movement
    const p = (await db.collection(APP.col.products).doc(productId).get()).data();
    await this.addMovement({
      productId, productName: p?.name||'Unknown',
      superAdminId, quantity:Math.abs(delta), 
      type, reference, from:'SUPPLIER', to:'BODEGA',
      branchId: 'BODEGA'
    });
    return newQty;
  },
  async transferStockToBranch(productId, branchId, superAdminId, quantity, branchName='') {
    // 1. Reduce from bodega
    const bodegaItem = await this.getBodegaItem(productId, superAdminId);
    if (!bodegaItem || bodegaItem.quantity < quantity) throw new Error('Insufficient stock in Bodega');
    
    await db.collection(APP.col.bodegaInventory).doc(bodegaItem.id).update({
      quantity: bodegaItem.quantity - quantity,
      lastUpdated: firebase.firestore.FieldValue.serverTimestamp()
    });

    // 2. Add to branch
    await this.updateStock(productId, branchId, quantity);

    // 3. Log movement
    await this.addMovement({
      productId, superAdminId, quantity, 
      type:'TRANSFER', from:'BODEGA', to:branchId, toName:branchName,
      branchId: branchId // Log so branch admin sees it too
    });
  },

  // ---- TRANSACTIONS ----
  async addTransaction(data) {
    const r = await db.collection(APP.col.transactions).add({...data,
      createdAt:firebase.firestore.FieldValue.serverTimestamp()});
    return r.id;
  },
  async getTransactions(branchId, start, end, limit=50, lastDoc=null) {
    let q = db.collection(APP.col.transactions)
      .where('branchId','==',branchId)
      .orderBy('createdAt', 'desc');
    
    if (start) q = q.where('createdAt', '>=', firebase.firestore.Timestamp.fromDate(start));
    if (end) q = q.where('createdAt', '<=', firebase.firestore.Timestamp.fromDate(end));
    
    if (lastDoc) q = q.startAfter(lastDoc);
    q = q.limit(limit);

    const snap = await q.get();
    const data = snap.docs.map(d=>({id:d.id,...d.data()}));
    return { data, lastVisible: snap.docs[snap.docs.length-1] };
  },
  async getAllTransactions(superAdminId, start, end, limit=50, lastDoc=null) {
    let q = db.collection(APP.col.transactions)
      .where('superAdminId', '==', superAdminId)
      .orderBy('createdAt', 'desc');
    
    if (start) q = q.where('createdAt', '>=', firebase.firestore.Timestamp.fromDate(start));
    if (end) q = q.where('createdAt', '<=', firebase.firestore.Timestamp.fromDate(end));
    
    if (lastDoc) q = q.startAfter(lastDoc);
    q = q.limit(limit);

    const snap = await q.get();
    const data = snap.docs.map(d=>({id:d.id,...d.data()}));
    return { data, lastVisible: snap.docs[snap.docs.length-1] };
  },

  // ---- BRANCHES ----
  async getBranches(superAdminId) {
    const s = await db.collection(APP.col.branches)
      .where('superAdminId','==',superAdminId).get();
    return s.docs.map(d=>({id:d.id,...d.data()}))
      .filter(b=>b.isActive!==false)
      .sort((a,b)=>a.name.localeCompare(b.name));
  },
  async addBranch(data) {
    return db.collection(APP.col.branches).add({...data,isActive:true,
      createdAt:firebase.firestore.FieldValue.serverTimestamp()});
  },
  async updateBranch(id, data) {
    return db.collection(APP.col.branches).doc(id).update(data);
  },

  // ---- USERS ----
  async getUsers(superAdminId) {
    const s = await db.collection(APP.col.users).where('superAdminId','==',superAdminId).get();
    return s.docs.map(d=>({id:d.id,...d.data()}));
  },
  async updateUser(id, data) {
    return db.collection(APP.col.users).doc(id).update(data);
  },
  async createUserDoc(uid, data) {
    return db.collection(APP.col.users).doc(uid).set(data);
  },

  // ---- VOIDS ----
  async createVoidRequest(data) {
    return db.collection(APP.col.voidRequests).add({
      ...data,
      status: 'pending',
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
  },
  async getVoidRequests(branchId) {
    const snap = await db.collection(APP.col.voidRequests)
      .where('branchId', '==', branchId)
      .where('status', '==', 'pending')
      .get();
    return snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() || 0;
        const tb = b.createdAt?.toMillis?.() || 0;
        return tb - ta;
      });
  },
  async updateVoidRequest(id, status, adminId, adminName) {
    return db.collection(APP.col.voidRequests).doc(id).update({
      status,
      processedBy: adminId,
      processedByName: adminName,
      processedAt: firebase.firestore.FieldValue.serverTimestamp()
    });
  },
  async updateTransaction(id, data) {
    return db.collection(APP.col.transactions).doc(id).update(data);
  },

  // ---- EXPENSES ----
  async getExpenses(superAdminId, start, end, limit=50, lastDoc=null, branchId=null) {
    let q = db.collection(APP.col.expenses)
      .where('superAdminId', '==', superAdminId)
      .orderBy('date', 'desc');
    
    if (branchId) q = q.where('branchId', '==', branchId);
    if (start) q = q.where('date', '>=', firebase.firestore.Timestamp.fromDate(start));
    if (end) q = q.where('date', '<=', firebase.firestore.Timestamp.fromDate(end));
    
    if (lastDoc) q = q.startAfter(lastDoc);
    q = q.limit(limit);

    const snap = await q.get();
    const data = snap.docs.map(d=>({id:d.id,...d.data()}));
    return { data, lastVisible: snap.docs[snap.docs.length-1] };
  },
  async addExpense(data) {
    return db.collection(APP.col.expenses).add({
      ...data,
      date: data.date ? firebase.firestore.Timestamp.fromDate(new Date(data.date)) : firebase.firestore.FieldValue.serverTimestamp(),
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
  },
  async deleteExpense(id) {
    return db.collection(APP.col.expenses).doc(id).delete();
  },

  // ---- AUDIT LOGS ----
  async logAction(data) {
    return db.collection(APP.col.auditLogs).add({
      ...data,
      timestamp: firebase.firestore.FieldValue.serverTimestamp()
    });
  },
  async getAuditLogs(superAdminId, start, end, limit=50, lastDoc=null) {
    let q = db.collection(APP.col.auditLogs)
      .where('superAdminId', '==', superAdminId)
      .orderBy('timestamp', 'desc');
    
    if (start) q = q.where('timestamp', '>=', firebase.firestore.Timestamp.fromDate(start));
    if (end) q = q.where('timestamp', '<=', firebase.firestore.Timestamp.fromDate(end));
    
    if (lastDoc) q = q.startAfter(lastDoc);
    q = q.limit(limit);

    const snap = await q.get();
    const data = snap.docs.map(d=>({id:d.id,...d.data()}));
    return { data, lastVisible: snap.docs[snap.docs.length-1] };
  }
};
