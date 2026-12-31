const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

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

function runYtDlp(url, outputDir) {
  return new Promise((resolve, reject) => {
    const args = [
      "-m", "yt_dlp",
      "--no-playlist",
      "--no-warnings",
      "--newline",
      "--max-filesize", "45M",
      "-f", "bv*+ba/b",
      "--merge-output-format", "mp4",
      "--print", "after_move:filepath",
      "-o", path.join(outputDir, "%(id)s.%(ext)s"),
      "--",
      url
    ];

    const child = spawn("python", args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("انتهت مهلة تنزيل الفيديو. جرّب رابطاً آخر أو أعد المحاولة."));
    }, 4 * 60 * 1000);

    child.stdout.on("data", chunk => { stdout += chunk.toString(); });
    child.stderr.on("data", chunk => { stderr += chunk.toString(); });
    child.on("error", error => {
      clearTimeout(timer);
      if (error.code === "ENOENT") reject(new Error("لم يتم العثور على Python. ثبّت Python وyt-dlp على Termux أولاً."));
      else reject(error);
    });
    child.on("close", code => {
      clearTimeout(timer);
      if (code !== 0) {
        const details = stderr.trim().split("\n").slice(-4).join(" ").slice(0, 500);
        reject(new Error(details || "فشل yt-dlp في استخراج الفيديو من هذا الرابط."));
        return;
      }
      const candidates = stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      const filePath = candidates.reverse().find(candidate => candidate.startsWith(outputDir + path.sep) && fs.existsSync(candidate));
      if (!filePath) {
        reject(new Error("اكتمل أمر التنزيل لكن لم يتم العثور على ملف الفيديو."));
        return;
      }
      resolve(filePath);
    });
  });
}

async function downloadVideoLocally(videoUrl) {
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), "sam-video-"));
  try {
    const filePath = await runYtDlp(videoUrl, outputDir);
    const stats = fs.statSync(filePath);
    const maxBytes = 45 * 1024 * 1024;
    if (!stats.size) throw new Error("ملف الفيديو فارغ.");
    if (stats.size > maxBytes) throw new Error("حجم الفيديو أكبر من الحد المسموح (45 ميجابايت).");

    const host = new URL(videoUrl).hostname.replace(/^www\./, "");
    return {
      buffer: fs.readFileSync(filePath),
      title: path.basename(filePath, path.extname(filePath)).slice(0, 150) || "فيديو",
      site: host,
      mimetype: path.extname(filePath).toLowerCase() === ".mp4" ? "video/mp4" : "video/mp4"
    };
  } finally {
    fs.rmSync(outputDir, { recursive: true, force: true });
  }
}

module.exports = { findSupportedVideoUrl, downloadVideoLocally };
