"use client"

import * as React from "react"
import {
  ArrowsLeftRightIcon,
  LifebuoyIcon,
  MapPinIcon,
  MoonIcon,
  QuestionIcon,
  ShieldCheckIcon,
  SignOutIcon,
  SunIcon,
  UserPlusIcon,
} from "@phosphor-icons/react"

import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import type { WorkspaceSection } from "@/hooks/use-healthpulse"
import { formatShortName } from "@/lib/format"
import type { SignedInAccountSummary, UserRole } from "@/types/domain"

const ROLE_LABELS: Record<UserRole, string> = {
  PATIENT: "Patient",
  DOCTOR: "Doctor",
  PHARMACIST: "Pharmacist",
  ADMIN: "Clinic Admin",
}

export interface QuickCommandNavItem {
  id: WorkspaceSection
  label: string
  icon: React.ReactNode
}

export function QuickCommandDialog({
  open,
  onOpenChange,
  roleName,
  activeRole,
  assistantName,
  networkSummary,
  navItems,
  otherSignedInAccounts,
  onSelectSection,
  onSwitchAccount,
  onOpenAddAccount,
  onOpenAssistant,
  onOpenPdpa,
  onOpenHelp,
  onToggleTheme,
  isDark,
  onSignOut,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  roleName: string
  activeRole: UserRole
  assistantName: string
  networkSummary?: string
  navItems: QuickCommandNavItem[]
  otherSignedInAccounts: SignedInAccountSummary[]
  onSelectSection: (section: WorkspaceSection) => void
  onSwitchAccount: (userId: string) => void
  onOpenAddAccount: () => void
  onOpenAssistant: () => void
  onOpenPdpa: () => void
  onOpenHelp: () => void
  onToggleTheme: () => void
  isDark: boolean
  onSignOut: () => void
}) {
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <Command>
        <CommandInput placeholder="Jump to a section or action..." />
        <CommandList>
          <CommandEmpty>No matching section or action found.</CommandEmpty>
          <CommandGroup heading={`${roleName} navigation`}>
            {navItems.map((item) => (
              <CommandItem
                key={item.id}
                onSelect={() => {
                  onSelectSection(item.id)
                  onOpenChange(false)
                }}
              >
                <span className="text-primary">{item.icon}</span>
                <span>{item.label}</span>
              </CommandItem>
            ))}
          </CommandGroup>
          {otherSignedInAccounts.length > 0 && (
            <CommandGroup heading="Switch signed-in account">
              {otherSignedInAccounts.map((acct) => (
                <CommandItem
                  key={acct.userId}
                  onSelect={() => {
                    onOpenChange(false)
                    onSwitchAccount(acct.userId)
                  }}
                >
                  <ArrowsLeftRightIcon className="size-4 text-primary" />
                  <span>
                    Switch to{" "}
                    {acct.role === "PATIENT"
                      ? acct.fullName
                      : formatShortName(acct.fullName)}{" "}
                    ({ROLE_LABELS[acct.role]})
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          <CommandGroup heading="Actions & account">
            <CommandItem
              onSelect={() => {
                onOpenAssistant()
                onOpenChange(false)
              }}
            >
              <LifebuoyIcon className="size-4 text-primary" />
              <span>Open {assistantName}</span>
            </CommandItem>
            <CommandItem
              onSelect={() => {
                onToggleTheme()
                onOpenChange(false)
              }}
            >
              {isDark ? (
                <SunIcon className="size-4 text-muted-foreground" />
              ) : (
                <MoonIcon className="size-4 text-muted-foreground" />
              )}
              <span>
                {isDark ? "Switch to light mode" : "Switch to dark mode"}
              </span>
            </CommandItem>
            <CommandItem
              onSelect={() => {
                onOpenChange(false)
                onOpenAddAccount()
              }}
            >
              <UserPlusIcon className="size-4 text-primary" />
              <span>Sign in another account</span>
            </CommandItem>
            {activeRole === "PATIENT" && (
              <CommandItem
                onSelect={() => {
                  onOpenPdpa()
                  onOpenChange(false)
                }}
              >
                <ShieldCheckIcon className="size-4 text-clinical-emerald" />
                <span>Privacy</span>
              </CommandItem>
            )}
            <CommandItem
              onSelect={() => {
                onOpenHelp()
                onOpenChange(false)
              }}
            >
              {activeRole === "PATIENT" ? (
                <>
                  <QuestionIcon className="size-4 text-muted-foreground" />
                  <span>Clinic locations &amp; help</span>
                </>
              ) : (
                <>
                  <MapPinIcon className="size-4 text-muted-foreground" />
                  <span>Branch directory</span>
                </>
              )}
            </CommandItem>
            <CommandItem
              onSelect={() => {
                onOpenChange(false)
                onSignOut()
              }}
            >
              <SignOutIcon className="size-4 text-clinical-danger" />
              <span>Sign out</span>
            </CommandItem>
          </CommandGroup>
        </CommandList>
        <div className="flex items-center justify-between border-t border-border bg-surface-subtle px-3.5 py-2 text-xs text-muted-foreground">
          <span>↑↓ Move · ↵ Open · Esc Close</span>
          {networkSummary && <span>{networkSummary}</span>}
        </div>
      </Command>
    </CommandDialog>
  )
}
