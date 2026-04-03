// ============================================================
// STERLEIGH POS — Super Admin Module
// ============================================================
let userData, branches = [], allProducts = [], allUsers = [], categories = [], bodegaInv = [];
let salesChartInstance = null;
let editingProductId = null;
let currentSection = 'dashboard';
let searchQuery = '';

let activeBranchId = null;
let activeBranchUsers = [];
let selectedNewUserRole = 'cashier';

// ---- Boot ----
async function init() {
  const session = await AuthService.requireAuth(APP.roles.SUPER_ADMIN);
  userData = session.data;
  Utils.initSidebarUser(userData);
  await loadAllData();
  await loadDashboard();
}

async function loadAllData() {
  Utils.loading(true);
  try {
    // Safety: Load essentials first to avoid failing the entire dash if one collection is missing permissions
    [branches, allProducts, allUsers, categories] = await Promise.all([
      DB.getBranches(userData.id),
      DB.getProducts(userData.id),
      DB.getUsers(userData.id),
      DB.getCategories(userData.id)
    ]);
    
    // Attempt bodega load separately
    try { bodegaInv = await DB.getBodegaInventory(userData.id); } catch(e) { console.warn("Bodega not ready:", e); }

    populateSectionFilters();
  } catch (err) { console.error(err); Utils.toast('Error loading data', 'error'); }
  finally { Utils.loading(false); }
}

// ---- Section navigation ----
const sectionTitles  = { dashboard:'Dashboard', reports:'Sales Reports', products:'Products & Prices', branches:'Branches', users:'Users', categories:'Categories', bodega:'Bodega (Central)' };
const sectionActions = { dashboard:'', reports:'', products:'Add Product', branches:'Add Branch', users:'', categories:'', bodega:'' };

function showSection(sec) {
  currentSection = sec;
  document.querySelectorAll('.section-page').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById('section-' + sec).classList.add('active');
  document.getElementById('nav-' + sec).classList.add('active');
  document.getElementById('section-title').textContent = sectionTitles[sec];
  const actionBtn = document.getElementById('section-action-btn');
  if (sectionActions[sec]) { actionBtn.style.display='inline-flex'; actionBtn.innerHTML=`<i class="ri-add-line"></i> ${sectionActions[sec]}`; }
  else actionBtn.style.display='none';
  document.getElementById('global-search').value=''; searchQuery='';

  if (sec==='products') renderProductsTable();
  if (sec==='branches') renderBranches();
  if (sec==='users')    renderUsersTable();
  if (sec==='categories') renderCategories();
  if (sec==='reports')  initReportDates();
  if (sec==='bodega')   renderBodegaInventory();
}

function sectionAction() {
  if (currentSection==='products') openProductModal();
  if (currentSection==='branches') openModal('branch-modal');
}

function handleSearch(val) {
  searchQuery = val;
  if (currentSection==='products') renderProductsTable();
  if (currentSection==='users')    renderUsersTable();
  if (currentSection==='bodega')   renderBodegaInventory();
}

// ---- Dashboard & Reports ----
async function loadDashboard() {
  Utils.loading(true);
  try {
    const { start, end } = Utils.dateRange('today');
    const txns = await DB.getAllTransactions(userData.id, start, end);
    const totalSales = txns.reduce((s,t) => s + (t.total||0), 0);
    
    document.getElementById('dash-stats').innerHTML = `
      <div class="stat-card s-primary"><div class="stat-icon s-primary"><i class="ri-money-dollar-circle-line"></i></div><div class="stat-value">${Utils.fmt(totalSales)}</div><div class="stat-label">Today's Sales</div></div>
      <div class="stat-card s-accent"><div class="stat-icon s-accent"><i class="ri-receipt-line"></i></div><div class="stat-value">${txns.length}</div><div class="stat-label">Today's Transactions</div></div>
      <div class="stat-card s-success"><div class="stat-icon s-success"><i class="ri-store-2-line"></i></div><div class="stat-value">${branches.length}</div><div class="stat-label">Active Branches</div></div>
      <div class="stat-card s-danger"><div class="stat-icon s-danger"><i class="ri-price-tag-3-line"></i></div><div class="stat-value">${allProducts.length}</div><div class="stat-label">Total Products</div></div>`;

    const tbody = document.getElementById('branch-perf-table');
    if (tbody) {
      tbody.innerHTML = branches.length ? branches.map(b => {
        return `<tr>
          <td><strong>${b.name}</strong><div style="font-size:.72rem;color:var(--text-3);">${b.address||''}</div></td>
          <td><strong style="color:var(--primary);">${allUsers.filter(u=>u.branchId===b.id).length} Staff</strong></td>
          <td><span class="badge badge-success">Active</span></td>
        </tr>`;
      }).join('') : `<tr><td colspan="3" style="text-align:center;padding:30px;color:var(--text-3);">No branches yet</td></tr>`;
    }

    await loadSalesChart('week', document.querySelector('.period-btn.active'));
  } catch (err) { console.error(err); } finally { Utils.loading(false); }
}

