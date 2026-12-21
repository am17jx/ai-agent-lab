// محادثة وحدة وية الـ Agent على المشروع. نفس المكوّن للجديدة (بدون رسائل) وللقديمة
import { Gauge } from 'lucide-react';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChatContext, type ChatContextValue } from './chatContext';
import { api } from './client';
import type { OutgoingMessage } from './Composer';
import { Conversation } from './Conversation';
import { replaceDraft } from './drafts';
import { NOUNS, count, tokens } from './format';
import { useFiles } from './files';
import { BudgetPicker } from './Budget';
import { CopyStrip, IsolationToggle, useIsolation } from './Isolation';
import { tr } from './lang';
import { useLayout } from './layout';
import { useChat } from './live';
import { Dialog, Nucleus, PathText, attempt, buttons, chatGlow, toast } from './parts';
import { ConnectorsMenu, ContextMeter, ModePicker, ModelPicker, useInfo } from './Pickers';
import { go } from './route';
import { spent } from './spending';
import { blocked } from './trust';
import { engineOf } from './text';
import { Opening, TopBar } from './TopBar';
import type { ChatSettings, Project, TokenUsage, UserItem } from './types';
import { useTrusted } from './useTrusted';

interface Undo {
  item: UserItem;
  files: string[];
}

export const draftOf = (pid: string, cid: string, isNew: boolean) => (isNew ? `new:${pid}` : cid);

// صرف هاي المحادثة، ويتحدّث وهي تشتغل
function ChatSpend({ usage }: { usage: TokenUsage | null }) {
  const total = spent(usage);
  if (!total || !usage) return null;
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-xs text-ink-subtle" title={tr(`قرا ${tokens(usage.input + usage.cacheWrite)} جديد، وكتب ${tokens(usage.output)}، وأعاد قراية ${tokens(usage.cacheRead)} من الذاكرة المؤقتة`, `Read ${tokens(usage.input + usage.cacheWrite)} new, wrote ${tokens(usage.output)}, and re-read ${tokens(usage.cacheRead)} from the cache`)}>
      <Gauge size={14} aria-hidden /> <bdi dir="ltr" className="tabular-nums text-ink-muted">{tokens(total)}</bdi> <span className="max-sm:sr-only">{tr('توكن', 'tokens')}</span>
    </span>
  );
}

