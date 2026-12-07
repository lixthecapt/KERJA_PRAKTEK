const API_URL = window.NETVISION_API_BASE;
let devices = [], logs = [], checks = [], latencies = [21, 24, 23, 27, 20, 31, 24, 22, 26, 23, 25, 24], losses = [];
const icons = { Internet: '🌐', Router: '📡', Switch: '🔀', 'Access Point': '📶', Server: '🗄️', PC: '🖥️', Laptop: '💻', Printer: '🖨️' };

function time() {
    return new Date().toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function log(msg, kind = 'ok') {
    logs.unshift({ msg, kind, time: time() });
    logs = logs.slice(0, 100);
    renderLogs();
}

function toast(msg) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), 2500);
}

// Navigasi halaman UI NetVision
function navigate(page) {
    document.querySelectorAll('.page').forEach(x => x.classList.toggle('active', x.id === 'page-' + page));
    document.querySelectorAll('.nav').forEach(x => x.classList.toggle('active', x.dataset.page === page));
    
const labels = {
    dashboard: 'Dashboard',
    topology: 'Topologi Jaringan',
    devices: 'Inventaris Perangkat',
    monitoring: 'Monitoring Koneksi',
    alerts: 'Alert & Gangguan',
    reports: 'Laporan',
    audit: 'Audit Log',
    admins: 'Manajemen Administrator',
    settings: 'Pengaturan'
};

    const crumb = document.getElementById('crumb');
    const pageTitle = document.getElementById('pageTitle');
    if (crumb) crumb.textContent = labels[page];
    if (pageTitle) pageTitle.textContent = page === 'dashboard' ? 'Dashboard Overview' : labels[page];
    renderAll();

    if (page === 'admins') {
        fetchAdmins();
    }

    // Memuat Audit Log ketika halaman Audit Log dibuka
    if (page === 'audit') {
    fetchAuditLogs();
    }

    const sidebar = document.getElementById('sidebar');
    if (sidebar) sidebar.classList.remove('open');
}

document.querySelectorAll('.nav').forEach(b => b.addEventListener('click', () => navigate(b.dataset.page)));
const menuBtn = document.getElementById('menuBtn');
if (menuBtn) menuBtn.addEventListener('click', () => document.getElementById('sidebar').classList.toggle('open'));

function statusTag(d) {
    const isOnline = d.status === 'online';
    return `<span class="status ${isOnline ? '' : 'down'}">${isOnline ? 'Online' : 'Offline'}</span>`;
}

function deviceCell(d) {
    return `<div class="device-cell"><span class="device-icon">${Object.prototype.hasOwnProperty.call(icons, d.tipe)
        ? icons[d.tipe]
        : '🔌'}</span><div><b>${esc(d.nama_perangkat)}</b><small>ID: ${d.id}</small></div></div>`;
}

// AMBIL DATA DARI DATABASE MYSQL VIA API FLASK
async function fetchDevicesFromDB() {
    try {
        const res = await fetch(`${API_URL}/devices`, {
            method: 'GET',
            credentials: 'include',
            headers: {
                'Accept': 'application/json'
            }
        });

        const result = await res.json();

        if (res.status === 401) {
            console.warn('Session tidak ditemukan. Silakan login kembali.');
            devices = [];
            renderAll();
            return;
        }

        if (!res.ok) {
            throw new Error(result.message || 'Gagal mengambil data perangkat.');
        }

        if (result.status === 'success') {
            devices = result.data;
            renderAll();
            console.log('Data perangkat berhasil dimuat:', devices);
            if (!monitoringInterval) {
                startAutoMonitoring();
            }
        }

    } catch (err) {
        console.error('Gagal mengambil data perangkat:', err);
    }
}


function renderDashboard() {
    const total = devices.length;

    const up = devices.filter(
        d => d.status === 'online'
    ).length;

    const down = devices.filter(
        d => d.status === 'offline'
    ).length;

    const unknown = devices.filter(
        d => !['online', 'offline'].includes(d.status)
    ).length;

    const onlinePercentage = total
        ? Math.round((up / total) * 100)
        : 0;

    // Statistik perangkat
    const totalEl = document.getElementById('total');
    const onlineEl = document.getElementById('online');
    const offlineEl = document.getElementById('offline');
    const onlinePctEl = document.getElementById('onlinePct');
    const navAlertEl = document.getElementById('navAlert');

    if (totalEl) totalEl.textContent = total;
    if (onlineEl) onlineEl.textContent = up;
    if (offlineEl) offlineEl.textContent = down;

    if (onlinePctEl) {
        onlinePctEl.textContent =
            `${onlinePercentage}% dari total perangkat`;
    }

    if (navAlertEl) {
        navAlertEl.textContent = down;
    }

    // Perangkat terbaru
    const recentDevs = document.getElementById('recentDevices');

    if (recentDevs) {
        recentDevs.innerHTML = devices.slice(0, 5).map(d => `
            <tr>
                <td>${deviceCell(d)}</td>
                <td>${esc(d.ip_address || '—')}</td>
                <td>${statusTag(d)}</td>
            </tr>
        `).join('') || `
            <tr>
                <td colspan="3" class="empty">
                    Belum ada perangkat.
                </td>
            </tr>
        `;
    }

    // Aktivitas terbaru
    const recentLogs = document.getElementById('recentLogs');

    if (recentLogs) {
        recentLogs.innerHTML = logs.slice(0, 5)
            .map(activityHTML)
            .join('') || `
                <div class="empty">
                    Belum ada aktivitas.
                </div>
            `;
    }

    // Ringkasan status perangkat
    const unknownEl = document.getElementById('unknown');

    if (unknownEl) {
        unknownEl.textContent = unknown;
    }
}

