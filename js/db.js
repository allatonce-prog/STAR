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
  async getMovements(branchId, start, end, limit=500) {
    const s = await db.collection(APP.col.stockMovements)
      .where('branchId','==',branchId).get();
    let results = s.docs.map(d=>({id:d.id,...d.data()}));
    
    if (start || end) {
      const st = start ? start.getTime() : 0;
      const et = end ? end.getTime() : 9999999999999;
      results = results.filter(m => {
        const ms = m.createdAt?.toMillis?.() || Date.now();
        return ms >= st && ms <= et;
      });
    }

    return results.sort((a,b)=>{ const ta=a.createdAt?.toMillis?.()||Date.now(); const tb=b.createdAt?.toMillis?.()||Date.now(); return tb-ta; })
      .slice(0, limit);
  },
  async getAllMovements(superAdminId, limit=200) {
    const s = await db.collection(APP.col.stockMovements)
      .where('superAdminId','==',superAdminId).get();
    return s.docs.map(d=>({id:d.id,...d.data()}))
      .sort((a,b)=>{ const ta=a.createdAt?.toMillis?.()||0; const tb=b.createdAt?.toMillis?.()||0; return tb-ta; })
      .slice(0, limit);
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
  async getTransactions(branchId, start, end) {
    const s = await db.collection(APP.col.transactions).where('branchId','==',branchId).get();
    let results = s.docs.map(d=>({id:d.id,...d.data()}));
    if (start) results = results.filter(t=>{ const ms=t.createdAt?.toMillis?.(); return ms && ms >= start.getTime(); });
    if (end)   results = results.filter(t=>{ const ms=t.createdAt?.toMillis?.(); return ms && ms <= end.getTime(); });
    return results.sort((a,b)=>{ const ta=a.createdAt?.toMillis?.()||0; const tb=b.createdAt?.toMillis?.()||0; return tb-ta; });
  },
  async getAllTransactions(superAdminId, start, end) {
    const resultsMap = new Map();
    
    // Attempt 1: Direct query by superAdminId
    const s1 = await db.collection(APP.col.transactions).where('superAdminId','==',superAdminId).get();
    s1.docs.forEach(d => resultsMap.set(d.id, {id:d.id, ...d.data()}));
    
    // Attempt 2: Branch-based fallback/legacy
    const branches = await this.getBranches(superAdminId);
    if (branches.length) {
      const branchIds = branches.map(b => b.id);
      for (let i = 0; i < branchIds.length; i += 10) {
        const ids = branchIds.slice(i, i + 10);
        const s2 = await db.collection(APP.col.transactions).where('branchId','in',ids).get();
        s2.docs.forEach(d => {
          if (!resultsMap.has(d.id)) {
            resultsMap.set(d.id, {id:d.id, ...d.data()});
          }
        });
      }
    }

    let results = Array.from(resultsMap.values());

    // Filter by date
    if (start || end) {
      const st = start ? start.getTime() : 0;
      const et = end ? end.getTime() : 9999999999999;
      results = results.filter(t => {
        // Fallback: If createdAt is missing (e.g. fresh serverTimestamp), use Date.now() for filtering
        const ms = t.createdAt?.toMillis?.() || Date.now();
        return ms >= st && ms <= et;
      });
    }
    
    return results.sort((a,b)=>{ 
      const ta=a.createdAt?.toMillis?.()||Date.now(); 
      const tb=b.createdAt?.toMillis?.()||Date.now(); 
      return tb-ta; 
    });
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
  }
};
