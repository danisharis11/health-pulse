import { Skeleton } from "@/components/ui/skeleton"

export default function Loading() {
  return (
    <div
      className="flex min-h-dvh bg-background text-foreground"
      role="status"
      aria-label="Loading HealthPulse"
    >
      <aside className="hidden w-[232px] shrink-0 border-r border-sidebar-border bg-sidebar p-3.5 lg:block">
        <div className="space-y-4">
          <div className="flex items-center gap-2.5 border-b border-sidebar-border px-1.5 pb-3">
            <Skeleton className="size-7.5 rounded-lg" />
            <div className="space-y-1.5">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-2.5 w-16" />
            </div>
          </div>
          <Skeleton className="h-8.5 w-full rounded-lg" />
          <div className="space-y-1.5 pt-1">
            <Skeleton className="h-9 w-full rounded-lg" />
            <Skeleton className="h-9 w-full rounded-lg" />
            <Skeleton className="h-9 w-full rounded-lg" />
            <Skeleton className="h-9 w-full rounded-lg" />
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="h-12 border-b border-border bg-background px-6" />
        <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 px-4 py-4 sm:px-6">
          <div className="flex items-center justify-between gap-4">
            <Skeleton className="h-6 w-44" />
            <Skeleton className="h-4 w-56" />
          </div>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <Skeleton className="h-72 rounded-xl lg:col-span-7" />
            <Skeleton className="h-72 rounded-xl lg:col-span-5" />
          </div>
        </main>
      </div>
    </div>
  )
}
