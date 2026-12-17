// صور الرسالة: تنلصق أو تنسحب أو تنختار. الكبيرة تنصغر قبل الإرسال، لأن Claude يصغرها بكل الأحوال
import type { OutgoingImage } from './client';
import { tr } from './lang';

export const MAX_IMAGES = 10;
const TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const MAX_SIDE = 2000;
const MAX_BYTES = 3 * 1024 * 1024;

export interface Attached {
  id: string;
  name: string;
  url: string; // للعرض (blob:)
  image: OutgoingImage;
}

const toBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ''));
  reader.onerror = () => reject(new Error(tr('الصورة ما انقرت', "The image couldn't be read")));
  reader.readAsDataURL(blob);
});

async function shrink(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(tr(`«${file.name}» مو صورة يفتحها المتصفح`, `“${file.name}” isn't an image the browser can open`));
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  // صورة عادية تنرسل مثل ما هي، بدون ما تفقد جودتها
  if (scale === 1 && file.size <= MAX_BYTES && TYPES.includes(file.type)) return file;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const save = (type: string, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  const blob = await save('image/webp', 0.9);
  // متصفح ما يكتب WebP يرجّع PNG، وممكن يطلع كبير
  const small = blob && blob.size > MAX_BYTES ? await save('image/jpeg', 0.85) : blob;
  if (!small) throw new Error(tr(`ما قدرت أجهّز «${file.name}»`, `Couldn't prepare “${file.name}”`));
  return small;
}

export async function attach(file: File): Promise<Attached> {
  const blob = await shrink(file);
  return { id: crypto.randomUUID(), name: file.name, url: URL.createObjectURL(blob), image: { type: blob.type, data: await toBase64(blob) } };
}

export const imageFiles = (list: FileList | null | undefined) => [...(list ?? [])].filter((f) => f.type.startsWith('image/'));