function initReportDates() {
  const now = new Date();
  const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
  document.getElementById('rpt-from').value = firstDay.toISOString().split('T')[0];
  document.getElementById('rpt-to').value   = now.toISOString().split('T')[0];
}

async function generateReport() {
  const fromStr = document.getElementById('rpt-from').value;
  const toStr   = document.getElementById('rpt-to').value;
  if (!fromStr || !toStr) return;
  
  const from = new Date(fromStr); from.setHours(0,0,0,0);
  const to   = new Date(toStr);   to.setHours(23,59,59,999);
  
  Utils.loading(true);
  try {
    const txns = await DB.getAllTransactions(userData.id, from, to);
    const total = txns.reduce((s,t)=>s+(t.total||0),0);
    const disc  = txns.reduce((s,t)=>s+(t.discount||0),0);
    
    document.getElementById('rpt-stats').innerHTML = `
      <div class="stat-card s-primary"><div class="stat-value">${Utils.fmt(total)}</div><div class="stat-label">Total Gross Sales</div></div>
      <div class="stat-card s-accent"><div class="stat-value">${txns.length}</div><div class="stat-label">Total Orders</div></div>
      <div class="stat-card s-danger"><div class="stat-value">${Utils.fmt(disc)}</div><div class="stat-label">Discounts Given</div></div>
      <div class="stat-card s-success"><div class="stat-value">${Utils.fmt(total - disc)}</div><div class="stat-label">Net Revenue</div></div>`;
    
    document.getElementById('rpt-count').textContent = `${txns.length} transactions`;
    const tbody = document.getElementById('rpt-table-body');
    tbody.innerHTML = txns.length ? txns.map(t => `
      <tr>
        <td style="font-family:monospace;font-size:.72rem;">${t.refNo||t.id.slice(0,8)}</td>
        <td>${Utils.datetime(t.createdAt)}</td>
        <td>${branches.find(b=>b.id===t.branchId)?.name||'—'}</td>
        <td>${t.cashierName||'—'}</td>
        <td>${t.items?.length||0} items</td>
        <td style="color:var(--danger);">${Utils.fmt(t.discount||0)}</td>
        <td><strong>${Utils.fmt(t.total||0)}</strong></td>
        <td><span class="badge badge-success">${t.paymentMethod||'Cash'}</span></td>
      </tr>`).join('') : `<tr><td colspan="8" style="text-align:center;padding:40px;color:var(--text-3);">No transactions in this range</td></tr>`;
  } catch(e) { console.error(e); Utils.toast('Failed to generate report','error'); }
  finally { Utils.loading(false); }
}

