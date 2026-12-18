import * as React from "react"
import { CaretDownIcon } from "@phosphor-icons/react"
import { cn } from "cn"

export interface NativeSelectProps extends React.ComponentProps<"select"> {
  wrapperClassName?: string
}

/**
 * Consistent, accessible clinical <select> control with custom Phosphor CaretDownIcon
 * (eliminates unstyled OS chevrons while preserving fast native keyboard & mobile pickers).
 */
export function NativeSelect({
  className,
  wrapperClassName,
  children,
  ...props
}: NativeSelectProps) {
  return (
    <div className={cn("relative", wrapperClassName)}>
      <select
        data-slot="native-select"
        className={cn(
          "h-11 w-full cursor-pointer appearance-none rounded-md border border-input bg-card pr-9 pl-3 text-sm text-foreground transition-colors outline-none hover:border-input-hover focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:opacity-60 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/30 sm:h-10",
          className
        )}
        {...props}
      >
        {children}
      </select>
      <CaretDownIcon
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        weight="bold"
      />
    </div>
  )
}