function renderTopology() {
    const root = document.getElementById('fullTopology');
    if (!root) return;

    if (!devices.length) {
        root.innerHTML = `
            <div class="empty">
                Belum ada data perangkat di database.
            </div>
        `;
        return;
    }

    const deviceMap = new Map(
        devices.map(d => [String(d.id), d])
    );

    const childrenMap = new Map();

    devices.forEach(d => {
        const parentId = String(d.parent_id ?? '').trim();

        if (parentId && deviceMap.has(parentId)) {
            if (!childrenMap.has(parentId)) {
                childrenMap.set(parentId, []);
            }

            childrenMap.get(parentId).push(d);
        }
    });

    // Urutkan perangkat berdasarkan nama
    childrenMap.forEach(children => {
        children.sort((a, b) =>
            String(a.nama_perangkat).localeCompare(
                String(b.nama_perangkat)
            )
        );
    });

    const visited = new Set();

    function renderNode(d, path = new Set()) {
        const id = String(d.id);

        if (path.has(id) || visited.has(id)) {
            return '';
        }

        visited.add(id);

        const nextPath = new Set(path);
        nextPath.add(id);

        const children = childrenMap.get(id) || [];

        const status = String(d.status || 'unknown').toLowerCase();

        const statusClass =
            status === 'online' ? 'online' :
            status === 'offline' ? 'offline' : 'unknown';

        const statusLabel =
            status === 'online' ? 'ONLINE' :
            status === 'offline' ? 'OFFLINE' : 'UNKNOWN';

        const type = String(d.tipe || '').toLowerCase();

        const icon = icons[d.tipe] || '🔌';

        const location = d.lokasi
            ? esc(d.lokasi)
            : 'Lokasi belum diatur';

        const childHTML = children
            .map(child => renderNode(child, nextPath))
            .join('');

        return `
            <div class="topo-branch">

                <div
                    class="topo-node ${statusClass} ${type}"
                    data-device-id="${esc(id)}"
                    role="button"
                    tabindex="0"
                    onclick="showDeviceDetail(${Number(d.id)})"
                    onkeydown="if(event.key === 'Enter' || event.key === ' ') { event.preventDefault(); showDeviceDetail(${Number(d.id)}); }"
                >
                    <div class="topo-icon">
                        ${icon}
                    </div>

                    <div class="topo-info">
                        <strong>${esc(d.nama_perangkat)}</strong>

                        <span class="topo-ip">
                            ${esc(d.ip_address || 'IP belum diatur')}
                        </span>

                        <span class="topo-location">
                            ${location}
                        </span>
                    </div>

                    <div class="topo-status ${statusClass}">
                        <span></span>
                        ${statusLabel}
                    </div>

                    <div class="topo-type">
                        ${esc(d.tipe || 'Perangkat')}
                    </div>
                </div>

                ${childHTML ? `
                    <div class="topo-connector"></div>

                    <div class="topo-children">
                        ${childHTML}
                    </div>
                ` : ''}

            </div>
        `;
    }

    const mainDevices = devices.filter(d => {
        const parentId = String(d.parent_id ?? '').trim();

        return !parentId || !deviceMap.has(parentId);
    });

    let html = mainDevices
        .map(d => renderNode(d))
        .join('');

    // Menampilkan perangkat yang tidak terjangkau akibat relasi melingkar
    devices.forEach(d => {
        if (!visited.has(String(d.id))) {
            html += renderNode(d);
        }
    });

    root.innerHTML = `
        <div class="topology-canvas">
            <div class="topology-layout">
                ${html}
            </div>
        </div>
    `;
}


function renderDevices() {
    const q = (
        document.getElementById('deviceSearch')?.value || ''
    ).trim().toLowerCase();

    const sf = document.getElementById('statusFilter')?.value || 'all';
    const tf = document.getElementById('typeFilter')?.value || 'all';

    const list = devices.filter(d => {
        const searchable = [
            d.nama_perangkat || '',
            d.ip_address || '',
            d.lokasi || '',
            d.tipe || ''
        ].join(' ').toLowerCase();

        const matchSearch = searchable.includes(q);
        const matchStatus = sf === 'all' || d.status === sf;
        const matchType = tf === 'all' || d.tipe === tf;

        return matchSearch && matchStatus && matchType;
    });

    const rows = document.getElementById('deviceRows');

    if (rows) {
        if (!list.length) {
            rows.innerHTML = `
                <tr>
                    <td colspan="7" class="inventory-empty">
                        <div class="inventory-empty-icon">⌕</div>
                        <strong>Perangkat tidak ditemukan</strong>
                        <span>Coba ubah kata kunci atau filter pencarian.</span>
                    </td>
                </tr>
            `;
        } else {
            rows.innerHTML = list.map(d => {
                const parent = devices.find(
                    p => String(p.id) === String(d.parent_id)
                );

                const parentName = parent
                    ? parent.nama_perangkat
                    : (d.parent_id
                        ? 'Perangkat tidak ditemukan'
                        : 'Perangkat utama');

                const status = ['online', 'offline', 'unknown']
                    .includes(d.status)
                    ? d.status
                    : 'unknown';

                return `
                    <tr>
                        <td>${deviceCell(d)}</td>
                        <td>
                            <span class="device-type">
                                ${esc(d.tipe || 'Lainnya')}
                            </span>
                        </td>
                        <td>
                            <span class="device-ip">
                                ${esc(d.ip_address || '—')}
                            </span>
                        </td>
                        <td>${esc(d.lokasi || 'Belum ditentukan')}</td>
                        <td>${statusTag({ ...d, status })}</td>
                        <td>
                            <span class="device-parent">
                                ${esc(parentName)}
                            </span>
                        </td>
                        <td>
                            <div class="table-actions">
                                <button class="action-edit"
                                    onclick="editDevice(${Number(d.id)})">
                                    Edit
                                </button>
                                <button class="action-status"
                                    onclick="toggleDeviceStatus(${Number(d.id)}, '${status}')">
                                    Status
                                </button>
                                <button class="action-delete"
                                    onclick="deleteDevice(${Number(d.id)})">
                                    Hapus
                                </button>
                            </div>
                        </td>
                    </tr>
                `;
            }).join('');
        }
    }

    const emptyEl = document.getElementById('deviceEmpty');
    if (emptyEl) {
        emptyEl.hidden = list.length > 0;
    }

    const countEl = document.getElementById('deviceCount');
    if (countEl) {
        countEl.textContent = `${list.length} dari ${devices.length} perangkat`;
    }
}

function activityHTML(l) {
    return `<div class="activity"><span class="activity-icon ${l.kind === 'warn' ? 'warn' : ''}">${l.kind === 'warn' ? '⚠' : '✓'}</span><div><b>${esc(l.msg)}</b><small>${esc(l.time)}</small></div></div>`;
}

function renderLogs() {
    const allLogs = document.getElementById('allLogs');
    if (allLogs) allLogs.innerHTML = logs.map(activityHTML).join('') || '<div class="empty">Belum ada log aktivitas.</div>';
    const downDevs = devices.filter(d => d.status === 'offline');
    const alertChip = document.getElementById('alertChip');
    const alertList = document.getElementById('alertList');
    if (alertChip) alertChip.textContent = downDevs.length + ' alert';
    if (alertList) {
        alertList.innerHTML = downDevs.map(d => `<div class="activity"><span class="activity-icon warn">⚑</span><div><b>${esc(d.nama_perangkat)} terdeteksi offline</b><small>${esc(d.ip_address)} · ${esc(d.lokasi || 'Lokasi belum diatur')}</small></div></div>`).join('') || '<div class="empty">Tidak ada alert aktif.</div>';
    }
}


