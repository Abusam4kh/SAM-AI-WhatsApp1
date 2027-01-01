async function generateSpeech(text) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  const voiceId = process.env.ELEVENLABS_VOICE_ID;
  if (!apiKey) throw new Error("ELEVENLABS_API_KEY غير مضبوط في ملف .env.");
  if (!voiceId) throw new Error("ELEVENLABS_VOICE_ID غير مضبوط في ملف .env.");

  const modelId = process.env.ELEVENLABS_MODEL || "eleven_multilingual_v2";
  const outputFormat = process.env.ELEVENLABS_OUTPUT_FORMAT || "mp3_44100_128";
  const url = new URL(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`);
  url.searchParams.set("output_format", outputFormat);

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json",
      "Accept": "audio/mpeg"
    },
    body: JSON.stringify({ text, model_id: modelId }),
    signal: AbortSignal.timeout(60000)
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    let message = detail;
    try {
      const parsed = JSON.parse(detail);
      message = parsed.detail?.message || parsed.detail?.status || parsed.message || detail;
    } catch {}
    throw new Error(`ElevenLabs API (${response.status}): ${String(message).slice(0, 300)}`);
  }

  const audio = Buffer.from(await response.arrayBuffer());
  if (!audio.length) throw new Error("ElevenLabs أعاد ملفاً صوتياً فارغاً.");
  if (audio.length > 15 * 1024 * 1024) throw new Error("ملف الصوت أكبر من 15 ميجابايت.");
  return audio;
}

module.exports = { generateSpeech };