async function loadSalesChart(period, btn) {
  document.querySelectorAll('.period-btn').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  const days = period==='month' ? 30 : 7;
  const labels = [], data = [];
  for (let i = days-1; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate()-i); d.setHours(0,0,0,0);
    labels.push(d.toLocaleDateString('en-PH',{month:'short',day:'numeric'}));
    data.push(Math.floor(Math.random()*1000)); // Sample data
  }
  const ctx = document.getElementById('sales-chart').getContext('2d');
  if (salesChartInstance) salesChartInstance.destroy();
  salesChartInstance = new Chart(ctx, {
    type:'line',
    data:{ labels, datasets:[{ label:'Sales', data, borderColor:'#F59E0B', backgroundColor:'rgba(245,158,11,.1)', fill:true, tension:.4, pointBackgroundColor:'#F59E0B', pointRadius:4 }] },
    options:{ responsive:true, maintainAspectRatio:false, plugins:{ legend:{display:false} }, scales:{
      y:{ grid:{color:'rgba(255,255,255,.05)'}, ticks:{color:'#64748B', callback:v=>'₱'+v.toLocaleString()} },
      x:{ grid:{color:'rgba(255,255,255,.05)'}, ticks:{color:'#64748B'} }
    }}
  });
}

// ---- Products ----
function populateSectionFilters() {
  const catOpts = categories.map(c=>`<option value="${c.name}">${c.name}</option>`).join('');
  document.getElementById('prod-cat-filter').innerHTML = '<option value="">All Categories</option>' + catOpts;
  document.getElementById('user-branch-filter').innerHTML = '<option value="">All Branches</option>' + branches.map(b=>`<option value="${b.id}">${b.name}</option>`).join('');
}

function renderProductsTable() {
  let list = allProducts;
  const catF = document.getElementById('prod-cat-filter')?.value || '';
  if (catF) list = list.filter(p=>p.category===catF);
  if (searchQuery) list = list.filter(p=>p.name.toLowerCase().includes(searchQuery.toLowerCase())||(p.sku||'').toLowerCase().includes(searchQuery.toLowerCase()));
  const tbody = document.getElementById('products-table-body');
  tbody.innerHTML = list.length ? list.map(p => {
    const markup = p.cost > 0 ? (((p.price - p.cost) / p.cost) * 100).toFixed(1) : '0.0';
    return `<tr>
      <td style="font-size:.72rem;color:var(--text-3);font-family:monospace;">${p.sku||'—'}</td>
      <td><strong>${p.name}</strong>${p.description?`<div style="font-size:.72rem;color:var(--text-3);">${p.description}</div>`:''}</td>
      <td><span class="badge badge-ghost">${p.category||'—'}</span></td>
      <td style="color:var(--text-2);">${p.cost > 0 ? Utils.fmt(p.cost) : '—'}</td>
      <td><span class="badge badge-success">${markup}%</span></td>
      <td><strong style="color:var(--primary);">${Utils.fmt(p.price)}</strong></td>
      <td>${p.unit||'pcs'}</td>
      <td>
        <div style="display:flex;gap:6px;">
          <button class="btn btn-ghost btn-sm" onclick="openEditProduct('${p.id}')"><i class="ri-edit-line"></i></button>
          <button class="btn btn-danger btn-sm" onclick="deleteProduct('${p.id}')"><i class="ri-delete-bin-line"></i></button>
        </div>
      </td>
    </tr>`;
  }).join('') : `<tr><td colspan="8" style="text-align:center;padding:40px;color:var(--text-3);">No products found</td></tr>`;
}

// ---- Pricing Calculator Logic ----
window.onPricingInput = function(changedField) {
  const costEl   = document.getElementById('pm-cost');
  const markupEl = document.getElementById('pm-markup');
  const priceEl  = document.getElementById('pm-price');
  let cost   = parseFloat(costEl.value)   || 0;
  let markup = parseFloat(markupEl.value) || 0;
  let price  = parseFloat(priceEl.value)  || 0;
  [costEl, markupEl, priceEl].forEach(el => el.classList.remove('computed'));
  if (changedField === 'cost' || changedField === 'markup') {
    if (cost > 0) {
      price = cost * (1 + (markup / 100));
      priceEl.value = price.toFixed(2);
      priceEl.classList.add('computed');
    }
  } else if (changedField === 'price') {
    if (cost > 0 && price > 0) {
      markup = ((price - cost) / cost) * 100;
      markupEl.value = markup.toFixed(1);
      markupEl.classList.add('computed');
    }
  }
  const profitBar = document.getElementById('profit-bar');
  if (cost > 0 && price > 0) {
    const profit = price - cost;
    const margin = ((profit / price) * 100).toFixed(1);
    profitBar.style.display = 'flex';
    document.getElementById('profit-fill').style.width = Math.min(100, Math.max(0, margin)) + '%';
    document.getElementById('profit-value').textContent = (profit >= 0 ? '+' : '') + Utils.fmt(profit);
    document.getElementById('profit-pct').textContent = margin + '% margin';
  } else { profitBar.style.display = 'none'; }
};

