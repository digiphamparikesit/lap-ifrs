// assets/js/dashboard.js
import { supabase } from './supabase.js';
import { getTemplate, getMetricFields, CHART_METRICS } from './templates.js';

let myChart = null;

// ✅ REVISI: DEFAULT_METRICS disesuaikan dengan id field template
const DEFAULT_METRICS = {
  'ibs': 'operasi_elektif',
  'igd': 'resep_terlayani',
  'irin_mat': 'resep_per_shift',
  'irna1': 'resep_per_shift',
  'onkologi': 'jumlah_pasien_kemoterapi',
  'rj': 'total_resep',
  'rj_maternitas': 'total_resep'
};

// ✅ Helper normalisasi: baca nilai dari objek data laporan,
// mendukung id polos maupun ber-prefix 'jumlah_'
function getVal(lap, metricId) {
  if (!lap || !lap.data) return 0;
  let val = lap.data[metricId];
  if (val === undefined) val = lap.data[`jumlah_${metricId}`];
  if (val === undefined && metricId.startsWith('jumlah_')) {
    val = lap.data[metricId.replace('jumlah_', '')];
  }
  const n = parseInt(val);
  return isNaN(n) ? 0 : n;
}

export async function renderDashboard(container, state) {
  const isAdmin = state.profile.role === 'admin';

  const { data: listRuangan } = await supabase.from('ruangan').select('id, nama, template_key').neq('kode', 'ADMIN').order('kode');

  container.innerHTML = `
    <div class="dashboard-header">
      <h2 class="page-title">Dashboard Pelayanan</h2>
      <div class="filter-bar" style="align-items:flex-end; display:flex; flex-wrap:wrap; gap:12px; background:#fff; padding:16px; border-radius:12px; border:1px solid var(--gray-200); margin-bottom:24px;">
        <div class="form-group" style="margin:0; flex:1; min-width:120px;">
          <label style="font-size:.75rem;">Tahun</label>
          <select id="filter-tahun" class="form-control">
            <option value="2026">2026</option>
            <option value="2025">2025</option>
            <option value="2024">2024</option>
            <option value="2023">2023</option>
          </select>
        </div>
        <div class="form-group" style="margin:0; flex:2; min-width:250px;">
          <label style="font-size:.75rem;">Rentang Tanggal</label>
          <input type="text" id="filter-tanggal" class="form-control" placeholder="Pilih rentang..." readonly>
        </div>
        <div style="display:flex; gap:8px;">
          <button id="btn-export-excel" class="btn-secondary" style="padding: 8px 12px;">📊 Excel</button>
          <button id="btn-export-pdf" class="btn-secondary" style="padding: 8px 12px;">📄 PDF</button>
        </div>
      </div>
    </div>

    <div id="charts-grid" style="display:grid; grid-template-columns: repeat(auto-fit, minmax(400px, 1fr)); gap:20px;"></div>

    <!-- Modal Detail Grafik -->
    <dialog id="modal-chart" style="width:90vw; max-width:1200px; padding:20px; border-radius:12px; border:none; box-shadow:0 10px 40px rgba(0,0,0,.2); margin:auto; position:fixed; inset:0; z-index:9999;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
        <h3 id="modal-title" style="margin:0; color:var(--green-800);">Detail Grafik</h3>
        <button id="btn-close-modal" style="background:none; border:none; font-size:24px; cursor:pointer; color:var(--gray-500);">×</button>
      </div>

      <!-- FILTER METRIK (CEKLIS) -->
      <div id="modal-metric-filters" style="background:var(--gray-50); padding:12px; border-radius:8px; margin-bottom:16px; display:flex; flex-wrap:wrap; gap:16px; border:1px solid var(--gray-200);">
        <!-- Diisi via JS -->
      </div>

      <div style="position:relative; height:60vh; width:100%;">
        <canvas id="popupChart"></canvas>
      </div>
    </dialog>
  `;

  const today = new Date();
  const startOfYear = new Date(today.getFullYear(), 0, 1);
  const fp = flatpickr("#filter-tanggal", {
    mode: "range", dateFormat: "Y-m-d", defaultDate: [startOfYear, today],
    onChange: function(selectedDates) { if (selectedDates.length === 2) loadAllData(); }
  });

  document.getElementById('filter-tahun').addEventListener('change', (e) => {
    const year = parseInt(e.target.value);
    fp.setDate([`${year}-01-01`, `${year}-12-31`]);
    loadAllData();
  });

  document.getElementById('btn-close-modal').addEventListener('click', () => {
    document.getElementById('modal-chart').close();
  });

    async function loadAllData() {
    const dates = fp.selectedDates;
    if (dates.length !== 2) return;

    const startDate = dates[0].toISOString().split('T')[0];
    const endDate = dates[1].toISOString().split('T')[0];
    const grid = document.getElementById('charts-grid');

    grid.innerHTML = `<div class="loading-state" style="grid-column:1/-1;"><div class="spinner spinner-dark"></div> Memuat grafik...</div>`;

    let query = supabase.from('laporan').select('ruangan_id, tanggal, data')
      .gte('tanggal', startDate).lte('tanggal', endDate).order('tanggal', { ascending: true });

    if (!isAdmin) query = query.eq('ruangan_id', state.profile.ruangan_id);

    const { data, error } = await query;

    if (error) {
      grid.innerHTML = `<div class="login-error">Gagal memuat data: ${error.message}</div>`;
      return;
    }

    // 1. Render kerangka kartu
    grid.innerHTML = '';
    let ruanganToDraw = isAdmin ? listRuangan : [state.ruangan];

    ruanganToDraw.forEach(r => {
      const boxId = `chart-box-${r.id}`;
      grid.innerHTML += `
        <div class="chart-card" style="cursor:pointer;" onclick="openFullScreen('${r.id}', '${r.nama.replace(/'/g, "\\'")}', '${r.template_key}', '${startDate}', '${endDate}')">
          <h4 style="margin-top:0; color:var(--green-800);">${r.nama}</h4>
          <p id="label-${r.id}" style="font-size:0.8rem; color:var(--gray-500); margin-bottom:8px;">Metrik: Memuat...</p>
          <div style="position:relative; height:200px;"><canvas id="${boxId}"></canvas></div>
        </div>
      `;
    });

    // 2. Gambar Grafik dengan Time Scale
    ruanganToDraw.forEach(r => {
      // Ambil data ruangan ini dan urutkan berdasarkan tanggal asli
      const dataRuangan = data.filter(d => d.ruangan_id === r.id).sort((a,b) => new Date(a.tanggal) - new Date(b.tanggal));
      
      let metricId = DEFAULT_METRICS[r.template_key] || getMetricFields(r.template_key)[0]?.id;
      let metricLabel = getMetricFields(r.template_key).find(m => m.id === metricId)?.label || 'Data';

      // Fallback metricId
      if (dataRuangan.length > 0) {
        const adaData = dataRuangan.some(d => getVal(d, metricId) !== 0 || d.data?.[metricId] !== undefined);
        if (!adaData) {
          const altId = metricId.startsWith('jumlah_') ? metricId.replace('jumlah_', '') : `jumlah_${metricId}`;
          if (dataRuangan.some(d => d.data?.[altId] !== undefined)) metricId = altId;
        }
      }

      document.getElementById(`label-${r.id}`).textContent = `Metrik: ${metricLabel}`;

      // Format data untuk Chart.js Time Scale
      const chartData = dataRuangan.map(d => ({
        x: d.tanggal, // Format YYYY-MM-DD
        y: getVal(d, metricId)
      }));

      const boxId = `chart-box-${r.id}`;
      const canvasEl = document.getElementById(boxId);
      if (!canvasEl) return;

      const ctx = canvasEl.getContext('2d');
      new Chart(ctx, {
        type: 'line',
        data: { 
          datasets: [{ 
            label: metricLabel, 
            data: chartData, 
            borderColor: '#16a34a', 
            backgroundColor: 'rgba(22, 163, 74, 0.1)', 
            borderWidth: 2, 
            fill: true, 
            tension: 0.2,
            pointRadius: 2, 
            pointHoverRadius: 6
          }] 
        },
        options: { 
          responsive: true, 
          maintainAspectRatio: false, 
          plugins: { 
            legend: { display: false },
            tooltip: {
              callbacks: {
                title: (context) => {
                  const date = new Date(context[0].raw.x);
                  return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
                }
              }
            }
          }, 
          scales: { 
            y: { beginAtZero: true, ticks:{font:{size:10}} },
            x: { 
              type: 'time', // Menggunakan time scale agar otomatis mengatur jarak
              time: { 
                unit: (dates[1] - dates[0]) > (1000 * 60 * 60 * 24 * 90) ? 'month' : 'day',
                displayFormats: { month: 'MMM yyyy', day: 'dd MMM' }
              },
              ticks: { font: { size: 10 }, maxRotation: 45, minRotation: 45 }
            } 
          } 
        }
      });
    });
    container.dataset.rawData = JSON.stringify(data);
  }

  // FUNGSI BUKA FULL SCREEN DENGAN FILTER CHECKBOX
  window.openFullScreen = (ruanganId, ruanganNama, templateKey, startDate, endDate) => {
    const dialog = document.getElementById('modal-chart');
    document.getElementById('modal-title').textContent = `Grafik Detail: ${ruanganNama}`;

    // 1. Ambil daftar metrik khusus ruangan ini
    const metrics = CHART_METRICS[templateKey] || getMetricFields(templateKey);
    const filterContainer = document.getElementById('modal-metric-filters');

    // 2. Render Checkbox
    filterContainer.innerHTML = metrics.map((m, i) => `
      <label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-weight:bold; color:var(--green-800);">
        <input type="checkbox" class="metric-cb" value="${m.id}" ${i === 0 ? 'checked' : ''} style="width:18px; height:18px;">
        ${m.label}
      </label>
    `).join('');

    dialog.showModal();

    // 3. Fungsi Menggambar Grafik
    const drawModalChart = (dataLaporan) => {
      // Ambil semua ID metrik yang dicentang
      const checkedMetrics = Array.from(document.querySelectorAll('.metric-cb:checked')).map(cb => cb.value);

      // Jika tidak ada yang dicentang, kosongkan
      if (checkedMetrics.length === 0) {
        if (myChart) myChart.destroy();
        return;
      }

      const labels = [...new Set(dataLaporan.map(d => d.tanggal))].sort();
      const formattedLabels = labels.map(l => new Date(l).toLocaleDateString('id-ID', { day:'2-digit', month:'short'}));

      const colors = ['#16a34a', '#2563eb', '#d97706', '#dc2626', '#7c3aed', '#0891b2'];

      // Buat dataset untuk setiap metrik yang dicentang
      const datasets = checkedMetrics.map((metricId, index) => {
        // ✅ REVISI: pakai getVal untuk normalisasi
        const values = labels.map(tgl => {
          const lap = dataLaporan.find(d => d.tanggal === tgl);
          return getVal(lap, metricId);
        });

        const labelName = metrics.find(m => m.id === metricId)?.label || metricId;

        return {
          label: labelName,
          data: values,
          borderColor: colors[index % colors.length],
          backgroundColor: 'transparent',
          borderWidth: 3,
          tension: 0.3,
          pointRadius: 4,
          pointHoverRadius: 6
        };
      });

      if (myChart) myChart.destroy();
      const ctx = document.getElementById('popupChart').getContext('2d');

      myChart = new Chart(ctx, {
        type: 'line',
        data: { labels: formattedLabels, datasets: datasets },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { display: true, position: 'top' } },
          scales: { y: { beginAtZero: true } }
        }
      });
    };

    // 4. Ambil data dari Supabase lalu gambar
    supabase.from('laporan').select('tanggal, data')
      .eq('ruangan_id', ruanganId)
      .gte('tanggal', startDate).lte('tanggal', endDate)
      .order('tanggal', { ascending: true })
      .then(({ data }) => {
        drawModalChart(data);

        // Pasang event listener untuk setiap checkbox
        document.querySelectorAll('.metric-cb').forEach(cb => {
          cb.addEventListener('change', () => drawModalChart(data));
        });
      });
  };

  await loadAllData();
}