function renderMonitorChart() {
    const chart = document.getElementById('monitorChart');
    if (!chart) return;

    // Ambil 12 data latency MikroTik terakhir
    const data = checks
        .filter(item =>
            item.ip_address === '192.168.10.1' &&
            item.latency_ms !== null &&
            item.latency_ms !== undefined &&
            item.latency_ms !== '' &&
            Number.isFinite(Number(item.latency_ms))
        )
        .slice(0, 12)
        .reverse();

    if (!data.length) {
        chart.innerHTML = `
            <div class="chart-empty">
                <strong>Belum ada data latency</strong>
                <small>Grafik akan muncul setelah monitoring berhasil.</small>
            </div>
        `;
        return;
    }

    const values = data.map(item => Number(item.latency_ms));

    const width = 720;
    const height = 280;
    const left = 55;
    const right = 20;
    const top = 30;
    const bottom = 50;

    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;

    const maxValue = Math.max(...values, 10);
    const chartMax = Math.ceil(maxValue * 1.2);

    const getX = index =>
        left + (
            values.length === 1
                ? plotWidth / 2
                : index * plotWidth / (values.length - 1)
        );

    const getY = value =>
        top + plotHeight - (value / chartMax) * plotHeight;

    const points = values.map((value, index) =>
        `${getX(index)},${getY(value)}`
    ).join(' ');

    const grid = [0, 1, 2, 3, 4].map(i => {
        const y = top + plotHeight * i / 4;
        const value = chartMax - chartMax * i / 4;

        return `
            <line
                x1="${left}" y1="${y}"
                x2="${width - right}" y2="${y}"
                stroke="rgba(148,163,184,0.2)"
                stroke-dasharray="4 5"
            />
            <text
                x="${left - 10}" y="${y + 4}"
                text-anchor="end"
                fill="#8293a8"
                font-size="11"
            >${value.toFixed(1)}</text>
        `;
    }).join('');

    const dots = values.map((value, index) => `
        <circle
            cx="${getX(index)}"
            cy="${getY(value)}"
            r="5"
            fill="#35d49a"
            stroke="#0b1220"
            stroke-width="2"
        />
    `).join('');

    const labels = data.map((item, index) => {
        const rawTime = item.checked_at || '';
        const date = new Date(rawTime);

        const time = Number.isNaN(date.getTime())
            ? String(rawTime).slice(-8)
            : date.toLocaleTimeString('id-ID', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            });

        return `
            <text
                x="${getX(index)}"
                y="${height - 15}"
                text-anchor="middle"
                fill="#8293a8"
                font-size="10"
            >${esc(time)}</text>
        `;
    }).join('');

    const average =
        values.reduce((sum, value) => sum + value, 0) / values.length;

    chart.innerHTML = `
        <div class="latency-chart-wrap">
            <div class="latency-chart-summary">
                <span>MikroTik · 192.168.10.1</span>
                <strong>${values[values.length - 1].toFixed(2)} ms</strong>
            </div>

            <div class="chart-average">
                Rata-rata ${average.toFixed(2)} ms
                · ${values.length} pengukuran
            </div>

            <svg
                viewBox="0 0 ${width} ${height}"
                width="100%"
                role="img"
                aria-label="Grafik latency MikroTik"
            >
                ${grid}

                <polyline
                    points="${points}"
                    fill="none"
                    stroke="#35d49a"
                    stroke-width="3"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                />

                ${dots}
                ${labels}
            </svg>
        </div>
    `;
}


