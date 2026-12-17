// الكتابة بالصوت: زر المايك، وشريط التسجيل اللي ياخذ مكان الأدوات، ونافذة تنزيل النموذج أول مرة
import { Check, Mic, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorCode, errorText, type SpeechStatus } from './client';
import { LANG, tr } from './lang';
import { buttons, Dialog, IconButton, Segmented, toast } from './parts';
import { useStored } from './storage';
import { clock, MAX_SECONDS, micError, record, type Recording } from './microphone';

type Language = 'ar' | 'en';
type Phase = 'off' | 'starting' | 'recording' | 'writing';

export interface Voice {
  phase: Phase;
  setup: boolean;
  recording: Recording | null;
  language: Language;
  setLanguage: (language: Language) => void;
  start: () => void;
  finish: () => void;
  cancel: () => void;
  closeSetup: () => void;
}

let known = false; // النموذج نازل: ما نسأل السيرفر كل مرة

// onText: النص جاهز. scope: مسودة ثانية انفتحت بنفس المربع، فالتسجيل يتوقف
export function useVoice(scope: string, onText: (text: string, scope: string) => void): Voice {
  const [phase, setPhase] = useState<Phase>('off');
  const [setup, setSetup] = useState(false);
  const [language, setLanguage] = useStored<Language>('voice-language', LANG);
  const recording = useRef<Recording | null>(null);
  const attempt = useRef(0); // كل بداية أو إلغاء رقم جديد، والجواب المتأخر ينهمل
  const request = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    attempt.current++;
    recording.current?.cancel();
    recording.current = null;
    request.current?.abort();
    setPhase('off');
  }, []);
  useEffect(() => cancel, [cancel, scope]); // المايك ما يبقى شغال بعد ما تنسد الصفحة

  const start = async () => {
    if (phase !== 'off') return;
    const mine = ++attempt.current;
    setPhase('starting');
    try {
      known ||= (await api.speech()).state === 'ready';
      if (mine !== attempt.current) return;
      if (!known) {
        setPhase('off');
        setSetup(true);
        return;
      }
    } catch (err) {
      setPhase('off');
      toast(errorText(err));
      return;
    }
    try {
      const now = await record();
      if (mine !== attempt.current) return now.cancel();
      recording.current = now;
      setPhase('recording');
      api.warmSpeech().catch(() => {}); // النموذج يتحمل وإنت تحچي
    } catch (err) {
      if (mine !== attempt.current) return;
      setPhase('off');
      toast(micError(err));
    }
  };

  const finish = async () => {
    const now = recording.current;
    if (!now) return;
    recording.current = null;
    const mine = attempt.current;
    setPhase('writing');
    const controller = new AbortController();
    request.current = controller;
    try {
      const { text } = await api.transcribe(await now.stop(), language, controller.signal);
      if (mine !== attempt.current) return;
      if (text) onText(text, scope);
      else toast(tr('ما سمعنا كلام واضح. قرّب من المايك وجرب مرة ثانية', "We didn't hear clear speech. Move closer to the microphone and try again"));
    } catch (err) {
      if (mine !== attempt.current) return;
      if (errorCode(err) === 'NOT_READY') known = false;
      toast(errorCode(err) ? errorText(err) : tr('ما كدرنا نقرا التسجيل. جرب مرة ثانية', "We couldn't read the recording. Try again"));
    }
    setPhase('off');
  };

  return { phase, setup, recording: recording.current, language, setLanguage, start, finish, cancel, closeSetup: () => setSetup(false) };
}

export const VoiceButton = ({ voice, disabled }: { voice: Voice; disabled?: boolean }) => (
  <IconButton label={tr('اكتب بصوتك (Ctrl+Shift+Space)', 'Dictate (Ctrl+Shift+Space)')} disabled={disabled || voice.phase !== 'off'} onClick={voice.start} className="ms-1 size-9 rounded-full">
    <Mic size={18} />
  </IconButton>
);

const BARS = 36;

// موجة الصوت: آخر مستوى يدخل من جهة والقديم يطلع من الثانية. تتحدث مباشرة بدون React لأنها 20 مرة بالثانية
function Wave({ recording }: { recording: Recording }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const levels: number[] = Array(BARS).fill(0);
    const timer = setInterval(() => {
      levels.push(recording.level());
      levels.shift();
      [...box.current!.children].forEach((bar, i) => { (bar as HTMLElement).style.height = `${Math.max(10, levels[i] * 100)}%`; });
    }, 50);
    return () => clearInterval(timer);
  }, [recording]);
  return (
    <div ref={box} aria-hidden dir="ltr" className="flex h-7 min-w-0 flex-1 items-center justify-center gap-[3px] overflow-hidden">
      {Array.from({ length: BARS }, (_, i) => <span key={i} className="w-[3px] shrink-0 rounded-full bg-sky" style={{ height: '10%' }} />)}
    </div>
  );
}

