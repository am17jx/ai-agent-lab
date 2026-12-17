// الـ Agent يكدر يشتغل بهذا المشروع؟ نفس شرط السيرفر (lib/studio/chat.js): نسأل قبل ما نرسل، والسيرفر يبقى هو اللي يقرر
import type { Project } from './types';

// إعدادات git خاصة تشغّل برنامج مع أي أمر git عادي، فبدون موافقة ما نشغّل الـ Agent حتى لو انفتح بدون إعداداته
export const riskyGit = (project: Project) => project.autoRun.some((i) => i.kind === 'git');

export const blocked = (project: Project) => project.needsTrust || (project.trusted !== true && riskyGit(project));
