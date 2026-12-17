// كلام الـ Agent: Markdown آمن. ما ينعرض أي HTML خام، والصور الخارجية تصير رابط (تحميلها يكشف للموقع إنك فتحتها)،
// وأي مسار ملف بالمشروع يصير زر يفتحه باللوحة الجانبية
import { isValidElement, memo, useDeferredValue, useMemo, type ReactNode } from 'react';
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Diagram } from './Diagram';
import { rehypeDir } from './direction';
import { useFiles } from './files';
import { highlightLines } from './highlight';
import { tr } from './lang';
import { languageOfFence } from './languages';
import { CopyButton } from './parts';
import { fileRef } from './paths';

function CodeFence({ code, tag }: { code: string; tag: string }) {
  const html = useMemo(() => highlightLines(code, languageOfFence(tag)).join('\n'), [code, tag]);
  return (
    <div className="code-block group overflow-hidden rounded-xl border border-line bg-panel">
      <div className="flex h-8 items-center justify-between border-b border-line ps-1.5 pe-3.5">
        <CopyButton text={code} label={tr('انسخ الكود', 'Copy code')} />
        <span dir="ltr" className="font-mono text-[11px] text-ink-subtle">{tag}</span>
      </div>
      <pre dir="ltr" className="overflow-x-auto px-4 py-3 font-mono text-[12.5px] leading-[1.65]"><code dangerouslySetInnerHTML={{ __html: html }} /></pre>
    </div>
  );
}

const textOf = (node: ReactNode): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : '';
};

function InlineCode({ children }: { children?: ReactNode }) {
  const files = useFiles();
  const text = textOf(children);
  const ref = files && fileRef(text, files.root);
  if (!ref) return <code dir="ltr">{children}</code>;
  return <button type="button" dir="ltr" onClick={() => files.open(ref)} title={tr('افتح الملف', 'Open file')} className="code-chip">{text}</button>;
}

function Anchor({ href = '', children }: { href?: string; children?: ReactNode }) {
  const files = useFiles();
  if (/^(?:https?:|mailto:)/i.test(href)) return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
  let path = href;
  try {
    path = decodeURIComponent(href);
  } catch {
    // رابط بيه % عادية: نستخدمه مثل ما هو
  }
  const ref = files && fileRef(path, files.root);
  return ref ? <button type="button" onClick={() => files.open(ref)} title={ref.path} className="code-chip">{children}</button> : <span>{children}</span>;
}

// dir يجي من rehypeDir (direction.ts)
const components: Components = {
  h1: ({ children, dir }) => <h3 dir={dir} className="md-1">{children}</h3>,
  h2: ({ children, dir }) => <h4 dir={dir} className="md-2">{children}</h4>,
  h3: ({ children, dir }) => <h5 dir={dir} className="md-3">{children}</h5>,
  h4: ({ children, dir }) => <h6 dir={dir}>{children}</h6>,
  h5: ({ children, dir }) => <h6 dir={dir}>{children}</h6>,
  // الجدول العريض يتمرر لوحده، ويبدي من أول عمود
  table: ({ children, dir }) => <div dir={dir} className="table-wrap"><table dir={dir}>{children}</table></div>,
  a: ({ href, children }) => <Anchor href={href}>{children}</Anchor>,
  img: ({ src, alt }) => <Anchor href={typeof src === 'string' ? src : ''}>{alt || tr('صورة', 'Image')}</Anchor>,
  code: ({ children }) => <InlineCode>{children}</InlineCode>,
  pre: ({ children }) => {
    const code = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children.props : { children };
    const text = textOf(code.children).replace(/\n$/, '');
    const tag = /language-(\S+)/.exec(code.className ?? '')?.[1] ?? '';
    const fence = <CodeFence code={text} tag={tag} />;
    return tag === 'mermaid' ? <Diagram code={text} source={fence} /> : fence;
  },
};

// مسار نسبي أو كامل بالجهاز يبقى (نفتحه إحنا)، وأي بروتوكول غريب ينشال
const urlTransform = (url: string) => (/^[A-Za-z]:[\\/]/.test(url) ? url : defaultUrlTransform(url));
const remarkPlugins = [remarkGfm];
const rehypePlugins = [rehypeDir];

export const Markdown = memo(function Markdown({ text, live = false, className = '' }: { text: string; live?: boolean; className?: string }) {
  // وهو ينكتب: التحليل ينتظر إذا الصفحة مشغولة، فالكتابة والتمرير يبقون سلسين
  const shown = useDeferredValue(text);
  return (
    <div className={`md ${live ? 'md-live' : ''} ${className}`}>
      <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components} urlTransform={urlTransform}>{shown}</ReactMarkdown>
    </div>
  );
});
