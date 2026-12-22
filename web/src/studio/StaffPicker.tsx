// موظفين الفريق: أنواع جاهزة، أو موظف يكتبه المستخدم بنفسه
import { Plus, X } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { urls } from './client';
import { dirOf } from './direction';
import { tr } from './lang';
import { Dialog, buttons, textInput } from './parts';
import { ModelPicker, useInfo } from './Pickers';
import { useQuery } from './query';
import { engineOf } from './text';
import type { Catalog, Role, StaffPick } from './types';

export const MAX_STAFF = 5; // مثل السيرفر
const NAME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]{0,23}$/u;

const idOf = (pick: StaffPick) => (typeof pick === 'string' ? pick : 'id' in pick ? pick.id : undefined);
export const staffName = (pick: StaffPick, roles: Role[]) => (typeof pick !== 'string' && 'name' in pick ? pick.name : roles.find((r) => r.id === idOf(pick))?.name ?? idOf(pick)!);
export const staffNote = (pick: StaffPick, roles: Role[]) => (typeof pick !== 'string' && 'role' in pick ? pick.role : roles.find((r) => r.id === idOf(pick))?.note ?? '');
export const staffModel = (pick: StaffPick) => (typeof pick === 'string' ? undefined : pick.model);
export const withModel = (pick: StaffPick, model: string): StaffPick => (typeof pick === 'string' ? { id: pick, model } : { ...pick, model });

// الربط انطفى: موظف Codex ينشال، والباقي يرجعون لموديل الموظفين العام
export const withoutCodex = (staff: StaffPick[]): StaffPick[] => staff.flatMap((p) => {
  if (typeof p === 'string' || engineOf(p.model) !== 'codex') return [p];
  const { model: _, ...rest } = p;
  return 'name' in p && p.name === 'Codex' ? [] : [rest];
});

// موظف جاهز يشتغل بـ Codex بضغطة وحدة
const codexStaff = (model: string): StaffPick => ({ name: 'Codex', role: tr('مبرمج عام يشتغل بـ Codex من OpenAI: يكتب كود ويصلّح ويراجع شغل غيره', "A general programmer that runs on OpenAI's Codex: writes code, fixes bugs and reviews others' work"), model });

