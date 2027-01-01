require("dotenv").config();

const qrcode = require("qrcode-terminal");
const pino = require("pino");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { replyTo, transcribeAudio } = require("./gemini");
const { generateSpeech } = require("./elevenlabs");
const { findSupportedVideoUrl, downloadVideoFromBoxland } = require("./downloader");
const { clearHistory } = require("./store");
const { getMemory, rememberFromMessage, forgetFact, clearMemory } = require("./memory");

const queues = new Map();
let socket;
let reconnectTimer;

function enqueue(chatId, task) {
  const previous = queues.get(chatId) || Promise.resolve();
  const next = previous.catch(() => {}).then(task);
  queues.set(chatId, next);
  return next.finally(() => {
    if (queues.get(chatId) === next) queues.delete(chatId);
  });
}

function getInnerMessage(message) {
  const content = message.message || {};
  return content.ephemeralMessage?.message
    || content.viewOnceMessage?.message
    || content.viewOnceMessageV2?.message
    || content;
}

function getMessageText(message) {
  const item = getInnerMessage(message);
  return (
    item.conversation
    || item.extendedTextMessage?.text
    || item.imageMessage?.caption
    || item.videoMessage?.caption
    || item.documentMessage?.caption
    || item.buttonsResponseMessage?.selectedDisplayText
    || item.listResponseMessage?.title
    || ""
  ).trim();
}

