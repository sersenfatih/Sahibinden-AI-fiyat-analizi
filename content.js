function scrapeListingData() {
  const data = {};
  const modalSelectors = ['[class*="modal"]','[class*="dialog"]','[class*="overlay"]','[class*="popup"]','[class*="notification"]','[role="dialog"]'];
  function isInsideModal(el) { return modalSelectors.some(sel => el.closest(sel) !== null); }

  // Başlık
  for (const sel of ['.classifiedDetailTitle','.classifiedDetailMainTitle','h1.title','.detail-title h1','.classified-title','h1']) {
    const el = document.querySelector(sel);
    if (el && !isInsideModal(el)) { const t = el.innerText?.trim(); if (t && t.length > 3) { data.title = t; break; } }
  }
  // Başlık geçersizse (paylaşım butonları, kısa metinler vs.) temizle
  const invalidTitlePatterns = [
    'favorilerime', 'paylaş', 'facebook', 'twitter', 'e-posta', 'yazdır',
    'ekle', 'göster', 'kapat', 'hayırlı olsun'
  ];
  function isBadTitle(t) {
    if (!t || t.length < 5) return true;
    const lower = t.toLowerCase();
    return invalidTitlePatterns.some(p => lower.includes(p));
  }
  if (isBadTitle(data.title)) data.title = '';
  if (!data.title) data.title = document.title?.split('|')[0]?.trim() || '';

  // Fiyat
  for (const sel of ['.classifiedPrice','[class*="classified-price"]','[class*="priceValue"]','.price']) {
    const el = document.querySelector(sel);
    if (el && !isInsideModal(el)) { const t = el.innerText?.replace(/\s+/g,' ')?.trim(); if (t) { data.price = t; break; } }
  }

  // Özellikler
  const specs = {};
  document.querySelectorAll('.classifiedInfoList li').forEach(row => {
    if (isInsideModal(row)) return;
    const l = row.querySelector('strong')?.innerText?.trim();
    const v = row.querySelector('span')?.innerText?.trim();
    if (l && v) specs[l] = v;
  });
  document.querySelectorAll('table.classifiedInfoList tr').forEach(tr => {
    if (isInsideModal(tr)) return;
    const cells = tr.querySelectorAll('th, td');
    if (cells.length >= 2) { const l = cells[0].innerText.trim(); const v = cells[1].innerText.trim(); if (l && v) specs[l] = v; }
  });
  data.specs = specs;

  // Açıklama
  for (const sel of ['.classifiedDescription','[class*="classified-description"]','[id*="description"]']) {
    const el = document.querySelector(sel);
    if (el && !isInsideModal(el)) { const t = el.innerText?.slice(0,600)?.trim(); if (t) { data.description = t; break; } }
  }

  // Konum
  for (const sel of ['.classifiedInfoAddress','[class*="location"]','[class*="address"]']) {
    const el = document.querySelector(sel);
    if (el && !isInsideModal(el)) { const t = el.innerText?.trim(); if (t) { data.location = t; break; } }
  }

  data.url = window.location.href;
  return data;
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'scrape') {
    sendResponse({ success: true, data: scrapeListingData() });
  }
  return true;
});
