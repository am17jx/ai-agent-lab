// تسجيل المايك بالمتصفح، وتحويله لعينات يفهمها النموذج (قناة وحدة، 16kHz). الصوت يروح للسيرفر المحلي بس
import { tr } from './lang';
const RATE = 16_000;
export const MAX_SECONDS = 5 * 60;

export interface Recording {
  level: () => number; // 0 إلى 1، لشريط الصوت
  stop: () => Promise<ArrayBuffer>; // يطفي المايك ويرجع العينات
  cancel: () => void;
}

const REASONS: Record<string, string> = {
  NotAllowedError: tr('المتصفح مانع المايك. اضغط على العلامة اللي يم عنوان الصفحة واسمح بيه', 'The browser is blocking the microphone. Click the icon next to the page address and allow it'),
  NotFoundError: tr('ما لكينا مايك موصول بالجهاز', 'We found no microphone connected to this computer'),
  NotReadableError: tr('المايك ما يشتغل هسه. ممكن برنامج ثاني ماسكه', "The microphone isn't working right now. Another program may be using it"),
};
export const micError = (err: unknown) => REASONS[(err as Error | undefined)?.name ?? ''] ?? tr('ما كدرنا نشغّل المايك', "We couldn't start the microphone");

// عينات المتصفح (-1 إلى 1) إلى Int16
export function toPcm(samples: Float32Array): ArrayBuffer {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767);
  return out.buffer;
}

export async function record(): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotSupportedError');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const context = new AudioContext();
  const meter = context.createAnalyser();
  meter.fftSize = 1024;
  context.createMediaStreamSource(stream).connect(meter);
  const wave = new Float32Array(meter.fftSize);

  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => chunks.push(e.data);
  const ended = new Promise<void>((resolve) => { recorder.onstop = () => resolve(); });
  recorder.start();

  const release = () => {
    if (recorder.state !== 'inactive') recorder.stop();
    stream.getTracks().forEach((t) => t.stop()); // علامة التسجيل تروح من المتصفح
    if (context.state !== 'closed') context.close();
  };
  return {
    level() {
      meter.getFloatTimeDomainData(wave);
      let sum = 0;
      for (const v of wave) sum += v * v;
      return Math.min(1, Math.sqrt(sum / wave.length) * 6);
    },
    async stop() {
      release();
      await ended;
      const sound = await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer();
      const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(sound); // يحوّل لـ 16kHz بنفسه
      return toPcm(audio.getChannelData(0));
    },
    cancel: release,
  };
}

// الكلام ينضاف مكان المؤشر، وبينه وبين اللي حوله مسافة وحدة
export function insertSpoken(text: string, start: number, end: number, spoken: string): { text: string; caret: number } {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const tail = after && !/^[\s.,،؛:!?؟)]/.test(after) ? ' ' : '';
  return { text: `${before}${lead}${spoken}${tail}${after}`, caret: before.length + lead.length + spoken.length };
}

export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
