import * as React from 'react';

import { cn } from '@/lib/utils';

// Native number inputs step on an ordinary wheel gesture while focused.
// Keep the edit/focus intact and scroll the containing panel instead.
function scrollNumberField(event: WheelEvent) {
  if (event.ctrlKey || event.metaKey || !event.deltaY) return;
  event.preventDefault();
  const field = event.currentTarget as HTMLInputElement;
  for (let parent = field.parentElement; parent; parent = parent.parentElement) {
    if (!['auto', 'scroll'].includes(getComputedStyle(parent).overflowY)) continue;
    const max = parent.scrollHeight - parent.clientHeight;
    if (max <= 0 || (event.deltaY < 0 ? parent.scrollTop <= 0 : parent.scrollTop >= max)) continue;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? parent.clientHeight : 1;
    parent.scrollTop += event.deltaY * unit;
    break;
  }
}

function Input({ className, type, onFocus, onBlur, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'h-8 w-full min-w-0 rounded-[5px] border border-border bg-background px-2.5 text-[13px] outline-none',
        'transition-colors selection:bg-brand-soft selection:text-foreground',
        'placeholder:text-muted-foreground/70',
        'focus-visible:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring/30',
        'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
        'aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/25',
        'file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground',
        className,
      )}
      {...props}
      onFocus={(event) => {
        if (event.currentTarget.type === 'number') {
          event.currentTarget.addEventListener('wheel', scrollNumberField, { passive: false });
        }
        onFocus?.(event);
      }}
      onBlur={(event) => {
        event.currentTarget.removeEventListener('wheel', scrollNumberField);
        onBlur?.(event);
      }}
    />
  );
}

export { Input };
