// ============================================================
// STERLEIGH POS — Admin Inventory Module
// ============================================================
let userData, allProducts = [], inventory = {}, bodegaInventory = [], movements = [], sales = [];
let currentTab = 'stock';
let searchQuery = '';

async function init() {
  const session = await AuthService.requireAuth(APP.roles.ADMIN);
  userData = session.data;
  Utils.initSidebarUser(userData);

  // Branch status check
  const branchDoc = await db.collection(APP.col.branches).doc(userData.branchId).get();
  const branch = branchDoc.exists ? branchDoc.data() : null;
  
  if (!branch || branch.isActive === false) {
    alert("This branch has been deactivated or deleted.");
    AuthService.logout();
    return;
  }
  
  if (branch.isPaused) {
    document.getElementById('paused-screen').classList.add('show');
    return;
  }
  // LOAD BASE PRODUCTS FROM SUPER ADMIN
  allProducts = await DB.getProducts(userData.superAdminId);

  document.getElementById('branch-badge').textContent = branch.name || 'Branch';
  await loadData();
}

async function loadData() {
  Utils.loading(true);
  try {
    const invItems = await DB.getInventory(userData.branchId);
    inventory = {};
    invItems.forEach(i => { inventory[i.productId] = i.quantity; });
    movements = []; // Will be loaded by loadMvHistory
    
    populateProductDropdowns();
    populateCategoryFilter();
    updateStats();
    renderStockTable();
    loadMvHistory();
    loadSales();
  } catch (err) {
    console.error(err);
    Utils.toast('Failed to load data', 'error');
  } finally { Utils.loading(false); }
}

// ---- Tab navigation ----
const tabTitles = { stock:'Current Stock', stockin:'Stock In', stockout:'Stock Out', history:'Movement History', sales:'Sales History' };
const tabActions = { stock:'Stock In', stockin:'Stock In', stockout:'Stock Out', history:'', sales:'' };

function showTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById('tab-' + tab).classList.add('active');
  document.getElementById('nav-' + tab).classList.add('active');
  document.getElementById('page-title').textContent = tabTitles[tab];
  const actionBtn = document.getElementById('topbar-action-btn');
  if (tabActions[tab]) { actionBtn.style.display='inline-flex'; actionBtn.innerHTML=`<i class="ri-add-line"></i> ${tabActions[tab]}`; actionBtn.onclick = tab==='stockout' ? openStockOutModal : openStockInModal; }
  else actionBtn.style.display='none';
  document.getElementById('main-search').value = '';
  searchQuery = '';
}

// ---- Stats ----
function updateStats() {
  const branchProductIds = Object.keys(inventory);
  const branchProducts = allProducts.filter(p => branchProductIds.includes(p.id));
  const total = branchProducts.length;
  const inStock = branchProducts.filter(p => (inventory[p.id]||0) > 5).length;
  const low = branchProducts.filter(p => { const q=inventory[p.id]||0; return q>0&&q<=5; }).length;
  const out = branchProducts.filter(p => (inventory[p.id]||0) === 0).length;
  document.getElementById('stat-total-products').textContent = total;
  document.getElementById('stat-in-stock').textContent = inStock;
  document.getElementById('stat-low-stock').textContent = low;
  document.getElementById('stat-out-stock').textContent = out;
}

// ---- Stock table ----
function populateCategoryFilter() {
  const cats = [...new Set(allProducts.map(p=>p.category).filter(Boolean))].sort();
  const sel = document.getElementById('category-filter');
  sel.innerHTML = '<option value="">All Categories</option>' + cats.map(c=>`<option value="${c}">${c}</option>`).join('');
}

function applyFilters() { renderStockTable(); }
function handleSearch(val) { searchQuery = val; if (currentTab==='stock') renderStockTable(); if (currentTab==='history') renderHistory(); }

