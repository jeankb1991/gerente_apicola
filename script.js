/* Sistema Apícola Inteligente — Versão Evoluída (Local) */
/* Mantém: GPS, câmera, mapa, localStorage. Adiciona status, revisão, produção, saúde, dashboard e export/import */

let map, modoSatelite = false, watchId = null, markers = [];
let currentPos = null;
let colmeias = JSON.parse(localStorage.getItem("colmeias_v2")) || [];
let polyline = null, pathCoords = [];
let chart = null;

function initMap() {
  map = new google.maps.Map(document.getElementById("map"), {
    center: { lat: -9.65, lng: -35.7 },
    zoom: 6,
    mapTypeId: "roadmap"
  });

  // eventos UI
  bindUI();

  // desenha marcadores existentes
  colmeias.forEach(c => addMarker(c));
  updateList();
  updateDashboard();
  renderChart();

  // permitir clicar no mapa para setar coords
  map.addListener("click", e => {
    document.getElementById("latitude").value = e.latLng.lat().toFixed(6);
    document.getElementById("longitude").value = e.latLng.lng().toFixed(6);
  });

  // lembretes: checar revisões a cada minuto (em produção usar intervalo maior)
  setInterval(checkRevisions, 60 * 1000);
}

function bindUI() {
  document.getElementById("btnCapture").onclick = captureLocation;
  document.getElementById("btnSave").onclick = saveManualOrEdit;
  document.getElementById("btnToggleSatellite").onclick = toggleSatellite;
  document.getElementById("btnCenterMe").onclick = centerMap;
  document.getElementById("btnTrack").onclick = toggleTracking;
  document.getElementById("btnClearAll").onclick = clearAll;
  document.getElementById("foto").onchange = previewFile;
  document.getElementById("filterStatus").onchange = updateList;
  document.getElementById("btnShowAll").onclick = () => { document.getElementById("filterStatus").value = "todos"; updateList(); };
  document.getElementById("btnExport").onclick = exportJSON;
  document.getElementById("btnImport").onclick = () => document.getElementById("fileImport").click();
  document.getElementById("fileImport").onchange = importJSON;
  document.getElementById("btnReset").onclick = resetForm;

  // NOVO: PDF modal controls
  const btnPdf = document.getElementById("btnGeneratePdf");
  if (btnPdf) btnPdf.onclick = showPdfModal;
  const pdfCancel = document.getElementById("pdfCancelBtn");
  if (pdfCancel) pdfCancel.onclick = closePdfModal;
  const pdfGenerate = document.getElementById("pdfGenerateBtn");
  if (pdfGenerate) pdfGenerate.onclick = () => {
    const choice = document.querySelector('input[name="pdfScope"]:checked').value;
    generatePdf(choice);
    closePdfModal();
  };
}

function toggleSatellite() {
  modoSatelite = !modoSatelite;
  map.setMapTypeId(modoSatelite ? "hybrid" : "roadmap");
}

function centerMap() { if (currentPos) map.panTo(currentPos); }

function updateGpsInfo(msg) { document.getElementById("gpsInfo").innerText = msg; }

function captureLocation() {
  updateGpsInfo("Obtendo localização...");
  navigator.geolocation.getCurrentPosition(async pos => {
    const lat = pos.coords.latitude, lng = pos.coords.longitude;
    currentPos = { lat, lng };
    document.getElementById("latitude").value = lat.toFixed(6);
    document.getElementById("longitude").value = lng.toFixed(6);
    updateGpsInfo(`Local: ${lat.toFixed(6)}, ${lng.toFixed(6)}`);
    await openCamera(lat, lng);
  }, err => {
    alert("Erro ao obter GPS: " + err.message);
  }, { enableHighAccuracy: true });
}

