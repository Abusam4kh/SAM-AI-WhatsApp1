const fs = require("node:fs");
const path = require("node:path");

const dataDir = path.join(process.cwd(), "data");
const memoryFile = path.join(dataDir, "memory.json");
const MAX_FACTS = 30;

function readAll() {
  fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(memoryFile)) fs.writeFileSync(memoryFile, "{}", "utf8");
  try {
    const data = JSON.parse(fs.readFileSync(memoryFile, "utf8"));
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

function getMemory(chatId) {
  const all = readAll();
  return Array.isArray(all[chatId]) ? all[chatId] : [];
}

// Save only facts the user explicitly marks as something to remember.
function rememberFromMessage(chatId, message) {
  const text = String(message || "").trim();
  if (!text || text.length > 500) return false;

  const patterns = [
    /^(?:تذكري|تذكر|احفظي|احفظ|خلي(?:ها)? في بالك|سجلي عندك)\s*[:،-]?\s*(.+)$/i,
    /^(?:أنا اسمي|اسمي|اسمي هو)\s+(.+)$/i,
    /^(?:أفضل|افضل|أحب|احب|ما أحب|ما احب)\s+(.+)$/i
  ];

  let fact = "";
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      fact = (match[1] || "").trim();
      break;
    }
  }
  if (!fact) return false;

  // Never store obvious credentials or sensitive authentication material.
  if (/(password|passwd|كلمة المرور|رمز التحقق|otp|api[_ -]?key|مفتاح api|token|كود الدخول)/i.test(fact)) {
    return false;
  }

  const all = readAll();
  const facts = Array.isArray(all[chatId]) ? all[chatId] : [];
  const normalized = fact.toLocaleLowerCase();
  const existing = facts.findIndex(item => String(item).toLocaleLowerCase() === normalized);
  if (existing >= 0) facts.splice(existing, 1);
  facts.push(fact);
  all[chatId] = facts.slice(-MAX_FACTS);
  fs.writeFileSync(memoryFile, JSON.stringify(all, null, 2), "utf8");
  return true;
}

function forgetFact(chatId, phrase) {
  const all = readAll();
  const facts = Array.isArray(all[chatId]) ? all[chatId] : [];
  const needle = String(phrase || "").trim().toLocaleLowerCase();
  if (!needle) return false;
  const kept = facts.filter(fact => !String(fact).toLocaleLowerCase().includes(needle));
  if (kept.length === facts.length) return false;
  if (kept.length) all[chatId] = kept;
  else delete all[chatId];
  fs.writeFileSync(memoryFile, JSON.stringify(all, null, 2), "utf8");
  return true;
}

function clearMemory(chatId) {
  const all = readAll();
  delete all[chatId];
  fs.writeFileSync(memoryFile, JSON.stringify(all, null, 2), "utf8");
}

module.exports = { getMemory, rememberFromMessage, forgetFact, clearMemory };