function renderStockTable() {
  const catFilter = document.getElementById('category-filter').value;
  const lvlFilter = document.getElementById('level-filter').value;
  
  // Show only products already "gotten" for this branch
  const branchProductIds = Object.keys(inventory);
  let list = allProducts.filter(p => branchProductIds.includes(p.id));
  
  if (catFilter) list = list.filter(p => p.category === catFilter);
  if (searchQuery) list = list.filter(p => p.name.toLowerCase().includes(searchQuery.toLowerCase()) || (p.sku||'').toLowerCase().includes(searchQuery.toLowerCase()));
  if (lvlFilter) {
    list = list.filter(p => {
      const q = inventory[p.id]||0;
      if (lvlFilter==='out') return q===0;
      if (lvlFilter==='low') return q>0&&q<=5;
      if (lvlFilter==='ok')  return q>5;
      return true;
    });
  }
  const tbody = document.getElementById('stock-table-body');
  if (!list.length) { tbody.innerHTML=`<tr><td colspan="7" style="text-align:center;padding:40px;color:var(--text-3);">No products found In your branch inventory. Click "Get Products" to carry items.</td></tr>`; return; }
  tbody.innerHTML = list.map(p => {
    const qty = inventory[p.id]||0;
    const level = qty===0?'out':qty<=5?'low':'ok';
    const fillPct = Math.min(100, (qty/50)*100);
    const fillClass = qty===0?'low':qty<=5?'med':'high';
    const badgeClass = qty===0?'badge-danger':qty<=5?'badge-warning':'badge-success';
    const badgeText = qty===0?'Out of Stock':qty<=5?'Low Stock':'In Stock';
    return `<tr>
      <td><span style="font-size:.72rem;color:var(--text-3);">${p.sku||'—'}</span></td>
      <td><div style="font-weight:600;">${p.name}</div></td>
      <td><span class="badge badge-ghost">${p.category||'—'}</span></td>
      <td>
        <div class="stock-indicator">
          <span class="badge ${badgeClass}">${badgeText}</span>
          <div class="stock-bar"><div class="stock-fill ${fillClass}" style="width:${fillPct}%;"></div></div>
        </div>
      </td>
      <td><strong>${qty}</strong></td>
      <td>${p.unit||'pcs'}</td>
      <td>
        <div style="display:flex;gap:6px;">
          <button class="btn btn-success btn-sm" onclick="quickStockIn('${p.id}')"><i class="ri-add-line"></i> In</button>
          <button class="btn btn-danger btn-sm" onclick="quickStockOut('${p.id}')" ${qty===0?'disabled':''}>Out</button>
        </div>
      </td>
    </tr>`;
  }).join('');
}

// ---- Get Products Modal Logic ----
function openGetProductsModal() {
  document.getElementById('gp-search').value = '';
  document.getElementById('gp-select-all').checked = false;
  document.getElementById('btn-add-selected').disabled = true;
  document.getElementById('btn-add-selected').textContent = 'Add Selected Products';
  renderGetProductsList();
  openModal('gp-modal');
}