async function openCamera(lat, lng) {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    const modal = document.createElement("div");
    modal.className = "camera-modal";
    modal.innerHTML = `
      <div class="camera-box">
        <video id="cameraFeed" autoplay playsinline></video>
        <div class="camera-actions">
          <button class="snap">📷 Tirar</button>
          <button class="cancel">❌ Cancelar</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    const video = modal.querySelector("#cameraFeed");
    video.srcObject = stream;

    modal.querySelector(".snap").onclick = () => {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const photo = canvas.toDataURL("image/jpeg");
      stream.getTracks().forEach(t => t.stop());
      modal.remove();
      // pré-visualiza e preenche os campos lat/lng caso não preenchidos
      previewImage(photo);
      document.getElementById("latitude").value = lat.toFixed(6);
      document.getElementById("longitude").value = lng.toFixed(6);
      updateGpsInfo("Foto capturada. Preencha demais campos e salve.");
    };

    modal.querySelector(".cancel").onclick = () => {
      stream.getTracks().forEach(t => t.stop());
      modal.remove();
    };
  } catch (e) {
    alert("Erro ao acessar câmera: " + e.message);
  }
}

function saveManualOrEdit() {
  const editingId = document.getElementById("editingId").value;
  const nome = document.getElementById("nome").value.trim();
  const especie = document.getElementById("especie").value.trim() || "Apis mellifera";
  const lat = parseFloat(document.getElementById("latitude").value);
  const lng = parseFloat(document.getElementById("longitude").value);
  const status = document.getElementById("status").value;
  const ultimaRevisao = document.getElementById("ultimaRevisao").value || null;
  const proximaRevisao = document.getElementById("proximaRevisao").value || null;
  const obsRevisao = document.getElementById("obsRevisao").value.trim();
  const prodMel = parseFloat(document.getElementById("prodMel").value) || 0;
  const prodCera = parseFloat(document.getElementById("prodCera").value) || 0;
  const prodPropolis = parseFloat(document.getElementById("prodPropolis").value) || 0;
  const prodPolen = parseFloat(document.getElementById("prodPolen").value) || 0;
  const prodGeleia = parseFloat(document.getElementById("prodGeleia").value) || 0;
  const saude = document.getElementById("saude").value.split(",").map(s => s.trim()).filter(Boolean);
  const preview = document.querySelector("#previewWrapper img");
  const foto = preview ? preview.src : "";

  if (!nome || isNaN(lat) || isNaN(lng)) return alert("Nome e coordenadas são obrigatórios.");

  if (editingId) {
    // editar
    const idx = colmeias.findIndex(c => c.id == editingId);
    if (idx === -1) return alert("Colmeia não encontrada.");
    colmeias[idx] = {
      ...colmeias[idx],
      nome, especie, latitude: lat, longitude: lng, status,
      ultimaRevisao, proximaRevisao, obsRevisao,
      producao: { mel: prodMel, cera: prodCera, propolis: prodPropolis, polen: prodPolen, geleia: prodGeleia },
      saude, foto
    };
    alert("Colmeia atualizada.");
  } else {
    // novo
    const novo = {
      id: Date.now(),
      nome, especie, latitude: lat, longitude: lng, status,
      instaladaEm: new Date().toISOString(),
      ultimaRevisao, proximaRevisao, obsRevisao,
      producao: { mel: prodMel, cera: prodCera, propolis: prodPropolis, polen: prodPolen, geleia: prodGeleia },
      saude, foto
    };
    colmeias.push(novo);
    alert("Colmeia salva.");
  }

  persistAndRender();
  resetForm();
}

function persistAndRender() {
  localStorage.setItem("colmeias_v2", JSON.stringify(colmeias));
  // atualiza mapa e lista
  clearMarkers();
  colmeias.forEach(addMarker);
  updateList();
  updateDashboard();
  renderChart();
}

function addMarker(c) {
  const pos = { lat: parseFloat(c.latitude), lng: parseFloat(c.longitude) };
  const color = statusToColor(c.status);
  const pin = getPinSVG(color);
  const marker = new google.maps.Marker({
    position: pos,
    map,
    title: c.nome,
    icon: { url: pin, scaledSize: new google.maps.Size(36, 36) }
  });

  const info = new google.maps.InfoWindow({
    content: infoWindowContent(c)
  });

  marker.addListener("click", () => {
    info.open(map, marker);
  });

  markers.push({ id: c.id, marker });
}

function infoWindowContent(c) {
  const coords = `(${parseFloat(c.latitude).toFixed(6)}, ${parseFloat(c.longitude).toFixed(6)})`;
  const foto = c.foto ? `<img src="${c.foto}" style="width:160px;height:110px;object-fit:cover;border-radius:6px;margin-top:6px;">` : "";
  const producao = c.producao ? `Mel: ${c.producao.mel}kg` : "";
  const revisaoBadge = isRevisionSoon(c.proximaRevisao) ? `<div style="margin-top:6px;"><span class="badge revisao">Revisão próxima</span></div>` : "";
  const saudeBadge = c.saude && c.saude.length ? `<div style="margin-top:6px;"><small>Alertas: ${c.saude.join(", ")}</small></div>` : "";
  return `<div style="text-align:center">
    <h3>${c.nome}</h3>
    <div><span class="badge ${c.status}">${c.status}</span></div>
    <p style="margin:6px 0">${c.especie}</p>
    ${foto}
    <p style="font-size:12px;margin-top:6px">${coords}</p>
    <p style="font-size:12px">${producao}</p>
    ${revisaoBadge}
    ${saudeBadge}
    <div style="margin-top:8px">
      <button onclick="zoomToColmeia(${c.latitude}, ${c.longitude})">🔎 Ir</button>
      <button onclick="editColmeia(${c.id})">✏️ Editar</button>
      <button onclick="removeColmeia(${c.id})">🗑️ Apagar</button>
    </div>
  </div>`;
}

function zoomToColmeia(lat, lng) {
  map.panTo({ lat: parseFloat(lat), lng: parseFloat(lng) });
  map.setZoom(17);
}

function statusToColor(status) {
  if (status === "forte") return "#16a34a";
  if (status === "media") return "#f59e0b";
  return "#d11";
}

function getPinSVG(color) {
  // pin simples svg data url com cor dinâmica
  const svg = encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24">
      <path fill="${color}" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/>
      <circle cx="12" cy="9" r="2.5" fill="#fff"/>
    </svg>
  `);
  return `data:image/svg+xml;charset=UTF-8,${svg}`;
}

