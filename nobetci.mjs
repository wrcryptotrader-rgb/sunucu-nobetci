// Sunucu nöbetçisi: GitHub Actions her ~5 dakikada bir sitelerimizi kontrol eder, ulaşılamazsa Telegram'dan haber verir.
// Sunucudan ve bilgisayardan bağımsız çalışır. Gizli değerler (TELEGRAM_TOKEN, CHAT_ID) GitHub Secrets'ta durur.
import fs from 'node:fs';

const SITES = [
  { ad: 'Canlı grafik uygulaması', url: 'https://sinyal.hlradar.duckdns.org/health' },
  { ad: 'HL Radar', url: 'https://hlradar.duckdns.org/api/health' },
  { ad: 'Sinyal Ofisi', url: 'https://ofis.hlradar.duckdns.org/api/saglik' },
];
const HATIRLAT_DK = 60;            // site kapalıyken tekrar haber verme aralığı
const CANLI_GUN = 25;              // GitHub 60 gün değişiklik görmezse zamanlayıcıyı durdurur → bu sıklıkta not yazılır
const DOSYA = 'durum.json';
const { TELEGRAM_TOKEN, CHAT_ID, DENEME } = process.env;
const simdi = Date.now();
const saat = t => new Date(t).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const sure = ms => (ms < 3600e3 ? `${Math.max(1, Math.round(ms / 60e3))} dakika` : `${(ms / 3600e3).toFixed(1).replace('.', ',')} saat`);

let durum = {};
try { durum = JSON.parse(fs.readFileSync(DOSYA, 'utf8')); } catch {}
durum.siteler ??= {};

async function yokla(url) {
  for (let deneme = 1; deneme <= 2; deneme++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'sunucu-nobetci' } });
      if (r.ok) return null;
      if (deneme === 2) return `HTTP ${r.status}`;
    } catch (e) { if (deneme === 2) return e.name === 'TimeoutError' ? '20 sn içinde cevap yok' : 'bağlanılamadı'; }
    await new Promise(r => setTimeout(r, 30_000));
  }
}
async function yaz(text) {
  if (!TELEGRAM_TOKEN || !CHAT_ID) { console.log('(Telegram ayarlı değil)', text); return; }
  const r = await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: CHAT_ID, text, parse_mode: 'HTML', disable_web_page_preview: true }),
  });
  if (!r.ok) { console.log('Telegram hatası', r.status); process.exitCode = 1; }
}

const sonuc = await Promise.all(SITES.map(async s => ({ ...s, hata: await yokla(s.url) })));
const mesaj = [];
for (const s of sonuc) {
  const d = durum.siteler[s.url] ?? {};
  if (s.hata) {
    if (!d.kapaliSince) { d.kapaliSince = simdi; d.sonUyari = simdi; mesaj.push(`⚠️ <b>${s.ad}</b> cevap vermiyor (${s.hata})`); }
    else if (simdi - d.sonUyari >= HATIRLAT_DK * 60e3) { d.sonUyari = simdi; mesaj.push(`⚠️ <b>${s.ad}</b> hâlâ cevap vermiyor — ${sure(simdi - d.kapaliSince)}dır (${s.hata})`); }
  } else if (d.kapaliSince) {
    mesaj.push(`✅ <b>${s.ad}</b> düzeldi (${sure(simdi - d.kapaliSince)} kapalı kaldı)`);
    delete d.kapaliSince; delete d.sonUyari;
  }
  durum.siteler[s.url] = d;
  console.log(s.ad, s.hata ?? 'tamam');
}
const hepsi = sonuc.every(s => s.hata);
if (mesaj.length) {
  const ek = hepsi && mesaj.some(m => m.startsWith('⚠️')) ? '\nÜç site birden kapalıysa sunucu kapanmış olabilir (Hetzner paneline bak).' : '';
  await yaz(`🛰️ <b>Sunucu nöbetçisi</b> · ${saat(simdi)}\n${mesaj.join('\n')}${ek}`);
}
if (DENEME === 'true') await yaz(`🛰️ <b>Sunucu nöbetçisi</b> deneme mesajı — çalışıyor.\n${sonuc.map(s => `${s.hata ? '⚠️' : '✅'} ${s.ad}${s.hata ? `: ${s.hata}` : ''}`).join('\n')}`);
if (!durum.canliNot || simdi - durum.canliNot > CANLI_GUN * 86400e3) durum.canliNot = simdi;
fs.writeFileSync(DOSYA, JSON.stringify(durum, null, 1) + '\n');
