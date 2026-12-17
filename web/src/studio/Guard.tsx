// حاجز أخطاء: عطل برسم جزء واحد ما يطفي الواجهة كلها. يبين مكانه، والباقي يبقى شغال
import { TriangleAlert } from 'lucide-react';
import { Component, type ReactNode } from 'react';
import { tr } from './lang';
import { buttons } from './parts';
import { formatRoute } from './route';

// watch: إذا تغيّر (صفحة ثانية، أو وصل جديد لنفس العنصر) نجرب الرسم مرة ثانية
// small: جزء داخل صفحة، مثل خطوة بالمحادثة
type Props = { children: ReactNode; watch?: unknown; small?: boolean };

const Details = ({ error }: { error: Error }) => (
  <details className="mt-1 text-xs text-ink-subtle">
    <summary className="cursor-pointer">{tr('التفاصيل', 'Details')}</summary>
    <pre dir="ltr" className="mt-1 whitespace-pre-wrap font-mono wrap-anywhere">{String(error?.message ?? error)}</pre>
  </details>
);

export class Guard extends Component<Props, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidUpdate(before: Props) {
    if (this.state.error && before.watch !== this.props.watch) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.small) {
      return (
        <div role="alert" className="rounded-xl border border-line px-3.5 py-2.5 text-[13.5px] text-ink-subtle">
          {tr('هذا الجزء ما انعرض لأن الواجهة بيها خطأ. الشغل نفسه ما تأثر.', "This part isn't shown because of an error in the interface. The work itself isn't affected.")}
          <Details error={error} />
        </div>
      );
    }
    return (
      <div role="alert" className="flex min-h-[50vh] min-w-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <TriangleAlert size={32} strokeWidth={1.4} className="text-danger" />
        <h1 className="text-lg font-semibold">{tr('صار خطأ بالواجهة', 'Something went wrong in the interface')}</h1>
        <div className="max-w-md text-sm leading-[1.9] text-ink-subtle">
          {tr('شغل الـ Agent يمشي بالسيرفر وما تأثر. حدّث الصفحة حتى ترجع.', "The agent's work runs on the server and isn't affected. Reload the page to get back.")}
          <Details error={error} />
        </div>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => location.reload()} className={buttons.solid}>{tr('حدّث الصفحة', 'Reload the page')}</button>
          <a href={formatRoute({ page: 'projects' })} className={buttons.outline}>{tr('كل المشاريع', 'All projects')}</a>
        </div>
      </div>
    );
  }
}
