import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent bg-clip-padding text-sm font-medium tracking-[-0.01em] whitespace-nowrap transition-[background-color,border-color,color,box-shadow] duration-150 outline-none select-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:pointer-events-none disabled:border-border disabled:bg-secondary disabled:text-muted-foreground disabled:shadow-none aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/30 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary font-medium text-primary-foreground hover:bg-primary-hover",
        clinical:
          "bg-brand-blue font-semibold text-white shadow-xs hover:bg-brand-blue-hover",
        navy:
          "bg-navy font-medium text-navy-foreground hover:bg-navy-hover",
        outline:
          "border-input bg-card font-medium text-foreground hover:border-input-hover hover:bg-surface-subtle",
        subtle:
          "border-border bg-secondary font-medium text-secondary-foreground hover:bg-secondary-hover",
        secondary:
          "bg-secondary font-medium text-secondary-foreground hover:bg-secondary-hover",
        ghost:
          "font-medium text-muted-foreground hover:bg-secondary/80 hover:text-foreground",
        destructive:
          "bg-destructive font-medium text-white hover:bg-destructive/90",
        "danger-outline":
          "border-clinical-danger-border bg-card font-medium text-clinical-danger hover:bg-clinical-danger-soft",
        emergency:
          "border-clinical-danger-border bg-destructive font-semibold text-white hover:bg-destructive/90",
        link: "font-medium text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9.5 gap-1.5 px-3.5 text-sm",
        xs: "h-7.5 gap-1 rounded-md px-2.5 text-xs [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-8.5 gap-1.5 rounded-md px-3 text-[13px] [&_svg:not([class*='size-'])]:size-4",
        lg: "h-10.5 gap-2 px-4.5 text-sm",
        icon: "size-9.5",
        "icon-xs": "size-7.5 rounded-md [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm": "size-8.5 rounded-md",
        "icon-lg": "size-10.5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
