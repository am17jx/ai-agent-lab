// مربع الكتابة: نفسه بالمحادثة وبالفريق. Enter يرسل، و Shift+Enter سطر جديد، و«/» للأوامر، و«@» للملفات
import { ArrowUp, FileText, ImagePlus, Square, X } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { errorText, type OutgoingImage } from './client';
import { complete, findCommands, tokenAt, type Token } from './completions';
import { dirOf } from './direction';
import { addToDraft, mention, onFocusRequest, readDraft, useDraft } from './drafts';
import { MAX_IMAGES, attach, imageFiles, type Attached } from './images';
import { tr } from './lang';
import { insertSpoken } from './microphone';
import { IconButton, PathText, toast, useMedia } from './parts';
import type { Command } from './types';
import { useVoice, VoiceBar, VoiceButton, VoiceSetup } from './Voice';

export interface OutgoingMessage {
  text: string;
  images: OutgoingImage[];
}

interface Suggestion {
  key: string;
  value: string; // اللي ينكتب مكان الكلمة
  content: ReactNode;
}

const SEARCH_DELAY = 110;
const NO_COMMANDS: Command[] = [];

// اللي ينعرض فوق مربع الكتابة حسب الكلمة اللي عند المؤشر
function useSuggestions(token: Token | null, commands: Command[], searchFiles?: (query: string, signal: AbortSignal) => Promise<string[]>): Suggestion[] {
  const [files, setFiles] = useState<string[]>([]);
  const query = token?.kind === 'file' && searchFiles ? token.query : null;
  useEffect(() => {
    if (query === null || !searchFiles) {
      setFiles([]);
      return;
    }
    const controller = new AbortController();
    // أول مرة مباشرة، وبعدها ننتظر المستخدم يوقف لحظة
    const timer = setTimeout(() => searchFiles(query, controller.signal).then(setFiles, () => {}), query ? SEARCH_DELAY : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, searchFiles]);

  if (token?.kind === 'command') {
    return findCommands(commands, token.query).map((c) => ({
      key: c.name,
      value: `/${c.name}`,
      content: (
        <>
          <bdi dir="ltr" className="shrink-0 font-mono text-[12.5px] text-sky-light">/{c.name}</bdi>
          <bdi dir={dirOf(c.description)} className="min-w-0 truncate text-xs text-ink-subtle">{c.description}</bdi>
        </>
      ),
    }));
  }
  if (query === null) return [];
  return files.map((path) => ({
    key: path,
    value: mention(path),
    content: <><FileText size={14} className="shrink-0 text-ink-subtle" /><PathText path={path} className="text-ink" /></>,
  }));
}

export function Composer({ draftKey, placeholder, label = tr('رسالتك', 'Your message'), busy, disabled = false, commands = NO_COMMANDS, searchFiles, lastMessage, tools, meter, autoFocus = false, withImages = true, action = tr('أرسل', 'Send'), onSend, onStop, onTyping }: {
  draftKey: string;
  placeholder: string;
  label?: string;
  busy: boolean; // الـ Agent يشتغل: الإرسال يبقى مسموح والرسالة تنتظر دورها
  disabled?: boolean;
  commands?: Command[];
  searchFiles?: (query: string, signal: AbortSignal) => Promise<string[]>;
  lastMessage?: () => string | undefined; // السهم لفوق والمربع فاضي يرجّع آخر رسالة
  tools?: ReactNode;
  meter?: ReactNode;
  autoFocus?: boolean;
  withImages?: boolean;
  action?: string; // اسم زر الإرسال
  onSend: (message: OutgoingMessage) => Promise<boolean>; // false: ما انرسلت، والنص يرجع لمكانه
  onStop?: () => void;
  onTyping?: () => void; // أول حرف
}) {
  const [text, setText] = useDraft(draftKey);
  const [images, setImages] = useState<Attached[]>([]);
  const [token, setToken] = useState<Token | null>(null);
  const [picked, setPicked] = useState(0);
  const [sending, setSending] = useState(false);
  const [dropping, setDropping] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null); // مكان المؤشر بعد إكمال
  const listId = useId();
  const touch = useMedia('(pointer: coarse)'); // باللمس Enter سطر جديد، والإرسال بالزر
  const suggestions = useSuggestions(token, commands, searchFiles);
  const open = suggestions.length > 0;
  const at = Math.min(picked, suggestions.length - 1);

  const voice = useVoice(draftKey, (spoken, key) => {
    const el = field.current;
    if (!el || key !== draftKey) return addToDraft(key, spoken);
    const now = readDraft(key);
    const next = insertSpoken(now, el.selectionStart, el.selectionEnd, spoken);
    if (!now) onTyping?.();
    caret.current = next.caret;
    setText(next.text);
    el.focus();
  });

  // شريط التسجيل راح وكان التركيز بيه: يرجع لمربع الكتابة
  const spoke = useRef(false);
  useEffect(() => {
    if (voice.phase !== 'off') spoke.current = true;
    else if (spoke.current) {
      spoke.current = false;
      if (document.activeElement === document.body) field.current?.focus();
    }
  }, [voice.phase]);

  // الطول يتبع الكلام
  useLayoutEffect(() => {
    const el = field.current!;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
    if (caret.current === null) return;
    el.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [text]);

  useEffect(() => onFocusRequest(draftKey, () => {
    const el = field.current!;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }), [draftKey]);
  useEffect(() => {
    if (autoFocus && !touch) field.current?.focus({ preventScroll: true });
  }, [autoFocus, touch, draftKey]);
  useEffect(() => {
    document.getElementById(`${listId}-${at}`)?.scrollIntoView({ block: 'nearest' });
  }, [listId, at, open]);

  const look = () => {
    const el = field.current!;
    setToken(el.selectionStart === el.selectionEnd ? tokenAt(el.value, el.selectionStart) : null);
  };
  const change = (next: string) => {
    if (!text && next) onTyping?.();
    setText(next);
    setPicked(0);
  };
  const choose = (s: Suggestion) => {
    const next = complete(text, token!, s.value);
    caret.current = next.caret;
    setText(next.text);
    setToken(null);
    field.current?.focus();
  };

  const add = useCallback(async (files: File[]) => {
    if (!files.length) return;
    if (!withImages) return toast(tr('هنا نص بس، بدون صور', 'Text only here, no images'));
    const ready = await Promise.allSettled(files.map(attach));
    for (const r of ready) if (r.status === 'rejected') toast(errorText(r.reason));
    const done = ready.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    setImages((now) => {
      if (now.length + done.length > MAX_IMAGES) toast(tr(`أقصى عدد للصور ${MAX_IMAGES} بكل رسالة`, `At most ${MAX_IMAGES} images per message`));
      return [...now, ...done].slice(0, MAX_IMAGES);
    });
  }, [withImages]);
  const drop = (image: Attached) => {
    URL.revokeObjectURL(image.url);
    setImages((now) => now.filter((i) => i !== image));
  };

  const canSend = !disabled && !sending && (text.trim() !== '' || images.length > 0);
  async function send() {
    if (!canSend) return;
    const before = { text, images };
    setText('');
    setImages([]);
    setToken(null);
    setSending(true);
    const ok = await onSend({ text: text.trim(), images: images.map((i) => i.image) });
    setSending(false);
    if (ok) return images.forEach((i) => URL.revokeObjectURL(i.url));
    setText(before.text);
    setImages(before.images);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return; // لوحة مفاتيح تكمل الكلمة: Enter إلها
    if (e.code === 'Space' && e.ctrlKey && e.shiftKey) {
      e.preventDefault();
      if (voice.phase === 'recording') voice.finish();
      else if (!disabled) voice.start();
      return;
    }
    if (voice.phase !== 'off' && e.key === 'Escape') {
      e.preventDefault();
      voice.cancel(); // يلغي التسجيل، وما يوقف الـ Agent
      return;
    }
    if (open) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (step) {
        e.preventDefault();
        setPicked((at + step + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        // الأمر مكتوب كامل: Enter يرسله مباشرة
        if (e.key === 'Enter' && token!.kind === 'command' && suggestions[at].value === `/${token!.query}`) {
          e.preventDefault();
          send();
          return;
        }
        e.preventDefault();
        choose(suggestions[at]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setToken(null);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !touch) {
      e.preventDefault();
      send();
    } else if (e.key === 'Escape' && busy && onStop) {
      e.preventDefault();
      onStop();
    } else if (e.key === 'ArrowUp' && !text) {
      const last = lastMessage?.();
      if (!last) return;
      e.preventDefault();
      caret.current = last.length;
      setText(last);
    }
  }

  const onPaste = (e: ClipboardEvent) => {
    const files = imageFiles(e.clipboardData.files);
    if (!files.length) return;
    e.preventDefault();
    add(files);
  };
  const onDrop = (e: DragEvent) => {
    setDropping(false);
    const path = e.dataTransfer.getData('application/x-agent-lab-path');
    const files = imageFiles(e.dataTransfer.files);
    if (!path && !e.dataTransfer.files.length) return;
    e.preventDefault();
    if (path) setText(`${text}${text && !/\s$/.test(text) ? ' ' : ''}${mention(path)}`);
    else if (files.length) add(files);
    else toast(tr('هنا تنضاف صور بس. ملفات المشروع اكتب @ واسم الملف', 'Only images can be added here. For project files, type @ and the file name'));
  };

  return (
    <div
      className={`@container relative rounded-[20px] border bg-card shadow-[0_18px_50px_-24px_rgb(0_0_0/0.9)] transition-[border-color,box-shadow] focus-within:border-cerulean focus-within:shadow-[0_0_0_4px_rgb(14_134_179/0.14),0_18px_50px_-24px_rgb(0_0_0/0.9)] ${dropping ? 'border-sky bg-sky-night' : 'border-line-strong'}`}
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].some((t) => t === 'Files' || t === 'application/x-agent-lab-path')) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropping(false)}
      onDrop={onDrop}
    >
      {open && (
        <ul id={listId} role="listbox" aria-label={token?.kind === 'file' ? tr('ملفات المشروع', 'Project files') : tr('الأوامر', 'Commands')} className="absolute inset-x-0 bottom-[calc(100%+8px)] z-20 max-h-[300px] animate-rise overflow-y-auto rounded-[14px] border border-line-strong bg-card p-1.5 shadow-2xl">
          {suggestions.map((s, i) => (
            <li
              key={s.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === at}
              onMouseDown={(e) => e.preventDefault()} // التركيز يبقى بمربع الكتابة
              onClick={() => choose(s)}
              onMouseMove={() => i !== at && setPicked(i)}
              className={`flex cursor-pointer items-center gap-3 rounded-[9px] px-2.5 py-[7px] ${i === at ? 'bg-raised' : ''}`}
            >
              {s.content}
            </li>
          ))}
        </ul>
      )}

      {images.length > 0 && (
        <ul className="flex flex-wrap gap-2 px-3.5 pt-3.5">
          {images.map((image) => (
            <li key={image.id} className="group/img relative">
              <img src={image.url} alt={image.name} className="h-16 max-w-32 rounded-lg border border-line-strong object-cover" />
              <button type="button" aria-label={tr(`شيل ${image.name}`, `Remove ${image.name}`)} onClick={() => drop(image)} className="absolute -end-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full border border-line-bold bg-raised text-ink-muted hover:text-ink"><X size={11} /></button>
            </li>
          ))}
        </ul>
      )}

      <textarea
        ref={field}
        dir={dirOf(text)}
        rows={1}
        value={text}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={label}
        aria-autocomplete="list"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${at}` : undefined}
        onChange={(e) => { change(e.target.value); look(); }}
        onSelect={look}
        onBlur={() => setToken(null)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        className="block max-h-[38dvh] min-h-[52px] w-full resize-none bg-transparent px-4 pb-1 pt-3.5 text-[15px] leading-[1.8] text-ink outline-none placeholder:text-ink-subtle"
      />

      {voice.setup && <VoiceSetup onClose={voice.closeSetup} />}
      {voice.phase !== 'off' && <VoiceBar voice={voice} />}
      <div className={`flex items-end gap-0.5 px-2 pb-2 ${voice.phase === 'off' ? '' : 'hidden'}`}>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5 [&_button]:whitespace-nowrap">
        {withImages && (
          <>
            <input ref={picker} type="file" accept="image/*" multiple hidden onChange={(e) => { add(imageFiles(e.target.files)); e.target.value = ''; }} />
            <IconButton label={tr('ضيف صورة', 'Add image')} onClick={() => picker.current!.click()}><ImagePlus size={16} /></IconButton>
          </>
        )}
        {tools}
        </div>
        {meter}
        <VoiceButton voice={voice} disabled={disabled} />
        {busy && onStop && (
          <button type="button" onClick={onStop} aria-label={tr('وقّف', 'Stop')} title={tr('وقّف (Esc)', 'Stop (Esc)')} className="ms-1 flex size-9 items-center justify-center rounded-full border border-line-bold text-ink transition-colors hover:border-danger/60 hover:text-danger">
            <Square size={12} fill="currentColor" />
          </button>
        )}
        {(!busy || canSend || !onStop) && (
          <button type="button" onClick={send} disabled={!canSend} aria-label={action} title={busy ? tr(`${action}: توصله بين خطوة وخطوة`, `${action}: it gets this between steps`) : `${action} (Enter)`} className="ms-1 flex size-9 items-center justify-center rounded-full bg-linear-to-b from-rose-soft to-neon-rose text-jet transition enabled:hover:brightness-110 disabled:bg-none disabled:bg-raised disabled:text-ink-subtle/60">
            <ArrowUp size={18} strokeWidth={2.4} />
          </button>
        )}
      </div>
    </div>
  );
}