function clearMarkers() {
  markers.forEach(m => m.marker.setMap(null));
  markers = [];
}

function updateList() {
  const div = document.getElementById("colmeiaList");
  div.innerHTML = "";
  const filter = document.getElementById("filterStatus").value;

  const list = colmeias.filter(c => {
    if (filter === "todos") return true;
    if (filter === "revisao") return isRevisionSoon(c.proximaRevisao);
    return c.status === filter;
  });

  if (list.length === 0) {
    div.innerHTML = "<p>Nenhuma colmeia encontrada.</p>";
    return;
  }

  list.forEach(c => {
    const item = document.createElement("div");
    item.className = "colmeia-card";
    item.innerHTML = `
      <img src="${c.foto || placeholderImg()}" alt="foto">
      <div style="flex:1">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <div><b>${c.nome}</b><div class="meta">${c.especie} • ${new Date(c.instaladaEm).toLocaleDateString()}</div></div>
          <div style="text-align:right">
            <div><span class="badge ${c.status}">${c.status}</span></div>
            ${isRevisionSoon(c.proximaRevisao) ? '<div><span class="badge revisao">Revisão</span></div>' : ''}
          </div>
        </div>
        <div style="margin-top:6px;font-size:13px">
          <small>Mel: ${c.producao ? c.producao.mel + " kg" : "0 kg"}</small>
        </div>
      </div>
    `;
    item.onclick = () => { map.panTo({ lat: c.latitude, lng: c.longitude }); map.setZoom(16); };
    // ação rápida: duplo clique para editar
    item.ondblclick = () => editColmeia(c.id);
    div.appendChild(item);
  });
}

