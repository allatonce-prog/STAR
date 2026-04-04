// ============================================================
// STERLEIGH POS — Super Admin Module
// ============================================================
let userData, branches = [], allProducts = [], allUsers = [], categories = [], bodegaInv = [], allMovements = [], lastReportTxns = [], expenses = [], auditLogs = [];
let lastReportDoc = null, lastMvDoc = null, lastExpDoc = null, lastAuditDoc = null;
let salesChartInstance = null;
let editingProductId = null;
let currentSection = 'dashboard';
let searchQuery = '';

let activeBranchId = null;
let activeBranchUsers = [];
let selectedNewUserRole = 'cashier';
let activeViewCategory = null;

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
  const [listB, listP, listU, listC] = await Promise.all([
      DB.getBranches(userData.id),
      DB.getProducts(userData.id),
      DB.getUsers(userData.id),
      DB.getCategories(userData.id)
  ]);
  branches = listB; allProducts = listP; allUsers = listU; categories = listC;
  
  // Attempt additional loads
  try { bodegaInv = await DB.getBodegaInventory(userData.id); } catch(e) {}
  try { allMovements = await DB.getAllMovements(userData.id); renderGlobalHistory(); } catch(e) {}
  try { expenses = await DB.getExpenses(userData.id); } catch(e) {}
  try { auditLogs = await DB.getAuditLogs(userData.id); } catch(e) {}

  populateSectionFilters();
} catch (err) { console.error(err); Utils.toast('Error loading data', 'error'); }
finally { Utils.loading(false); }
}

// ---- Section navigation ----
const sectionTitles  = { dashboard:'Dashboard', reports:'Sales History', products:'Products & Prices', branches:'Branches', users:'Users', categories:'Categories', bodega:'Bodega (Central)', 'stock-history':'Stock Movement History', expenses:'Expenses Management' };
const sectionActions = { dashboard:'', reports:'', products:'', branches:'Add Branch', users:'', categories:'', bodega:'Add Product', 'stock-history':'', expenses:'' };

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
  document.getElementById('global-search').value = ''; searchQuery = '';
  
  if (sec === 'dashboard') loadDashboard();
  if (sec === 'products')  { renderProductStats(); renderProductsTable(); }
  if (sec === 'branches')  renderBranches();
  if (sec === 'users')     renderUsersTable();
  if (sec === 'categories') renderCategories();
  if (sec === 'bodega')    { renderBodegaStats(); renderBodegaInventory(); }
  if (sec === 'stock-history') renderGlobalHistory();
  if (sec === 'expenses')   renderExpensesTable();
  if (sec === 'audit')      renderAuditTable();
  if (sec === 'reports') { initReportDates(); generateReport(); }
}

function sectionAction() {
  if (currentSection==='bodega')   openProductModal();
  if (currentSection==='branches') openModal('branch-modal');
}

function handleSearch(val) {
  searchQuery = val;
  if (currentSection==='products')   renderProductsTable();
  if (currentSection==='users')      renderUsersTable();
  if (currentSection==='branches')   renderBranches();
  if (currentSection==='bodega')     renderBodegaInventory();
}

// ---- Dashboard & Reports ----
async function loadDashboard() {
  Utils.loading(true);
  try {
    const { start: tStart, end: tEnd } = Utils.dateRange('today');
    const result = await DB.getAllTransactions(userData.id, tStart, tEnd);
    const todayAllTxns = result.data || [];
    const totalToday = todayAllTxns.reduce((s,t) => s + (t.total||0), 0);
    
    // Monthly stats for Net Profit
    const { start: mStart } = Utils.dateRange('month');
    const [monthResult, expResult] = await Promise.all([
        DB.getAllTransactions(userData.id, mStart, new Date()),
        DB.getExpenses(userData.id, mStart, new Date())
    ]);
    const monthTxns = monthResult.data || [];
    const monthExpenses = expResult.data || [];

    const grossSalesMonth = monthTxns.reduce((s,t) => s + (t.total||0), 0);
    const cogsMonth = monthTxns.reduce((s,t) => {
        return s + (t.items||[]).reduce((is, item) => is + (item.qty * (item.cost || 0)), 0);
    }, 0);
    const grossProfitMonth = grossSalesMonth - cogsMonth;
    const totalExpMonth    = monthExpenses.reduce((s,e) => s + (e.amount||0), 0);
    const netProfitMonth   = grossProfitMonth - totalExpMonth;
    
    document.getElementById('dash-stats').innerHTML = `
      <div class="stat-card s-primary"><div class="stat-icon s-primary"><i class="ri-money-dollar-circle-line"></i></div><div class="stat-value">${Utils.fmt(totalToday)}</div><div class="stat-label">Today's Sales (Global)</div></div>
      <div class="stat-card s-success"><div class="stat-icon s-success"><i class="ri-funds-line"></i></div><div class="stat-value">${Utils.fmt(netProfitMonth)}</div><div class="stat-label">Net Profit (This Month)</div></div>
      <div class="stat-card s-accent"><div class="stat-icon s-accent"><i class="ri-receipt-line"></i></div><div class="stat-value">${todayAllTxns.length}</div><div class="stat-label">Today's Transactions</div></div>
      <div class="stat-card s-danger"><div class="stat-icon s-danger"><i class="ri-wallet-3-line"></i></div><div class="stat-value">${Utils.fmt(totalExpMonth)}</div><div class="stat-label">Monthly Expenses</div></div>`;

    const tbody = document.getElementById('branch-perf-table');
    if (tbody) {
      // For performance, show current month sales per branch
      const { start: mStart } = Utils.dateRange('month');
      const monthResult2 = await DB.getAllTransactions(userData.id, mStart, new Date());
      const monthTxns2 = monthResult2.data || [];
      
      tbody.innerHTML = branches.length ? branches.map(b => {
        const bMonth = monthTxns2.filter(t => t.branchId === b.id);
        const bSales = bMonth.reduce((s,t) => s + (t.total||0), 0);
        return `
          <tr>
            <td><strong>${b.name}</strong><div style="font-size:.72rem;color:var(--text-3);">${b.address||''}</div></td>
            <td><strong style="color:var(--primary);">${Utils.fmt(bSales)}</strong></td>
            <td><strong style="color:var(--accent);">${bMonth.length}</strong> orders</td>
            <td><span class="badge ${b.isPaused?'badge-danger':'badge-success'}">${b.isPaused?'Paused':'Active'}</span></td>
          </tr>`;
      }).join('') : `<tr><td colspan="4" style="text-align:center;padding:30px;color:var(--text-3);">No branches yet</td></tr>`;
      
      // Also render top products from month data
      renderTopProducts(monthTxns2);
    }

    await loadSalesChart('week', document.querySelector('.period-btn.active'));
  } catch (err) { console.error(err); } finally { Utils.loading(false); }
}