function renderMonitoring() {
    // Pastikan data tersedia
    const monitoringChecks = Array.isArray(checks) ? checks : [];

    // ==========================================
    // 1. RIWAYAT KHUSUS MIKROTIK
    // ==========================================
    const routerHistory = monitoringChecks.filter(
        item => item.ip_address === '192.168.10.1'
    );

    const historyData = routerHistory.filter(item => {
        const latency = item.latency_ms;
        const loss = item.packet_loss;

        return (
            latency !== null &&
            latency !== undefined &&
            Number.isFinite(Number(latency)) &&
            loss !== null &&
            loss !== undefined &&
            Number.isFinite(Number(loss))
        );
    });

    const latest = routerHistory[0] || null;

    // ==========================================
    // 2. STATISTIK MONITORING
    // ==========================================
    const avgLatency = historyData.length
        ? historyData.reduce(
            (sum, item) => sum + Number(item.latency_ms), 0
        ) / historyData.length
        : null;

    const avgLoss = historyData.length
        ? historyData.reduce(
            (sum, item) => sum + Number(item.packet_loss), 0
        ) / historyData.length
        : null;

    const latencyEl = document.getElementById('monLatency');
    const lossEl = document.getElementById('monLoss');

    if (latencyEl) {
        latencyEl.textContent = avgLatency === null
            ? '—'
            : `${avgLatency.toFixed(2)} ms`;
    }

    if (lossEl) {
        lossEl.textContent = avgLoss === null
            ? '—'
            : `${avgLoss.toFixed(2)}%`;
    }

    
    // ==========================================
    // 3. STATUS DAN DETAIL GATEWAY MIKROTIK
    // ==========================================

    const gatewayEl = document.getElementById('gatewayState');
    const gatewayLatency = document.getElementById('gatewayLatency');
    const gatewayPacketLoss = document.getElementById('gatewayPacketLoss');
    const gatewayLastCheck = document.getElementById('gatewayLastCheck');

    // Ambil pemeriksaan MikroTik terbaru secara langsung
    const gatewayLatest = monitoringChecks.find(
        item => item.ip_address === '192.168.10.1'
    );

    const gateway = devices.find(
        item => item.ip_address === '192.168.10.1'
    );

    const gatewayStatus =
        gatewayLatest?.status || gateway?.status || 'unknown';

    // Status gateway
    if (gatewayEl) {
        if (gatewayStatus === 'online') {
            gatewayEl.textContent = 'ONLINE';
            gatewayEl.className = 'green online';
        } else if (gatewayStatus === 'offline') {
            gatewayEl.textContent = 'OFFLINE';
            gatewayEl.className = 'offline';
        } else {
            gatewayEl.textContent = 'TIDAK DIKETAHUI';
            gatewayEl.className = 'unknown';
        }
    }

    // Latency terbaru
    if (gatewayLatency) {
        const latency = gatewayLatest?.latency_ms;

        gatewayLatency.textContent =
            latency !== null &&
            latency !== undefined &&
            Number.isFinite(Number(latency))
                ? `${Number(latency).toFixed(2)} ms`
                : '— ms';
    }

    // Packet loss terbaru
    if (gatewayPacketLoss) {
        const loss = gatewayLatest?.packet_loss;

        gatewayPacketLoss.textContent =
            loss !== null &&
            loss !== undefined &&
            Number.isFinite(Number(loss))
                ? `${Number(loss).toFixed(2)}%`
                : '—%';
    }

    // Waktu pemeriksaan terakhir
    if (gatewayLastCheck) {
        gatewayLastCheck.textContent = gatewayLatest?.checked_at
            ? new Date(gatewayLatest.checked_at).toLocaleTimeString('id-ID')
            : 'Belum tersedia';
    }

    // ==========================================
    // 4. TABEL RIWAYAT MIKROTIK
    // ==========================================
    const checkRows = document.getElementById('checkRows');

    if (checkRows) {
        const history = routerHistory.slice(0, 20);

        if (!history.length) {
            checkRows.innerHTML = `
                <tr>
                    <td colspan="4" class="monitor-empty">
                        <strong>Belum ada data monitoring MikroTik</strong>
                        <span>Riwayat akan muncul setelah monitoring berjalan.</span>
                    </td>
                </tr>
            `;
        } else {
            checkRows.innerHTML = history.map(item => {
                const latency = item.latency_ms;
                const loss = item.packet_loss;

                const latencyValid =
                    latency !== null &&
                    latency !== undefined &&
                    Number.isFinite(Number(latency));

                const lossValid =
                    loss !== null &&
                    loss !== undefined &&
                    Number.isFinite(Number(loss));

                let condition = 'Tidak diketahui';
                let conditionClass = 'unknown';

                if (
                    item.status === 'offline' ||
                    (lossValid && Number(loss) >= 100)
                ) {
                    condition = 'Offline';
                    conditionClass = 'offline';
                } else if (
                    item.status === 'online' &&
                    latencyValid &&
                    lossValid
                ) {
                    if (
                        Number(loss) >= 5 ||
                        Number(latency) >= 200
                    ) {
                        condition = 'Gangguan';
                        conditionClass = 'warning';
                    } else {
                        condition = 'Normal';
                        conditionClass = 'normal';
                    }
                }

                const date = item.checked_at
                    ? new Date(item.checked_at).toLocaleString('id-ID')
                    : '—';

                return `
                    <tr>
                        <td>${esc(date)}</td>
                        <td>${latencyValid ? Number(latency).toFixed(2) + ' ms' : '—'}</td>
                        <td>${lossValid ? Number(loss).toFixed(2) + '%' : '—'}</td>
                        <td>
                            <span class="monitor-condition ${conditionClass}">
                                <span class="condition-dot"></span>
                                ${condition}
                            </span>
                        </td>
                    </tr>
                `;
            }).join('');
        }
    }

    // ==========================================
    // 5. TABEL RIWAYAT SELURUH PERANGKAT
    // ==========================================
    const tbody = document.getElementById('monitoringHistoryRows');

    if (tbody) {
        if (!monitoringChecks.length) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="6">Belum ada riwayat monitoring.</td>
                </tr>
            `;
        } else {
            tbody.innerHTML = monitoringChecks.map(item => {
                const waktu = item.checked_at
                    ? new Date(item.checked_at).toLocaleString('id-ID')
                    : '-';

                const status = item.status === 'online'
                    ? '<span class="status online">Online</span>'
                    : '<span class="status offline">Offline</span>';

                const latency = item.latency_ms !== null &&
                    item.latency_ms !== undefined
                    ? `${Number(item.latency_ms).toFixed(2)} ms`
                    : '-';

                const packetLoss = item.packet_loss !== null &&
                    item.packet_loss !== undefined
                    ? `${Number(item.packet_loss).toFixed(2)}%`
                    : '-';

                return `
                    <tr>
                        <td>${esc(waktu)}</td>
                        <td>${esc(item.nama_perangkat || '-')}</td>
                        <td>${esc(item.ip_address || '-')}</td>
                        <td>${status}</td>
                        <td>${latency}</td>
                        <td>${packetLoss}</td>
                    </tr>
                `;
            }).join('');
        }
    }

    // ==========================================
    // 6. KARTU KUALITAS KONEKSI DASHBOARD
    // ==========================================
    const lastLatency = document.getElementById('lastLatency');
    const packetLossEl = document.getElementById('packetLoss');
    const monitoringCount = document.getElementById('monitoringCount');

    if (lastLatency) {
        const latency = latest?.latency_ms;

        lastLatency.textContent =
            latency !== null &&
            latency !== undefined &&
            Number.isFinite(Number(latency))
                ? `${Number(latency).toFixed(2)} ms`
                : 'Tidak tersedia';
    }

    if (packetLossEl) {
        const loss = latest?.packet_loss;

        packetLossEl.textContent =
            loss !== null &&
            loss !== undefined &&
            Number.isFinite(Number(loss))
                ? `${Number(loss).toFixed(2)}%`
                : 'Tidak tersedia';
    }

    if (monitoringCount) {
        monitoringCount.textContent =
            `${routerHistory.length} pemeriksaan MikroTik`;
    }

    // ==========================================
    // 7. UPTIME SELURUH PERANGKAT
    // ==========================================
    const latestByDevice = new Map();

    monitoringChecks.forEach(item => {
        const deviceId = String(item.device_id);

        if (!latestByDevice.has(deviceId)) {
            latestByDevice.set(deviceId, item);
        }
    });

    const latestChecks = Array.from(latestByDevice.values());

    const totalDevices = latestChecks.length;

    const onlineDevices = latestChecks.filter(
        item => item.status === 'online'
    ).length;

    const uptimePercentage = totalDevices > 0
        ? (onlineDevices / totalDevices) * 100
        : 0;

    const uptimeElement = document.getElementById('uptime');
    const uptimeDescription = document.getElementById('uptimeDescription');

    if (uptimeElement) {
        uptimeElement.textContent = totalDevices > 0
            ? `${uptimePercentage.toFixed(1)}%`
            : '—%';
    }

    if (uptimeDescription) {
        uptimeDescription.textContent =
            `${onlineDevices} dari ${totalDevices} perangkat online`;
    }

    // ==========================================
    // 8. PERBARUI KEDUA GRAFIK
    // ==========================================
    renderMonitorChart();
    renderLatencyChart();
            }


function renderReports() {
    const up = devices.filter(d => d.status === 'online').length;
    if (document.getElementById('repTotal')) document.getElementById('repTotal').textContent = devices.length;
    if (document.getElementById('repOnline')) document.getElementById('repOnline').textContent = up;
    if (document.getElementById('repOffline')) document.getElementById('repOffline').textContent = devices.length - up;
    if (document.getElementById('reportDate')) document.getElementById('reportDate').textContent = new Date().toLocaleDateString('id-ID');
    
    const repRows = document.getElementById('reportRows');
    if (repRows) {
        repRows.innerHTML = devices.map(d => `<tr><td>${esc(d.nama_perangkat)}</td><td>${esc(d.tipe)}</td><td>${esc(d.ip_address)}</td><td>${esc(d.lokasi || '—')}</td><td>${statusTag(d)}</td></tr>`).join('');
    }
}

function renderAll() {
    renderDashboard();
    renderMiniTopology();
    renderTopology();
    renderDevices();
    renderLogs();
    renderMonitoring();
    renderReports();
}

// MODAL TAMBAH / EDIT PERANGKAT
function openDeviceModal(id = '') {
    const d = devices.find(x => String(x.id) === String(id));
    const form = document.getElementById('deviceForm');

    if (form) form.reset();

    const editIdEl = document.getElementById('editId');
    const modalTitle = document.getElementById('modalTitle');

    if (editIdEl) editIdEl.value = id;
    if (modalTitle) {
        modalTitle.textContent = d ? 'Edit Perangkat' : 'Tambah Perangkat';
    }

    // Isi daftar perangkat untuk pilihan "Terhubung ke"
    const parentSelect = document.getElementById('fParent');

    if (parentSelect) {
        parentSelect.innerHTML = '<option value="">Tidak ditentukan</option>';

        devices.forEach(device => {
            // Perangkat tidak boleh terhubung ke dirinya sendiri
            if (d && String(device.id) === String(d.id)) return;

            const option = document.createElement('option');
            option.value = device.id;
            option.textContent = `${device.nama_perangkat} (${device.ip_address})`;
            parentSelect.appendChild(option);
        });
    }

    // Isi data saat mode edit
    if (d) {
        document.getElementById('fName').value = d.nama_perangkat || '';
        document.getElementById('fType').value = d.tipe || 'Router';
        document.getElementById('fIP').value = d.ip_address || '';
        document.getElementById('fLocation').value = d.lokasi || '';
        document.getElementById('fStatus').value = d.status || 'unknown';

        if (parentSelect) {
            parentSelect.value = d.parent_id || '';
        }

        document.getElementById('fNote').value = d.catatan || '';
    }

    const modalBack = document.getElementById('modalBack');
    if (modalBack) modalBack.classList.add('show');
}

// MEMBUKA MODAL EDIT PERANGKAT
function editDevice(id) {
    openDeviceModal(id);
}

// Alias fungsi modal tambah/edit agar sinkron dengan HTML Anda
function openDeviceManagerModal(id = '') {
    openDeviceModal(id);
}

// SUBMIT FORM TAMBAH / EDIT PERANGKAT KE MYSQL
const deviceForm = document.getElementById('deviceForm');

let deviceFormSubmitting = false;

if (deviceForm) {
    deviceForm.addEventListener('submit', async e => {
        e.preventDefault();

        if (deviceFormSubmitting) return;

        deviceFormSubmitting = true;

        const submitButton = deviceForm.querySelector(
            'button[type="submit"]'
        );

        if (submitButton) {
            submitButton.disabled = true;
            submitButton.textContent = 'Menyimpan...';
        }

        const id = document.getElementById('editId').value;

        const payload = {
            nama_perangkat: document.getElementById('fName').value.trim(),
            tipe: document.getElementById('fType').value,
            ip_address: document.getElementById('fIP').value.trim(),
            lokasi: document.getElementById('fLocation').value.trim(),
            status: document.getElementById('fStatus').value,
            parent_id: document.getElementById('fParent').value || null,
            catatan: document.getElementById('fNote').value.trim()
        };

        try {
            let url = `${API_URL}/devices`;
            let method = 'POST';

            if (id) {
                url = `${API_URL}/devices/${id}`;
                method = 'PUT';
            }

            const res = await fetch(url, {
                method: method,
                credentials: 'include',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                },
                body: JSON.stringify(payload)
            });

            const result = await res.json();

            if (res.ok && result.status === 'success') {
                toast(result.message || 'Perangkat berhasil disimpan.');
                closeModal();

                await fetchDevicesFromDB();

                log(`Perangkat ${payload.nama_perangkat} berhasil disimpan.`);
            } else {
                console.error('Gagal menyimpan:', res.status, result);
                toast('Gagal: ' + (result.message || 'Periksa data perangkat.'));
            }

        } catch (err) {
            console.error('Kesalahan jaringan:', err);
            toast('Gagal terhubung ke server.');
        } finally {
            deviceFormSubmitting = false;

            if (submitButton) {
                submitButton.disabled = false;
                submitButton.textContent = 'Simpan Perangkat';
            }
        }
    });
}


// UBAH STATUS PERANGKAT LANGSUNG KE MYSQL
async function toggleDeviceStatus(id, currentStatus) {
    const newStatus = currentStatus === 'online' ? 'offline' : 'online';

    try {
        const res = await fetch(`${API_URL}/devices/${id}/status`, {
            method: 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify({
                status: newStatus
            })
        });

        const result = await res.json();

        if (res.ok && result.status === 'success') {
            toast('Status berhasil diperbarui menjadi ' + newStatus + '.');
            await fetchDevicesFromDB();
            log(`Status perangkat ID ${id} berubah menjadi ${newStatus}.`);
        } else {
            console.error('Gagal mengubah status:', res.status, result);
            toast(result.message || 'Gagal mengubah status.');
        }

    } catch (err) {
        console.error('Kesalahan ubah status:', err);
        toast('Kesalahan koneksi ke server.');
    }
}


// HAPUS PERANGKAT DARI DATABASE MYSQL
async function deleteDevice(id) {
    if (!confirm('Hapus perangkat dari database?')) return;

    try {
        const res = await fetch(`${API_URL}/devices/${id}`, {
            method: 'DELETE',
            credentials: 'include'
        });

        const result = await res.json();

        if (res.ok && result.status === 'success') {
            toast('Perangkat berhasil dihapus.');
            await fetchDevicesFromDB();
            log('Perangkat dihapus dari database.', 'warn');
        } else {
            console.error('Gagal menghapus:', res.status, result);
            toast(result.message || 'Gagal menghapus perangkat.');
        }
    } catch (err) {
        console.error(err);
        toast('Kesalahan koneksi.');
    }
}

// Event listener pendukung UI lainnya
const searchInput = document.getElementById('deviceSearch');
if (searchInput) searchInput.addEventListener('input', renderDevices);
const statusFilter = document.getElementById('statusFilter');
if (statusFilter) statusFilter.addEventListener('change', renderDevices);
const typeFilter = document.getElementById('typeFilter');
if (typeFilter) typeFilter.addEventListener('change', renderDevices);

const modalBack = document.getElementById('modalBack');
if (modalBack) {
    modalBack.addEventListener('click', e => {
        if (e.target.id === 'modalBack') closeModal();
    });
}

document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeModal();
});

// Jalankan pengambilan data pertama kali saat halaman dimuat
fetchDevicesFromDB();

// LOGOUT ADMIN
const logoutBtn = document.getElementById('logoutBtn');

if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
        if (!confirm('Apakah Anda yakin ingin logout?')) return;

        try {
            const res = await fetch(`${API_URL}/logout`, {
                method: 'POST',
                credentials: 'include',
                headers: {
                    'Accept': 'application/json'
                }
            });

            const result = await res.json();

            if (res.ok) {
                window.location.replace('login.html');
            } else {
                toast(result.message || 'Logout gagal.');
            }
        } catch (error) {
            console.error('Logout error:', error);
            toast('Tidak dapat terhubung ke server.');
        }
    });
}


// JAM DIGITAL REAL-TIME
function updateClock() {
    const now = new Date();

    const clockEl = document.getElementById('clock');
    const dateEl = document.getElementById('date');

    if (clockEl) {
        clockEl.textContent = now.toLocaleTimeString('id-ID', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
        });
    }

    if (dateEl) {
        dateEl.textContent = now.toLocaleDateString('id-ID', {
            weekday: 'long',
            day: '2-digit',
            month: 'long',
            year: 'numeric'
        });
    }
}

// Jalankan langsung dan perbarui setiap detik
updateClock();
setInterval(updateClock, 1000);



async function runCheck(silent = false) {
    const button = document.querySelector(
        'button[onclick="runCheck()"]'
    );

    if (!silent && button) {
        button.disabled = true;
        button.textContent = '⏳ Memeriksa jaringan...';
    }

    try {
        const response = await fetch(`${API_URL}/monitoring/check`, {
            method: 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json'
            }
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(
                result.message || result.error || 'Monitoring gagal.'
            );
        }

        // Ambil ulang data perangkat dan riwayat database
        await fetchDevicesFromDB();
        await fetchMonitoringHistory();

        // Perbarui tampilan monitoring dan dashboard
        if (typeof renderMonitoring === 'function') {
            renderMonitoring();
        }

        if (typeof renderDashboard === 'function') {
            renderDashboard();
        }

        console.log('Hasil pemeriksaan jaringan:', {
            total: result.total,
            online: result.online,
            offline: result.offline,
            unknown: result.unknown,
            saved_history: result.saved_history
        });

        if (!silent) {
            alert(
                `Pemeriksaan jaringan selesai!\n\n` +
                `Total perangkat: ${result.total}\n` +
                `Online: ${result.online}\n` +
                `Offline: ${result.offline}\n` +
                `Tidak diketahui: ${result.unknown}\n` +
                `Riwayat tersimpan: ${result.saved_history}`
            );
        }

        return result;

    } catch (error) {
        console.error('Monitoring error:', error);

        if (!silent) {
            alert(
                'Gagal melakukan pemeriksaan jaringan: ' +
                error.message
            );
        }

        // Teruskan error agar runAutoMonitoring mengetahui kegagalan
        throw error;

    } finally {
        if (!silent && button) {
            button.disabled = false;
            button.textContent = '↻ Periksa jaringan';
        }
    }
}

async function fetchMonitoringHistory() {
    try {
        const response = await fetch(`${API_URL}/monitoring/history`, {
            method: 'GET',
            credentials: 'include'
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message || 'Gagal mengambil riwayat monitoring.');
        }

        checks = result.data || [];

        console.log('Riwayat monitoring dari database:', checks);
        console.log('Contoh data monitoring:', checks[0]);
        console.log('Nama perangkat:', checks[0]?.nama_perangkat);
        console.log('IP Address:', checks[0]?.ip_address);
        console.log('Status:', checks[0]?.status);
        console.log('Latency:', checks[0]?.latency_ms);
        console.log('Packet Loss:', checks[0]?.packet_loss);
        console.log('Waktu:', checks[0]?.checked_at);

        if (typeof renderMonitoring === 'function') {
            renderMonitoring();
        }

        if (typeof renderDashboard === 'function') {
            renderDashboard();
        }

        return checks;

    } catch (error) {
        console.error('Monitoring history error:', error);
        return [];
    }
}


function renderLatencyChart() {
    const chart = document.getElementById('latencyChart');
    if (!chart) return;

    // Ambil data khusus Router MikroTik
    const validData = checks
        .filter(item => {
            const latency = item.latency_ms ?? item.latency;

            return (
                item.ip_address === '192.168.10.1' &&
                latency !== null &&
                latency !== undefined &&
                latency !== '' &&
                Number.isFinite(Number(latency)) &&
                Number(latency) >= 0
            );
        })
        .slice(0, 12)
        .reverse();

    if (!validData.length) {
        chart.innerHTML = `
            <div class="chart-empty">
                <span>◷</span>
                <strong>Belum ada data latency MikroTik</strong>
                <small>Grafik muncul setelah monitoring berhasil.</small>
            </div>
        `;
        return;
    }

    const values = validData.map(item =>
        Number(item.latency_ms ?? item.latency)
    );

    // Skala grafik dengan batas minimal
    const maxValue = Math.max(...values, 10);
    const chartMax = Math.ceil(maxValue * 1.2);

    // Ukuran SVG
    const width = 720;
    const height = 260;
    const left = 55;
    const right = 25;
    const top = 25;
    const bottom = 55;

    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;

    const getX = index => left + (
        values.length === 1
            ? plotWidth / 2
            : index * plotWidth / (values.length - 1)
    );

    const getY = value =>
        top + plotHeight -
        (value / chartMax) * plotHeight;

    const points = values.map((value, index) =>
        `${getX(index)},${getY(value)}`
    ).join(' ');

    // Garis bantu dan angka sumbu Y
    const gridLines = [0, 1, 2, 3, 4].map(i => {
        const value = chartMax - (chartMax * i / 4);
        const y = top + (plotHeight * i / 4);

        return `
            <line
                x1="${left}"
                y1="${y}"
                x2="${width - right}"
                y2="${y}"
                stroke="rgba(148,163,184,0.15)"
                stroke-dasharray="4 5"
            />

            <text
                x="${left - 10}"
                y="${y + 4}"
                text-anchor="end"
                fill="#8293a8"
                font-size="11"
            >${value.toFixed(1)}</text>
        `;
    }).join('');

    // Area bawah garis grafik
    const firstX = getX(0);
    const lastX = getX(values.length - 1);

    const areaPoints =
        `${firstX},${top + plotHeight} ${points} ${lastX},${top + plotHeight}`;

    // Titik latency
    const linePoints = values.map((value, index) => `
        <circle
            cx="${getX(index)}"
            cy="${getY(value)}"
            r="4"
            fill="#35d49a"
            stroke="#0b1220"
            stroke-width="2"
        />
    `).join('');

    // Label waktu: batasi jumlah label agar tidak bertumpuk
    const labelIndexes = values.length <= 6
        ? values.map((_, index) => index)
        : [0, 3, 6, 9, values.length - 1]
            .filter((value, index, array) =>
                array.indexOf(value) === index &&
                value < values.length
            );

    const labels = labelIndexes.map(index => {
        const item = validData[index];
        const rawTime = item.checked_at || item.time || '';
        const date = new Date(rawTime);

        const time = Number.isNaN(date.getTime())
            ? String(rawTime).slice(-8)
            : date.toLocaleTimeString('id-ID', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            });

        return `
            <text
                x="${getX(index)}"
                y="${height - 18}"
                text-anchor="middle"
                fill="#8293a8"
                font-size="10"
            >${esc(time)}</text>
        `;
    }).join('');

    // Rata-rata latency
    const average =
        values.reduce((sum, value) => sum + value, 0) /
        values.length;

    // Tampilkan grafik
    chart.innerHTML = `
        <div class="latency-chart-wrap">

            <div class="latency-chart-summary">
                <span>Latency MikroTik · 192.168.10.1</span>
                <strong>
                    ${values[values.length - 1].toFixed(2)} ms
                </strong>
            </div>

            <div class="chart-average">
                Rata-rata: ${average.toFixed(2)} ms
                · ${values.length} pengukuran
            </div>

            <div class="latency-svg-container">
                <svg
                    viewBox="0 0 ${width} ${height}"
                    preserveAspectRatio="xMidYMid meet"
                    role="img"
                    aria-label="Grafik latency MikroTik berdasarkan riwayat monitoring"
                >
                    ${gridLines}

                    <polygon
                        points="${areaPoints}"
                        fill="rgba(53,212,154,0.10)"
                    />

                    <polyline
                        points="${points}"
                        fill="none"
                        stroke="#35d49a"
                        stroke-width="3"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                    />

                    ${linePoints}
                    ${labels}
                </svg>
            </div>

        </div>
    `;
}

function renderMiniTopology() {
    const container = document.getElementById('miniTopology');
    if (!container) return;

    if (!devices || devices.length === 0) {
        container.innerHTML = `
            <div class="empty">
                Belum ada perangkat terdaftar.
            </div>
        `;
        return;
    }

    const deviceMap = new Map(
        devices.map(d => [String(d.id), d])
    );

    const childrenMap = new Map();

    devices.forEach(device => {
        const parentId = String(device.parent_id ?? '').trim();

        if (parentId && deviceMap.has(parentId)) {
            if (!childrenMap.has(parentId)) {
                childrenMap.set(parentId, []);
            }

            childrenMap.get(parentId).push(device);
        }
    });

    const visited = new Set();

    function renderNode(device, level = 0, path = new Set()) {
        const id = String(device.id);

        if (path.has(id) || visited.has(id)) {
            return '';
        }

        visited.add(id);

        const nextPath = new Set(path);
        nextPath.add(id);

        const children = childrenMap.get(id) || [];

        const status = String(
            device.status || 'unknown'
        ).toLowerCase();

        const statusClass =
            status === 'online' ? 'online' :
            status === 'offline' ? 'offline' : 'unknown';

        const statusLabel =
            status === 'online' ? 'ONLINE' :
            status === 'offline' ? 'OFFLINE' : 'UNKNOWN';

        const childHTML = children.map(child =>
            renderNode(child, level + 1, nextPath)
        ).join('');

        return `
            <div class="mini-node-group">

                <div
                    class="mini-node ${statusClass}"
                    data-level="${level}"
                >
                    <div class="mini-node-icon">
                        ${icons[device.tipe] || '🔌'}
                    </div>

                    <div class="mini-node-info">
                        <strong>
                            ${esc(device.nama_perangkat)}
                        </strong>

                        <small>
                            ${esc(device.ip_address || 'IP belum diatur')}
                        </small>
                    </div>

                    <span class="mini-node-status ${statusClass}">
                        ${statusLabel}
                    </span>
                </div>

                ${childHTML ? `
                    <div class="mini-node-children">
                        ${childHTML}
                    </div>
                ` : ''}

            </div>
        `;
    }

    const roots = devices.filter(device => {
        const parentId = String(device.parent_id ?? '').trim();

        return !parentId || !deviceMap.has(parentId);
    });

    let html = roots.map(device =>
        renderNode(device)
    ).join('');

    // Tetap tampilkan perangkat yang tidak tercakup
    // misalnya karena relasi melingkar.
    devices.forEach(device => {
        if (!visited.has(String(device.id))) {
            html += renderNode(device);
        }
    });

    container.innerHTML = `
        <div class="mini-topology-layout">
            ${html}
        </div>
    `;
}

// ========================================
// MONITORING OTOMATIS NETVISION
// ========================================

let monitoringInterval = null;
let monitoringRunning = false;


async function startAutoMonitoring() {
    // Hindari menjalankan monitoring ganda
    if (monitoringInterval) return;

    console.log('Monitoring otomatis NetVision aktif.');

    // Pasang jadwal terlebih dahulu agar tidak terduplikasi
    monitoringInterval = setInterval(() => {
        runAutoMonitoring();
    }, 60000);

    // Jalankan pemeriksaan pertama
    await runAutoMonitoring();
}

async function runAutoMonitoring() {
    if (monitoringRunning) return;

    monitoringRunning = true;

    try {
        await runCheck(true);
        console.log('Monitoring otomatis berhasil:', new Date().toLocaleTimeString());
    } catch (error) {
        console.error('Monitoring otomatis gagal:', error);
    } finally {
        monitoringRunning = false;
    }
}

function stopAutoMonitoring() {
    if (monitoringInterval) {
        clearInterval(monitoringInterval);
        monitoringInterval = null;
    }

    console.log('Monitoring otomatis dihentikan.');
}


// ========================================
// MENUTUP MODAL TAMBAH / EDIT PERANGKAT
// ========================================

function closeModal() {
    const modal = document.getElementById('modalBack');

    if (modal) {
        modal.classList.remove('show');
    }

    const form = document.getElementById('deviceForm');

    if (form) {
        form.reset();
    }

    const editId = document.getElementById('editId');

    if (editId) {
        editId.value = '';
    }
}


// ========================================
// AUDIT LOG - DATA DAN FILTER
// ========================================

let auditLogsData = [];
let auditCurrentPage = 1;
const auditPerPage = 10;

// AMBIL DATA DARI DATABASE MYSQL
async function fetchAuditLogs() {
    const tbody = document.getElementById('auditLogRows');
    const totalElement = document.getElementById('auditTotal');

    if (tbody) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5">Memuat data Audit Log...</td>
            </tr>
        `;
    }

    try {
        const response = await fetch(`${API_URL}/audit-logs`, {
            method: 'GET',
            credentials: 'include',
            headers: {
                'Accept': 'application/json'
            }
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message || 'Gagal mengambil Audit Log.');
        }

        auditLogsData = result.data || [];

        if (totalElement) {
            totalElement.textContent = result.total ?? auditLogsData.length;
        }
        
        renderAuditLogs(auditLogsData);

        console.log('Audit Log berhasil dimuat:', auditLogsData.length);

    } catch (error) {
        console.error('Gagal memuat Audit Log:', error);

        if (tbody) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="5">Gagal memuat data Audit Log.</td>
                </tr>
            `;
        }
    }
}

// MENGAMBIL DAFTAR ADMINISTRATOR DARI DATABASE
async function fetchAdmins() {
    const rows = document.getElementById('adminRows');
    if (!rows) return;

    rows.innerHTML = `
        <tr><td colspan="4">Memuat data administrator...</td></tr>
    `;

    try {
        const response = await fetch(`${API_URL}/admins`, {
            method: 'GET',
            credentials: 'include',
            headers: {
                'Accept': 'application/json'
            }
        });

        const result = await response.json();

        if (!response.ok || result.status !== 'success') {
            throw new Error(result.message || 'Gagal mengambil data administrator.');
        }

        const admins = result.data || [];

        document.getElementById('adminTotal').textContent =
            result.total ?? admins.length;

        if (admins.length === 0) {
            rows.innerHTML = `
                <tr><td colspan="4">Belum ada administrator.</td></tr>
            `;
            return;
        }

        rows.innerHTML = admins.map((item, index) => `
            <tr>
                <td>${index + 1}</td>
                <td>${item.id}</td>
                <td>${esc(item.username || '-')}</td>
                <td>${item.created_at
                    ? new Date(item.created_at).toLocaleString('id-ID')
                    : '-'}</td>
            </tr>
        `).join('');

    } catch (error) {
        console.error('Gagal mengambil administrator:', error);

        rows.innerHTML = `
            <tr><td colspan="4">Gagal memuat data administrator.</td></tr>
        `;

        toast('Gagal memuat daftar administrator.');
    }
}

// TAMBAH ADMINISTRATOR BARU
let adminFormSubmitting = false;

const adminForm = document.getElementById('adminForm');

if (adminForm) {
    adminForm.addEventListener('submit', async function(event) {
        event.preventDefault();

        if (adminFormSubmitting) return;

        adminFormSubmitting = true;

        const button = document.getElementById('adminSubmitBtn');
        const originalText = button
            ? button.textContent
            : '+ Tambah Administrator';

        if (button) {
            button.disabled = true;
            button.textContent = 'Menyimpan...';
        }

        const payload = {
            username: document.getElementById('adminUsername').value.trim(),
            password: document.getElementById('adminPassword').value
        };

        try {
            
        const response = await fetch(`${API_URL}/admins`, {
            method: 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        const responseText = await response.text();

        let result = {};

        try {
            result = JSON.parse(responseText);
        } catch (error) {
            console.error('HTTP Status:', response.status);
            console.error('Respons Backend:', responseText.substring(0, 1000));

            throw new Error('Respons backend bukan JSON yang valid.');
        }

        if (!response.ok || result.status !== 'success') {
            throw new Error(result.message || 'Gagal menambahkan administrator.');
        }

        toast(result.message || 'Administrator berhasil ditambahkan.');

        adminForm.reset();

        await fetchAdmins();
        await fetchAuditLogs();

        } catch (error) {
            console.error('Gagal menambahkan administrator:', error);
            toast(error.message || 'Terjadi kesalahan saat menambahkan administrator.');

        } finally {
            adminFormSubmitting = false;

            if (button) {
                button.disabled = false;
                button.textContent = originalText;
            }
        }
    });
}

// FILTER, PAGINATION, DAN TAMPILKAN AUDIT LOG
function renderAuditLogs(data = auditLogsData) {
    const tbody = document.getElementById('auditLogRows');
    const searchInput = document.getElementById('auditSearch');
    const activityFilter = document.getElementById('auditActivityFilter');
    const filterInfo = document.getElementById('auditFilterInfo');

    if (!tbody) return;

    const keyword = (searchInput?.value || '').trim().toLowerCase();
    const selectedActivity = activityFilter?.value || 'all';

    const startDate = document.getElementById('auditDateStart')?.value || '';
    const endDate = document.getElementById('auditDateEnd')?.value || '';

    // PROSES FILTER
    const filteredData = data.filter(item => {
        const searchableText = [
            item.admin_username,
            item.aktivitas,
            item.detail
        ].join(' ').toLowerCase();

        const matchesSearch = searchableText.includes(keyword);

        const matchesActivity =
            selectedActivity === 'all' ||
            String(item.aktivitas || '').toLowerCase() ===
            selectedActivity.toLowerCase();

        const activityDate = item.created_at
            ? new Date(item.created_at)
            : null;

        const dateValue = activityDate
            ? [
                activityDate.getFullYear(),
                String(activityDate.getMonth() + 1).padStart(2, '0'),
                String(activityDate.getDate()).padStart(2, '0')
            ].join('-')
            : '';

        const matchesStartDate = !startDate || dateValue >= startDate;
        const matchesEndDate = !endDate || dateValue <= endDate;

        return matchesSearch &&
               matchesActivity &&
               matchesStartDate &&
               matchesEndDate;
    });

    // HITUNG JUMLAH HALAMAN
    const totalPages = Math.max(
        1,
        Math.ceil(filteredData.length / auditPerPage)
    );

    auditCurrentPage = Math.min(auditCurrentPage, totalPages);

    // AMBIL DATA SESUAI HALAMAN
    const startIndex = (auditCurrentPage - 1) * auditPerPage;
    const paginatedData = filteredData.slice(
        startIndex,
        startIndex + auditPerPage
    );

    // INFORMASI FILTER
    if (filterInfo) {
        filterInfo.textContent =
            `Menampilkan ${filteredData.length} dari ${data.length} aktivitas.`;
    }

    // TAMPILKAN DATA
    if (filteredData.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5">
                    Tidak ada aktivitas yang sesuai dengan pencarian atau filter.
                </td>
            </tr>
        `;
    } else {
        tbody.innerHTML = paginatedData.map((item, index) => {
            const waktu = item.created_at
                ? new Date(item.created_at).toLocaleString('id-ID')
                : '-';

            return `
                <tr>
                    <td>${startIndex + index + 1}</td>
                    <td>${esc(waktu)}</td>
                    <td>${esc(item.admin_username || 'Tidak diketahui')}</td>
                    <td>${esc(item.aktivitas || '-')}</td>
                    <td>${esc(item.detail || '-')}</td>
                </tr>
            `;
        }).join('');
    }

    // UPDATE TOMBOL PAGINATION
    const pageInfo = document.getElementById('auditPageInfo');
    const prevButton = document.getElementById('auditPrevBtn');
    const nextButton = document.getElementById('auditNextBtn');

    if (pageInfo) {
        pageInfo.textContent =
            `Halaman ${auditCurrentPage} dari ${totalPages}`;
    }

    if (prevButton) {
        prevButton.disabled = auditCurrentPage <= 1;
    }

    if (nextButton) {
        nextButton.disabled = auditCurrentPage >= totalPages;
    }
}

