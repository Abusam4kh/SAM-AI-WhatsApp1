const SUPPORTED_HOSTS = [
  "tiktok.com", "vm.tiktok.com", "vt.tiktok.com",
  "instagram.com", "facebook.com", "fb.watch",
  "x.com", "twitter.com", "pinterest.com", "pin.it",
  "vimeo.com", "dailymotion.com", "reddit.com"
];

function findSupportedVideoUrl(text) {
  const match = String(text || "").match(/https?:\/\/[^\s<>]+/i);
  if (!match) return null;

  const candidate = match[0].replace(/[),.!?\]}]+$/g, "");
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (!SUPPORTED_HOSTS.some(domain => host === domain || host.endsWith("." + domain))) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

async function downloadVideoFromBoxland(videoUrl) {
  const apiKey = process.env.BOXLAND_API_KEY;
  if (!apiKey) throw new Error("لم يتم إعداد مفتاح Boxland API في ملف .env.");

  const infoUrl = new URL("https://boxland.app/api/v1/video/info");
  infoUrl.searchParams.set("url", videoUrl);

  const infoResponse = await fetch(infoUrl, {
    headers: { "X-API-Key": apiKey, "Accept": "application/json" },
    signal: AbortSignal.timeout(45000)
  });

  let info;
  try { info = await infoResponse.json(); }
  catch { throw new Error("استجابة خدمة التنزيل غير مفهومة."); }

  if (!infoResponse.ok) {
    throw new Error(info?.error?.message || "تعذر استخراج الفيديو من الرابط.");
  }

  if (info.type !== "video" || !Array.isArray(info.formats)) {
    throw new Error("هذا الرابط لا يحتوي على فيديو قابل للتنزيل.");
  }

  const format = info.formats.find(item =>
    item.kind === "video" && item.ext === "mp4" && item.download_url
  ) || info.formats.find(item => item.kind === "video" && item.download_url);

  if (!format) throw new Error("لم توفر المنصة رابط فيديو مناسباً.");

  let downloadUrl;
  try { downloadUrl = new URL(format.download_url); }
  catch { throw new Error("رابط التنزيل الذي أعادته الخدمة غير صالح."); }

  if (downloadUrl.protocol !== "https:" || downloadUrl.hostname !== "boxland.app") {
    throw new Error("رفض رابط تنزيل غير موثوق.");
  }

  const videoResponse = await fetch(downloadUrl, {
    signal: AbortSignal.timeout(90000),
    redirect: "follow"
  });

  if (!videoResponse.ok) throw new Error("فشل تنزيل ملف الفيديو.");

  const contentLength = Number(videoResponse.headers.get("content-length") || 0);
  const maxBytes = 45 * 1024 * 1024;
  if (contentLength > maxBytes) throw new Error("حجم الفيديو أكبر من الحد المسموح (45 ميجابايت).");

  const bytes = Buffer.from(await videoResponse.arrayBuffer());
  if (!bytes.length) throw new Error("ملف الفيديو فارغ.");
  if (bytes.length > maxBytes) throw new Error("حجم الفيديو أكبر من الحد المسموح (45 ميجابايت).");

  return {
    buffer: bytes,
    title: String(info.title || "فيديو").slice(0, 180),
    site: String(info.site || info.platform || "Video"),
    mimetype: format.ext === "mp4" ? "video/mp4" : (videoResponse.headers.get("content-type") || "video/mp4")
  };
}

module.exports = { findSupportedVideoUrl, downloadVideoFromBoxland };
