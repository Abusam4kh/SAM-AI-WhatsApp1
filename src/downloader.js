const SUPPORTED_HOSTS = [
  "youtube.com", "youtu.be", "m.youtube.com",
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

async function getVideoDownloadLink(videoUrl) {
  const apiKey = process.env.BOXLAND_API_KEY;
  if (!apiKey) throw new Error("مفتاح خدمة تنزيل الفيديو غير مضبوط في ملف .env.");

  const endpoint = new URL("https://boxland.app/api/v1/video/info");
  endpoint.searchParams.set("url", videoUrl);

  const response = await fetch(endpoint, {
    headers: { "X-API-Key": apiKey },
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) {
    throw new Error(response.status === 429
      ? "انتهت الحصة المجانية اليومية لخدمة التنزيل."
      : "خدمة التنزيل لم تتمكن من معالجة الرابط حالياً (HTTP " + response.status + ").");
  }

  const payload = await response.json();
  const info = payload?.data || payload?.result || payload;
  const formats = Array.isArray(info?.formats) ? info.formats : [];
  const chosen = formats.find(item =>
    item && item.download_url && String(item.ext || item.format || "").toLowerCase().includes("mp4")
  ) || formats.find(item => item?.download_url);

  const downloadUrl = chosen?.download_url || info?.download_url;
  if (!downloadUrl || typeof downloadUrl !== "string") {
    throw new Error("لم تُرجع الخدمة رابط تنزيل صالحاً لهذا الفيديو.");
  }

  const host = new URL(videoUrl).hostname.replace(/^www\./, "");
  return { downloadUrl, site: host };
}

module.exports = { findSupportedVideoUrl, getVideoDownloadLink };
