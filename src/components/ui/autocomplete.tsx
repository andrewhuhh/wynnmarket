"use client"

import * as React from "react"
import { Autocomplete as BaseAutocomplete } from "@base-ui/react/autocomplete"

import { cn } from "@/lib/utils"

function Autocomplete({
  ...props
}: React.ComponentProps<typeof BaseAutocomplete.Root>) {
  return <BaseAutocomplete.Root data-slot="autocomplete" {...props} />
}

function AutocompleteInput({
  className,
  ...props
}: React.ComponentProps<typeof BaseAutocomplete.Input>) {
  return (
    <BaseAutocomplete.Input
      data-slot="autocomplete-input"
      className={cn(
        "file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 border-input h-9 w-full min-w-0 rounded-md border bg-transparent px-3 py-1 text-base shadow-xs transition-[color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        "focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]",
        "aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
        className
      )}
      {...props}
    />
  )
}

function AutocompleteContent({
  className,
  align = "start",
  sideOffset = 8,
  ...props
}: React.ComponentProps<typeof BaseAutocomplete.Popup> & {
  align?: "start" | "center" | "end"
  sideOffset?: number
}) {
  return (
    <BaseAutocomplete.Portal>
      <BaseAutocomplete.Positioner
        data-slot="autocomplete-positioner"
        align={align}
        sideOffset={sideOffset}
        className="z-50 w-(--anchor-width)"
      >
        <BaseAutocomplete.Popup
          data-slot="autocomplete-content"
          className={cn(
            "bg-popover text-popover-foreground rounded-md border p-0 shadow-md outline-none overflow-hidden",
            className
          )}
          {...props}
        />
      </BaseAutocomplete.Positioner>
    </BaseAutocomplete.Portal>
  )
}

function AutocompleteList({
  className,
  ...props
}: React.ComponentProps<typeof BaseAutocomplete.List>) {
  return (
    <BaseAutocomplete.List
      data-slot="autocomplete-list"
      className={cn("max-h-72 overflow-y-auto", className)}
      {...props}
    />
  )
}

function AutocompleteItem({
  className,
  ...props
}: React.ComponentProps<typeof BaseAutocomplete.Item>) {
  return (
    <BaseAutocomplete.Item
      data-slot="autocomplete-item"
      className={cn(
        "data-highlighted:bg-accent data-highlighted:text-accent-foreground data-selected:font-medium relative flex w-full cursor-default items-center gap-2 px-3 py-2 text-sm outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-50",
        className
      )}
      {...props}
    />
  )
}

function AutocompleteEmpty({
  className,
  ...props
}: React.ComponentProps<typeof BaseAutocomplete.Empty>) {
  return (
    <BaseAutocomplete.Empty
      data-slot="autocomplete-empty"
      className={cn("text-muted-foreground px-3 py-2 text-sm", className)}
      {...props}
    />
  )
}

export {
  Autocomplete,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
}
