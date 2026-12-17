// فحص مخططات Mermaid داخل نص Markdown: نفس المكتبة اللي ترسمها بالواجهة، فاللي ينجح هنا ينرسم هناك
const FENCE = /^( {0,3})(`{3,}|~{3,})mermaid\b[^\n]*\n([\s\S]*?)^ {0,3}\2/gm;

const diagramsOf = (markdown) => [...markdown.replace(/\r\n/g, '\n').matchAll(FENCE)].map((m) => m[3]);

// [{ number, error }] للي ما تنرسم. number: ترتيبه بالوثيقة، من 1
async function brokenDiagrams(markdown) {
  const diagrams = diagramsOf(markdown);
  if (!diagrams.length) return [];
  const { default: mermaid } = await import('mermaid');
  const broken = [];
  for (const [i, code] of diagrams.entries()) {
    try {
      await mermaid.parse(code);
    } catch (err) {
      broken.push({ number: i + 1, error: String(err.message).slice(0, 600) });
    }
  }
  return broken;
}

module.exports = { brokenDiagrams, diagramsOf };
