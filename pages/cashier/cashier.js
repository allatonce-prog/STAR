// ============================================================
// STERLEIGH POS — Cashier Module
// ============================================================
let userData, branchData;
let allProducts = [], inventory = {}, categories = [];
let cart = {};
let activeCategory = 'ALL';
let selectedPayMethod = 'Cash';

// ---- Boot ----
async function init() {
  const session = await AuthService.requireAuth(APP.roles.CASHIER);
  userData = session.data;

  // Get branch info
  const branchDoc = await db.collection(APP.col.branches).doc(userData.branchId).get();
  branchData = branchDoc.exists ? { id: branchDoc.id, ...branchDoc.data() } : null;
  
  if (!branchData || branchData.isActive === false) {
    alert("This branch has been deactivated or deleted.");
    AuthService.logout();
    return;
  }
  
  if (branchData.isPaused) {
    document.getElementById('paused-screen').classList.add('show');
    return; // Block initialization
  }
  
  document.getElementById('branch-name').textContent = branchData ? branchData.name : 'Unknown Branch';
  await loadInventoryAndProducts();
}

async function loadInventoryAndProducts() {
  try {
    // Get inventory for this branch
    const invItems = await DB.getInventory(userData.branchId);
    inventory = {};
    invItems.forEach(item => { inventory[item.productId] = item.quantity; });

    // Get all products
    allProducts = await DB.getProducts(userData.superAdminId);

    // Build category list
    const cats = [...new Set(allProducts.map(p => p.category).filter(Boolean))].sort();
    renderCategories(cats);
    renderProducts();
  } catch (err) {
    console.error(err);
    Utils.toast('Failed to load products', 'error');
  }
}

function renderCategories(cats) {
  const bar = document.getElementById('category-bar');
  bar.innerHTML = `<button class="cat-btn active" data-cat="ALL" onclick="filterCategory('ALL',this)">All Products</button>`;
  cats.forEach(cat => {
    const btn = document.createElement('button');
    btn.className = 'cat-btn';
    btn.dataset.cat = cat;
    btn.textContent = cat;
    btn.onclick = () => filterCategory(cat, btn);
    bar.appendChild(btn);
  });
}

function filterCategory(cat, btn) {
  activeCategory = cat;
  document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderProducts();
}

