// assets/js/pencarian_staff.js
import { supabase } from './supabase.js';

export async function renderPencarianStaff(container, state) {
  // Ambil daftar semua staff
  const { data: masterStaff } = await supabase.from('staff').select('id, nama').order('nama');

  // Tampilan Filter + Modal (modal HARUS di dalam template string)
  container.innerHTML = `
    <div class="dashboard-header">
      <h2 class="page-title">Pencarian Riwayat Staff</h2>
      <p style="color:var(--gray-500); margin-bottom:16px;">Cari tahu di ruangan mana saja staff ini pernah bertugas.</p>
      
      <div class="filter-bar" style="align-items:flex-end; display:flex; flex-wrap:wrap; gap:12px; background:#fff; padding:16px; border-radius:12px; border:1px solid var(--gray-200); margin-bottom:24px;">
        
        <div class="form-group" style="margin:0; flex:2; min-width:250px;">
          <label style="font-size:.75rem;">Pilih Nama Staff</label>
          <select id="filter-staff" class="form-control">
            <option value="">-- Pilih Staff --</option>
            ${(masterStaff || []).map(s => `<option value="${s.id}" data-nama="${s.nama}">${s.nama}</option>`).join('')}
          </select>
        </div>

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
      </div>
    </div>

    <div class="table-card">
      <h3 class="section-title" id="table-title">Riwayat Penempatan Staff</h3>
      <div class="table-responsive">
        <table class="data-table" id="table-riwayat">
          <thead>
            <tr>
              <th style="width: 50px;">No</th>
              <th>Nama Ruangan</th>
              <th style="text-align:center;">Total Shift Masuk</th>
              <th>Tanggal Terakhir Bertugas</th>
            </tr>
          </thead>
          <tbody id="table-body">
            <tr><td colspan="4" style="text-align:center;">Silakan pilih staff dan rentang tanggal.</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- MODAL DETAIL STAFF -->
    <dialog id="modal-detail-staff" class="modal-petugas" style="max-width: 600px;">
      <div class="modal-header">
        <h3 id="modal-staff-title" style="margin:0; color:var(--green-800);">Detail Riwayat</h3>
        <button type="button" id="btn-close-modal-staff" class="modal-close">×</button>
      </div>
      <div class="modal-body-grid" id="modal-staff-content" style="display:block; padding: 20px; max-height: 60vh; overflow-y:auto;">
        <!-- Konten detail akan diisi via JS -->
      </div>
    </dialog>
  `;

  // ===== STATE UNTUK DETAIL =====
  // Simpan data detail per ruangan di scope lokal (tidak pakai window agar tidak bocor)
  let detailStaffData = {};

  // ===== SETUP FLATPICKR =====
  const today = new Date();
  const startOfYear = new Date(today.getFullYear(), 0, 1);

  const fp = flatpickr("#filter-tanggal", {
    mode: "range",
    dateFormat: "Y-m-d",
    defaultDate: [startOfYear, today],
    onChange: function (selectedDates) {
      if (selectedDates.length === 2) loadData();
    }
  });

  document.getElementById('filter-tahun').addEventListener('change', (e) => {
    const year = parseInt(e.target.value);
    fp.setDate([`${year}-01-01`, `${year}-12-31`]);
    loadData();
  });

  document.getElementById('filter-staff').addEventListener('change', loadData);

  // ===== FUNGSI LOAD DATA =====
  async function loadData() {
    const staffId = document.getElementById('filter-staff').value;
    const dates = fp.selectedDates;
    if (!staffId || dates.length !== 2) return;

    const startDate = dates[0].toISOString().split('T')[0];
    const endDate = dates[1].toISOString().split('T')[0];
    const tableBody = document.getElementById('table-body');
    const tableTitle = document.getElementById('table-title');

    const selStaff = document.getElementById('filter-staff');
    const staffName = selStaff.options[selStaff.selectedIndex].getAttribute('data-nama');

    tableTitle.textContent = `Riwayat Penempatan: ${staffName}`;
    tableBody.innerHTML = `<tr><td colspan="4" style="text-align:center;"><div class="spinner spinner-dark"></div> Mencari data...</td></tr>`;

    // Reset detail data setiap kali load baru
    detailStaffData = {};

    // Ambil semua laporan di rentang tanggal (SEMUA RUANGAN)
    // PENTING: sertakan 'shift' di select
    const { data, error } = await supabase.from('laporan')
      .select('ruangan_id, tanggal, shift, petugas_ids, ruangan(nama)')
      .gte('tanggal', startDate)
      .lte('tanggal', endDate)
      .order('tanggal', { ascending: false });

    if (error) {
      tableBody.innerHTML = `<tr><td colspan="4" class="login-error">Gagal memuat: ${error.message}</td></tr>`;
      return;
    }

    const rekap = {};

    // Hanya hitung laporan di mana staffId ada di petugas_ids
    (data || []).forEach(lap => {
      if (lap.petugas_ids && lap.petugas_ids.includes(staffId)) {
        const rName = lap.ruangan?.nama || 'Ruangan Tidak Dikenal';
        if (!rekap[rName]) rekap[rName] = { count: 0, lastDate: lap.tanggal };
        rekap[rName].count++;
        if (lap.tanggal > rekap[rName].lastDate) rekap[rName].lastDate = lap.tanggal;

        // Simpan detail per ruangan
        if (!detailStaffData[rName]) detailStaffData[rName] = [];
        detailStaffData[rName].push({
          tanggal: lap.tanggal,
          shift: lap.shift || '-'
        });
      }
    });

    const resultArray = Object.keys(rekap).map(rName => ({
      ruangan: rName,
      total: rekap[rName].count,
      lastDate: rekap[rName].lastDate
    })).sort((a, b) => b.total - a.total);

    if (resultArray.length === 0) {
      tableBody.innerHTML = `<tr><td colspan="4" style="text-align:center;">Staff ini tidak memiliki catatan shift di rentang tanggal tersebut.</td></tr>`;
      return;
    }

    // Render tabel dengan data attribute (bukan onclick inline) untuk hindari masalah kutip
    let bodyHTML = '';
    resultArray.forEach((st, index) => {
      bodyHTML += `<tr>
        <td>${index + 1}</td>
        <td style="font-weight:bold; color:var(--green-800);">${st.ruangan}</td>
        <td style="text-align:center;">
          <button type="button" class="btn-detail-shift btn-secondary"
                  data-ruangan="${escapeAttr(st.ruangan)}"
                  style="font-size:1rem; padding:4px 12px; background:var(--green-600); color:#fff; border:none; border-radius:16px; cursor:pointer;">
            ${st.total} Shift
          </button>
        </td>
        <td>${new Date(st.lastDate).toLocaleDateString('id-ID')}</td>
      </tr>`;
    });
    tableBody.innerHTML = bodyHTML;

    // Pasang event listener ke semua tombol detail (event delegation)
    tableBody.querySelectorAll('.btn-detail-shift').forEach(btn => {
      btn.addEventListener('click', () => {
        bukaDetailStaff(btn.getAttribute('data-ruangan'));
      });
    });
  }

  // ===== FUNGSI BUKA DETAIL (scope lokal, tidak pakai window) =====
  function bukaDetailStaff(ruanganNama) {
    const dialog = document.getElementById('modal-detail-staff');
    const title = document.getElementById('modal-staff-title');
    const content = document.getElementById('modal-staff-content');

    title.textContent = `Detail Shift: ${ruanganNama}`;

    const detailData = (detailStaffData[ruanganNama] || []).slice();

    // Urutkan dari tanggal terbaru
    detailData.sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal));

    if (detailData.length === 0) {
      content.innerHTML = `<p style="text-align:center; color:var(--gray-500);">Tidak ada detail shift.</p>`;
    } else {
      let html = `<table style="width:100%; border-collapse:collapse; font-size:0.9rem;">
        <thead>
          <tr style="background:var(--green-50); color:var(--green-800); border-bottom:2px solid var(--green-200);">
            <th style="padding:8px; text-align:left;">Tanggal</th>
            <th style="padding:8px; text-align:left;">Shift</th>
          </tr>
        </thead>
        <tbody>`;

      detailData.forEach(d => {
        html += `<tr style="border-bottom:1px solid var(--gray-100);">
          <td style="padding:8px;">${new Date(d.tanggal).toLocaleDateString('id-ID')}</td>
          <td style="padding:8px; text-transform:uppercase; font-weight:bold; color:var(--green-700);">${d.shift}</td>
        </tr>`;
      });

      html += `</tbody></table>`;
      content.innerHTML = html;
    }

    // Fallback: jika showModal tidak didukung, pakai setAttribute
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  // ===== EVENT TUTUP MODAL =====
  // Listener dipasang DI DALAM renderPencarianStaff setelah modal ada di DOM
  const btnClose = document.getElementById('btn-close-modal-staff');
  if (btnClose) {
    btnClose.addEventListener('click', () => {
      const dialog = document.getElementById('modal-detail-staff');
      if (dialog) dialog.close();
    });
  }

  // Tutup modal jika klik area backdrop (opsional, UX lebih baik)
  const modal = document.getElementById('modal-detail-staff');
  if (modal) {
    modal.addEventListener('click', (e) => {
      // Klik di luar konten (backdrop dialog)
      const rect = modal.getBoundingClientRect();
      const isInDialog = (
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom
      );
      if (!isInDialog) modal.close();
    });
  }
}

// Helper: escape atribut HTML agar aman dari karakter kutip / spesial
function escapeAttr(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