export function VoiceBar({ voice }: { voice: Voice }) {
  const { phase, recording, finish } = voice;
  const [seconds, setSeconds] = useState(0);
  const done = useRef(finish);
  done.current = finish;
  useEffect(() => {
    if (phase !== 'recording') return;
    const from = Date.now();
    const timer = setInterval(() => {
      const now = (Date.now() - from) / 1000;
      setSeconds(now);
      if (now >= MAX_SECONDS) done.current(); // الحد: اللي انحچى ينكتب، ما يضيع
    }, 250);
    return () => clearInterval(timer);
  }, [phase]);

  const writing = phase === 'writing';
  return (
    <div
      role="group"
      aria-label={tr('التسجيل', 'Recording')}
      className="flex items-center gap-2 px-2 pb-2"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        voice.cancel();
      }}
    >
      <IconButton key={phase} autoFocus={phase !== 'recording'} label={tr('ألغي (Esc)', 'Cancel (Esc)')} onClick={voice.cancel} className="size-9 rounded-full"><X size={17} /></IconButton>
      {writing || !recording ? (
        <p role="status" className="flex min-w-0 flex-1 items-center justify-center gap-2 text-[13px] text-ink-muted">
          <span aria-hidden className="size-2 animate-pulse rounded-full bg-sky" />
          {writing ? tr('يحوّل كلامك لنص...', 'Turning your speech into text...') : tr('يفتح المايك...', 'Opening the microphone...')}
        </p>
      ) : (
        <>
          <Wave recording={recording} />
          <span role="status" className="sr-only">{tr('المايك مفتوح، احچي', 'The microphone is on, speak')}</span>
          <bdi dir="ltr" className={`w-10 text-center text-[13px] tabular-nums ${seconds > MAX_SECONDS - 30 ? 'text-amber' : 'text-ink-muted'}`}>{clock(seconds)}</bdi>
          <Segmented label={tr('لغة الكلام', 'Speech language')} value={voice.language} onChange={voice.setLanguage} options={[{ value: 'ar', label: tr('عربي', 'Arabic') }, { value: 'en', label: 'English' }]} className="w-[132px] shrink-0" />
          <button type="button" autoFocus onClick={finish} aria-label={tr('خلصت، اكتبه', 'Done, write it')} title={tr('خلصت، اكتبه (Enter)', 'Done, write it (Enter)')} className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sky text-jet transition hover:brightness-110">
            <Check size={18} strokeWidth={2.6} />
          </button>
        </>
      )}
    </div>
  );
}

const mega = (bytes: number) => Math.round(bytes / 1e6);

export function VoiceSetup({ onClose }: { onClose: () => void }) {
  const [status, setStatus] = useState<SpeechStatus>();
  const installing = status?.state === 'installing';
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let gone = false;
    const look = async () => {
      try {
        const next = await api.speech();
        if (!gone) setStatus(next);
      } catch {
        // السيرفر انقطع لحظة: نسأل مرة ثانية
      }
      if (!gone) timer = setTimeout(look, 800);
    };
    look();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, []);
  const install = () => api.installSpeech().then(setStatus, (err) => toast(errorText(err)));
  const p = status?.progress;
  const ready = status?.state === 'ready';
  const full = p?.step === 'model' && p.loaded >= p.total * 0.99;

  return (
    <Dialog title={tr('اكتب بصوتك', 'Dictate')} onClose={onClose} className="max-w-md">
      <div className="space-y-5 px-6 pb-6 text-sm leading-[1.9] text-ink-muted">
        {ready ? (
          <p>{tr('صار جاهز. اضغط المايك واحچي، وكلامك ينكتب بالمربع حتى تراجعه قبل ما ترسله.', "It's ready. Press the microphone and speak, and your words are written in the box so you can check them before sending.{0}")}{status.slow && tr(' كرت الشاشة عندك ما اشتغل وياه، فراح يستخدم المعالج: أبطأ، وممكن ينتظر 10 ثواني أو أكثر.', " Your graphics card didn't work with it, so it will use the processor: slower, and it may take 10 seconds or more.")}</p>
        ) : (
          <>
            <p>{tr('كلامك يتحول لنص على جهازك، وصوتك ما ينرسل لأي مكان. يحتاج تنزيل مرة وحدة: حوالي 730 MB، وياخذ 1.1 GB من القرص.', "Your speech is turned into text on your computer, and your voice isn't sent anywhere. It needs a one-time download: about 730 MB, taking 1.1 GB of disk space.")}</p>
            {installing && (
              <div role="status" className="space-y-2">
                <div className="flex justify-between gap-3 text-[13px]">
                  <span>{p?.step === 'model' ? (full ? tr('يجهّز النموذج...', 'Preparing the model...') : tr('ينزّل النموذج', 'Downloading the model')) : tr('ينزّل المكتبة...', 'Downloading the library...')}</span>
                  {p?.step === 'model' && <bdi dir="ltr" className="tabular-nums">{mega(p.loaded)} / {mega(p.total)} MB</bdi>}
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-line">
                  <div className={`h-full rounded-full bg-sky transition-[width] ${p?.step === 'model' && !full ? '' : 'animate-pulse'}`} style={{ width: p?.step === 'model' ? `${(p.loaded / p.total) * 100}%` : '100%' }} />
                </div>
                <p className="text-[13px] text-ink-subtle">{tr('تقدر تسد النافذة وتكمل شغلك، والتنزيل يستمر.', 'You can close this window and keep working. The download continues.')}</p>
              </div>
            )}
            {status?.error && !installing && <p role="alert" className="text-danger">{tr('ما كمل التنزيل: ', "The download didn't finish: ")}<bdi>{status.error}</bdi></p>}
          </>
        )}
        <div className="flex gap-2">
          {ready
            ? <button type="button" onClick={onClose} className={buttons.primary}>{tr('تمام', 'Done')}</button>
            : !installing && <button type="button" disabled={!status} onClick={install} className={buttons.primary}>{status?.error ? tr('حاول مرة ثانية', 'Try again') : tr('نزّل', 'Download')}</button>}
          {!ready && <button type="button" onClick={onClose} className={buttons.ghost}>{installing ? tr('سد النافذة', 'Close window') : tr('مو هسه', 'Not now')}</button>}
        </div>
      </div>
    </Dialog>
  );
}