function renderGetProductsList(search = '') {
  const tbody = document.getElementById('gp-list-body');
  const branchProductIds = Object.keys(inventory);
  
  // Uncheck select-all when searching
  document.getElementById('gp-select-all').checked = false;
  
  // Show products NOT yet in branch inventory
  let list = allProducts.filter(p => !branchProductIds.includes(p.id));
  if (search) list = list.filter(p => p.name.toLowerCase().includes(search.toLowerCase()) || (p.sku||'').toLowerCase().includes(search.toLowerCase()));
  
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="3" style="text-align:center;padding:30px;color:var(--text-3);">No new products available.</td></tr>`;
    document.getElementById('gp-select-all').disabled = true;
    return;
  }
  
  document.getElementById('gp-select-all').disabled = false;
  tbody.innerHTML = list.map(p => `
    <tr style="border-bottom:1px solid var(--border);">
      <td style="padding:12px;">
        <input type="checkbox" class="gp-item-check" data-id="${p.id}" onclick="updateSelectedCount()" style="transform:scale(1.1);cursor:pointer;"/>
      </td>
      <td style="padding:12px;">
        <div style="font-weight:600;font-size:.85rem;">${p.name}</div>
        <div style="font-size:.72rem;color:var(--text-3);">${p.sku||'No SKU'}</div>
      </td>
      <td style="padding:12px;"><span class="badge badge-ghost">${p.category||'General'}</span></td>
    </tr>
  `).join('');
  updateSelectedCount();
}

function toggleSelectAllItems(checked) {
  document.querySelectorAll('.gp-item-check').forEach(cb => cb.checked = checked);
  updateSelectedCount();
}

function updateSelectedCount() {
  const selected = document.querySelectorAll('.gp-item-check:checked');
  const btn = document.getElementById('btn-add-selected');
  btn.disabled = selected.length === 0;
  btn.innerHTML = `<i class="ri-add-line"></i> Add Selected (${selected.length})`;
}

async function pickSelectedProducts() {
  const selected = Array.from(document.querySelectorAll('.gp-item-check:checked')).map(cb => cb.dataset.id);
  if (!selected.length) return;
  
  Utils.loading(true, `Adding ${selected.length} products...`);
  try {
    for (const pid of selected) {
      await DB.updateStock(pid, userData.branchId, 0);
    }
    
    // Refresh admin data
    const invItems = await DB.getInventory(userData.branchId);
    inventory = {};
    invItems.forEach(i => { inventory[i.productId] = i.quantity; });
    
    renderStockTable();
    updateStats();
    populateProductDropdowns();
    renderGetProductsList(document.getElementById('gp-search').value);
    
    Utils.toast(`${selected.length} products added to inventory`, 'success');
  } catch (err) {
    console.error(err);
    Utils.toast('Failed to add products', 'error');
  } finally { Utils.loading(false); }
}

// ---- Product dropdowns ----
function populateProductDropdowns() {
  const branchProductIds = Object.keys(inventory);
  const branchProducts = allProducts.filter(p => branchProductIds.includes(p.id));
  const opts = branchProducts.map(p => `<option value="${p.id}">${p.name} (Stock: ${inventory[p.id]||0} ${p.unit||'pcs'})</option>`).join('');
  document.getElementById('si-product').innerHTML = '<option value="">— Choose product —</option>' + opts;
  document.getElementById('so-product').innerHTML = '<option value="">— Choose product —</option>' + opts;
}

function fillProductInfo(prefix) {
  const productId = document.getElementById(`${prefix}-product`).value;
  const cur = document.getElementById(`${prefix}-current`);
  if (!productId) { cur.value='—'; return; }
  const qty = inventory[productId]||0;
  const p = allProducts.find(x=>x.id===productId);
  cur.value = `${qty} ${p?.unit||'pcs'}`;
}

function quickStockIn(productId) { showTab('stockin'); document.getElementById('si-product').value = productId; fillProductInfo('si'); }
function quickStockOut(productId) { showTab('stockout'); document.getElementById('so-product').value = productId; fillProductInfo('so'); }

// ---- Stock In submit ----
async function submitStockIn() {
  const productId = document.getElementById('si-product').value;
  const qty = parseInt(document.getElementById('si-qty').value);
  const reason = document.getElementById('si-reason').value.trim() || 'Stock In';
  const notes = document.getElementById('si-notes').value.trim();

  if (!productId) { Utils.toast('Please select a product', 'warning'); return; }
  if (!qty || qty < 1) { Utils.toast('Please enter a valid quantity', 'warning'); return; }

  Utils.loading(true, 'Updating stock…');
  try {
    const p = allProducts.find(x=>x.id===productId);
    await DB.updateStock(productId, userData.branchId, qty);
    await DB.addMovement({ productId, productName:p?.name||'', branchId:userData.branchId, type:'IN', qty, reason: notes ? `${reason} — ${notes}` : reason, adminId:userData.id, adminName:userData.name });
    await loadData();
    document.getElementById('si-product').value=''; document.getElementById('si-qty').value=''; document.getElementById('si-reason').value=''; document.getElementById('si-notes').value=''; document.getElementById('si-current').value='—';
    Utils.toast(`Stock In recorded: +${qty} units`, 'success');
  } catch (err) { console.error(err); Utils.toast('Failed to update stock', 'error'); }
  finally { Utils.loading(false); }
}

// ---- Stock Out submit ----
async function submitStockOut() {
  const productId = document.getElementById('so-product').value;
  const qty = parseInt(document.getElementById('so-qty').value);
  const reason = document.getElementById('so-reason').value;
  const notes = document.getElementById('so-notes').value.trim();

  if (!productId) { Utils.toast('Please select a product', 'warning'); return; }
  if (!qty || qty < 1) { Utils.toast('Please enter a valid quantity', 'warning'); return; }

  const currentStock = inventory[productId]||0;
  if (qty > currentStock) { Utils.toast(`Only ${currentStock} units available`, 'error'); return; }

  const ok = await Utils.confirm(`Remove ${qty} units from stock? This cannot be undone.`, 'Confirm Stock Out');
  if (!ok) return;

  Utils.loading(true, 'Updating stock…');
  try {
    const p = allProducts.find(x=>x.id===productId);
    await DB.updateStock(productId, userData.branchId, -qty);
    await DB.addMovement({ productId, productName:p?.name||'', branchId:userData.branchId, type:'OUT', qty, reason: notes ? `${reason} — ${notes}` : reason, adminId:userData.id, adminName:userData.name });
    await loadData();
    document.getElementById('so-product').value=''; document.getElementById('so-qty').value=''; document.getElementById('so-notes').value=''; document.getElementById('so-current').value='—';
    Utils.toast(`Stock Out recorded: −${qty} units`, 'success');
  } catch (err) { console.error(err); Utils.toast('Failed to update stock', 'error'); }
  finally { Utils.loading(false); }
}

// ---- History ----
function toggleMvDateInputs(val) {
  const customBox = document.getElementById('mv-custom-dates');
  customBox.style.display = (val === 'custom') ? 'flex' : 'none';
  loadMvHistory();
}

async function loadMvHistory() {
  const period = document.getElementById('mv-period-filter').value;
  let start = null, end = null;
  
  if (period === 'today') {
    const r = Utils.dateRange('today'); start = r.start; end = r.end;
  } else if (period === 'recent') {
    start = new Date(); start.setDate(start.getDate() - 3); start.setHours(0,0,0,0);
  } else if (period === '7days') {
    start = new Date(); start.setDate(start.getDate() - 7); start.setHours(0,0,0,0);
  } else if (period === 'custom') {
    const sStr = document.getElementById('mv-start').value;
    const eStr = document.getElementById('mv-end').value;
    if (sStr) start = new Date(sStr);
    if (eStr) end = new Date(eStr + ' 23:59:59');
  }

  Utils.loading(true, 'Fetching movements…');
  try {
    movements = await DB.getMovements(userData.branchId, start, end);
    renderHistory();
  } catch (err) { console.error(err); }
  finally { Utils.loading(false); }
}

function renderHistory() {
  const typeFilter = document.getElementById('mv-type-filter').value;
  let list = [...movements];
  if (typeFilter) list = list.filter(m => m.type === typeFilter);
  if (searchQuery && currentTab==='history') list = list.filter(m => m.productName.toLowerCase().includes(searchQuery.toLowerCase()));
  
  const tbody = document.getElementById('history-table-body');
  if (!list.length) { tbody.innerHTML=`<tr><td colspan="6" style="text-align:center;padding:40px;color:var(--text-3);">No movements found for this period.</td></tr>`; return; }
  
  tbody.innerHTML = list.map(m => `<tr>
    <td style="font-size:.78rem;">${Utils.datetime(m.createdAt)}</td>
    <td><span class="movement-type ${m.type}"><i class="ri-${m.type==='IN'?'arrow-down-circle-line':'arrow-up-circle-line'}"></i> ${m.type}</span></td>
    <td><div style="font-weight:600;font-size:.85rem;">${m.productName}</div><div style="font-size:.65rem;color:var(--text-3);">${m.productId}</div></td>
    <td><strong style="color:${m.type==='IN'?'var(--success)':'var(--danger)'}">${m.type==='IN'?'+':'-'}${m.qty}</strong></td>
    <td style="font-size:.8rem;">${m.reason||'—'}</td>
    <td style="font-size:.78rem;color:var(--text-2);">${m.adminName||'—'}</td>
  </tr>`).join('');
}

// ---- Sales ----
async function loadSales() {
  const startStr = document.getElementById('sales-date-start').value;
  const endStr = document.getElementById('sales-date-end').value;
  
  const start = startStr ? new Date(startStr) : null;
  const end = endStr ? new Date(endStr + ' 23:59:59') : null;

  try {
    sales = await DB.getTransactions(userData.branchId, start, end);
    updateSalesStats();
    renderSalesTable();
  } catch (err) {
    console.error(err);
  }
}

function updateSalesStats() {
  const total = sales.reduce((sum, s) => sum + (s.total||0), 0);
  const count = sales.length;
  const avg = count > 0 ? total / count : 0;
  
  document.getElementById('stat-sales-total').textContent = Utils.fmt(total);
  document.getElementById('stat-sales-count').textContent = count;
  document.getElementById('stat-sales-avg').textContent = Utils.fmt(avg);
}

function renderSalesTable() {
  const tbody = document.getElementById('sales-table-body');
  if (!sales.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:40px;color:var(--text-3);">No transactions found for this period.</td></tr>`;
    return;
  }
  
  tbody.innerHTML = sales.map(s => `
    <tr>
      <td><span style="font-family:monospace;font-size:.75rem;color:var(--primary); font-weight:700;">#${(s.refNo||s.id||'').substring(0,8).toUpperCase()}</span></td>
      <td style="font-size:.8rem;">${Utils.datetime(s.createdAt)}</td>
      <td style="font-size:.85rem;">${s.cashierName||'Cashier'}</td>
      <td><span class="badge badge-info">${(s.paymentMethod||'CASH').toUpperCase()}</span></td>
      <td>${(s.items||[]).length} items</td>
      <td><strong>${Utils.fmt(s.total)}</strong></td>
      <td>
        <button class="btn btn-ghost btn-sm" onclick="viewTransactionDetails('${s.id}')">Details</button>
      </td>
    </tr>
  `).join('');
}

