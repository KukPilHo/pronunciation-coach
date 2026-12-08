import { PRIORITY_LABEL } from '../engine/levels';
import type { Priority } from '../engine/types';
import { cx } from './ui';

const TONE: Record<Priority, string> = {
  1: 'bg-rose-50 text-rose-700 border-rose-200',
  2: 'bg-amber-50 text-amber-800 border-amber-200',
  3: 'bg-slate-100 text-slate-600 border-slate-200',
};

/** "알아듣기에 영향 큼 / 고치면 더 또렷해짐 / 다듬기" */
export function PriorityBadge({ priority, short }: { priority: Priority; short?: boolean }) {
  return (
    <span className={cx('inline-flex items-center text-[11px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap', TONE[priority])}>
      {short ? `${priority}단계` : PRIORITY_LABEL[priority]}
    </span>
  );
}

export const priorityChipClass = (p: Priority) => TONE[p];