function renderTopProducts(txns) {
  const container = document.getElementById('top-products-list');
  if (!container) return;

  const productMap = {};
  txns.forEach(t => {
    (t.items||[]).forEach(item => {
      if (!productMap[item.productId]) productMap[item.productId] = { name: item.productName, qty: 0, sales: 0 };
      productMap[item.productId].qty += item.qty;
      productMap[item.productId].sales += (item.qty * item.price);
    });
  });

  const sorted = Object.values(productMap).sort((a,b) => b.sales - a.sales).slice(0, 5);
  
  container.innerHTML = sorted.length ? sorted.map((p, idx) => `
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid var(--border);">
      <div style="width:24px;height:24px;background:var(--bg-600);border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:.75rem;font-weight:700;color:var(--primary);">${idx+1}</div>
      <div style="flex:1;">
        <div style="font-size:.82rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:140px;">${p.name}</div>
        <div style="font-size:.65rem;color:var(--text-3);">${p.qty} units sold</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:.82rem;font-weight:700;color:var(--primary);">${Utils.fmt(p.sales)}</div>
      </div>
    </div>
  `).join('') : '<div style="text-align:center;color:var(--text-3);padding:20px;font-size:0.8rem;">No sales data this month</div>';
}

function initReportDates() {
  const now = new Date();
  const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
  document.getElementById('rpt-from').value = firstDay.toISOString().split('T')[0];
  document.getElementById('rpt-to').value   = now.toISOString().split('T')[0];
}

async function generateReport(isLoadMore = false) {
  const fromStr = document.getElementById('rpt-from').value;
  const toStr   = document.getElementById('rpt-to').value;
  if (!fromStr || !toStr) return;
  
  if (!isLoadMore) {
    lastReportDoc = null;
    lastReportTxns = [];
    document.getElementById('rpt-table-body').innerHTML = '<tr><td colspan="8" style="text-align:center;padding:40px;color:var(--text-3);">Loading...</td></tr>';
  }

  const from = new Date(fromStr); from.setHours(0,0,0,0);
  const to   = new Date(toStr);   to.setHours(23,59,59,999);
  
  Utils.loading(true, isLoadMore ? 'Loading more…' : 'Generating report…');
  try {
    const { data: newTxns, lastVisible } = await DB.getAllTransactions(userData.id, from, to, 50, lastReportDoc);
    lastReportTxns = [...lastReportTxns, ...newTxns];
    lastReportDoc = lastVisible;
    
    // Filter on-the-fly for specific branch if selected
    const bId = document.getElementById('rpt-branch').value;
    let list = lastReportTxns;
    if (bId) list = list.filter(t => t.branchId === bId);

    const total = list.reduce((s,t)=>s+(t.total||0),0);
    const disc  = list.reduce((s,t)=>s+(t.discount||0),0);
    
    document.getElementById('rpt-stats').innerHTML = `
      <div class="stat-card s-primary"><div class="stat-value">${Utils.fmt(total)}</div><div class="stat-label">Total Gross Sales</div></div>
      <div class="stat-card s-accent"><div class="stat-value">${list.length}</div><div class="stat-label">Total Orders</div></div>
      <div class="stat-card s-danger"><div class="stat-value">${Utils.fmt(disc)}</div><div class="stat-label">Discounts Given</div></div>
      <div class="stat-card s-success"><div class="stat-value">${Utils.fmt(total - disc)}</div><div class="stat-label">Net Revenue</div></div>`;
    
    document.getElementById('rpt-count').textContent = `${list.length} transactions`;
    const tbody = document.getElementById('rpt-table-body');
    if (!isLoadMore) tbody.innerHTML = '';

    if (!list.length) {
       tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:40px;color:var(--text-3);">No transactions in this range</td></tr>`;
       return;
    }

    const displayList = isLoadMore ? newTxns : list;
    const rows = displayList.map(t => `
      <tr>
        <td style="font-family:monospace;font-size:.72rem;">${t.refNo||t.id.slice(0,8)}</td>
        <td>${Utils.datetime(t.createdAt)}</td>
        <td>${branches.find(b=>b.id===t.branchId)?.name||'—'}</td>
        <td>${t.cashierName||'—'}</td>
        <td>${t.items?.length||0} items</td>
        <td style="color:var(--danger);">${Utils.fmt(t.discount||0)}</td>
        <td><strong>${Utils.fmt(t.total||0)}</strong></td>
        <td><span class="badge badge-success">${(t.paymentMethod||'Cash').toUpperCase()}</span></td>
        <td style="text-align:right;">
          <button class="btn btn-ghost btn-sm" onclick="viewTransactionDetails('${t.id}')">Details</button>
        </td>
      </tr>`).join('');

    tbody.insertAdjacentHTML('beforeend', rows);
    document.getElementById('rpt-load-more').style.display = newTxns.length === 50 ? 'table-footer-group' : 'none';

  } catch(e) { console.error(e); Utils.toast('Failed to generate report','error'); }
  finally { Utils.loading(false); }
}

function viewTransactionDetails(id) {
  const s = lastReportTxns.find(x => x.id === id);
  if (!s) return;
  
  document.getElementById('txn-title').textContent = `Ref: ${s.refNo || (s.id||'').substring(0,8).toUpperCase()}`;
  document.getElementById('txn-subtitle').textContent = `Branch: ${branches.find(b=>b.id===s.branchId)?.name||'—'} · Cashier: ${s.cashierName||'—'}`;
  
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

async function loadSalesChart(period, btn) {
  if (btn) {
    document.querySelectorAll('.period-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
  }
  
  const days = period === 'month' ? 30 : 7;
  const startObj = new Date();
  startObj.setDate(startObj.getDate() - (days - 1));
  startObj.setHours(0,0,0,0);
  
  try {
    const result = await DB.getAllTransactions(userData.id, startObj, new Date());
    const txns = result.data || [];
    
    const dailyMap = {};
    txns.forEach(t => {
      const d = new Date(t.createdAt?.toMillis() || Date.now());
      const dStr = d.toLocaleDateString('en-PH', { month:'short', day:'numeric' });
      dailyMap[dStr] = (dailyMap[dStr]||0) + (t.total||0);
    });

    const labels = [], data = [];
    for (let i = days-1; i >= 0; i--) {
       const d = new Date(); d.setDate(d.getDate()-i);
       const dStr = d.toLocaleDateString('en-PH', { month:'short', day:'numeric' });
       labels.push(dStr);
       data.push(dailyMap[dStr] || 0);
    }

    const ctx = document.getElementById('sales-chart').getContext('2d');
    if (salesChartInstance) salesChartInstance.destroy();
    salesChartInstance = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: 'Global Sales',
          data,
          borderColor: '#F59E0B',
          backgroundColor: 'rgba(245, 158, 11, 0.1)',
          fill: true,
          tension: 0.4,
          pointRadius: 4,
          pointBackgroundColor: '#F59E0B'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y: { 
            beginAtZero: true,
            grid: { color: 'rgba(255,255,255,0.05)' }, 
            ticks: { color: '#64748B', callback: v => '₱' + v.toLocaleString() } 
          },
          x: { 
            grid: { color: 'rgba(255,255,255,0.05)' }, 
            ticks: { color: '#64748B' } 
          }
        }
      }
    });
  } catch (err) { console.error(err); }
}

