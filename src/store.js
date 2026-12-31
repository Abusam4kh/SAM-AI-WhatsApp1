const fs = require("node:fs");
const path = require("node:path");

const dataDir = path.join(process.cwd(), "data");
const historyFile = path.join(dataDir, "history.json");
const maxMessages = Math.max(4, Number(process.env.MAX_HISTORY_MESSAGES || 20));

function ensureStore() {
  fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(historyFile)) fs.writeFileSync(historyFile, "{}", "utf8");
}

function readAll() {
  ensureStore();
  try { return JSON.parse(fs.readFileSync(historyFile, "utf8")); }
  catch { return {}; }
}

function getHistory(chatId) {
  const all = readAll();
  return Array.isArray(all[chatId]) ? all[chatId] : [];
}

function appendMessage(chatId, role, text) {
  const all = readAll();
  const history = Array.isArray(all[chatId]) ? all[chatId] : [];
  history.push({ role, text: String(text), at: new Date().toISOString() });
  all[chatId] = history.slice(-maxMessages);
  fs.writeFileSync(historyFile, JSON.stringify(all, null, 2), "utf8");
}

function clearHistory(chatId) {
  const all = readAll();
  delete all[chatId];
  fs.writeFileSync(historyFile, JSON.stringify(all, null, 2), "utf8");
}

module.exports = { getHistory, appendMessage, clearHistory };
