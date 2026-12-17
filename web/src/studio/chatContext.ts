// المحادثة المعروضة، واللي ينسوى على رسائلها. العناصر تقرا منه بدل ما ينمرر كل شي بالـ props
import { createContext, useContext } from 'react';
import type { UserItem } from './types';

export interface ChatContextValue {
  pid: string;
  cid: string;
  busy: boolean;
  // محادثة عضو بالفريق: للقراءة والكتابة بس، فهذي ما موجودة
  undo?: (item: UserItem) => void; // رجّع الملفات لحالتها قبل الرسالة
  rewrite?: (item: UserItem) => void; // محادثة جديدة من قبل الرسالة، ونصها بمربع الكتابة
  resend?: (item: UserItem) => void;
  showChanges?: () => void;
}

export const ChatContext = createContext<ChatContextValue | null>(null);
export const useChatContext = () => useContext(ChatContext);