export function ChatView({ project, cid, isNew, title, hero, onSent }: {
  project: Project;
  cid: string;
  isNew: boolean; // بعدها ما انرسلت أول رسالة
  title?: ReactNode; // بدل عنوان المحادثة (مثل جلسة فحص)
  hero?: ReactNode;
  onSent?: (cid: string) => void; // أول رسالة انرسلت: الرابط يتغير لرابط المحادثة
}) {
  const pid = project.id;
  const layout = useLayout();
  const info = useInfo();
  const { state, error } = useChat(pid, cid);
  const [undo, setUndo] = useState<Undo | null>(null);
  const draftKey = draftOf(pid, cid, isNew);
  const latest = useRef(state);
  latest.current = state;

  const trusted = useTrusted(project);
  const isolation = useIsolation(pid);
  const apart = isNew && isolation.on;
  const send = useCallback(async (message: OutgoingMessage): Promise<boolean> => {
    const sent = await trusted(async () => {
      if (!apart) {
        await api.send(pid, cid, message);
        return cid;
      }
      // النسخة تنعمل هسه، مو لما تنفتح الشاشة. والمحادثة المحجوزة إعداداتها تنتقل وياها
      const { id } = await api.createChat(pid, latest.current?.settings, true);
      try {
        await api.send(pid, id, message);
      } catch (err) {
        await api.removeChat(pid, id).catch(() => {});
        throw err;
      }
      return id;
    });
    if (!sent) return false;
    onSent?.(sent);
    return true;
  }, [trusted, pid, cid, apart, onSent]);

  const copy = useFiles()?.copy;
  const searchFiles = useCallback((query: string, signal: AbortSignal) => api.search(pid, query, signal, copy), [pid, copy]);
  const busy = state !== null && state.status !== 'idle';

  const codex = engineOf(state?.settings.model) === 'codex';
  const context = useMemo<ChatContextValue>(() => ({
    pid,
    cid,
    busy,
    showChanges: layout.showChanges,
    // Codex ما يحفظ نسخة من الملفات قبل كل رسالة
    undo: codex ? undefined : async (item) => {
      const plan = await attempt(api.rewind(pid, cid, item.uuid, true));
      if (plan) plan.files.length ? setUndo({ item, ...plan }) : toast(tr('ملفات المشروع ما تغيّرت من بعد هاي الرسالة', 'No project files have changed since this message'), 'info');
    },
    rewrite: async (item) => {
      const copy = await attempt(api.fork(pid, cid, item.uuid));
      if (!copy) return;
      replaceDraft(copy.id ?? `new:${pid}`, item.text);
      go(copy.id ? { page: 'project', pid, chat: copy.id } : { page: 'project', pid });
    },
    resend: (item) => {
      if (item.images) {
        replaceDraft(draftKey, item.text);
        toast(tr('رجّعت النص للكتابة. الصور ضيفها من جديد', 'The text is back in the message box. Add the images again'), 'info');
      } else send({ text: item.text, images: [] });
    },
  }), [pid, cid, busy, codex, layout.showChanges, draftKey, send]);

  if (!state) {
    return (
      <Opening title={error ? tr('المحادثة ما انفتحت', "The chat didn't open") : ''} error={error?.text}>
        <button type="button" onClick={() => go({ page: 'project', pid })} className={buttons.outline}>{tr('محادثة جديدة', 'New chat')}</button>
      </Opening>
    );
  }

  // ملاحظة الرجوع تنكتب بآخر المحادثة، والمستخدم واقف عند رسالة قديمة: نكوله هنا هم
  const restore = async ({ item }: Undo) => {
    setUndo(null);
    if (await attempt(api.rewind(pid, cid, item.uuid, false))) toast(tr('رجعت الملفات لحالتها قبل الرسالة', 'Files are back to how they were before the message'), 'info');
  };
  const configure = (settings: Partial<ChatSettings>) => attempt(api.updateChat(pid, cid, { settings }));
  const { settings } = state;
  const commands = state.commands ?? info.data?.commands;
  return (
    <ChatContext.Provider value={context}>
      <TopBar
        icon={<Nucleus state={chatGlow(state)} size={18} />}
        title={title ?? (state.title ? <bdi>{state.title}</bdi> : isNew ? project.name : tr('محادثة جديدة', 'New chat'))}
        onRename={title || isNew || !state.items.length ? undefined : { value: state.title, save: (title) => attempt(api.updateChat(pid, cid, { title })) }}
      >
        <ChatSpend usage={state.usage} />
      </TopBar>
      <CopyStrip busy={busy} />
      <Conversation
        state={state}
        empty={hero}
        onSend={send}
        onDecide={(card, decision) => attempt(api.decide(pid, cid, card.id, decision))}
        onStopBackground={(id) => attempt(api.stopBackground(pid, cid, id))}
        composer={{
          draftKey,
          busy,
          autoFocus: true,
          placeholder: busy ? tr('ضيف شي وهو يشتغل، وتوصله بين خطوة وخطوة', 'Add something while it works. It gets it between steps') : tr('شنو تريد تسوي؟  / للأوامر و @ للملفات', 'What do you want to do?  / for commands and @ for files'),
          commands,
          searchFiles,
          lastMessage: () => latest.current?.items.findLast((i): i is UserItem => i.type === 'user' && !i.failed)?.text,
          onStop: () => attempt(api.stop(pid, cid)),
          onTyping: () => {
            // نشغّل Claude من أول حرف، فالجواب يبدي أسرع. إذا فشل هنا، السبب يبين عند الإرسال
            if (!apart && !state.live && !blocked(project)) api.warm(pid, cid).catch(() => {});
          },
          tools: (
            <>
              <ModePicker value={settings.mode} onChange={(mode) => configure({ mode })} />
              <ModelPicker engine={state.items.length ? engineOf(settings.model) : undefined} model={settings.model} effort={settings.effort} onModel={(model) => configure({ model })} onEffort={(effort) => configure({ effort })} />
              <ConnectorsMenu on={settings.connectors} servers={state.servers} onChange={(connectors) => configure({ connectors })} />
              {isNew && <IsolationToggle isolation={isolation} />}
              <BudgetPicker scope="chat" value={settings.budget} used={spent(state.usage) - state.budgetFrom} onChange={(budget) => configure({ budget })} />
            </>
          ),
          meter: <ContextMeter context={state.context} busy={busy} onCompact={() => send({ text: '/compact', images: [] })} />,
        }}
      />
      {undo && (
        <Dialog title={tr('ترجّع الملفات؟', 'Restore the files?')} note={tr('ملفات المشروع ترجع لحالتها قبل هاي الرسالة. المحادثة نفسها تبقى مثل ما هي.', 'Project files go back to how they were before this message. The chat itself stays as it is.')} onClose={() => setUndo(null)} className="max-w-md">
          <div className="space-y-4 overflow-y-auto px-6 pb-6">
            <div className="rounded-xl border border-line bg-panel">
              <p className="border-b border-line px-3.5 py-2 text-xs text-ink-subtle">{count(undo.files.length, NOUNS.file)} {undo.files.length > 1 ? tr('راح ترجع', 'These will be restored') : tr('راح يرجع', 'This will be restored')}</p>
              <ul className="max-h-56 space-y-1 overflow-y-auto px-3.5 py-2.5">{undo.files.map((f) => <li key={f} className="flex"><PathText path={f} /></li>)}</ul>
            </div>
            <p className="text-[13px] leading-relaxed text-ink-subtle">{tr('هذا يشمل تعديلات الـ Agent بأدوات الكتابة. الملفات اللي غيّرها أمر بالترمينال ما ترجع من هنا.', "This covers edits the agent made with its editing tools. Files changed by a terminal command aren't restored from here.")}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => restore(undo)} className={buttons.danger}>{tr('رجّعها', 'Restore')}</button>
              <button type="button" onClick={() => setUndo(null)} className={buttons.ghost}>{tr('خليها', 'Leave them')}</button>
            </div>
          </div>
        </Dialog>
      )}
    </ChatContext.Provider>
  );
}
