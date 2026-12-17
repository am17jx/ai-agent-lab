// عملية منفصلة تحوّل الكلام لنص بنموذج Whisper، على هذا الجهاز. منفصلة لأن عطل بكرت الشاشة يطفي العملية كلها،
// ولأن النموذج ياخذ قريب 2 GB من الذاكرة وترجع لما تنسد.
// الإنترنت مسموح وقت التنزيل بس (download). بعده الصوت ما يطلع من الجهاز
import path from 'node:path';
import { env, pipeline } from '@huggingface/transformers';

const { home, model, revision, dtype, device, download } = JSON.parse(process.argv[2]);
const send = (message) => process.connected && process.send(message);

process.on('disconnect', () => process.exit(0)); // البرنامج انسد

env.cacheDir = home;
env.allowRemoteModels = download;
// pipeline تنسى رقم النسخة لما تتأكد شنو ملفات النموذج، فبدون إنترنت ما تلكاها.
// التنزيل يحطها بمجلد اسمه رقم النسخة، فبعده نقراه كنموذج محلي عادي
env.localModelPath = path.join(home, model);
const [source, options] = download ? [model, { revision, progress_callback: onProgress }] : [revision, {}];

const files = new Map(); // الملف ← { loaded, total }
let told = 0;
function onProgress({ status, file, loaded, total }) {
  if (status !== 'progress') return;
  files.set(file, { loaded, total });
  if (Date.now() - told < 250 && loaded < total) return;
  told = Date.now();
  send({ op: 'progress', loaded: [...files.values()].reduce((sum, f) => sum + f.loaded, 0) });
}

try {
  const asr = await pipeline('automatic-speech-recognition', source, { dtype, device, ...options });
  // أول تشغيل يجهّز كرت الشاشة ويبين إذا ما يتحمل، فيصير هسه مو وية كلام المستخدم
  await asr(new Float32Array(16_000), { language: 'english', task: 'transcribe', max_new_tokens: 4 });
  let last = Promise.resolve();
  process.on('message', ({ id, pcm, language }) => {
    last = last.then(async () => {
      try {
        const samples = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength));
        const { text } = await asr(Float32Array.from(samples, (s) => s / 32768), { language, task: 'transcribe' });
        send({ op: 'text', id, text });
      } catch (err) {
        send({ op: 'text', id, error: err.message });
      }
    });
  });
  send({ op: 'ready' });
} catch (err) {
  process.send({ op: 'failed', error: err.message }, () => process.exit(1));
}
