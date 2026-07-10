/* ============================================================
   Sales & Revenue Dashboard — application logic
   Data model per row: { date: Date, product, category, region, units, revenue }
   ============================================================ */

const state = {
  rows: [],          // full dataset, currently loaded
  filtered: [],       // after filters applied
  categories: [],
  regions: [],
  activeCategories: new Set(),
  activeRegions: new Set(),
  charts: {}          // Chart.js instances, keyed by canvas id
};

const PALETTE = ['#C9A227', '#6E93A6', '#A6432E', '#8FA88C', '#B98CC4', '#D98A47'];

/* ---------------------- Sample data generator ---------------------- */
function generateSampleData(){
  const products = [
    { name: 'Aurora Desk Lamp',     category: 'Home',        base: 42 },
    { name: 'Voyager Backpack',     category: 'Accessories', base: 68 },
    { name: 'Nimbus Wireless Buds', category: 'Electronics', base: 89 },
    { name: 'Terra Ceramic Mug Set',category: 'Home',        base: 24 },
    { name: 'Fjord Rain Jacket',    category: 'Apparel',     base: 120 },
    { name: 'Pulse Fitness Tracker',category: 'Electronics', base: 95 }
  ];
  const regions = ['North', 'South', 'East', 'West'];
  const rows = [];
  const today = new Date();
  const startDate = new Date(today);
  startDate.setDate(startDate.getDate() - 179); // 180 days of history

  for(let d = 0; d < 180; d++){
    const date = new Date(startDate);
    date.setDate(date.getDate() + d);
    const weekday = date.getDay();
    const weekendBoost = (weekday === 0 || weekday === 6) ? 1.3 : 1.0;
    const monthPhase = 1 + 0.25 * Math.sin((d / 180) * Math.PI * 2); // gentle seasonal wave

    // not every product sells every day — randomize a subset
    const dailyProducts = products.filter(() => Math.random() > 0.35);
    dailyProducts.forEach(p => {
      regions.forEach(region => {
        if(Math.random() > 0.55) return; // sparsity across regions
        const regionFactor = { North: 1.1, South: 0.9, East: 1.0, West: 1.05 }[region];
        const units = Math.max(1, Math.round((Math.random() * 6 + 2) * weekendBoost * monthPhase * regionFactor));
        const price = p.base * (0.95 + Math.random() * 0.15);
        rows.push({
          date,
          product: p.name,
          category: p.category,
          region,
          units,
          revenue: Math.round(units * price * 100) / 100
        });
      });
    });
  }
  return rows;
}

/* ---------------------- CSV import ---------------------- */
function parseCSVFile(file){
  Papa.parse(file, {
    header: true,
    skipEmptyLines: true,
    complete: (results) => {
      const cleaned = results.data.map(r => normalizeRow(r)).filter(Boolean);
      if(cleaned.length === 0){
        alert('No usable rows found. Expected columns: date, product, category, region, units, revenue.');
        return;
      }
      loadDataset(cleaned, `Imported: ${file.name} — ${cleaned.length} rows`);
    },
    error: (err) => alert('Could not parse file: ' + err.message)
  });
}

function normalizeRow(r){
  // tolerate varied header casing/naming
  const get = (keys) => {
    for(const k of keys){
      const found = Object.keys(r).find(rk => rk.trim().toLowerCase() === k);
      if(found && r[found] !== undefined && r[found] !== '') return r[found];
    }
    return undefined;
  };
  const dateRaw = get(['date', 'order date', 'sale date']);
  const product = get(['product', 'product name', 'item']);
  const category = get(['category', 'product category']) || 'Uncategorized';
  const region = get(['region', 'territory']) || 'Unspecified';
  const units = parseFloat(get(['units', 'quantity', 'qty'])) || 0;
  let revenue = parseFloat(get(['revenue', 'sales', 'amount', 'total']));

  if(!dateRaw || !product) return null;
  const date = new Date(dateRaw);
  if(isNaN(date.getTime())) return null;
  if(isNaN(revenue)) revenue = 0;

  return { date, product: String(product), category: String(category), region: String(region), units, revenue };
}

/* ---------------------- Load & init ---------------------- */
function loadDataset(rows, statusText){
  state.rows = rows;
  state.categories = [...new Set(rows.map(r => r.category))].sort();
  state.regions = [...new Set(rows.map(r => r.region))].sort();
  state.activeCategories = new Set(state.categories);
  state.activeRegions = new Set(state.regions);

  document.getElementById('fileStatus').textContent = statusText;
  buildSlicer('categorySlicer', state.categories, state.activeCategories);
  buildSlicer('regionSlicer', state.regions, state.activeRegions);

  const dates = rows.map(r => r.date.getTime());
  const minDate = new Date(Math.min(...dates));
  const maxDate = new Date(Math.max(...dates));
  document.getElementById('startDate').value = toInputDate(minDate);
  document.getElementById('endDate').value = toInputDate(maxDate);

  applyFilters();
}