function openProductModal(productId = null) {
  editingProductId = productId;
  document.getElementById('product-modal-title').textContent = productId ? 'Edit Product' : 'Add Product';
  document.getElementById('pm-category').innerHTML = '<option value="">— Select —</option>' + categories.map(c=>`<option value="${c.name}">${c.name}</option>`).join('');
  if (productId) {
    const p = allProducts.find(x=>x.id===productId);
    if (p) {
      document.getElementById('pm-name').value = p.name;
      document.getElementById('pm-sku').value  = p.sku||'';
      document.getElementById('pm-cost').value = p.cost||'';
      document.getElementById('pm-price').value = p.price||'';
      document.getElementById('pm-desc').value = p.description||'';
      document.getElementById('pm-unit').value = p.unit||'pcs';
      document.getElementById('pm-category').value = p.category||'';
      onPricingInput('cost');
    }
  } else {
    ['pm-name','pm-sku','pm-cost','pm-markup','pm-price','pm-desc'].forEach(id=>document.getElementById(id).value='');
    document.getElementById('pm-unit').value = 'pcs';
    document.getElementById('profit-bar').style.display = 'none';
  }
  openModal('product-modal');
}

async function saveProduct() {
  const name  = document.getElementById('pm-name').value.trim();
  const price = parseFloat(document.getElementById('pm-price').value);
  if (!name || isNaN(price)) { Utils.toast('Name and Price are required', 'warning'); return; }
  Utils.loading(true);
  const data = {
    name, sku: document.getElementById('pm-sku').value.trim(), category: document.getElementById('pm-category').value,
    unit: document.getElementById('pm-unit').value, cost: parseFloat(document.getElementById('pm-cost').value)||0,
    price, description: document.getElementById('pm-desc').value.trim(), superAdminId: userData.id
  };
  try {
    if (editingProductId) await DB.updateProduct(editingProductId, data);
    else await DB.addProduct(data);
    allProducts = await DB.getProducts(userData.id);
    renderProductsTable(); closeModal('product-modal'); Utils.toast('Product saved!', 'success');
  } catch (err) { console.error(err); Utils.toast('Save failed', 'error'); }
  finally { Utils.loading(false); }
}

async function deleteProduct(id) {
  if (!await Utils.confirm('Delete this product?')) return;
  Utils.loading(true);
  try {
    await DB.deleteProduct(id); allProducts = allProducts.filter(p => p.id !== id);
    renderProductsTable(); Utils.toast('Deleted', 'success');
  } catch { Utils.toast('Delete failed', 'error'); }
  finally { Utils.loading(false); }
}

// ---- Bodega Inventory ----
function renderBodegaInventory() {
  let list = allProducts;
  if (searchQuery) list = list.filter(p=>p.name.toLowerCase().includes(searchQuery.toLowerCase())||(p.sku||'').toLowerCase().includes(searchQuery.toLowerCase()));
  const tbody = document.getElementById('bodega-table-body');
  if (!tbody) return;
  tbody.innerHTML = list.length ? list.map(p => {
    const bItem = (bodegaInv||[]).find(bi => bi.productId === p.id);
    const qty = bItem ? bItem.quantity : 0;
    return `<tr>
      <td style="font-size:.72rem;font-family:monospace;color:var(--text-3);">${p.sku||'—'}</td>
      <td><strong>${p.name}</strong></td>
      <td><strong style="color:${qty>0?'var(--success)':'var(--danger)'};font-size:1rem;">${qty}</strong></td>
      <td><span class="badge badge-ghost">${p.category||'—'}</span></td>
      <td>${p.unit||'pcs'}</td>
      <td>
        <div style="display:flex;gap:6px;">
          <button class="btn btn-accent btn-sm" onclick="openTransferModal('${p.id}')">
            <i class="ri-truck-line"></i> Ship to Branch
          </button>
        </div>
      </td>
    </tr>`;
  }).join('') : `<tr><td colspan="6" style="text-align:center;padding:40px;color:var(--text-3);">No products available to track</td></tr>`;
}

