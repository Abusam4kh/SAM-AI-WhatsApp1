require("dotenv").config();

const qrcode = require("qrcode-terminal");
const { Client, LocalAuth } = require("whatsapp-web.js");
const { replyTo } = require("./gemini");

const client = new Client({
  authStrategy: new LocalAuth({ clientId: "sam-ai-whatsapp" }),
  puppeteer: {
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"]
  }
});

const queues = new Map();

function enqueue(chatId, task) {
  const previous = queues.get(chatId) || Promise.resolve();
  const next = previous.catch(() => {}).then(task);
  queues.set(chatId, next);
  return next.finally(() => {
    if (queues.get(chatId) === next) queues.delete(chatId);
  });
}

client.on("qr", qr => {
  console.log("Scan this QR code using WhatsApp > Linked devices:");
  qrcode.generate(qr, { small: true });
});

client.on("authenticated", () => console.log("WhatsApp authenticated."));
client.on("ready", () => console.log("SAM AI WhatsApp is ready."));
client.on("auth_failure", message => console.error("WhatsApp auth failure:", message));
client.on("disconnected", reason => console.warn("WhatsApp disconnected:", reason));

client.on("message", message => {
  if (message.fromMe || message.from.endsWith("@g.us") || message.isStatus) return;
  const text = (message.body || "").trim();
  if (!text) return;

  enqueue(message.from, async () => {
    try {
      await message.sendStateTyping();
      const answer = await replyTo(message.from, text);
      await message.reply(answer);
    } catch (error) {
      console.error("Message handling failed:", error);
      await message.reply("عذراً، حصلت مشكلة أثناء تجهيز الرد. جرّب بعد قليل.");
    } finally {
      try { await message.clearState(); } catch {}
    }
  });
});

process.on("SIGINT", async () => {
  console.log("Stopping SAM...");
  try { await client.destroy(); } finally { process.exit(0); }
});

client.initialize();
