---
name: design-engineering-shadcn
description: Build UIs with shadcn/ui primitives and Next.js 16.1 following design engineering best practices. Use when creating React components, building forms, implementing dialogs, adding UI components, theming, or when the user mentions shadcn, Radix, or accessible components.
---

# Design Engineering with shadcn/ui

## Quick Reference

- **Docs**: https://ui.shadcn.com/docs
- **CLI**: `pnpm dlx shadcn@latest`
- **Components**: https://ui.shadcn.com/docs/components

## Project Setup

### New Next.js Project

```bash
pnpm dlx shadcn@latest init
```

### Add Components

```bash
pnpm dlx shadcn@latest add button dialog card
```

### View Before Installing

```bash
pnpm dlx shadcn@latest view button card
```

## Component Import Pattern

```tsx
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
```

## Core Principles

### 1. Composition Over Configuration

shadcn/ui components are composable primitives. Build complex UI by combining simple parts:

```tsx
<Card>
  <CardHeader>
    <CardTitle>Title</CardTitle>
  </CardHeader>
  <CardContent>
    <p>Content here</p>
  </CardContent>
</Card>
```

### 2. Accessible by Default

Components use Radix UI primitives with built-in accessibility:
- Keyboard navigation
- Focus management
- ARIA attributes
- Screen reader support

### 3. Style with cn() Utility

Use the `cn` utility (clsx + tailwind-merge) for conditional classes:

```tsx
import { cn } from "@/lib/utils"

<Button className={cn("w-full", isLoading && "opacity-50")} />
```

## Component Selection Guide

| Need | Component |
|------|-----------|
| Confirmations | `AlertDialog` (destructive) or `Dialog` (informational) |
| Dropdown actions | `DropdownMenu` |
| Form fields | `Input`, `Textarea`, `Select`, `Checkbox`, `RadioGroup`, `Switch` |
| Form layout | `Field` (wraps label + input + error) |
| Notifications | `Sonner` (toast) |
| Overlays | `Dialog`, `Sheet` (slide-in), `Drawer` (mobile-friendly) |
| Loading states | `Skeleton`, `Spinner` |
| Navigation | `NavigationMenu`, `Breadcrumb`, `Tabs` |
| Data display | `Table`, `DataTable` (with sorting/filtering) |
| Command palette | `Command` |

## Form Patterns

### With React Hook Form

```tsx
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"

const form = useForm<FormValues>({
  resolver: zodResolver(schema),
  defaultValues: { email: "" }
})

<Form {...form}>
  <form onSubmit={form.handleSubmit(onSubmit)}>
    <FormField
      control={form.control}
      name="email"
      render={({ field }) => (
        <FormItem>
          <FormLabel>Email</FormLabel>
          <FormControl>
            <Input placeholder="email@example.com" {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
    <Button type="submit">Submit</Button>
  </form>
</Form>
```

### With TanStack Form

```tsx
import { useForm } from "@tanstack/react-form"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

const form = useForm({
  defaultValues: { email: "" },
  onSubmit: async ({ value }) => { /* handle */ }
})

<form onSubmit={(e) => { e.preventDefault(); form.handleSubmit(); }}>
  <form.Field name="email">
    {(field) => (
      <Field label="Email" error={field.state.meta.errors[0]}>
        <Input
          value={field.state.value}
          onChange={(e) => field.handleChange(e.target.value)}
        />
      </Field>
    )}
  </form.Field>
</form>
```

## Dialog Patterns

### Standard Dialog

```tsx
<Dialog>
  <DialogTrigger asChild>
    <Button>Open</Button>
  </DialogTrigger>
  <DialogContent>
    <DialogHeader>
      <DialogTitle>Edit Profile</DialogTitle>
    </DialogHeader>
    {/* content */}
  </DialogContent>
</Dialog>
```

### Destructive Action (AlertDialog)

Use `AlertDialog` for irreversible actions:

```tsx
<AlertDialog>
  <AlertDialogTrigger asChild>
    <Button variant="destructive">Delete</Button>
  </AlertDialogTrigger>
  <AlertDialogContent>
    <AlertDialogHeader>
      <AlertDialogTitle>Are you sure?</AlertDialogTitle>
      <AlertDialogDescription>
        This action cannot be undone.
      </AlertDialogDescription>
    </AlertDialogHeader>
    <AlertDialogFooter>
      <AlertDialogCancel>Cancel</AlertDialogCancel>
      <AlertDialogAction onClick={handleDelete}>Delete</AlertDialogAction>
    </AlertDialogFooter>
  </AlertDialogContent>
</AlertDialog>
```

## Theming

### CSS Variables (Default)

Theme tokens are defined in your CSS file:

```css
@layer base {
  :root {
    --background: 0 0% 100%;
    --foreground: 240 10% 3.9%;
    --primary: 240 5.9% 10%;
    --primary-foreground: 0 0% 98%;
    /* ... */
  }
  .dark {
    --background: 240 10% 3.9%;
    --foreground: 0 0% 98%;
    /* ... */
  }
}
```

### Dark Mode with next-themes

```tsx
// app/providers.tsx
import { ThemeProvider } from "next-themes"

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      {children}
    </ThemeProvider>
  )
}
```

## Loading States

### Skeleton Loading

```tsx
<Card>
  <CardHeader>
    <Skeleton className="h-6 w-48" />
  </CardHeader>
  <CardContent>
    <Skeleton className="h-4 w-full" />
    <Skeleton className="mt-2 h-4 w-3/4" />
  </CardContent>
</Card>
```

### Button Loading

```tsx
<Button disabled={isLoading}>
  {isLoading && <Spinner className="mr-2 size-4" />}
  {isLoading ? "Saving..." : "Save"}
</Button>
```

## Server Components (Next.js)

shadcn/ui components work with React Server Components. The CLI adds `"use client"` directives automatically when `rsc: true` in `components.json`.

For Server Components, use:
- Static display components (Card, Badge, Table)
- Non-interactive elements

For Client Components:
- Forms and inputs
- Dialogs and modals
- Any component with state or interactivity

## Configuration Reference

### components.json

```json
{
  "$schema": "https://ui.shadcn.com/schema.json",
  "style": "new-york",
  "rsc": true,
  "tsx": true,
  "tailwind": {
    "config": "",
    "css": "app/globals.css",
    "baseColor": "neutral",
    "cssVariables": true
  },
  "aliases": {
    "components": "@/components",
    "utils": "@/lib/utils",
    "ui": "@/components/ui",
    "lib": "@/lib",
    "hooks": "@/hooks"
  }
}
```

## Component Checklist

When building UI:

- [ ] Use existing shadcn/ui component if available
- [ ] Compose primitives rather than rebuilding
- [ ] Add `aria-label` to icon-only buttons
- [ ] Use `AlertDialog` for destructive actions
- [ ] Show loading states with `Skeleton` or `Spinner`
- [ ] Handle errors inline near the action
- [ ] Respect `prefers-reduced-motion`
- [ ] Use `h-dvh` not `h-screen`

## Additional Resources

- [Component Reference](reference.md) - Detailed component patterns
- [shadcn/ui Changelog](https://ui.shadcn.com/docs/changelog)
- [Radix Primitives](https://www.radix-ui.com/primitives)