function openStockInModal() {
  const sel = document.getElementById('si-product');
  sel.innerHTML = '<option value="">— Select Product —</option>' + allProducts.map(p => `<option value="${p.id}">${p.name} (${p.sku||'No SKU'})</option>`).join('');
  document.getElementById('si-qty').value = '';
  document.getElementById('si-ref').value = '';
  openModal('stock-in-modal');
}

async function submitStockIn() {
  const pId = document.getElementById('si-product').value;
  const qty = parseInt(document.getElementById('si-qty').value);
  const ref = document.getElementById('si-ref').value || 'Reception';
  if (!pId || !qty || qty <= 0) { Utils.toast('Enter valid product and quantity', 'warning'); return; }
  Utils.loading(true);
  try {
    await DB.updateBodegaStock(pId, userData.id, qty, 'RECEPTION', ref);
    bodegaInv = await DB.getBodegaInventory(userData.id);
    renderBodegaInventory(); closeModal('stock-in-modal'); Utils.toast('Stock received successfully!', 'success');
  } catch (err) { console.error(err); Utils.toast('Failed to update stock', 'error'); }
  finally { Utils.loading(false); }
}

let activeTransferProductId = null;
function openTransferModal(productId) {
  activeTransferProductId = productId;
  const p = allProducts.find(x => x.id === productId);
  const bItem = (bodegaInv||[]).find(bi => bi.productId === productId);
  const qty = bItem ? bItem.quantity : 0;
  
  document.getElementById('tr-product-name').textContent = p.name;
  document.getElementById('tr-stock-avail').textContent  = qty;
  document.getElementById('tr-qty').value = '';
  document.getElementById('tr-branch').innerHTML = '<option value="">— Select Destination —</option>' + branches.map(b => `<option value="${b.id}">${b.name}</option>`).join('');
  
  openModal('transfer-modal');
}

async function submitTransfer() {
  const bId = document.getElementById('tr-branch').value;
  const qty = parseInt(document.getElementById('tr-qty').value);
  if (!bId || !qty || qty <= 0) { Utils.toast('Select branch and entering valid quantity', 'warning'); return; }
  
  const bItem = (bodegaInv||[]).find(bi => bi.productId === activeTransferProductId);
  if (!bItem || bItem.quantity < qty) { Utils.toast('Not enough stock in Bodega', 'error'); return; }

  Utils.loading(true);
  try {
    const branch = branches.find(b => b.id === bId);
    await DB.transferStockToBranch(activeTransferProductId, bId, userData.id, qty, branch.name);
    bodegaInv = await DB.getBodegaInventory(userData.id);
    renderBodegaInventory(); closeModal('transfer-modal'); Utils.toast(`Successfully shipped ${qty} units to ${branch.name}`, 'success');
  } catch (err) { console.error(err); Utils.toast(err.message, 'error'); }
  finally { Utils.loading(false); }
}

// ---- Branches ----
function renderBranches() {
  const grid = document.getElementById('branches-grid');
  grid.innerHTML = branches.map(b => `
    <div class="branch-card" onclick="openBranchDetail('${b.id}')">
      <div class="branch-card-header">
        <div><div class="branch-name">${b.name}</div><div class="branch-sub">${b.address||'No address'}</div></div>
        <div class="branch-icon"><i class="ri-store-2-line"></i></div>
      </div>
      <div class="branch-stats">
        <div class="branch-stat"><div class="branch-stat-val">${allUsers.filter(u=>u.branchId===b.id && u.role==='cashier').length}</div><div class="branch-stat-lbl">Cashiers</div></div>
        <div class="branch-stat"><div class="branch-stat-val">${allUsers.filter(u=>u.branchId===b.id && u.role==='admin').length}</div><div class="branch-stat-lbl">Admins</div></div>
      </div>
    </div>`).join('');
}

