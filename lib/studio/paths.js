// المسارات اللي تجي من الواجهة ما نثق بيها: هنا نتأكد إن المسار داخل مجلد المشروع فعلًا
const fs = require('fs');
const path = require('path');
const { fail } = require('./errors');
const { tr } = require('./language');

const isWindows = process.platform === 'win32';

// هل target هو root نفسه أو داخله؟ (path.relative على Windows ما يفرّق بين حرف كبير وصغير)
function isInside(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

// مسار شبكة (\\server\share) أو مسار جهاز (\\.\ و \\?\). فتحه لحاله يرسل بيانات الدخول للسيرفر الثاني، فما نلمسه أبدًا
const isNetworkPath = (p) => /^[\\/]{2}/.test(p);

const toPosix = (p) => p.split(path.sep).join('/');

// مسار نسبي من الواجهة ← المسار الحقيقي داخل المشروع، أو خطأ. نفك الـ symlinks قبل الفحص:
// رابط داخل المشروع يأشر لبرا ينرفض. و ":" ممنوع على Windows (حرف قرص، أو ملف مخفي داخل ملف)
function resolveInside(root, relative) {
  if (typeof relative !== 'string' || relative.includes('\0')) throw fail('INVALID_INPUT', tr('المسار مو صحيح', "The path isn't valid"));
  if (path.isAbsolute(relative) || isNetworkPath(relative) || (isWindows && relative.includes(':'))) {
    throw fail('PATH_OUTSIDE', tr('المسار لازم يكون نسبي داخل المشروع', 'The path must be relative, inside the project'));
  }
  const wanted = path.resolve(root, relative);
  if (!isInside(root, wanted)) throw fail('PATH_OUTSIDE', tr('المسار خارج المشروع', 'The path is outside the project'));
  let real;
  let realRoot;
  try {
    realRoot = fs.realpathSync.native(root);
    real = fs.realpathSync.native(wanted);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') throw fail('FILE_NOT_FOUND', tr(`مو موجود: ${toPosix(relative) || '.'}`, `Doesn't exist: ${toPosix(relative) || '.'}`));
    throw err;
  }
  if (!isInside(realRoot, real)) throw fail('PATH_OUTSIDE', tr('هذا رابط يأشر لمكان خارج المشروع', 'This is a link that points outside the project'));
  return real;
}

// مجلد داخل المشروع، وينعمل إذا ناقص. أي جزء منه موجود ويأشر لبرا ينرفض قبل ما ينكتب شي
function makeInside(root, relative) {
  const parts = relative.split('/');
  for (let i = 1; i <= parts.length; i++) {
    const at = parts.slice(0, i).join('/');
    if (fs.existsSync(path.join(root, at))) resolveInside(root, at);
  }
  const dir = path.join(root, relative);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// مسار من الـ Agent (غالبًا كامل) ← مسار قصير للعرض: نسبي إذا داخل المشروع، وإلا مثل ما هو
function displayPath(root, file) {
  if (typeof file !== 'string' || !file) return '';
  if (!path.isAbsolute(file)) return toPosix(path.normalize(file));
  return isInside(root, file) ? toPosix(path.relative(root, file)) || '.' : file;
}

module.exports = { isWindows, isInside, isNetworkPath, toPosix, resolveInside, makeInside, displayPath };
