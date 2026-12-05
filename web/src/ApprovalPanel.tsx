import { useState } from 'react';
import { decideRun, type Decision, type Run } from './api';
import { ErrorMessage, FieldValue, cardTitle, field, labelText, primaryButton, quietButton, roseCard } from './ui';

type Props = {
  runId: string;
  approval: NonNullable<Run['pendingApproval']>;
  onDecided: () => void; // يجلب التنفيذ من جديد، فتبين الحالة الجديدة وتختفي هذه البطاقة
};

// قرار الموافقة على نتيجة التنفيذ (مثل { reply } أو { code, explanation }). نفس decide.js: البصمة تنرسل تلقائيًا مع القرار
export default function ApprovalPanel({ runId, approval, onDecided }: Props) {
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState<Decision | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: Decision) {
    setSending(decision);
    setError(null);
    try {
      await decideRun(runId, decision, comment, approval.hash);
      // الأزرار تبقى معطّلة بعد النجاح لحد ما تختفي البطاقة، حتى ما ينرسل قرار ثاني
      onDecided();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSending(null);
    }
  }

  return (
    <section
      aria-labelledby="approval-title"
      className={`${roseCard} flex animate-pulse-ring flex-col gap-4`}
    >
      <div>
        <h2 id="approval-title" className={`${cardTitle} text-rose-light`}>بانتظار موافقتك</h2>
        <p className="mt-1 text-sm text-ink-muted">راجع النتيجة. ما يكمل التنفيذ إلا بقرارك.</p>
      </div>

      <div className="space-y-3 rounded-[14px] border border-rose-line bg-jet p-4">
        {Object.entries(approval.inputs).map(([key, value]) => <FieldValue key={key} name={key} value={value} />)}
      </div>

      <div className="space-y-1.5">
        <label htmlFor="decision-comment" className={labelText}>ملاحظة (اختيارية)</label>
        <input
          id="decision-comment"
          type="text"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          disabled={sending !== null}
          className={field}
        />
      </div>

      {error && <ErrorMessage message={error} />}

      <div className="flex flex-wrap items-center gap-2.5">
        <button onClick={() => decide('approve')} disabled={sending !== null} className={primaryButton}>
          {sending === 'approve' ? 'جاري الإرسال…' : '✓ موافقة'}
        </button>
        <button onClick={() => decide('reject')} disabled={sending !== null} className={quietButton}>
          {sending === 'reject' ? 'جاري الإرسال…' : 'رفض'}
        </button>
        <span className="text-xs text-ink-subtle">
          البصمة: <code dir="ltr" className="font-mono">{approval.hash}</code>
        </span>
      </div>
    </section>
  );
}