function placeholderImg() {
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="90"><rect width="100%" height="100%" fill="#eee"/></svg>`);
}

function previewFile(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => previewImage(reader.result);
  reader.readAsDataURL(file);
}

function previewImage(src) {
  const div = document.getElementById("previewWrapper");
  div.innerHTML = `<img src="${src}">`;
}

function clearAll() {
  if (!confirm("Apagar todos os registros?")) return;
  localStorage.removeItem("colmeias_v2");
  colmeias = [];
  clearMarkers();
  updateList();
  updateDashboard();
  renderChart();
  alert("Todos os dados apagados.");
}

function toggleTracking() {
  if (watchId) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
    if (polyline) polyline.setMap(null);
    document.getElementById("btnTrack").innerText = "🧭 Rastrear";
    updateGpsInfo("Rastreamento parado.");
    pathCoords = [];
    return;
  }

  polyline = new google.maps.Polyline({ path: pathCoords, map, strokeColor: "#28a745", strokeWeight: 3 });
  watchId = navigator.geolocation.watchPosition(pos => {
    const lat = pos.coords.latitude, lng = pos.coords.longitude;
    currentPos = { lat, lng };
    pathCoords.push(currentPos);
    polyline.setPath(pathCoords);
    map.panTo(currentPos);
    updateGpsInfo(`Rastreando: ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
  }, err => alert("Erro GPS: " + err.message), { enableHighAccuracy: true });
  document.getElementById("btnTrack").innerText = "🛑 Parar";
}

/* edição e remoção */
function editColmeia(id) {
  const c = colmeias.find(x => x.id == id);
  if (!c) return alert("Colmeia não encontrada.");
  document.getElementById("editingId").value = c.id;
  document.getElementById("nome").value = c.nome;
  document.getElementById("especie").value = c.especie;
  document.getElementById("latitude").value = parseFloat(c.latitude).toFixed(6);
  document.getElementById("longitude").value = parseFloat(c.longitude).toFixed(6);
  document.getElementById("status").value = c.status;
  document.getElementById("ultimaRevisao").value = c.ultimaRevisao || "";
  document.getElementById("proximaRevisao").value = c.proximaRevisao || "";
  document.getElementById("obsRevisao").value = c.obsRevisao || "";
  document.getElementById("prodMel").value = c.producao ? c.producao.mel : 0;
  document.getElementById("prodCera").value = c.producao ? c.producao.cera : 0;
  document.getElementById("prodPropolis").value = c.producao ? c.producao.propolis : 0;
  document.getElementById("prodPolen").value = c.producao ? c.producao.polen : 0;
  document.getElementById("prodGeleia").value = c.producao ? c.producao.geleia : 0;
  document.getElementById("saude").value = c.saude ? c.saude.join(", ") : "";
  if (c.foto) previewImage(c.foto);
  map.panTo({ lat: c.latitude, lng: c.longitude });
  map.setZoom(17);
}

/* remover */
function removeColmeia(id) {
  if (!confirm("Remover colmeia?")) return;
  colmeias = colmeias.filter(c => c.id != id);
  persistAndRender();
}

/* reset */
function resetForm() {
  document.getElementById("editingId").value = "";
  document.getElementById("nome").value = "";
  document.getElementById("especie").value = "";
  document.getElementById("latitude").value = "";
  document.getElementById("longitude").value = "";
  document.getElementById("status").value = "forte";
  document.getElementById("ultimaRevisao").value = "";
  document.getElementById("proximaRevisao").value = "";
  document.getElementById("obsRevisao").value = "";
  document.getElementById("prodMel").value = "";
  document.getElementById("prodCera").value = "";
  document.getElementById("prodPropolis").value = "";
  document.getElementById("prodPolen").value = "";
  document.getElementById("prodGeleia").value = "";
  document.getElementById("saude").value = "";
  document.getElementById("previewWrapper").innerHTML = "";
}

