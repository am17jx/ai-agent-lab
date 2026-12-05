// تعديل ملفات الجهاز من المتصفح (File System Access API، بـ Chrome و Edge بس).
// المقبض (handle) يمثل ملف بالجهاز اختاره المستخدم أو سحبه، والمتصفح يسأل قبل أول كتابة عليه.
// السيرفر ما يكتب أي شي: المتصفح يكتب، وبس لما المستخدم يدوس الزر بعد ما يشوف التعديل.
// المقابض بالذاكرة بس (لكل تنفيذ): إذا انعاد تحميل الصفحة تروح، ويبقى التنزيل

// اللي ناقص من أنواع TypeScript، لأن الـ API مو بكل المتصفحات
declare global {
  interface Window {
    showOpenFilePicker?: (options: { multiple: boolean }) => Promise<FileSystemFileHandle[]>;
  }
  interface DataTransferItem {
    getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
  }
}
type WithPermission = { requestPermission?: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState> };

export const canPickHandles = () => typeof window.showOpenFilePicker === 'function';

const byRun = new Map<string, Map<string, FileSystemFileHandle>>();

// أول ما يبدأ التنفيذ: مقبض لكل ملف باسمه. الاسم المكرر ما إله مقبض، لأن ما نعرف التعديل لأي واحد بيهم
export function rememberHandles(runId: string, files: { name: string; handle?: FileSystemFileHandle }[]) {
  const handles = new Map<string, FileSystemFileHandle>();
  const seen = new Set<string>();
  for (const { name, handle } of files) {
    if (seen.has(name)) handles.delete(name);
    else if (handle) handles.set(name, handle);
    seen.add(name);
  }
  byRun.set(runId, handles);
}

export const handleFor = (runId: string, name: string) => byRun.get(runId)?.get(name);

// يكتب المحتوى الجديد على الملف بالجهاز. قبلها: إذن الكتابة من المتصفح، وإن الملف بعده نفس اللي استلمه الفريق.
// إذا تغيّر من وقتها (أو التعديل انكتب عليه قبل)، ما نكتب فوقه
export async function writeToDevice(handle: FileSystemFileHandle, original: string, content: string) {
  const permission = await (handle as FileSystemFileHandle & WithPermission).requestPermission?.({ mode: 'readwrite' });
  if (permission !== undefined && permission !== 'granted') throw new Error('المتصفح ما سمح بالكتابة على الملف.');
  const now = await (await handle.getFile()).text();
  if (now !== original) {
    throw new Error('الملف تغيّر بالجهاز من وقت ما استلمه الفريق (أو التعديل انكتب عليه قبل)، فما كتبنا فوقه. نزّل النسخة الجديدة وقارنها باليد.');
  }
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}

// بدون مقبض (ملف من GitHub، أو متصفح ما يدعم، أو الصفحة انعاد تحميلها): تنزيل بنفس الاسم
export function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name.split('/').pop() ?? name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
