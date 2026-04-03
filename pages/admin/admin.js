// ============================================================
// STERLEIGH POS — Admin Inventory Module
// ============================================================
let userData, allProducts = [], inventory = {}, bodegaInventory = [], movements = [];
let currentTab = 'stock';
let searchQuery = '';

async function init() {
  const session = await AuthService.requireAuth(APP.roles.ADMIN);
  userData = session.data;
  Utils.initSidebarUser(userData);

  // Branch badge
  const branchDoc = await db.collection(APP.col.branches).doc(userData.branchId).get();
  const branch = branchDoc.exists ? branchDoc.data() : {};
  document.getElementById('branch-badge').textContent = branch.name || 'Branch';

  await loadData();
}

async function loadData() {
  Utils.loading(true);
  try {
    [allProducts, bodegaInventory] = await Promise.all([
      DB.getProducts(userData.superAdminId),
      DB.getBodegaInventory(userData.superAdminId)
    ]);
    const invItems = await DB.getInventory(userData.branchId);
    inventory = {};
    invItems.forEach(i => { inventory[i.productId] = i.quantity; });
    movements = await DB.getMovements(userData.branchId);

    populateProductDropdowns();
    populateCategoryFilter();
    updateStats();
    renderStockTable();
    renderHistory();
    renderBodegaTable();
  } catch (err) {
    console.error(err);
    Utils.toast('Failed to load data', 'error');
  } finally { Utils.loading(false); }
}

// ---- Tab navigation ----
const tabTitles = { stock:'Current Stock', stockin:'Stock In', stockout:'Stock Out', history:'Movement History', bodega:'Bodega Availability' };
const tabActions = { stock:'Stock In', stockin:'Stock In', stockout:'Stock Out', history:'', bodega:'' };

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
  const total = allProducts.length;
  const inStock = allProducts.filter(p => (inventory[p.id]||0) > 5).length;
  const low = allProducts.filter(p => { const q=inventory[p.id]||0; return q>0&&q<=5; }).length;
  const out = allProducts.filter(p => (inventory[p.id]||0) === 0).length;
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
function handleSearch(val) { searchQuery = val; if (currentTab==='stock') renderStockTable(); if (currentTab==='bodega') renderBodegaTable(); }

function renderStockTable() {
  const catFilter = document.getElementById('category-filter').value;
  const lvlFilter = document.getElementById('level-filter').value;
  let list = allProducts;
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
  if (!list.length) { tbody.innerHTML=`<tr><td colspan="7" style="text-align:center;padding:40px;color:var(--text-3);">No products found</td></tr>`; return; }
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

// ---- Bodega table ----
function renderBodegaTable() {
  let list = allProducts;
  if (searchQuery && currentTab==='bodega') list = list.filter(p => p.name.toLowerCase().includes(searchQuery.toLowerCase()) || (p.sku||'').toLowerCase().includes(searchQuery.toLowerCase()));
  
  const tbody = document.getElementById('bodega-table-body');
  if (!list.length) { tbody.innerHTML=`<tr><td colspan="5" style="text-align:center;padding:40px;color:var(--text-3);">No products available</td></tr>`; return; }
  
  tbody.innerHTML = list.map(p => {
    const bItem = bodegaInventory.find(bi => bi.productId === p.id);
    const qty = bItem ? bItem.quantity : 0;
    return `<tr>
      <td><span style="font-size:.72rem;font-family:monospace;color:var(--text-3);">${p.sku||'—'}</span></td>
      <td><div style="font-weight:600;">${p.name}</div></td>
      <td><strong style="color:${qty>0?'var(--success)':'var(--danger)'};font-size:1.05rem;">${qty}</strong></td>
      <td><span class="badge badge-ghost">${p.category||'—'}</span></td>
      <td>${p.unit||'pcs'}</td>
    </tr>`;
  }).join('');
}

// ---- Product dropdowns ----
function populateProductDropdowns() {
  const opts = allProducts.map(p => `<option value="${p.id}">${p.name} (Stock: ${inventory[p.id]||0} ${p.unit||'pcs'})</option>`).join('');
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
function renderHistory() {
  const typeFilter = document.getElementById('mv-type-filter').value;
  let list = [...movements];
  if (typeFilter) list = list.filter(m => m.type === typeFilter);
  if (searchQuery && currentTab==='history') list = list.filter(m => m.productName.toLowerCase().includes(searchQuery.toLowerCase()));
  const tbody = document.getElementById('history-table-body');
  if (!list.length) { tbody.innerHTML=`<tr><td colspan="6" style="text-align:center;padding:40px;color:var(--text-3);">No movements found</td></tr>`; return; }
  tbody.innerHTML = list.map(m => `<tr>
    <td style="font-size:.78rem;">${Utils.datetime(m.createdAt)}</td>
    <td><span class="movement-type ${m.type}"><i class="ri-${m.type==='IN'?'arrow-down':'arrow-up'}-circle-line"></i> ${m.type}</span></td>
    <td>${m.productName}</td>
    <td><strong>${m.type==='IN'?'+':'-'}${m.qty}</strong></td>
    <td>${m.reason||'—'}</td>
    <td style="font-size:.78rem;color:var(--text-2);">${m.adminName||'—'}</td>
  </tr>`).join('');
}

// ---- Modal helpers ----
function openStockInModal() { showTab('stockin'); }
function openStockOutModal() { showTab('stockout'); }

init();