function toInputDate(d){ return d.toISOString().slice(0,10); }

/* ---------------------- Slicers ---------------------- */
function buildSlicer(containerId, options, activeSet){
  const container = document.getElementById(containerId);
  container.innerHTML = '';
  options.forEach(opt => {
    const chip = document.createElement('button');
    chip.className = 'chip active';
    chip.textContent = opt;
    chip.type = 'button';
    chip.addEventListener('click', () => {
      if(activeSet.has(opt)){ activeSet.delete(opt); chip.classList.remove('active'); }
      else { activeSet.add(opt); chip.classList.add('active'); }
      applyFilters();
    });
    container.appendChild(chip);
  });
}

/* ---------------------- Filtering ---------------------- */
function applyFilters(){
  const startVal = document.getElementById('startDate').value;
  const endVal = document.getElementById('endDate').value;
  const start = startVal ? new Date(startVal) : null;
  const end = endVal ? new Date(endVal) : null;
  if(end) end.setHours(23,59,59,999);

  state.filtered = state.rows.filter(r => {
    if(start && r.date < start) return false;
    if(end && r.date > end) return false;
    if(!state.activeCategories.has(r.category)) return false;
    if(!state.activeRegions.has(r.region)) return false;
    return true;
  });

  renderKPIs();
  renderTrendChart();
  renderCategoryChart();
  renderProductChart();
  renderRegionChart();
  renderTable();
}

/* ---------------------- KPIs ---------------------- */
function renderKPIs(){
  const rows = state.filtered;
  const totalRevenue = rows.reduce((s, r) => s + r.revenue, 0);
  const totalUnits = rows.reduce((s, r) => s + r.units, 0);
  const orders = rows.length;
  const aov = orders ? totalRevenue / orders : 0;

  // top product by revenue
  const byProduct = groupSum(rows, 'product', 'revenue');
  const top = byProduct.length ? byProduct[0] : { key: '—', value: 0 };

  // month-over-month growth: compare last 30 days vs prior 30 days within filtered range
  const sorted = [...rows].sort((a,b) => a.date - b.date);
  let growth = null;
  if(sorted.length){
    const maxDate = sorted[sorted.length - 1].date;
    const cur30 = new Date(maxDate); cur30.setDate(cur30.getDate() - 30);
    const prev60 = new Date(maxDate); prev60.setDate(prev60.getDate() - 60);
    const curSum = rows.filter(r => r.date > cur30 && r.date <= maxDate).reduce((s,r)=>s+r.revenue,0);
    const prevSum = rows.filter(r => r.date > prev60 && r.date <= cur30).reduce((s,r)=>s+r.revenue,0);
    if(prevSum > 0) growth = ((curSum - prevSum) / prevSum) * 100;
  }

  const cards = [
    { label: 'Total Revenue', value: formatCurrency(totalRevenue), delta: growth },
    { label: 'Total Units Sold', value: totalUnits.toLocaleString(), delta: null },
    { label: 'Total Orders', value: orders.toLocaleString(), delta: null },
    { label: 'Avg. Order Value', value: formatCurrency(aov), delta: null },
    { label: 'Top Product', value: top.key, sub: formatCurrency(top.value), delta: null }
  ];

  const container = document.getElementById('kpiRow');
  container.innerHTML = cards.map(c => `
    <div class="kpi-card">
      <p class="kpi-label">${c.label}</p>
      <div class="kpi-value" style="${c.sub ? 'font-size:17px; border-bottom:none; padding-bottom:0; margin-bottom:2px;' : ''}">${c.value}</div>
      ${c.sub ? `<div class="kpi-delta"><span class="kpi-badge" style="background:none;">·</span>${c.sub}</div>` : ''}
      ${c.delta !== null ? `
        <div class="kpi-delta ${c.delta >= 0 ? 'up' : 'down'}">
          <span class="kpi-badge">${c.delta >= 0 ? '▲' : '▼'}</span>
          ${Math.abs(c.delta).toFixed(1)}% vs prior 30d
        </div>` : ''}
    </div>
  `).join('');
}

