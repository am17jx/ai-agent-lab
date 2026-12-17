// تجهيز الصوت قبل النموذج: عينات Int16 بقناة وحدة و 16kHz
const RATE = 16_000;
const FRAME = 480; // 30ms
const MAX_FRAMES = Math.floor((28 * RATE) / FRAME); // Whisper يسمع 30 ثانية بالمرة، والباقي يضيع
const MIN_FRAMES = Math.floor((18 * RATE) / FRAME); // القطع يصير بعد هذا الحد، بأهدأ مكان
const PAUSE = 5; // إطارات: 150ms، حتى القطع يصير بين الكلمات مو بنص حرف
const VOICE = 260; // أهدأ من هذا ضوضاء غرفة (الكلام بالمايك أعلى بهواي)
const MIN_VOICED = 4; // إطارات بيها صوت: أقل منها طقة أو نفس

// قوة الصوت بكل إطار
function levels(samples) {
  const out = new Float64Array(Math.ceil(samples.length / FRAME));
  for (let f = 0; f < out.length; f++) {
    const end = Math.min(samples.length, (f + 1) * FRAME);
    let sum = 0;
    for (let i = f * FRAME; i < end; i++) sum += samples[i] * samples[i];
    out[f] = Math.sqrt(sum / (end - f * FRAME));
  }
  return out;
}

// مقاطع جاهزة للنموذج بترتيبها. المقطع الساكت ينشال: النموذج يخترع كلام إذا سمع سكوت
function segments(samples) {
  const level = levels(samples);
  const out = [];
  let from = 0;
  while (from < level.length) {
    let to = level.length;
    if (to - from > MAX_FRAMES) {
      let quietest = Infinity;
      for (let f = from + MIN_FRAMES; f + PAUSE <= from + MAX_FRAMES; f++) {
        let sum = 0;
        for (let i = 0; i < PAUSE; i++) sum += level[f + i];
        if (sum < quietest) [quietest, to] = [sum, f + Math.floor(PAUSE / 2)];
      }
    }
    if (level.subarray(from, to).filter((l) => l > VOICE).length >= MIN_VOICED) out.push(samples.subarray(from * FRAME, Math.min(samples.length, to * FRAME)));
    from = to;
  }
  return out;
}

// جمل تعلمها النموذج من ترجمات الأفلام ويكتبها لما ما يفهم الصوت. تنشال إذا كانت هي كل النص
const INVENTED = [/^ترجمة نانسي قنقر$/, /^(لا تنسوا )?(ال)?اشتر(كوا|اك) (في|ب) ?القناة$/, /^شكرا (لكم )?(على |لل)(ال)?مشاهدة$/, /^(thanks|thank you) for watching$/i, /^subtitles by\b.*/i];
function cleanText(text) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  const plain = clean.replace(/[ً-ْ]/g, '').replace(/[.،,!؟?…]+/g, '').trim();
  return INVENTED.some((r) => r.test(plain)) ? '' : clean;
}

module.exports = { RATE, segments, cleanText };
