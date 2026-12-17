// أسهم تتبع اتجاه القراءة: لقدام يسار بالعربي، ويمين بالإنكليزي
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { DIR } from './lang';

const rtl = DIR === 'rtl';
export const Forward = rtl ? ChevronLeft : ChevronRight;
export const ForwardArrow = rtl ? ArrowLeft : ArrowRight;

export const FORWARD_TO_DOWN = rtl ? '-rotate-90' : 'rotate-90'; // Forward لما ينفتح اللي تحته
export const DOWN_TO_FORWARD = rtl ? 'rotate-90' : '-rotate-90'; // ChevronDown لما ينسد