/* export / import JSON */
function exportJSON() {
  const data = JSON.stringify(colmeias, null, 2);
  const blob = new Blob([data], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `colmeias_export_${new Date().toISOString().slice(0,10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

function importJSON(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const imported = JSON.parse(reader.result);
      if (!Array.isArray(imported)) throw new Error("Formato inválido");
      // simples mesclagem: concat e remove duplicatas por id
      const all = [...colmeias, ...imported];
      const mapById = new Map();
      all.forEach(c => mapById.set(c.id, c));
      colmeias = Array.from(mapById.values());
      persistAndRender();
      alert("Importação concluída.");
    } catch (err) {
      alert("Erro na importação: " + err.message);
    }
  };
  reader.readAsText(file);
  e.target.value = "";
}

/* Dashboard & Chart */
function updateDashboard() {
  document.getElementById("totalColmeias").innerText = colmeias.length;
  document.getElementById("colmeiasFortes").innerText = colmeias.filter(c => c.status === "forte").length;
  document.getElementById("colmeiasRevisao").innerText = colmeias.filter(c => isRevisionSoon(c.proximaRevisao)).length;
}

function renderChart() {
  const ctx = document.getElementById("productionChart").getContext("2d");
  // sum total de mel por mês (ano-mes)
  const sums = {};
  colmeias.forEach(c => {
    const mel = c.producao ? (parseFloat(c.producao.mel) || 0) : 0;
    const dateKey = new Date(c.instaladaEm).toISOString().slice(0,7); // YYYY-MM
    sums[dateKey] = (sums[dateKey] || 0) + mel;
  });
  const labels = Object.keys(sums).sort();
  const data = labels.map(l => sums[l]);
  if (chart) { chart.data.labels = labels; chart.data.datasets[0].data = data; chart.update(); return; }
  chart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{ label: 'Mel (kg) por mês de instalação', data, backgroundColor: 'rgba(54,162,235,0.6)' }]
    },
    options: { responsive: true, plugins: { legend: { display: false } } }
  });
}

/* revisão: checar se próxima revisão está próxima (7 dias) ou já passou */
function isRevisionSoon(dateStr) {
  if (!dateStr) return false;
  const now = new Date();
  const d = new Date(dateStr);
  const diff = (d - now) / (1000 * 60 * 60 * 24);
  return diff <= 7; // dentro de 7 dias ou já passou
}

function checkRevisions() {
  const pendentes = colmeias.filter(c => isRevisionSoon(c.proximaRevisao));
  if (pendentes.length) {
    updateGpsInfo(`⚠️ ${pendentes.length} colmeia(s) com revisão próxima.`);
    // sinal visual possível: alterar título do documento, tocar som, etc. (simples alerta)
    // neste exemplo, apenas actualiza o dashboard badges
    updateDashboard();
  } else {
    updateGpsInfo("Sem revisões urgentes.");
    updateDashboard();
  }
}

/* util */
function editColmeiaById(id) { editColmeia(id); } // expor (se necessário)

function persistAndRender() { localStorage.setItem("colmeias_v2", JSON.stringify(colmeias)); clearMarkers(); colmeias.forEach(addMarker); updateList(); updateDashboard(); renderChart(); }

/* função global requerida por botões na infoWindow (zoomToColmeia, edit, remove) */
window.zoomToColmeia = zoomToColmeia;
window.editColmeia = id => editColmeia(id);
window.removeColmeia = id => removeColmeia(id);

/* ------------------ NOVO: Modal e geração de PDF ------------------ */

function showPdfModal() {
  const modal = document.getElementById("pdfModal");
  if (!modal) return;
  modal.setAttribute("aria-hidden", "false");
}

function closePdfModal() {
  const modal = document.getElementById("pdfModal");
  if (!modal) return;
  modal.setAttribute("aria-hidden", "true");
}

/**
 * choice: 'todas' ou 'filtradas'
 * Gera um HTML formatado com tabela contendo:
 * - foto (se houver)
 * - nome, espécie, status, instaladaEm, ultima/proxima revisão, produção (detalhada), coordenadas, saúde
 * Abre em nova janela e aciona window.print() quando carregar.
 */
/////////////////////// Geração de PDF (abrir em nova aba com logo e slogan) ///////////////////////
function generatePdf(choice = 'todas') {
  const raw = localStorage.getItem("colmeias_v2");
  let storeList = [];
  try { storeList = raw ? JSON.parse(raw) : []; } catch(e){ storeList = []; }

  let list = [];
  if (choice === 'todas') list = storeList.slice();
  else {
    const filter = document.getElementById("filterStatus").value;
    list = storeList.filter(c => {
      if (filter === "todos") return true;
      if (filter === "revisao") return isRevisionSoon(c.proximaRevisao);
      return c.status === filter;
    });
  }

  list.sort((a,b) => (a.nome || '').localeCompare(b.nome || ''));

  // montar linhas
  let rows = '';
  list.forEach(c => {
    const imgHtml = c.foto
      ? `<img src="${c.foto}" style="max-width:120px;max-height:100px;object-fit:cover;border-radius:6px;">`
      : `<div style="width:120px;height:100px;background:#eee;border-radius:6px;display:flex;align-items:center;justify-content:center;color:#888;font-size:12px">Sem foto</div>`;
    const prod = c.producao
      ? `Mel: ${c.producao.mel || 0} kg<br/>Cera: ${c.producao.cera || 0} g<br/>Própolis: ${c.producao.propolis || 0} g<br/>Pólen: ${c.producao.polen || 0} g<br/>Geléia: ${c.producao.geleia || 0} g`
      : '—';
    const instalada = c.instaladaEm ? new Date(c.instaladaEm).toLocaleDateString() : '—';
    const ultima = c.ultimaRevisao || '—';
    const proxima = c.proximaRevisao || '—';
    const saude = c.saude && c.saude.length ? c.saude.join(", ") : 'Nenhuma observação';
    const coords = (c.latitude !== undefined && c.longitude !== undefined)
      ? `(${parseFloat(c.latitude).toFixed(6)}, ${parseFloat(c.longitude).toFixed(6)})`
      : '—';

    rows += `<tr style="page-break-inside: avoid;">
      <td style="padding:8px;vertical-align:top;border:1px solid #ddd;width:150px">${imgHtml}</td>
      <td style="padding:8px;vertical-align:top;border:1px solid #ddd">
        <strong>${escapeHtml(c.nome)}</strong><br/><small>${escapeHtml(c.especie || '')}</small><br/><br/>
        <b>Status:</b> ${escapeHtml(c.status)}<br/>
        <b>Instalada em:</b> ${instalada}<br/>
        <b>Últ. revisão:</b> ${ultima} &nbsp; <b>Próx. revisão:</b> ${proxima}<br/>
        <b>Produção:</b><br/> ${prod}<br/>
        <b>Saúde / Pragas:</b> ${escapeHtml(saude)}<br/>
        <b>Coordenadas:</b> ${coords}
      </td>
    </tr>`;
  });

  if (list.length === 0) rows = `<tr><td colspan="2" style="padding:12px;text-align:center">Nenhuma colmeia para gerar relatório.</td></tr>`;

  const title = `Relatório de Colmeias — ${new Date().toLocaleString()}`;
  const html = `
  <!doctype html>
  <html>
  <head>
    <meta charset="utf-8"/>
    <title>${escapeHtml(title)}</title>
    <style>
      body { font-family: Arial, Helvetica, sans-serif; margin: 10px; color: #222; }
      h1 { font-size: 18px; margin: 0; }
      table { width: 100%; border-collapse: collapse; margin-top: 10px; }
      td { vertical-align: top; }
    </style>
  </head>
  <body>
    <div style="display:flex;align-items:center;justify-content:space-between">
      <div style="display:flex;align-items:center;gap:10px">
        <img src="slogan-removebg-preview.png" width="70" style="border-radius:8px"/>
        <div>
          <h1>Sistema Apícola Inteligente 🐝</h1>
          <div style="font-size:13px;color:#555;">CETI Malaquias Ribeiro Damasceno</div>
        </div>
      </div>
      <div style="text-align:right;font-size:12px">
        Gerado em:<br/>${new Date().toLocaleString()}
      </div>
    </div>

    <h2 style="text-align:center">Relatório de Colmeias</h2>
    <table role="presentation">${rows}</table>
    <div style="margin-top:12px;font-size:11px;color:#666;text-align:center">
      Relatório gerado pelo Sistema Apícola Inteligente — Versão Local
    </div>
  </body>
  </html>`;

  // Abre o PDF em nova aba
  const blob = new Blob([html], { type: "text/html" });
  const url = URL.createObjectURL(blob);
  window.open(url, "_blank");
}

/* helpers */
function escapeHtml(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/[&<>"']/g, function(m){ return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]); });
}

/* inicialização simples se quiser um exemplo de dados (descomente para testes) */
// if (colmeias.length === 0) {
//   colmeias.push({ id: Date.now(), nome: "Exemplo 1", especie: "Apis mellifera", latitude: -9.65, longitude: -35.7, status: "forte", instaladaEm: new Date().toISOString(), producao: { mel: 12 }, saude: [], foto: "" });
//   persistAndRender();
// }