function renderProducts(search = '') {
  const grid = document.getElementById('products-grid');
  let filtered = allProducts;
  if (activeCategory !== 'ALL') filtered = filtered.filter(p => p.category === activeCategory);
  if (search) filtered = filtered.filter(p => p.name.toLowerCase().includes(search.toLowerCase()) || (p.sku||'').toLowerCase().includes(search.toLowerCase()));

  if (!filtered.length) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><i class="ri-search-line"></i><h3>No products found</h3></div>`;
    return;
  }

  grid.innerHTML = filtered.map(p => {
    const stock = inventory[p.id] ?? 0;
    const oos = stock === 0;
    const lowStock = stock > 0 && stock <= 5;
    return `
      <div class="product-card ${oos ? 'out-of-stock' : ''}" onclick="${oos ? '' : `addToCart('${p.id}')`}">
        ${oos ? '<span class="out-badge">Out of Stock</span>' : ''}
        <div class="product-category">${p.category || 'General'}</div>
        <div class="product-name">${p.name}</div>
        <div class="product-price">${Utils.fmt(p.price)}</div>
        <div class="product-stock ${lowStock ? 'low' : ''}">${oos ? 'Out of stock' : `${stock} ${p.unit||'pcs'} available${lowStock?' · Low stock':''}`}</div>
      </div>`;
  }).join('');
}

// ---- Search ----
document.getElementById('product-search').addEventListener('input', Utils.debounce(e => renderProducts(e.target.value), 250));

// ---- Cart ----
function addToCart(productId) {
  const p = allProducts.find(x => x.id === productId);
  if (!p) return;
  const stock = inventory[productId] ?? 0;
  if (!cart[productId]) {
    cart[productId] = { product: p, qty: 1 };
  } else {
    if (cart[productId].qty >= stock) { Utils.toast('Not enough stock', 'warning'); return; }
    cart[productId].qty++;
  }
  renderCart();
  Utils.toast(`${p.name} added to cart`, 'success', 1500);
}

function changeQty(productId, delta) {
  if (!cart[productId]) return;
  const stock = inventory[productId] ?? 0;
  cart[productId].qty += delta;
  if (cart[productId].qty > stock) { cart[productId].qty = stock; Utils.toast('Max stock reached', 'warning'); }
  if (cart[productId].qty <= 0) delete cart[productId];
  renderCart();
}

function removeFromCart(productId) {
  delete cart[productId];
  renderCart();
}

async function voidCart() {
  if (!Object.keys(cart).length) return;
  const ok = await Utils.confirm('Clear all items in the cart?', 'Void Cart');
  if (!ok) return;
  cart = {};
  document.getElementById('discount-input').value = '';
  renderCart();
}

function renderCart() {
  const items = Object.values(cart);
  const itemsEl = document.getElementById('cart-items');
  const emptyEl = document.getElementById('cart-empty');
  const count = items.reduce((s,i) => s + i.qty, 0);
  document.getElementById('cart-count').textContent = `${count} item${count!==1?'s':''}`;

  if (!items.length) {
    itemsEl.style.display = 'none';
    emptyEl.style.display = 'flex';
    document.getElementById('btn-checkout').disabled = true;
    updateTotals();
    return;
  }
  emptyEl.style.display = 'none';
  itemsEl.style.display = 'flex';
  document.getElementById('btn-checkout').disabled = false;

  itemsEl.innerHTML = items.map(({product:p, qty}) => `
    <div class="cart-item">
      <div class="ci-info">
        <div class="ci-name">${p.name}</div>
        <div class="ci-price">${Utils.fmt(p.price)} each</div>
      </div>
      <div class="ci-controls">
        <button class="qty-btn" onclick="changeQty('${p.id}',-1)">−</button>
        <span class="qty-num">${qty}</span>
        <button class="qty-btn" onclick="changeQty('${p.id}',1)">+</button>
      </div>
      <i class="ri-delete-bin-line ci-remove" onclick="removeFromCart('${p.id}')"></i>
    </div>`).join('');

  updateTotals();
}

function updateTotals() {
  const subtotal = Object.values(cart).reduce((s,{product:p,qty}) => s + (p.price * qty), 0);
  const discount = parseFloat(document.getElementById('discount-input').value) || 0;
  const total = Math.max(0, subtotal - discount);
  document.getElementById('subtotal').textContent = Utils.fmt(subtotal);
  document.getElementById('total-amount').textContent = Utils.fmt(total);
}

function getTotal() {
  const subtotal = Object.values(cart).reduce((s,{product:p,qty}) => s + (p.price * qty), 0);
  const discount = parseFloat(document.getElementById('discount-input').value) || 0;
  return { subtotal, discount, total: Math.max(0, subtotal - discount) };
}

// ---- Payment ----
function openPayment() {
  const { total } = getTotal();
  document.getElementById('pay-total').textContent = Utils.fmt(total);
  document.getElementById('cash-tendered').value = '';
  document.getElementById('change-box').style.display = 'none';
  openModal('payment-modal');
}

function selectPayMethod(el) {
  document.querySelectorAll('.pay-method').forEach(m => m.classList.remove('selected'));
  el.classList.add('selected');
  selectedPayMethod = el.dataset.method;
  const isCash = selectedPayMethod === 'Cash';
  document.getElementById('cash-tendered-group').style.display = isCash ? 'block' : 'none';
  document.getElementById('change-box').style.display = 'none';
}

function calcChange() {
  const tendered = parseFloat(document.getElementById('cash-tendered').value) || 0;
  const { total } = getTotal();
  const change = tendered - total;
  const box = document.getElementById('change-box');
  if (tendered > 0) {
    box.style.display = 'block';
    document.getElementById('change-amount').textContent = Utils.fmt(Math.max(0, change));
    document.getElementById('change-amount').style.color = change < 0 ? 'var(--danger)' : 'var(--success)';
  } else { box.style.display = 'none'; }
}

async function confirmPayment() {
  const { subtotal, discount, total } = getTotal();
  
  // Final safety check
  const branchDoc = await db.collection(APP.col.branches).doc(userData.branchId).get();
  if (branchDoc.exists && branchDoc.data().isPaused) {
    Utils.toast('Transaction blocked: This branch is currently paused.', 'error');
    document.getElementById('paused-screen').classList.add('show');
    return;
  }

  if (selectedPayMethod === 'Cash') {
    const tendered = parseFloat(document.getElementById('cash-tendered').value) || 0;
    if (tendered < total) { Utils.toast('Insufficient cash amount', 'error'); return; }
  }

  Utils.loading(true, 'Processing payment…');
  document.getElementById('btn-confirm-pay').disabled = true;

  try {
    const items = Object.values(cart).map(({product:p, qty}) => ({
      productId: p.id, productName: p.name, sku: p.sku||'', category: p.category||'',
      price: p.price, cost: p.cost||0, qty, subtotal: p.price * qty
    }));

    const refNo = Utils.ref('TXN');
    const tendered = selectedPayMethod === 'Cash' ? (parseFloat(document.getElementById('cash-tendered').value)||0) : total;

    // Save transaction
    await DB.addTransaction({
      refNo, branchId: userData.branchId, branchName: branchData?.name||'',
      cashierId: userData.id, cashierName: userData.name,
      superAdminId: userData.superAdminId,
      items, subtotal, discount, total,
      paymentMethod: selectedPayMethod, cashTendered: tendered,
      change: Math.max(0, tendered - total)
    });

    // Deduct stock
    for (const {productId, qty} of items) {
      await DB.updateStock(productId, userData.branchId, -qty);
      await DB.addMovement({
        productId, productName: items.find(i=>i.productId===productId)?.productName||'',
        branchId: userData.branchId, type:'OUT', qty, reason:`Sale - ${refNo}`,
        adminId: userData.id, adminName: userData.name
      });
    }

    // Refresh inventory
    const invItems = await DB.getInventory(userData.branchId);
    inventory = {};
    invItems.forEach(item => { inventory[item.productId] = item.quantity; });

    closeModal('payment-modal');
    showReceipt({ refNo, items, subtotal, discount, total, paymentMethod: selectedPayMethod, tendered, change: Math.max(0, tendered - total) });
    Utils.toast('Payment successful!', 'success');
  } catch (err) {
    console.error(err);
    Utils.toast('Payment failed. Try again.', 'error');
  } finally {
    Utils.loading(false);
    document.getElementById('btn-confirm-pay').disabled = false;
  }
}

function showReceipt({ refNo, items, subtotal, discount, total, paymentMethod, tendered, change }) {
  const now = new Date().toLocaleString('en-PH', { dateStyle:'medium', timeStyle:'short' });
  document.getElementById('receipt-content').innerHTML = `
    <div class="receipt-header">
      <h2>⚡ STERLEIGH</h2>
      <p>Electrical Hardware</p>
      <p>${branchData?.name||''}</p>
      <p style="margin-top:6px;">${now}</p>
    </div>
    <div class="receipt-row"><span>Ref:</span><span>${refNo}</span></div>
    <div class="receipt-row"><span>Cashier:</span><span>${userData.name}</span></div>
    <hr class="receipt-divider"/>
    ${items.map(i=>`
      <div class="receipt-row"><span>${i.productName}</span></div>
      <div class="receipt-row" style="padding-left:10px;">
        <span>${i.qty} × ${Utils.fmt(i.price)}</span>
        <span>${Utils.fmt(i.subtotal)}</span>
      </div>`).join('')}
    <hr class="receipt-divider"/>
    <div class="receipt-row"><span>Subtotal</span><span>${Utils.fmt(subtotal)}</span></div>
    ${discount > 0 ? `<div class="receipt-row"><span>Discount</span><span>-${Utils.fmt(discount)}</span></div>` : ''}
    <div class="receipt-row receipt-total"><span>TOTAL</span><span>${Utils.fmt(total)}</span></div>
    <div class="receipt-row"><span>Payment (${paymentMethod})</span><span>${Utils.fmt(tendered)}</span></div>
    ${paymentMethod==='Cash'?`<div class="receipt-row"><span>Change</span><span>${Utils.fmt(change)}</span></div>`:''}
    <div class="receipt-footer"><p>Thank you for your purchase!</p><p>Please come again.</p></div>`;
  openModal('receipt-modal');
}

function newTransaction() {
  cart = {};
  document.getElementById('discount-input').value = '';
  renderCart();
  closeModal('receipt-modal');
  renderProducts();
}

// ---- History ----
let recentTransactions = [];
async function openHistoryModal() {
  openModal('history-modal');
  renderHistory();
  try {
    const txns = await DB.getTransactions(userData.branchId);
    recentTransactions = txns.slice(0, 20);
    renderHistory();
  } catch (err) { console.error(err); }
}

function renderHistory() {
  const tbody = document.getElementById('history-table-body');
  if (!tbody) return;
  if (!recentTransactions.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:40px;color:var(--text-3);">No recent transactions.</td></tr>';
    return;
  }
  tbody.innerHTML = recentTransactions.map(t => {
    const isVoided = t.voided === true;
    const status = isVoided ? '<span class="badge badge-danger">VOIDED</span>' : '<span class="badge badge-success">COMPLETED</span>';
    return `
      <tr>
        <td style="font-family:monospace;font-size:.75rem;">${t.refNo}</td>
        <td style="font-size:.78rem;">${Utils.datetime(t.createdAt)}</td>
        <td style="font-weight:700;">${Utils.fmt(t.total)}</td>
        <td>${status}</td>
        <td>
          ${isVoided ? '' : `<button class="btn btn-ghost btn-sm" onclick="openVoidPrompt('${t.id}', '${t.refNo}')" style="color:var(--danger);padding:4px 8px;">Request Void</button>`}
        </td>
      </tr>`;
  }).join('');
}

let activeVoidTxnId = null;
function openVoidPrompt(txnId, refNo) {
  activeVoidTxnId = txnId;
  document.getElementById('void-ref-display').textContent = refNo;
  document.getElementById('void-reason').value = '';
  openModal('void-prompt-modal');
}

async function submitVoidRequest() {
  const reason = document.getElementById('void-reason').value.trim();
  if (!reason) { Utils.toast('Please provide a reason', 'warning'); return; }
  const txn = recentTransactions.find(t => t.id === activeVoidTxnId);
  if (!txn) return;
  
  Utils.loading(true, 'Sending request...');
  try {
    await DB.createVoidRequest({
      txnId: txn.id,
      refNo: txn.refNo,
      branchId: userData.branchId,
      branchName: branchData?.name || '',
      cashierId: userData.id,
      cashierName: userData.name,
      superAdminId: userData.superAdminId,
      total: txn.total,
      reason,
      items: txn.items || []
    });
    closeModal('void-prompt-modal');
    Utils.toast('Void request sent for approval!', 'success');
  } catch (err) {
    Utils.toast('Failed to send request', 'error');
  } finally {
    Utils.loading(false);
  }
}

// ---- Modal helpers ----
function openModal(id) { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

// Init
init();
