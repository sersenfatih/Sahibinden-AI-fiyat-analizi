const apiKeyEl   = document.getElementById('apiKey');
const btnAnalyze = document.getElementById('btnAnalyze');
const btnSave    = document.getElementById('btnSave');
const loading    = document.getElementById('loading');
const loadingText= document.getElementById('loadingText');
const result     = document.getElementById('result');
const warning    = document.getElementById('warning');

// API key yükle
chrome.storage.local.get(['apiKey'], (res) => { if (res.apiKey) apiKeyEl.value = res.apiKey; });

// API key kaydet
btnSave.addEventListener('click', () => {
  const key = apiKeyEl.value.trim();
  if (key.length < 20) { showWarning('Geçersiz API key.'); return; }
  chrome.storage.local.set({ apiKey: key }, () => {
    btnSave.textContent = '✓ Kaydedildi';
    setTimeout(() => btnSave.textContent = 'Kaydet', 1500);
  });
});

// Analiz
btnAnalyze.addEventListener('click', async () => {
  hideWarning();
  const apiKey = apiKeyEl.value.trim();
  if (!apiKey) { showWarning('Lütfen önce Gemini API key girin.'); return; }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url?.includes('sahibinden.com')) {
    showWarning('Bu araç sadece sahibinden.com sayfalarında çalışır.');
    return;
  }

  setLoading(true, 'İlan verileri toplanıyor...');
  result.style.display = 'none';

  let listingData;
  try {
    const response = await chrome.tabs.sendMessage(tab.id, { action: 'scrape' });
    if (!response?.success) throw new Error();
    listingData = response.data;
  } catch(e) {
    setLoading(false);
    showWarning('İlan verisi alınamadı. Sayfayı yenileyin ve tekrar deneyin.');
    return;
  }

  if (!listingData.title && !listingData.price) {
    setLoading(false);
    showWarning('Bu sayfa bir ilan sayfası değil gibi görünüyor.');
    return;
  }

  setLoading(true, 'Yapay zeka analiz yapıyor...');

  try {
    const analysis = await analyzeWithGemini(apiKey, listingData);
    renderResult(analysis, listingData);
    result.style.display = 'block';
  } catch(e) {
    showWarning('AI analizi başarısız: ' + e.message);
  }

  setLoading(false);
});

async function analyzeWithGemini(apiKey, data) {
  const specsText = Object.entries(data.specs || {}).map(([k,v]) => `- ${k}: ${v}`).join('\n');

  const today = new Date().toLocaleDateString('tr-TR', { day:'numeric', month:'long', year:'numeric' });
  const prompt = `Bugünün tarihi: ${today}.

Sahibinden.com'daki şu aracı analiz et. Önce Google'da bu aracın Türkiye'deki güncel ikinci el piyasa fiyatını araştır, sonra aşağıdaki JSON'u doldur.

İLAN BİLGİLERİ:
Başlık: ${data.title}
Fiyat: ${data.price}
Konum: ${data.location || 'belirtilmemiş'}
${specsText ? 'Özellikler:\n' + specsText : ''}
${data.description ? 'Açıklama: ' + data.description : ''}

Yapman gerekenler:
1. Bu araç için Türkiye ikinci el piyasasında ${today} itibarıyla ortalama fiyatı araştır (sahibinden, arabam.com vb.)
2. İlan fiyatını piyasa ortalamasıyla karşılaştır
3. Aşağıdaki JSON'u doldur

SADECE JSON döndür, başka hiçbir şey yazma:
{
  "verdict": "cok-ucuz|ucuz|normal|pahali|cok-pahali",
  "verdictLabel": "Çok Ucuz|Uygun Fiyat|Normal Fiyat|Pahalı|Çok Pahalı",
  "verdictEmoji": "🟢|✅|🔵|🟡|🔴",
  "meterPercent": 0-100,
  "marketAvgPrice": "piyasa ortalama fiyatı (örn: 1.850.000 TL)",
  "summary": "İlan fiyatı X TL, piyasa ortalaması Y TL. 1-2 cümle yorum.",
  "pros": ["artı1","artı2","artı3"],
  "cons": ["eksi1","eksi2"],
  "advice": "Alıcıya 2-3 cümle pratik tavsiye, pazarlık payı dahil"
}`;

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${apiKey}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 1500 },
        tools: [{ google_search: {} }]
      }) }
  );

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err?.error?.message || `HTTP ${response.status}`);
  }

  const resData = await response.json();
  const raw = resData?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('AI yanıtı beklenmedik formatta.');
  return JSON.parse(match[0]);
}

function renderResult(a, d) {
  // Başlıktan paylaşım butonlarının metnini temizle
  const cleanTitle = (d.title || '')
    .split('\n')[0]  // sadece ilk satır
    .replace(/favorilerime ekle.*$/i, '')
    .replace(/yazdır.*$/i, '')
    .replace(/facebook.*$/i, '')
    .trim();
  document.getElementById('listingTitle').textContent = cleanTitle || 'İlan';

  const badge = document.getElementById('scoreBadge');
  badge.textContent = a.verdictEmoji + ' ' + a.verdictLabel;
  badge.className = 'score-badge ' + a.verdict;

  document.getElementById('scorePrice').textContent = d.price || '';
  // Ortalama fiyat
  const avgEl = document.getElementById('marketAvgPrice');
  if (avgEl) {
    if (a.marketAvgPrice) {
      avgEl.textContent = '📊 Piyasa ortalaması: ' + a.marketAvgPrice;
      avgEl.style.display = 'block';
    } else {
      avgEl.style.display = 'none';
    }
  }

  const fill = document.getElementById('meterFill');
  const pct = Math.max(5, Math.min(95, a.meterPercent));
  fill.style.width = pct + '%';
  fill.style.background = meterColor(pct);

  document.getElementById('scoreSummary').textContent = a.summary;

  const pl = document.getElementById('prosList'); pl.innerHTML = '';
  (a.pros||[]).forEach(p => { pl.innerHTML += `<div class="pro-item"><div class="pro-dot">✓</div><span class="pro-text">${p}</span></div>`; });

  const cl = document.getElementById('consList'); cl.innerHTML = '';
  (a.cons||[]).forEach(c => { cl.innerHTML += `<div class="con-item"><div class="con-dot">!</div><span class="con-text">${c}</span></div>`; });

  document.getElementById('adviceText').textContent = a.advice;

  const sg = document.getElementById('specsGrid'); sg.innerHTML = '';
  Object.entries(d.specs||{}).slice(0,8).forEach(([k,v]) => {
    sg.innerHTML += `<div class="spec-item"><div class="spec-label">${k}</div><div class="spec-value">${v}</div></div>`;
  });
}

function meterColor(pct) {
  if (pct < 25) return '#639922';
  if (pct < 45) return '#1D9E75';
  if (pct < 60) return '#378ADD';
  if (pct < 80) return '#BA7517';
  return '#E24B4A';
}

function setLoading(show, text) {
  loading.style.display = show ? 'block' : 'none';
  if (text) loadingText.textContent = text;
  btnAnalyze.disabled = show;
}
function showWarning(msg) { warning.textContent = msg; warning.style.display = 'block'; }
function hideWarning() { warning.style.display = 'none'; }
