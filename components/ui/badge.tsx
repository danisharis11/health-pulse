import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const badgeVariants = cva(
  "group/badge inline-flex h-6 w-fit shrink-0 items-center justify-center gap-1.5 overflow-hidden rounded-full border px-2.5 py-0.5 font-sans text-xs font-medium tracking-normal whitespace-nowrap transition-colors [&>svg]:pointer-events-none [&>svg]:size-3.5!",
  {
    variants: {
      variant: {
        default: "border-transparent bg-navy text-navy-foreground",
        secondary: "border-border bg-secondary text-foreground",
        outline: "border-input bg-card text-muted-foreground",
        destructive:
          "border-clinical-danger-border bg-clinical-danger-soft text-clinical-danger",
        routine:
          "border-clinical-emerald-border bg-clinical-emerald-soft text-clinical-emerald",
        moderate:
          "border-clinical-amber-border bg-clinical-amber-soft text-clinical-amber",
        high: "border-clinical-danger-border bg-clinical-danger-soft text-clinical-danger",
        emergency: "border-clinical-danger bg-destructive text-white",
        dispensed:
          "border-clinical-emerald-border bg-clinical-emerald-soft text-clinical-emerald",
        pending:
          "border-clinical-amber-border bg-clinical-amber-soft text-clinical-amber",
        verified: "border-accent-border bg-accent text-accent-foreground",
        "pii-safe":
          "border-clinical-emerald-border bg-clinical-emerald-soft text-clinical-emerald",
        "live-groq": "border-accent-border bg-accent text-accent-foreground",
        "local-fallback": "border-border bg-muted text-muted-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  mono = false,
  render,
  ...props
}: useRender.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { mono?: boolean }) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(
          badgeVariants({ variant }),
          mono && "clinical-code",
          className
        ),
      },
      props
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  })
}

export { Badge, badgeVariants }