// ---- Products ----
function populateSectionFilters() {
  const catOpts = categories.map(c=>`<option value="${c.name}">${c.name}</option>`).join('');
  document.getElementById('prod-cat-filter').innerHTML = '<option value="">All Categories</option>' + catOpts;
  
  const bList = branches.map(b => `<option value="${b.id}">${b.name}</option>`).join('');
  const bHistSel = document.getElementById('sh-branch-filter');
  if (bHistSel) bHistSel.innerHTML = '<option value="">All Branches</option><option value="BODEGA">Main Bodega</option>' + bList;
  
  const rptBSel = document.getElementById('rpt-branch');
  if (rptBSel) rptBSel.innerHTML = '<option value="">All Branches</option>' + bList;
  
  const uBSelect = document.getElementById('user-branch-filter');
  if (uBSelect) uBSelect.innerHTML = '<option value="">All Branches</option>' + bList;

  const exBSelect = document.getElementById('ex-branch');
  if (exBSelect) exBSelect.innerHTML = '<option value="">All Branches / Global</option>' + bList;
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
          <button class="btn btn-ghost btn-sm" onclick="openProductModal('${p.id}')"><i class="ri-edit-line"></i></button>
          <button class="btn btn-danger btn-sm" onclick="deleteProduct('${p.id}')"><i class="ri-delete-bin-line"></i></button>
        </div>
      </td>
    </tr>`;
  }).join('') : `<tr><td colspan="8" style="text-align:center;padding:40px;color:var(--text-3);">No products found</td></tr>`;
}

function renderProductStats() {
  const container = document.getElementById('product-stats');
  if (!container) return;
  
  const total = allProducts.length;
  const lowBodega = allProducts.filter(p => {
    const item = (bodegaInv||[]).find(b => b.productId === p.id);
    return (item ? item.quantity : 0) <= 5;
  }).length;
  
  let sumMarkup = 0, countMarkup = 0;
  allProducts.forEach(p => {
    if (p.cost > 0) {
      sumMarkup += ((p.price - p.cost) / p.cost) * 100;
      countMarkup++;
    }
  });
  const avgMarkup = countMarkup > 0 ? (sumMarkup / countMarkup).toFixed(1) : '0.0';

  container.innerHTML = `
    <div class="stat-card s-accent">
      <div class="stat-icon s-accent"><i class="ri-shopping-bag-3-line"></i></div>
      <div class="stat-value">${total}</div>
      <div class="stat-label">Total SKUs Registered</div>
    </div>
    <div class="stat-card s-danger">
      <div class="stat-icon s-danger"><i class="ri-error-warning-line"></i></div>
      <div class="stat-value">${lowBodega}</div>
      <div class="stat-label">Low Bodega Stock (≤5)</div>
    </div>
    <div class="stat-card s-success">
      <div class="stat-icon s-success"><i class="ri-percent-line"></i></div>
      <div class="stat-value">${avgMarkup}%</div>
      <div class="stat-label">Avg. Profit Markup</div>
    </div>
    <div class="stat-card s-primary">
      <div class="stat-icon s-primary"><i class="ri-folder-line"></i></div>
      <div class="stat-value">${categories.length}</div>
      <div class="stat-label">Product Categories</div>
    </div>
  `;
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
    if (editingProductId) {
      const old = allProducts.find(x => x.id === editingProductId);
      await DB.updateProduct(editingProductId, data);
      let details = `Updated product: ${name}`;
      if (old && old.price !== data.price) details += ` (Price ${Utils.fmt(old.price)} -> ${Utils.fmt(data.price)})`;
      await DB.logAction({ superAdminId: userData.id, actor: userData.name, action: 'Product Updated', module: 'Catalog', details });
      closeModal('product-modal');
    } else {
      await DB.addProduct(data);
      await DB.logAction({ superAdminId: userData.id, actor: userData.name, action: 'Product Created', module: 'Catalog', details: `${name} (${data.sku||'No SKU'})` });
      // Clear fields for fast re-entry
      ['pm-name','pm-sku','pm-cost','pm-markup','pm-price','pm-desc'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      document.getElementById('pm-unit').value = 'pcs';
      document.getElementById('pm-category').value = '';
      document.getElementById('profit-bar').style.display = 'none';
      document.getElementById('pm-name').focus(); // Focus name for next input
    }
    
    // Refresh local data
    allProducts = await DB.getProducts(userData.id);
    
    // Refresh UI
    if (currentSection === 'products') { renderProductStats(); renderProductsTable(); }
    if (currentSection === 'bodega')   { renderBodegaStats(); renderBodegaInventory(); }
    
    Utils.toast('Product saved!', 'success');
  } catch (err) { 
    console.error(err); 
    Utils.toast('Save failed', 'error'); 
  } finally { 
    Utils.loading(false); 
  }
}

async function deleteProduct(id) {
  if (!await Utils.confirm('Delete this product?')) return;
  Utils.loading(true);
  try {
    const p = allProducts.find(x => x.id === id);
    await DB.deleteProduct(id); 
    await DB.logAction({ superAdminId: userData.id, actor: userData.name, action: 'Product Deleted', module: 'Catalog', details: `${p?.name || id}` });
    allProducts = allProducts.filter(p => p.id !== id);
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

function renderBodegaStats() {
  const container = document.getElementById('bodega-stats');
  if (!container) return;
  
  const list = bodegaInv || [];
  const inStockCount = list.filter(b => b.quantity > 0).length;
  const lowStockCount = list.filter(b => b.quantity > 0 && b.quantity <= 5).length;
  const outOfStockCount = allProducts.length - inStockCount;

  let totalValue = 0;
  list.forEach(b => {
    const p = allProducts.find(x => x.id === b.productId);
    if (p && p.cost > 0) totalValue += (b.quantity * p.cost);
  });

  container.innerHTML = `
    <div class="stat-card s-accent">
      <div class="stat-icon s-accent"><i class="ri-home-4-line"></i></div>
      <div class="stat-value">${inStockCount}</div>
      <div class="stat-label">Items In Stock</div>
    </div>
    <div class="stat-card s-danger">
      <div class="stat-icon s-danger"><i class="ri-error-warning-line"></i></div>
      <div class="stat-value">${lowStockCount}</div>
      <div class="stat-label">Low Stock (≤ 5)</div>
    </div>
    <div class="stat-card s-primary">
      <div class="stat-icon s-primary"><i class="ri-money-dollar-circle-line"></i></div>
      <div class="stat-value">${Utils.fmt(totalValue)}</div>
      <div class="stat-label">Total Stock Value</div>
    </div>
    <div class="stat-card s-warning">
      <div class="stat-icon s-warning"><i class="ri-close-circle-line"></i></div>
      <div class="stat-value">${outOfStockCount}</div>
      <div class="stat-label">Out of Stock SKUs</div>
    </div>
  `;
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
    const p = allProducts.find(x => x.id === pId);
    await DB.logAction({ superAdminId: userData.id, actor: userData.name, action: 'Bodega Stock-In', module: 'Bodega', details: `${qty} ${p?.unit||'pcs'} ${p?.name||''} (Ref: ${ref})` });
    bodegaInv = await DB.getBodegaInventory(userData.id);
    renderBodegaInventory(); closeModal('stock-in-modal'); Utils.toast('Stock received successfully!', 'success');
  } catch (err) { 
    console.error("Stock-In Error details:", err);
    Utils.toast('Failed to update stock', 'error'); 
  }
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
    await DB.logAction({ superAdminId: userData.id, actor: userData.name, action: 'Stock Transfer', module: 'Bodega', details: `Shipped ${qty} units to ${branch.name}` });
    bodegaInv = await DB.getBodegaInventory(userData.id);
    renderBodegaInventory(); closeModal('transfer-modal'); Utils.toast(`Successfully shipped ${qty} units to ${branch.name}`, 'success');
  } catch (err) { console.error(err); Utils.toast(err.message, 'error'); }
  finally { Utils.loading(false); }
}

// ---- Branches ----
function renderBranches() {
  const grid = document.getElementById('branches-grid');
  let list = branches;
  if (searchQuery) list = list.filter(b => b.name.toLowerCase().includes(searchQuery.toLowerCase()) || (b.address||'').toLowerCase().includes(searchQuery.toLowerCase()));
  
  grid.innerHTML = list.map(b => `
    <div class="branch-card" onclick="openBranchDetail('${b.id}')" style="position:relative;">
      <div class="card-actions">
        <button class="btn-action" onclick="toggleBranchMenu(event, '${b.id}')">
          <i class="ri-more-2-fill"></i>
        </button>
        <div class="dropdown-menu" id="menu-${b.id}">
          <button class="dropdown-item" onclick="viewBranchInventory(event, '${b.id}')">
            <i class="ri-search-eye-line"></i> View Inventory
          </button>
          <button class="dropdown-item" onclick="openBranchDetail('${b.id}')">
            <i class="ri-team-line"></i> Manage Users
          </button>
          <div style="border-top:1px solid var(--border);margin:4px 0;"></div>
          <button class="dropdown-item" onclick="toggleBranchStatus(event, '${b.id}', ${b.isPaused||false})">
            <i class="ri-${b.isPaused?'play-circle-line':'pause-circle-line'}"></i> ${b.isPaused?'Resume Branch':'Pause Branch'}
          </button>
          <button class="dropdown-item" onclick="deleteBranch(event, '${b.id}', '${b.name}')" style="color:var(--danger);">
            <i class="ri-delete-bin-line"></i> Delete Branch
          </button>
        </div>
      </div>
      <div class="branch-card-header">
        <div>
          <div class="branch-name" style="padding-right:30px;">
            ${b.name}
            ${b.isPaused ? '<span class="badge badge-danger" style="font-size:.6rem;margin-left:6px;vertical-align:middle;">PAUSED</span>' : ''}
          </div>
          <div class="branch-sub">${b.address||'No address'}</div>
        </div>
        <div class="branch-icon"><i class="ri-store-2-line"></i></div>
      </div>
      <div class="branch-stats">
        <div class="branch-stat"><div class="branch-stat-val">${allUsers.filter(u=>u.branchId===b.id && u.role==='cashier').length}</div><div class="branch-stat-lbl">Cashiers</div></div>
        <div class="branch-stat"><div class="branch-stat-val">${allUsers.filter(u=>u.branchId===b.id && u.role==='admin').length}</div><div class="branch-stat-lbl">Admins</div></div>
      </div>
    </div>`).join('') || '<div class="empty-state" style="grid-column:1/-1;">No branches found</div>';
}

window.toggleBranchMenu = function(e, id) {
  e.stopPropagation();
  const alreadyOpen = document.getElementById('menu-' + id).classList.contains('show');
  document.querySelectorAll('.dropdown-menu').forEach(m => m.classList.remove('show'));
  if (!alreadyOpen) document.getElementById('menu-' + id).classList.add('show');
}

window.onclick = function(e) {
  if (!e.target.closest('.btn-action')) {
    document.querySelectorAll('.dropdown-menu').forEach(m => m.classList.remove('show'));
  }
}

async function viewBranchInventory(e, branchId) {
  if (e) e.stopPropagation();
  document.querySelectorAll('.dropdown-menu').forEach(m => m.classList.remove('show'));
  
  const branch = branches.find(b => b.id === branchId);
  document.getElementById('binv-title').textContent = `${branch.name} — Inventory`;
  document.getElementById('binv-subtitle').textContent = branch.address || 'Real-time stock levels';
  document.getElementById('binv-table-body').innerHTML = '<tr><td colspan="5" style="text-align:center;padding:40px;color:var(--text-3);">Fetching data...</td></tr>';
  openModal('branch-inventory-modal');
  
  try {
    const inv = await DB.getInventory(branchId);
    const tbody = document.getElementById('binv-table-body');
    
    if (!inv.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:40px;color:var(--text-3);">No inventory records for this branch.</td></tr>';
      return;
    }
    
    tbody.innerHTML = inv.map(item => {
      const p = allProducts.find(x => x.id === item.productId);
      if (!p) return '';
      return `
        <tr>
          <td style="font-size:.72rem;font-family:monospace;color:var(--text-3);">${p.sku||'—'}</td>
          <td><strong>${p.name}</strong></td>
          <td><strong style="color:${item.quantity <= 5 ? 'var(--danger)' : 'var(--success)'};">${item.quantity}</strong></td>
          <td>${p.unit||'pcs'}</td>
          <td style="text-align:right;font-size:.75rem;color:var(--text-3);">${Utils.datetime(item.lastUpdated)}</td>
        </tr>`;
    }).join('') || '<tr><td colspan="5" style="text-align:center;padding:40px;color:var(--text-3);">No products available.</td></tr>';
    
  } catch (err) {
    console.error(err);
    Utils.toast('Failed to load branch inventory', 'error');
  }
}

async function toggleBranchStatus(e, branchId, currentStatus) {
  if (e) e.stopPropagation();
  document.querySelectorAll('.dropdown-menu').forEach(m => m.classList.remove('show'));
  
  const newStatus = !currentStatus;
  const verb = newStatus ? 'pause' : 'resume';
  const ok = await Utils.confirm(`Are you sure you want to ${verb} this branch?`, `${verb.toUpperCase()} Branch`);
  if (!ok) return;
  
  Utils.loading(true, `Updating branch...`);
  try {
    await DB.updateBranch(branchId, { isPaused: newStatus });
    await DB.logAction({ superAdminId: userData.id, actor: userData.name, action: 'Branch Status Changed', module: 'Branches', details: `Branch ${branchId} set to ${newStatus ? 'Paused' : 'Active'}` });
    branches = await DB.getBranches(userData.id);
    renderBranches();
    Utils.toast(`Branch ${verb}d successfully`, 'success');
  } catch (err) { Utils.toast(err.message, 'error'); }
  finally { Utils.loading(false); }
}

async function deleteBranch(e, branchId, name) {
  if (e) e.stopPropagation();
  document.querySelectorAll('.dropdown-menu').forEach(m => m.classList.remove('show'));
  
  const ok = await Utils.confirm(`Archive and delete the branch "${name}"? Access will be revoked.`, 'DELETE BRANCH');
  if (!ok) return;
  
  Utils.loading(true, 'Deleting...');
  try {
    await DB.updateBranch(branchId, { isActive: false });
    await DB.logAction({ superAdminId: userData.id, actor: userData.name, action: 'Branch Deleted', module: 'Branches', details: name });
    branches = await DB.getBranches(userData.id);
    renderBranches();
    Utils.toast('Branch deleted', 'success');
  } catch (err) { Utils.toast(err.message, 'error'); }
  finally { Utils.loading(false); }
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
  const nameInput = document.getElementById('au-name'), emailInput = document.getElementById('au-email'), passwordInput = document.getElementById('au-password');
  const name = nameInput.value.trim(), email = emailInput.value.trim(), password = passwordInput.value;
  if (!name || !email || !password) { Utils.toast('All fields are required', 'warning'); return; }
  if (password.length < 6) { Utils.toast('Password must be 6+ chars', 'warning'); return; }
  
  Utils.loading(true, 'Creating account...');
  try {
    const secondaryApp = firebase.initializeApp(FIREBASE_CONFIG, 'secondary-' + Date.now());
    const cred = await secondaryApp.auth().createUserWithEmailAndPassword(email, password);
    const uid = cred.user.uid; await secondaryApp.delete();
    await db.collection('users').doc(uid).set({ name, email, role: selectedNewUserRole, branchId: activeBranchId, superAdminId: userData.id, isActive: true });
    await DB.logAction({ superAdminId: userData.id, actor: userData.name, action: 'User Created', module: 'Staff', details: `${name} (${email})` });
    
    // Reset and reload
    nameInput.value=''; emailInput.value=''; passwordInput.value='';
    await loadBranchUsers(activeBranchId); allUsers = await DB.getUsers(userData.id); renderBranches(); closeModal('add-user-modal'); Utils.toast('User created!', 'success');
  } catch (err) { Utils.toast(err.message, 'error'); }
  finally { Utils.loading(false); }
}

function pickRole(el) {
  document.querySelectorAll('.role-pick').forEach(r => r.classList.remove('selected'));
  el.classList.add('selected'); selectedNewUserRole = el.dataset.role;
}

// ---- Global Stock History ----
async function renderGlobalHistory(isLoadMore = false) {
  const tbody = document.getElementById('sh-table-body');
  if (!tbody) return;
  
  if (!isLoadMore) {
    lastMvDoc = null;
    allMovements = [];
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:40px;color:var(--text-3);">Loading history...</td></tr>';
  }

  Utils.loading(true, isLoadMore ? 'Loading more…' : 'Fetching history…');
  try {
    const { data: newItems, lastVisible } = await DB.getAllMovements(userData.id, 50, lastMvDoc);
    allMovements = [...allMovements, ...newItems];
    lastMvDoc = lastVisible;

    const q = document.getElementById('sh-search')?.value.toLowerCase() || '';
    const branchFilt = document.getElementById('sh-branch-filter')?.value || '';
    const typeFilt = document.getElementById('sh-type-filter')?.value || '';
    
    let list = isLoadMore ? newItems : allMovements;
    if (q) list = list.filter(m => (m.productName||'').toLowerCase().includes(q) || (m.productId||'').toLowerCase().includes(q));
    if (branchFilt) list = list.filter(m => m.branchId === branchFilt);
    if (typeFilt === 'STOCK IN')  list = list.filter(m => m.type === 'IN' || m.type === 'RECEPTION');
    if (typeFilt === 'STOCK OUT') list = list.filter(m => m.type === 'OUT' || m.type === 'TRANSFER');
    
    if (!allMovements.length) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:40px;color:var(--text-3);">No stock movements found.</td></tr>';
      return;
    }
    
    if (!isLoadMore) tbody.innerHTML = '';

    const rows = list.map(m => {
      const isStockIn = (m.type==='IN' || m.type==='RECEPTION');
      const displayType = isStockIn ? 'STOCK IN' : 'STOCK OUT';
      const badgeClass = isStockIn ? 'success' : 'danger';
      
      return `
      <tr>
        <td><span style="font-family:monospace;font-size:.72rem;color:var(--primary);font-weight:700;">#${(m.id||'').substring(0,8).toUpperCase()}</span></td>
        <td style="font-size:.8rem;">${Utils.datetime(m.createdAt)}</td>
        <td><span class="badge badge-${badgeClass}">${displayType}</span></td>
        <td><div style="font-weight:600;font-size:.82rem;">${m.productName||'Unknown'}</div><div style="font-size:.65rem;color:var(--text-3);">ID: ${m.productId}</div></td>
        <td style="font-weight:700;">${m.quantity}</td>
        <td style="font-size:.8rem;">${m.branchId==='BODEGA' ? '<span class="badge badge-accent">BODEGA</span>' : (branches.find(b=>b.id===m.branchId)?.name || m.branchId)}</td>
        <td style="font-size:.78rem;color:var(--text-2);">
          ${m.type==='TRANSFER' ? `<i class="ri-arrow-right-line"></i> To: ${m.toName||m.to}` : (m.reference||m.reason||'—')}
        </td>
        <td style="font-size:.75rem;color:var(--text-3);">${m.adminName||'System'}</td>
      </tr>`;
    }).join('');

    tbody.insertAdjacentHTML('beforeend', rows);
    document.getElementById('sh-load-more').style.display = newItems.length === 50 ? 'table-footer-group' : 'none';

  } catch (err) { console.error(err); }
  finally { Utils.loading(false); }
}

async function addCategory() {
  const name = document.getElementById('new-category-name').value.trim(); if (!name) return;
  await DB.addCategory({ name, superAdminId: userData.id });
  await DB.logAction({ superAdminId: userData.id, actor: userData.name, action: 'Category Created', module: 'Catalog', details: name });
  categories = await DB.getCategories(userData.id); document.getElementById('new-category-name').value = '';
  renderCategories(); populateSectionFilters(); Utils.toast('Category added', 'success');
}

async function deleteCategory(id, name) {
  const ok = await Utils.confirm(`Delete category "${name}"? This will not delete products in it, but they will become orphaned.`, 'Delete Category');
  if (!ok) return;
  Utils.loading(true, 'Removing...');
  try {
    await DB.deleteCategory(id);
    await DB.logAction({ superAdminId: userData.id, actor: userData.name, action: 'Category Deleted', module: 'Catalog', details: name });
    categories = await DB.getCategories(userData.id);
    renderCategories(); populateSectionFilters(); Utils.toast('Category removed', 'success');
  } catch (err) { Utils.toast('Failed to delete', 'error'); }
  finally { Utils.loading(false); }
}

function renderCategories() {
  const searchQuery = document.getElementById('cat-search')?.value.toLowerCase() || '';
  let list = categories;
  if (searchQuery) list = list.filter(c => c.name.toLowerCase().includes(searchQuery));

  const tbody = document.getElementById('categories-table-body');
  if (!tbody) return;

  tbody.innerHTML = list.map(c => {
    const categoryProducts = allProducts.filter(p => (p.category||'').toLowerCase() === c.name.toLowerCase());
    const count = categoryProducts.length;
    const safeName = c.name.replace(/'/g, "\\'");
    return `
      <tr>
        <td><div style="font-weight:600;">${c.name}</div></td>
        <td><span class="badge badge-info">${count} Products</span></td>
        <td style="text-align:right;">
          <button class="btn btn-primary btn-sm" onclick="viewCategoryProducts('${safeName}')" style="padding:5px 12px;margin-right:8px;">
            <i class="ri-eye-line"></i> View Products
          </button>
          <button class="btn btn-accent btn-sm" onclick="renameCategory('${c.id}', '${safeName}')" style="padding:5px 12px;margin-right:8px;">
            <i class="ri-edit-line"></i> Rename
          </button>
          <button class="btn btn-ghost btn-sm" onclick="deleteCategory('${c.id}', '${safeName}')" style="color:var(--danger);padding:5px 10px;">
            <i class="ri-delete-bin-line"></i> Delete
          </button>
        </td>
      </tr>`;
  }).join('') || '<tr><td colspan="3" style="text-align:center;padding:40px;color:var(--text-3);">No categories found</td></tr>';
}

async function renameCategory(id, oldName) {
  const newName = await Utils.prompt(`Enter new name for category "${oldName}". All products using this category will be updated automatically.`, 'Rename Category', oldName);
  if (!newName || newName.trim() === oldName) return;
  
  const cleanName = newName.trim();
  Utils.loading(true, 'Updating products and category...');
  try {
     // 1. Find all products using the old name and update them (string-based relationship)
     const prods = allProducts.filter(p => (p.category||'').toLowerCase() === oldName.toLowerCase());
     for (const p of prods) {
       await db.collection(APP.col.products).doc(p.id).update({ category: cleanName });
     }
     
     // 2. Update category itself
     await db.collection(APP.col.categories).doc(id).update({ name: cleanName });
     await DB.logAction({ superAdminId: userData.id, actor: userData.name, action: 'Category Renamed', module: 'Catalog', details: `${oldName} -> ${cleanName}` });
     
     // 3. Reload everything
     allProducts = await DB.getProducts(userData.id);
     categories = await DB.getCategories(userData.id);
     renderCategories();
     populateSectionFilters();
     Utils.toast(`Renamed to "${cleanName}". Updated ${prods.length} products.`, 'success');
  } catch (err) {
     console.error(err);
     Utils.toast('Failed to rename category', 'error');
  } finally {
     Utils.loading(false);
  }
}

async function viewCategoryProducts(catName) {
  activeViewCategory = catName;
  const searchInput = document.getElementById('cat-prod-search');
  if (searchInput) searchInput.value = '';
  
  renderCategoryProductList();
  openModal('category-products-modal');
}

function renderCategoryProductList() {
  if (!activeViewCategory) return;
  const q = document.getElementById('cat-prod-search')?.value.toLowerCase() || '';
  
  let list = allProducts.filter(p => (p.category||'').toLowerCase() === activeViewCategory.toLowerCase());
  if (q) list = list.filter(p => p.name.toLowerCase().includes(q) || (p.sku||'').toLowerCase().includes(q));

  document.getElementById('cat-view-title').textContent = `${activeViewCategory} — Products`;
  document.getElementById('cat-view-subtitle').textContent = q ? `Found ${list.length} result(s)` : `${list.length} item(s) found in this category`;
  
  const tbody = document.getElementById('cat-products-table-body');
  tbody.innerHTML = list.map(p => `
    <tr>
      <td style="font-family:monospace;font-size:.7rem;color:var(--text-3);">${p.sku||'—'}</td>
      <td style="font-weight:600;font-size:.85rem;">${p.name}</td>
      <td style="font-size:.85rem;">${Utils.fmt(p.basePrice||0)}</td>
      <td style="font-size:.8rem;color:var(--text-3);">${p.unit||'pcs'}</td>
    </tr>
  `).join('') || '<tr><td colspan="4" style="text-align:center;padding:40px;color:var(--text-3);">No matching products found.</td></tr>';
}

function renderUsersTable() {
  const tbody = document.getElementById('users-table-body');
  if (!tbody) return;

  const branchFilt = document.getElementById('user-branch-filter')?.value || '';
  const roleFilt   = document.getElementById('user-role-filter')?.value || '';
  
  let list = allUsers;
  // Apply Search
  if (searchQuery) {
    list = list.filter(u => u.name.toLowerCase().includes(searchQuery.toLowerCase()) || u.email.toLowerCase().includes(searchQuery.toLowerCase()));
  }
  // Apply Dropdown Filters
  if (branchFilt) list = list.filter(u => u.branchId === branchFilt);
  if (roleFilt)   list = list.filter(u => u.role === roleFilt);

  tbody.innerHTML = list.length ? list.map(u => {
    const isSuper = u.role === 'superAdmin';
    const branchName = isSuper ? '—' : (branches.find(b=>b.id===u.branchId)?.name || '—');
    
    return `
      <tr>
        <td><strong>${u.name}</strong></td>
        <td style="color:var(--text-3);font-size:.85rem;">${u.email}</td>
        <td><span class="badge ${isSuper?'badge-accent':(u.role==='admin'?'badge-primary':'badge-ghost')}">${u.role}</span></td>
        <td style="font-size:.85rem;">${branchName}</td>
        <td><span class="badge ${u.isActive!==false?'badge-success':'badge-danger'}">${u.isActive!==false?'Active':'Inactive'}</span></td>
        <td style="text-align:right;">
          ${isSuper ? '' : `
            <button class="btn btn-ghost btn-sm" onclick="deleteUser('${u.id}', '${u.name.replace(/'/g, "\\'")}')" style="color:var(--danger);padding:4px 8px;">
               <i class="ri-delete-bin-line"></i> Delete
            </button>
          `}
        </td>
      </tr>`;
  }).join('') : `<tr><td colspan="6" style="text-align:center;padding:40px;color:var(--text-3);">No users found matching these filters</td></tr>`;
}

async function deleteUser(uid, name) {
  const ok = await Utils.confirm(`Are you sure you want to delete user "${name}"? This will revoke their access immediately.`, 'DELETE USER');
  if (!ok) return;

  Utils.loading(true, 'Removing user...');
  try {
    await db.collection('users').doc(uid).delete();
    await DB.logAction({ superAdminId: userData.id, actor: userData.name, action: 'User Deleted', module: 'Staff', details: `${name}` });
    allUsers = await DB.getUsers(userData.id);
    renderUsersTable();
    Utils.toast(`User "${name}" deleted successfully`, 'success');
  } catch (err) {
    console.error(err);
    Utils.toast('Failed to delete user', 'error');
  } finally {
    Utils.loading(false);
  }
}

function openModal(id)  { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

// ---- Bulk Dispatch (Disbursement) ----
let dispatchSelections = {}; // { productId: quantity }

function openBulkDispatchModal() {
  dispatchSelections = {};
  document.getElementById('dispatch-search').value = '';
  document.getElementById('dispatch-target-branch').innerHTML = '<option value="">— Select Destination Branch —</option>' + branches.map(b => `<option value="${b.id}">${b.name}</option>`).join('');
  renderDispatchCatalog();
  renderDispatchManifest();
  openModal('bulk-dispatch-modal');
}

function renderDispatchCatalog() {
  const q = document.getElementById('dispatch-search').value.toLowerCase();
  let list = allProducts;
  if (q) list = list.filter(p => p.name.toLowerCase().includes(q) || (p.sku||'').toLowerCase().includes(q));
  
  const container = document.getElementById('dispatch-catalog');
  container.innerHTML = list.map(p => {
    const bItem = bodegaInv.find(bi => bi.productId === p.id);
    const stock = bItem ? bItem.quantity : 0;
    const isSelected = dispatchSelections.hasOwnProperty(p.id);
    
    return `
      <div class="dispatch-item ${isSelected?'selected':''}" onclick="toggleDispatchItem('${p.id}', ${stock})">
        <div style="width:20px;display:flex;align-items:center;justify-content:center;">
          <input type="checkbox" ${isSelected?'checked':''} style="pointer-events:none;"/>
        </div>
        <div class="dispatch-item-info">
          <div style="font-size:.82rem;font-weight:700;">${p.name}</div>
          <div style="font-size:.65rem;color:var(--text-3);">SKU: ${p.sku||'—'} · <strong>Bodega: ${stock} ${p.unit||'pcs'}</strong></div>
        </div>
      </div>`;
  }).join('') || '<div class="empty-state">No products found</div>';
}

function toggleDispatchItem(productId, maxStock) {
  if (dispatchSelections.hasOwnProperty(productId)) {
    delete dispatchSelections[productId];
  } else {
    if (maxStock <= 0) { Utils.toast('No stock in Bodega', 'warning'); return; }
    dispatchSelections[productId] = 1;
  }
  renderDispatchCatalog();
  renderDispatchManifest();
}

function updateManifestQty(productId, qty) {
  const p = allProducts.find(x => x.id === productId);
  const bItem = bodegaInv.find(bi => bi.productId === productId);
  const stock = bItem ? bItem.quantity : 0;
  
  let val = parseInt(qty) || 0;
  if (val > stock) { val = stock; Utils.toast(`Max available is ${stock}`, 'warning'); }
  if (val < 1) val = 1;
  
  dispatchSelections[productId] = val;
  document.getElementById(`dq-${productId}`).value = val;
}

function renderDispatchManifest() {
  const container = document.getElementById('dispatch-manifest');
  const ids = Object.keys(dispatchSelections);
  document.getElementById('dispatch-count').textContent = `${ids.length} items`;
  
  if (!ids.length) {
    container.innerHTML = '<div class="empty-state" style="padding-top:100px;"><i class="ri-shopping-basket-line"></i><p>Check products on the left to add</p></div>';
    return;
  }
  
  container.innerHTML = ids.map(id => {
    const p = allProducts.find(x => x.id === id);
    const bItem = bodegaInv.find(bi => bi.productId === id);
    const stock = bItem ? bItem.quantity : 0;
    const qty = dispatchSelections[id];
    
    return `
      <div class="dispatch-item" style="background:var(--bg-700);border:1px solid var(--border);cursor:default;">
        <div class="dispatch-item-info">
          <div style="font-size:.82rem;font-weight:700;">${p.name}</div>
          <div style="font-size:.68rem;color:var(--text-3);">Available: ${stock} · SKU: ${p.sku||'—'}</div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <span style="font-size:.65rem;color:var(--text-3);font-weight:700;text-transform:uppercase;">Qty:</span>
          <input type="number" id="dq-${id}" class="dispatch-qty-input" value="${qty}" min="1" max="${stock}" onchange="updateManifestQty('${id}', this.value)"/>
          <button class="btn btn-ghost btn-sm" onclick="toggleDispatchItem('${id}',0)" style="color:var(--danger);padding:4px;"><i class="ri-delete-bin-line"></i></button>
        </div>
      </div>`;
  }).join('');
}

async function submitBulkDispatch() {
  const bId = document.getElementById('dispatch-target-branch').value;
  const ids = Object.keys(dispatchSelections);
  
  if (!bId) { Utils.toast('Please select a destination branch', 'warning'); return; }
  if (!ids.length) { Utils.toast('No items selected for dispatch', 'warning'); return; }
  
  const branch = branches.find(b => b.id === bId);
  const ok = await Utils.confirm(`Dispatch ${ids.length} types of items to ${branch.name}?`, 'Confirm Displacement');
  if (!ok) return;

  Utils.loading(true, `Displacing ${ids.length} items...`);
  try {
    for (const pId of ids) {
      const qty = dispatchSelections[pId];
      await DB.transferStockToBranch(pId, bId, userData.id, qty, branch.name);
    }
    await DB.logAction({ superAdminId: userData.id, actor: userData.name, action: 'Bulk Dispatch', module: 'Bodega', details: `Shipped ${ids.length} types of items to ${branch.name}` });
    bodegaInv = await DB.getBodegaInventory(userData.id);
    renderBodegaInventory();
    closeModal('bulk-dispatch-modal');
    Utils.toast(`Successfully shipped ${ids.length} items to ${branch.name}`, 'success');
  } catch (err) {
    console.error(err);
    Utils.toast(err.message, 'error');
  } finally {
    Utils.loading(false);
  }
}

// ---- Expenses ----
async function renderExpensesTable(isLoadMore = false) {
  const tbody = document.getElementById('expenses-table-body');
  if (!tbody) return;

  if (!isLoadMore) {
    lastExpDoc = null;
    expenses = [];
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:40px;color:var(--text-3);">Loading…</td></tr>';
  }

  const startStr = document.getElementById('exp-date-start').value;
  const endStr   = document.getElementById('exp-date-end').value;
  const start = startStr ? new Date(startStr) : null;
  const end   = endStr   ? new Date(endStr + ' 23:59:59') : null;

  Utils.loading(true, isLoadMore ? 'Loading more…' : 'Fetching expenses…');
  try {
    const { data: newItems, lastVisible } = await DB.getExpenses(userData.id, start, end, 50, lastExpDoc);
    expenses = [...expenses, ...newItems];
    lastExpDoc = lastVisible;

    if (!expenses.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:40px;color:var(--text-3);">No expense logs found</td></tr>';
      document.getElementById('exp-stat-total').textContent = '₱0.00';
      document.getElementById('exp-stat-count').textContent = '0';
      return;
    }
    
    if (!isLoadMore) tbody.innerHTML = '';
    
    const displayList = isLoadMore ? newItems : expenses;
    const rows = displayList.map(e => `
      <tr>
        <td>${Utils.date(e.date)}</td>
        <td><span class="badge badge-info">${e.category}</span></td>
        <td style="font-size:.85rem;">${e.description || '-'}</td>
        <td style="font-size:.85rem;">${e.branchName || 'Global'}</td>
        <td style="font-weight:700;color:var(--danger);">${Utils.fmt(e.amount)}</td>
      </tr>`).join('');

    tbody.insertAdjacentHTML('beforeend', rows);
    
    // Update stats on entire collection
    const total = expenses.reduce((s, e) => s + (e.amount || 0), 0);
    document.getElementById('exp-stat-total').textContent = Utils.fmt(total);
    document.getElementById('exp-stat-count').textContent = expenses.length;
    
    document.getElementById('exp-load-more').style.display = newItems.length === 50 ? 'table-footer-group' : 'none';

  } catch (err) { console.error(err); }
  finally { Utils.loading(false); }
}

function openExpenseModal() {
  document.getElementById('ex-date').value = new Date().toISOString().split('T')[0];
  document.getElementById('ex-category').value = 'Other';
  document.getElementById('ex-desc').value = '';
  document.getElementById('ex-amount').value = '';
  document.getElementById('ex-branch').value = '';
  openModal('expense-modal');
}

async function saveExpense() {
    const date = document.getElementById('ex-date').value;
    const amount = parseFloat(document.getElementById('ex-amount').value);
    const category = document.getElementById('ex-category').value;
    if (!date || isNaN(amount)) { Utils.toast('Date and Amount are required', 'warning'); return; }

    const branchId = document.getElementById('ex-branch').value;
    const b = branches.find(x => x.id === branchId);

    Utils.loading(true, 'Recording expense...');
    try {
        await DB.addExpense({
            date, category, amount, 
            description: document.getElementById('ex-desc').value,
            branchId, branchName: b ? b.name : 'Global',
            superAdminId: userData.id
        });
        expenses = await DB.getExpenses(userData.id);
        renderExpensesTable();
        closeModal('expense-modal');
        Utils.toast('Expense recorded', 'success');
        loadDashboard(); // Refresh main card
    } catch(err) {
        Utils.toast('Failed to save', 'error');
    } finally { Utils.loading(false); }
}

async function deleteExpense(id) {
    if (!await Utils.confirm('Delete this expense entry?')) return;
    Utils.loading(true, 'Deleting...');
    try {
        await DB.deleteExpense(id);
        const exp = expenses.find(e => e.id === id);
        await DB.logAction({ superAdminId: userData.id, actor: userData.name, action: 'Expense Deleted', module: 'Finances', details: `${Utils.fmt(exp?.amount||0)} (${exp?.category}) - ${exp?.description}` });
        expenses = expenses.filter(e => e.id !== id);
        renderExpensesTable();
        Utils.toast('Deleted', 'info');
        loadDashboard();
    } catch(err) { Utils.toast('Delete failed', 'error'); }
    finally { Utils.loading(false); }
}

// ---- Audit Logs ----
async function renderAuditTable(isLoadMore = false) {
  const tbody = document.getElementById('audit-table-body');
  if (!tbody) return;

  if (!isLoadMore) {
    lastAuditDoc = null;
    auditLogs = [];
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:40px;color:var(--text-3);">Loading logs...</td></tr>';
  }

  const startStr = document.getElementById('audit-date-start').value;
  const endStr   = document.getElementById('audit-date-end').value;
  const start = startStr ? new Date(startStr) : null;
  const end   = endStr   ? new Date(endStr + ' 23:59:59') : null;

  Utils.loading(true, isLoadMore ? 'Loading more…' : 'Fetching audit logs…');
  try {
    const { data: newLogs, lastVisible } = await DB.getAuditLogs(userData.id, start, end, 50, lastAuditDoc);
    auditLogs = [...auditLogs, ...newLogs];
    lastAuditDoc = lastVisible;

    if (!auditLogs.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:40px;color:var(--text-3);">No audit logs found</td></tr>';
      return;
    }
    
    if (!isLoadMore) tbody.innerHTML = '';
    
    const displayList = isLoadMore ? newLogs : auditLogs;
    const rows = displayList.map(a => `
      <tr>
        <td style="font-family:monospace;font-size:.75rem;">${Utils.datetime(a.timestamp)}</td>
        <td><span class="badge badge-primary">${a.action}</span></td>
        <td style="font-weight:600;font-size:.85rem;">${a.actor || 'System'}</td>
        <td><span class="badge badge-ghost">${a.module || '—'}</span></td>
        <td style="font-size:.8rem;color:var(--text-3);max-width:300px;white-space:normal;line-height:1.4;">${a.details || '-'}</td>
      </tr>`).join('');

    tbody.insertAdjacentHTML('beforeend', rows);
    document.getElementById('audit-load-more').style.display = newLogs.length === 50 ? 'table-footer-group' : 'none';

  } catch (err) { console.error(err); }
  finally { Utils.loading(false); }
}

init();