// model: موديل الموظفين العام، للي ما اختاروله واحد يخصه
export function StaffPicker({ value, model, onChange }: { value: StaffPick[]; model: string; onChange: (staff: StaffPick[]) => void }) {
  const { data, error } = useQuery<Catalog>(urls.catalog);
  const [adding, setAdding] = useState(false);
  const roles = data?.roles ?? [];
  const codex = useInfo().data?.codex?.main;
  const full = value.length >= MAX_STAFF;
  const toggle = (id: string) => onChange(value.some((p) => idOf(p) === id) ? value.filter((p) => idOf(p) !== id) : [...value, id]);
  const names = value.map((p) => staffName(p, roles).toLowerCase());
  const pill = 'flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <div>
      <div role="group" aria-label={tr('الموظفين', 'Specialists')} className="flex flex-wrap justify-center gap-2">
        {roles.map((r) => {
          const on = value.some((p) => idOf(p) === r.id);
          return <button key={r.id} type="button" aria-pressed={on} disabled={!on && full} title={r.note} onClick={() => toggle(r.id)} className={`${pill} ${on ? 'border-cerulean bg-cerulean/25 text-white' : 'border-line-strong text-ink-muted enabled:hover:border-ink-subtle enabled:hover:text-ink'}`}>{r.name}</button>;
        })}
        {codex && !names.includes('codex') && <button type="button" disabled={full} onClick={() => onChange([...value, codexStaff(codex)])} title={tr('موظف يشتغل بـ Codex', 'A specialist that runs on Codex')} className={`${pill} border-line-strong text-ink-muted enabled:hover:border-ink-subtle enabled:hover:text-ink`}><bdi>Codex</bdi></button>}
        {value.map((p) => typeof p !== 'string' && 'name' in p && (
          <button key={p.name} type="button" title={p.role} aria-label={tr(`شيل ${p.name}`, `Remove ${p.name}`)} onClick={() => onChange(value.filter((x) => x !== p))} className={`${pill} border-cerulean bg-cerulean/25 text-white`}><bdi>{p.name}</bdi> <X size={13} /></button>
        ))}
        <button type="button" disabled={full} onClick={() => setAdding(true)} className={`${pill} border-dashed border-line-bold text-ink-subtle enabled:hover:border-sky enabled:hover:text-sky`}><Plus size={14} />{tr(' موظف ثاني', ' Another specialist')}</button>
      </div>
      {codex && value.length > 0 && (
        <ul aria-label={tr('موديل كل موظف', "Each specialist's model")} className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1">
          {value.map((p, i) => {
            const name = staffName(p, roles);
            return <li key={name}><ModelPicker side="bottom" label={tr(`موديل ${name}`, `Model for ${name}`)} prefix={name} model={staffModel(p) ?? model} onModel={(m) => onChange(value.map((x, n) => (n === i ? withModel(x, m) : x)))} /></li>;
          })}
        </ul>
      )}
      {error && !data && <p role="alert" className="mt-2 text-center text-xs text-danger">{error.message}</p>}
      <p className="mt-3 text-center text-xs text-ink-subtle">{value.length ? tr(`اخترت ${value.length} من ${MAX_STAFF}. وياهم قائد يوزع الشغل ويراجعه.`, `You chose ${value.length} of ${MAX_STAFF}. A lead joins them to assign and review the work.`) : tr(`اختار لحد ${MAX_STAFF} موظفين`, `Choose up to ${MAX_STAFF} specialists`)}</p>
      {adding && <AddStaff taken={names} onAdd={(p) => onChange([...value, p])} onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddStaff({ taken, onAdd, onClose }: { taken: string[]; onAdd: (pick: StaffPick) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [problem, setProblem] = useState('');
  const id = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const clean = { name: name.trim(), role: role.trim() };
    if (!NAME.test(clean.name)) return setProblem(tr('الاسم حروف وأرقام ومسافات، لحد 24 حرف', 'The name can have letters, numbers and spaces, up to 24 characters'));
    if (taken.includes(clean.name.toLowerCase())) return setProblem(tr('هذا الاسم موجود بالفريق', 'This name is already on the team'));
    onAdd(clean);
    return onClose();
  };
  const label = 'mb-1.5 block text-[13px] text-ink-muted';
  return (
    <Dialog title={tr('موظف ثاني', 'Another specialist')} note={tr('سمّيه، واكتب خبرته وشنو مسؤوليته بالفريق.', "Name them, and write their expertise and what they're responsible for on the team.")} onClose={onClose} className="max-w-md">
      <form onSubmit={submit} className="space-y-4 overflow-y-auto px-6 pb-6">
        <div>
          <label htmlFor={`${id}n`} className={label}>{tr('الاسم', 'Name')}</label>
          <input id={`${id}n`} data-autofocus dir={dirOf(name)} value={name} maxLength={24} onChange={(e) => { setName(e.target.value); setProblem(''); }} placeholder={tr('الترجمة', 'Translation')} className={textInput} />
          {problem && <p role="alert" className="mt-1.5 text-xs text-danger">{problem}</p>}
        </div>
        <div>
          <label htmlFor={`${id}r`} className={label}>{tr('شغله', 'Their job')}</label>
          <textarea id={`${id}r`} dir={dirOf(role)} value={role} maxLength={600} rows={4} onChange={(e) => setRole(e.target.value)} placeholder={tr('يراجع نصوص الواجهة بالعربي والإنكليزي، ويوحّد المصطلحات', 'Reviews interface text in Arabic and English, and keeps terms consistent')} className={textInput} />
        </div>
        <button type="submit" disabled={!name.trim() || !role.trim()} className={buttons.solid}>{tr('ضيفه للفريق', 'Add to team')}</button>
      </form>
    </Dialog>
  );
}
