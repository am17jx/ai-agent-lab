// البرنامج كامل بأمر واحد: npm start، أو ضغطتين على agent-lab.cmd بـ Windows.
// يحمّل المكتبات الناقصة، ويبني الواجهة إذا تغيّرت، ويشغّل السيرفر على منفذ فاضي، ويفتح المتصفح (إلا مع --no-open).
// المنفذ يتحدد بـ PORT إذا تريد واحد معيّن. كل كلام الترمينال بالإنكليزي
const { spawn } = require('child_process');
const { prepare } = require('./lib/prepare');

const BROWSER = { win32: ['cmd', '/c', 'start', ''], darwin: ['open'] };

function openBrowser(url) {
  const [command, ...args] = BROWSER[process.platform] ?? ['xdg-open'];
  spawn(command, [...args, url], { stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => {}).unref();
}

async function main() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) throw new Error(`Node.js 22.12 or newer is needed, and this is ${process.versions.node}. Get it from https://nodejs.org`);
  prepare(__dirname);
  const { start } = require('./server'); // بعد التحميل: السيرفر يحتاج المكتبات
  const { url, already } = await start({ port: Number(process.env.PORT) || undefined });
  console.log(`\n  Agent Lab   ${url}\n`);
  console.log(already ? 'Already running.' : 'Keep this window open while you work. To stop: Ctrl+C');
  if (!process.argv.includes('--no-open')) openBrowser(url);
}

main().catch((err) => {
  console.error(`\n${err.message}`);
  process.exitCode = 1;
});