function viewTransactionDetails(id) {
  const s = sales.find(x => x.id === id);
  if (!s) return;
  
  document.getElementById('txn-title').textContent = `Ref: ${s.refNo || (s.id||'').substring(0,8).toUpperCase()}`;
  document.getElementById('txn-subtitle').textContent = `${Utils.datetime(s.createdAt)} · Cashier: ${s.cashierName||'—'}`;
  
  const itemsList = document.getElementById('txn-items-list');
  itemsList.innerHTML = (s.items||[]).map(item => `
    <div style="display:flex;justify-content:space-between;margin-bottom:12px;padding-bottom:12px;border-bottom:1px solid rgba(255,255,255,.03);">
      <div>
        <div style="font-weight:600;font-size:.85rem;">${item.productName}</div>
        <div style="font-size:.72rem;color:var(--text-3);">${item.qty} ${item.unit||'pcs'} × ${Utils.fmt(item.price)}</div>
      </div>
      <div style="font-weight:700;font-size:.85rem;color:var(--text-2);">${Utils.fmt(item.subtotal || (item.qty * item.price))}</div>
    </div>
  `).join('') || '<p style="text-align:center;color:var(--text-3);padding:20px;">No items found.</p>';
  
  document.getElementById('txn-subtotal').textContent = Utils.fmt(s.subtotal || s.total);
  document.getElementById('txn-discount').textContent = `-${Utils.fmt(s.discount||0)}`;
  document.getElementById('txn-total').textContent = Utils.fmt(s.total);
  document.getElementById('txn-paid').textContent = Utils.fmt(s.cashTendered || s.total);
  document.getElementById('txn-change').textContent = Utils.fmt(s.change || 0);
  document.getElementById('txn-payment').textContent = (s.paymentMethod||'CASH').toUpperCase();
  
  openModal('txn-modal');
}

// ---- Modal helpers ----
function openStockInModal() { showTab('stockin'); }
function openStockOutModal() { showTab('stockout'); }

function openModal(id) { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

async function init() {
  const session = await AuthService.requireAuth(APP.roles.ADMIN);
  userData = session.data;
  Utils.initSidebarUser(userData);

  // Branch status check
  const branchDoc = await db.collection(APP.col.branches).doc(userData.branchId).get();
  const branch = branchDoc.exists ? branchDoc.data() : null;
  
  if (!branch || branch.isActive === false) {
    alert("This branch has been deactivated or deleted.");
    AuthService.logout();
    return;
  }
  
  if (branch.isPaused) {
    document.getElementById('paused-screen').classList.add('show');
    return;
  }

  // LOAD BASE PRODUCTS FROM SUPER ADMIN
  allProducts = await DB.getProducts(userData.superAdminId);

  document.getElementById('branch-badge').textContent = branch.name || 'Branch';
  await loadData();
}

init();
