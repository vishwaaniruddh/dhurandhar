import * as React from "react"
import { cn } from "../../utils/cn"
import { useI18n } from "../../i18n/I18nContext"

const PICKER_TYPES = new Set(["date", "time", "datetime-local", "month"]);

const Input = React.forwardRef(({ className, type, placeholder, title, onClick, onFocus, onKeyDown, ...props }, ref) => {
  const { t } = useI18n();
  const isPicker = PICKER_TYPES.has(type);

  const openPickerSafe = (el) => {
    if (!isPicker || !el || el.disabled || el.readOnly) return;
    try {
      if (typeof el.showPicker === "function") el.showPicker();
    } catch {
      // Browser security gesture fallback
    }
  };

  return (
    <input
      type={type}
      placeholder={typeof placeholder === "string" ? t(placeholder) : placeholder}
      title={typeof title === "string" ? t(title) : title}
      onClick={(e) => {
        openPickerSafe(e.currentTarget);
        if (onClick) onClick(e);
      }}
      onFocus={(e) => {
        openPickerSafe(e.currentTarget);
        if (onFocus) onFocus(e);
      }}
      onKeyDown={(e) => {
        if (isPicker && !["Tab", "Escape", "Enter"].includes(e.key)) {
          e.preventDefault();
          openPickerSafe(e.currentTarget);
        }
        if (onKeyDown) onKeyDown(e);
      }}
      className={cn(
        "flex h-9 w-full rounded-lg border border-neutral-200 bg-white px-3.5 py-1 text-sm text-neutral-900 shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-neutral-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-neutral-950 focus-visible:border-neutral-950 disabled:cursor-not-allowed disabled:opacity-50",
        isPicker && "cursor-pointer select-none",
        className
      )}
      ref={ref}
      {...props}
    />
  )
})
Input.displayName = "Input"

export { Input }