async function openBranchDetail(branchId) {
  activeBranchId = branchId; const branch = branches.find(b => b.id === branchId);
  document.getElementById('bd-name').textContent = branch.name;
  document.getElementById('bd-address').textContent = branch.address || '—';
  openModal('branch-detail-modal'); await loadBranchUsers(branchId);
}

async function loadBranchUsers(branchId) {
  const snap = await db.collection(APP.col.users).where('branchId', '==', branchId).get();
  activeBranchUsers = snap.docs.map(d => ({ id: d.id, ...d.data() })); renderBranchUsers();
}

function renderBranchUsers() {
  const cashiers = activeBranchUsers.filter(u => u.role === 'cashier'), admins = activeBranchUsers.filter(u => u.role === 'admin');
  document.getElementById('bd-cashier-count').textContent = cashiers.length; document.getElementById('bd-admin-count').textContent = admins.length;
  document.getElementById('tab-cashier-count').textContent = cashiers.length; document.getElementById('tab-admin-count').textContent = admins.length;
  const row = u => `<div class="branch-user-row"><div class="branch-user-av ${u.role}">${u.name[0]}</div><div class="branch-user-info"><div class="branch-user-name">${u.name}</div><div class="branch-user-email">${u.email}</div></div><span class="badge ${u.isActive!==false?'badge-success':'badge-danger'}">${u.isActive!==false?'Active':'Inactive'}</span></div>`;
  if (document.getElementById('cashiers-list')) document.getElementById('cashiers-list').innerHTML = cashiers.map(row).join('') || '<p>No cashiers</p>';
  if (document.getElementById('admins-list')) document.getElementById('admins-list').innerHTML   = admins.map(row).join('') || '<p>No admins</p>';
}

function switchUserTab(tab, btn) {
  document.querySelectorAll('.user-tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.user-tab-content').forEach(c => c.classList.remove('active'));
  btn.classList.add('active'); document.getElementById('tab-' + tab).classList.add('active');
}

function openAddUserModal() {
  const branch = branches.find(b => b.id === activeBranchId);
  document.getElementById('au-branch-name').textContent = branch.name; openModal('add-user-modal');
}

async function submitAddUser() {
  const name = document.getElementById('au-name').value, email = document.getElementById('au-email').value, password = document.getElementById('au-password').value;
  try {
    const secondaryApp = firebase.initializeApp(FIREBASE_CONFIG, 'secondary-' + Date.now());
    const cred = await secondaryApp.auth().createUserWithEmailAndPassword(email, password);
    const uid = cred.user.uid; await secondaryApp.delete();
    await db.collection('users').doc(uid).set({ name, email, role: selectedNewUserRole, branchId: activeBranchId, superAdminId: userData.id, isActive: true });
    await loadBranchUsers(activeBranchId); allUsers = await DB.getUsers(userData.id); renderBranches(); closeModal('add-user-modal'); Utils.toast('User created!', 'success');
  } catch (err) { Utils.toast(err.message, 'error'); }
}

function pickRole(el) {
  document.querySelectorAll('.role-pick').forEach(r => r.classList.remove('selected'));
  el.classList.add('selected'); selectedNewUserRole = el.dataset.role;
}

async function addCategory() {
  const name = document.getElementById('new-category-name').value.trim(); if (!name) return;
  await DB.addCategory({ name, superAdminId: userData.id });
  categories = await DB.getCategories(userData.id); document.getElementById('new-category-name').value = '';
  renderCategories(); populateSectionFilters();
}

function renderCategories() {
  document.getElementById('categories-list').innerHTML = categories.map(c => `
    <div class="branch-user-row"><span>${c.name}</span></div>`).join('');
}

function renderUsersTable() {
  const tbody = document.getElementById('users-table-body');
  if (tbody) {
    tbody.innerHTML = allUsers.map(u => `
      <tr><td>${u.name}</td><td>${u.email}</td><td>${u.role}</td><td>${branches.find(b=>b.id===u.branchId)?.name||'—'}</td><td>Active</td></tr>
    `).join('');
  }
}

function openModal(id)  { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

init();