// PINDAH HALAMAN
function changeAuditPage(direction) {
    const nextPage = auditCurrentPage + direction;

    if (nextPage < 1) return;

    auditCurrentPage = nextPage;
    renderAuditLogs();
}

// EXPORT AUDIT LOG KE CSV
function exportAuditLogsCSV() {
    const keyword = (
        document.getElementById('auditSearch')?.value || ''
    ).trim().toLowerCase();

    const selectedActivity =
        document.getElementById('auditActivityFilter')?.value || 'all';

    const startDate =
        document.getElementById('auditDateStart')?.value || '';

    const endDate =
        document.getElementById('auditDateEnd')?.value || '';

    const filteredData = auditLogsData.filter(item => {
        const searchableText = [
            item.admin_username,
            item.aktivitas,
            item.detail
        ].join(' ').toLowerCase();

        const matchesSearch = searchableText.includes(keyword);

        const matchesActivity =
            selectedActivity === 'all' ||
            String(item.aktivitas || '').toLowerCase() ===
            selectedActivity.toLowerCase();

        const activityDate = item.created_at
            ? new Date(item.created_at)
            : null;

        const dateValue = activityDate
            ? [
                activityDate.getFullYear(),
                String(activityDate.getMonth() + 1).padStart(2, '0'),
                String(activityDate.getDate()).padStart(2, '0')
            ].join('-')
            : '';

        return matchesSearch &&
            matchesActivity &&
            (!startDate || dateValue >= startDate) &&
            (!endDate || dateValue <= endDate);
    });

    if (filteredData.length === 0) {
        alert('Tidak ada data Audit Log untuk diekspor.');
        return;
    }

    const headers = [
        'ID',
        'Waktu',
        'Administrator',
        'Aktivitas',
        'Detail'
    ];

    const rows = filteredData.map(item => [
        item.id,
        item.created_at
            ? new Date(item.created_at).toLocaleString('id-ID')
            : '-',
        item.admin_username || 'Tidak diketahui',
        item.aktivitas || '-',
        item.detail || '-'
    ]);

    const escapeCSV = value =>
        `"${String(value ?? '').replace(/"/g, '""')}"`;

    const csvContent = [
        headers,
        ...rows
    ].map(row => row.map(escapeCSV).join(';')).join('\r\n');

    const blob = new Blob(
        ['\uFEFF' + csvContent],
        { type: 'text/csv;charset=utf-8;' }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = `Audit_Log_${new Date().toISOString().slice(0, 10)}.csv`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(url);

    console.log(`Berhasil mengekspor ${filteredData.length} aktivitas Audit Log.`);
}

// EVENT FILTER TANGGAL AUDIT LOG
['auditDateStart', 'auditDateEnd'].forEach(id => {
    const element = document.getElementById(id);

    if (element) {
        element.addEventListener('change', () => {
            renderAuditLogs();
        });
    }
});

// RESET SEMUA FILTER AUDIT LOG
function resetAuditFilters() {
    document.getElementById('auditSearch').value = '';
    document.getElementById('auditActivityFilter').value = 'all';
    document.getElementById('auditDateStart').value = '';
    document.getElementById('auditDateEnd').value = '';
    auditCurrentPage = 1;

    renderAuditLogs();
}

// EVENT PENCARIAN AUDIT LOG
const auditSearchInput = document.getElementById('auditSearch');

if (auditSearchInput) {
    auditSearchInput.addEventListener('input', () => {
        renderAuditLogs();
    });
}

// EVENT FILTER JENIS AKTIVITAS
const auditActivityFilter = document.getElementById('auditActivityFilter');

if (auditActivityFilter) {
    auditActivityFilter.addEventListener('change', () => {
        renderAuditLogs();
    });
}