function formatCurrency(n){
  return '$' + n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

function groupSum(rows, keyField, valField){
  const map = new Map();
  rows.forEach(r => map.set(r[keyField], (map.get(r[keyField]) || 0) + r[valField]));
  return [...map.entries()].map(([key, value]) => ({ key, value })).sort((a,b) => b.value - a.value);
}

/* ---------------------- Charts ---------------------- */
function destroyChart(id){
  if(state.charts[id]){ state.charts[id].destroy(); delete state.charts[id]; }
}

function baseGridOptions(){
  return {
    plugins: { legend: { labels: { color: '#B9C2B3', font: { family: 'IBM Plex Mono', size: 11 } } } },
    scales: {
      x: { ticks: { color: '#B9C2B3', font: { family: 'IBM Plex Mono', size: 10 } }, grid: { color: '#3A4F3F' } },
      y: { ticks: { color: '#B9C2B3', font: { family: 'IBM Plex Mono', size: 10 } }, grid: { color: '#3A4F3F' } }
    }
  };
}

function renderTrendChart(){
  const rows = state.filtered;
  const dayCount = rows.length ? (Math.max(...rows.map(r=>r.date)) - Math.min(...rows.map(r=>r.date))) / 86400000 : 0;
  const useMonthly = dayCount > 62;
  document.getElementById('trendNote').textContent = useMonthly ? 'Monthly totals' : 'Daily totals';

  const map = new Map();
  rows.forEach(r => {
    const key = useMonthly
      ? `${r.date.getFullYear()}-${String(r.date.getMonth()+1).padStart(2,'0')}`
      : toInputDate(r.date);
    map.set(key, (map.get(key) || 0) + r.revenue);
  });
  const labels = [...map.keys()].sort();
  const data = labels.map(l => map.get(l));

  destroyChart('trendChart');
  const ctx = document.getElementById('trendChart');
  state.charts.trendChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Revenue',
        data,
        borderColor: '#C9A227',
        backgroundColor: 'rgba(201,162,39,0.12)',
        fill: true,
        tension: 0.3,
        pointRadius: 2,
        pointBackgroundColor: '#C9A227'
      }]
    },
    options: { ...baseGridOptions(), responsive: true, maintainAspectRatio: true }
  });
}

function renderCategoryChart(){
  const data = groupSum(state.filtered, 'category', 'revenue');
  destroyChart('categoryChart');
  const ctx = document.getElementById('categoryChart');
  state.charts.categoryChart = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: data.map(d => d.key),
      datasets: [{
        data: data.map(d => d.value),
        backgroundColor: PALETTE,
        borderColor: '#1E3226',
        borderWidth: 2
      }]
    },
    options: {
      plugins: { legend: { position: 'bottom', labels: { color: '#B9C2B3', font: { family: 'IBM Plex Mono', size: 11 }, boxWidth: 12 } } },
      cutout: '60%'
    }
  });
}

function renderProductChart(){
  const data = groupSum(state.filtered, 'product', 'revenue').slice(0, 8);
  destroyChart('productChart');
  const ctx = document.getElementById('productChart');
  state.charts.productChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: data.map(d => d.key),
      datasets: [{
        label: 'Revenue',
        data: data.map(d => d.value),
        backgroundColor: '#6E93A6',
        borderRadius: 3
      }]
    },
    options: { ...baseGridOptions(), indexAxis: 'y', plugins: { legend: { display: false } } }
  });
}

function renderRegionChart(){
  const data = groupSum(state.filtered, 'region', 'revenue');
  destroyChart('regionChart');
  const ctx = document.getElementById('regionChart');
  state.charts.regionChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: data.map(d => d.key),
      datasets: [{
        label: 'Revenue',
        data: data.map(d => d.value),
        backgroundColor: '#A6432E',
        borderRadius: 3
      }]
    },
    options: { ...baseGridOptions(), plugins: { legend: { display: false } } }
  });
}

/* ---------------------- Table ---------------------- */
function renderTable(){
  const top = [...state.filtered].sort((a,b) => b.revenue - a.revenue).slice(0, 12);
  const body = document.getElementById('detailBody');
  document.getElementById('tableNote').textContent = `Top ${top.length} rows by revenue, filtered — ${state.filtered.length} total rows match`;
  body.innerHTML = top.map(r => `
    <tr>
      <td>${toInputDate(r.date)}</td>
      <td>${r.product}</td>
      <td>${r.category}</td>
      <td>${r.region}</td>
      <td class="num">${r.units.toLocaleString()}</td>
      <td class="num">${formatCurrency(r.revenue)}</td>
    </tr>
  `).join('');
}

/* ---------------------- Wiring ---------------------- */
document.getElementById('csvInput').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if(file) parseCSVFile(file);
});
document.getElementById('resetSample').addEventListener('click', () => {
  loadDataset(generateSampleData(), 'Showing sample data — 6 products, 180 days');
});
document.getElementById('startDate').addEventListener('change', applyFilters);
document.getElementById('endDate').addEventListener('change', applyFilters);
document.getElementById('clearFilters').addEventListener('click', () => {
  state.activeCategories = new Set(state.categories);
  state.activeRegions = new Set(state.regions);
  buildSlicer('categorySlicer', state.categories, state.activeCategories);
  buildSlicer('regionSlicer', state.regions, state.activeRegions);
  applyFilters();
});

/* ---------------------- Boot ---------------------- */
loadDataset(generateSampleData(), 'Showing sample data — 6 products, 180 days');