async function startBot() {
  const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    Browsers,
    downloadMediaMessage
  } = await import("@whiskeysockets/baileys");

  const { state, saveCreds } = await useMultiFileAuthState("auth_info_baileys");

  socket = makeWASocket({
    auth: state,
    browser: Browsers.ubuntu("SAM AI WhatsApp"),
    logger: pino({ level: "silent" }),
    markOnlineOnConnect: false,
    syncFullHistory: false
  });

  socket.ev.on("creds.update", saveCreds);

  socket.ev.on("connection.update", ({ connection, lastDisconnect, qr }) => {
    if (qr && !state.creds.registered) {
      const readline = require("node:readline");
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      rl.question("\nEnter WhatsApp number with country code (digits only, e.g. 9677XXXXXXXX): ", async phone => {
        rl.close();
        const phoneNumber = phone.replace(/\D/g, "");
        if (!/^[0-9]{8,15}$/.test(phoneNumber)) {
          console.error("رقم الهاتف غير صحيح. أوقف البوت وشغّله مجدداً.");
          process.exit(1);
          return;
        }
        try {
          const code = await socket.requestPairingCode(phoneNumber);
          console.log("\nWhatsApp pairing code: " + code.match(/.{1,4}/g).join("-"));
          console.log("في واتساب: الأجهزة المرتبطة > ربط جهاز > الربط برقم الهاتف، ثم أدخل الرمز.");
        } catch (error) {
          console.error("تعذر إنشاء رمز الربط:", error.message);
        }
      });
    }

    if (connection === "open") {
      console.log("✅ SAM AI WhatsApp متصل وجاهز لاستقبال الرسائل.");
    }

    if (connection === "close") {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      if (statusCode === DisconnectReason.loggedOut) {
        console.error("تم تسجيل الخروج من واتساب. احذف جلسة الربط فقط إذا أردت ربط الحساب من جديد.");
        return;
      }

      console.warn("انقطع الاتصال. ستتم محاولة إعادة الاتصال بعد 5 ثوانٍ.");
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        startBot().catch(error => console.error("Reconnect failed:", error));
      }, 5000);
    }
  });

  socket.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;

    for (const message of messages) {
      const chatId = message.key?.remoteJid;
      if (!chatId || message.key.fromMe || chatId.endsWith("@g.us")
        || chatId === "status@broadcast" || chatId.endsWith("@broadcast")) continue;

      const text = getMessageText(message);
      const audioMessage = getInnerMessage(message).audioMessage;
      const videoUrl = !audioMessage ? findSupportedVideoUrl(text) : null;
      if (!text && !audioMessage) continue;

      enqueue(chatId, async () => {
        try {
          const voiceReplyEnabled = Boolean(audioMessage) && process.env.ENABLE_VOICE_REPLIES === "true";
          await socket.sendPresenceUpdate(voiceReplyEnabled ? "recording" : "composing", chatId);

          if (!audioMessage && ["/forget", "امسحي ذاكرتك", "امسح ذاكرتي"].includes(text.trim().toLowerCase())) {
            clearHistory(chatId);
            clearMemory(chatId);
            await socket.sendMessage(chatId, {
              text: "تم مسح سجل محادثتنا وذاكرتي عنك. نبدأ من جديد 🌷"
            }, { quoted: message });
            return;
          }

          if (!audioMessage && ["/memory", "ذاكرتي", "ماذا تتذكرين عني"].includes(text.trim().toLowerCase())) {
            const facts = getMemory(chatId);
            await socket.sendMessage(chatId, {
              text: facts.length
                ? "هذه الأشياء التي طلبت مني تذكرها:\n• " + facts.join("\n• ") + "\n\nلمسحها أرسل /forget"
                : "لا توجد معلومات محفوظة عنك حتى الآن. قل لي مثلاً: تذكري أن اسمي ... أو احفظي أنني أفضل ... 🌷"
            }, { quoted: message });
            return;
          }
          if (!audioMessage && text.trim().startsWith("انسَي ")) {
            const phrase = text.trim().slice("انسَي ".length).trim();
            const removed = forgetFact(chatId, phrase);
            await socket.sendMessage(chatId, {
              text: removed ? "حاضر، نسيت هذه المعلومة عنك 🌷" : "لم أجد هذه المعلومة في ذاكرتي."
            }, { quoted: message });
            return;
          }

          if (videoUrl) {
            if (!process.env.BOXLAND_API_KEY) {
              await socket.sendMessage(chatId, {
                text: "خدمة تنزيل الفيديو غير مفعّلة بعد. أضف BOXLAND_API_KEY إلى ملف .env ثم أعد تشغيل SAM."
              }, { quoted: message });
              return;
            }
            try {
              console.log("📥 جارٍ تنزيل فيديو من الرابط...");
              const video = await downloadVideoFromBoxland(videoUrl);
              await socket.sendMessage(chatId, {
                video: video.buffer,
                mimetype: video.mimetype,
                caption: "🎬 " + video.title + "\\nالمصدر: " + video.site
              }, { quoted: message });
              console.log("✅ تم إرسال الفيديو إلى واتساب.");
            } catch (downloadError) {
              console.warn("Video download failed:", downloadError.message);
              await socket.sendMessage(chatId, {
                text: "تعذر تنزيل الفيديو: " + downloadError.message
              }, { quoted: message });
            }
            return;
          }

          let userText = text;
          if (audioMessage) {
            const audioBuffer = await downloadMediaMessage(
              message,
              "buffer",
              {},
              { logger: pino({ level: "silent" }), reuploadRequest: socket.updateMediaMessage }
            );
            if (!audioBuffer || audioBuffer.length > 15 * 1024 * 1024) {
              throw new Error("التسجيل الصوتي فارغ أو أكبر من 15 ميجابايت.");
            }
            const mimeType = (audioMessage.mimetype || "audio/ogg").split(";")[0];
            console.log("🎤 جارٍ فهم رسالة صوتية...");
            userText = await transcribeAudio(Buffer.from(audioBuffer), mimeType);
            console.log("📝 تم تحويل التسجيل إلى نص.");
          }
          rememberFromMessage(chatId, userText);
          const answer = await replyTo(chatId, userText);
          if (audioMessage && process.env.ENABLE_VOICE_REPLIES === "true") {
            try {
              console.log("🔊 جارٍ إنشاء الرد الصوتي...");
              const replyAudio = await generateSpeech(answer);
              const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "sam-tts-"));
              const audioPath = path.join(tempDir, "reply.mp3");
              try {
                fs.writeFileSync(audioPath, replyAudio);
                await socket.sendMessage(chatId, {
                  audio: { url: audioPath },
                  mimetype: "audio/mpeg",
                  ptt: true,
                  convertAudio: true
                }, { quoted: message });
              } finally {
                fs.rmSync(tempDir, { recursive: true, force: true });
              }
              console.log("✅ تم إرسال الرد الصوتي بصيغة OGG Opus.");
            } catch (ttsError) {
              console.warn("Voice generation unavailable or quota exhausted; sending text instead:", ttsError.message);
              await socket.sendPresenceUpdate("composing", chatId);
              await socket.sendMessage(chatId, { text: answer }, { quoted: message });
            }
          } else {
            await socket.sendMessage(chatId, { text: answer }, { quoted: message });
          }
        } catch (error) {
          console.error("Message handling failed:", error);
          try {
            await socket.sendMessage(chatId, {
              text: "عذراً، حصلت مشكلة أثناء تجهيز الرد. جرّب بعد قليل."
            }, { quoted: message });
          } catch (sendError) {
            console.error("Could not send error reply:", sendError);
          }
        } finally {
          try { await socket.sendPresenceUpdate("paused", chatId); } catch {}
        }
      });
    }
  });
}

process.on("SIGINT", async () => {
  console.log("\nإيقاف SAM...");
  clearTimeout(reconnectTimer);
  try { socket?.end(undefined); } catch {}
  process.exit(0);
});

startBot().catch(error => {
  console.error("تعذر تشغيل SAM:", error);
  process.exitCode = 1;
});