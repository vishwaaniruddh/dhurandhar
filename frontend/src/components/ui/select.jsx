import * as React from "react"
import { cn } from "../../utils/cn"

const Select = React.forwardRef(({ className, children, ...props }, ref) => {
  return (
    <select
      className={cn(
        "flex h-9 w-full rounded-none border-0 border-b border-neutral-300 dark:border-neutral-700 bg-transparent px-1.5 py-1 text-sm text-neutral-900 dark:text-neutral-100 shadow-none transition-colors focus-visible:outline-none focus-visible:ring-0 focus-visible:border-b-2 focus-visible:border-neutral-950 dark:focus-visible:border-neutral-100 disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      ref={ref}
      {...props}
    >
      {children}
    </select>
  )
})
Select.displayName = "Select"

export { Select }
