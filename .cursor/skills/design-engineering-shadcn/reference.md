# shadcn/ui Component Reference

Detailed patterns and examples for shadcn/ui components.

## Complete Component List

### Form Components

| Component | Usage | Install |
|-----------|-------|---------|
| `Button` | Actions, submit | `add button` |
| `Input` | Text input | `add input` |
| `Textarea` | Multi-line text | `add textarea` |
| `Select` | Dropdown selection | `add select` |
| `Checkbox` | Boolean toggle | `add checkbox` |
| `RadioGroup` | Single selection from options | `add radio-group` |
| `Switch` | On/off toggle | `add switch` |
| `Slider` | Range selection | `add slider` |
| `Calendar` | Date picker UI | `add calendar` |
| `DatePicker` | Date input with calendar | `add date-picker` |
| `InputOTP` | One-time password input | `add input-otp` |
| `Field` | Form field wrapper | `add field` |
| `Label` | Input labels | `add label` |
| `Form` | React Hook Form integration | `add form` |

### Overlay Components

| Component | Usage | Install |
|-----------|-------|---------|
| `Dialog` | Modal dialogs | `add dialog` |
| `AlertDialog` | Confirmation dialogs | `add alert-dialog` |
| `Sheet` | Slide-in panel | `add sheet` |
| `Drawer` | Mobile-friendly drawer | `add drawer` |
| `Popover` | Floating content | `add popover` |
| `HoverCard` | Hover preview | `add hover-card` |
| `Tooltip` | Hover hints | `add tooltip` |

### Menu Components

| Component | Usage | Install |
|-----------|-------|---------|
| `DropdownMenu` | Action menus | `add dropdown-menu` |
| `ContextMenu` | Right-click menus | `add context-menu` |
| `Menubar` | App menu bar | `add menubar` |
| `Command` | Command palette / search | `add command` |
| `NavigationMenu` | Site navigation | `add navigation-menu` |

### Display Components

| Component | Usage | Install |
|-----------|-------|---------|
| `Card` | Content container | `add card` |
| `Table` | Data tables | `add table` |
| `DataTable` | Interactive tables | `add data-table` |
| `Avatar` | User avatars | `add avatar` |
| `Badge` | Status indicators | `add badge` |
| `Alert` | Inline messages | `add alert` |
| `Progress` | Progress bar | `add progress` |
| `Skeleton` | Loading placeholder | `add skeleton` |
| `Spinner` | Loading spinner | `add spinner` |
| `Empty` | Empty state | `add empty` |

### Layout Components

| Component | Usage | Install |
|-----------|-------|---------|
| `Accordion` | Collapsible sections | `add accordion` |
| `Collapsible` | Show/hide content | `add collapsible` |
| `Tabs` | Tabbed content | `add tabs` |
| `Separator` | Visual divider | `add separator` |
| `ScrollArea` | Custom scrollbar | `add scroll-area` |
| `Resizable` | Resizable panels | `add resizable` |
| `AspectRatio` | Maintain aspect ratio | `add aspect-ratio` |
| `Sidebar` | App sidebar | `add sidebar` |

### Feedback Components

| Component | Usage | Install |
|-----------|-------|---------|
| `Sonner` | Toast notifications | `add sonner` |
| `Toast` | Toast (deprecated, use Sonner) | `add toast` |

### Navigation Components

| Component | Usage | Install |
|-----------|-------|---------|
| `Breadcrumb` | Breadcrumb trail | `add breadcrumb` |
| `Pagination` | Page navigation | `add pagination` |

### Utility Components

| Component | Usage | Install |
|-----------|-------|---------|
| `Toggle` | Toggle button | `add toggle` |
| `ToggleGroup` | Group of toggles | `add toggle-group` |
| `ButtonGroup` | Grouped buttons | `add button-group` |
| `InputGroup` | Input with addons | `add input-group` |
| `Kbd` | Keyboard shortcut display | `add kbd` |
| `Typography` | Text styles | `add typography` |

## Detailed Patterns

### Data Table with Sorting

```tsx
import { DataTable } from "@/components/ui/data-table"
import { ColumnDef } from "@tanstack/react-table"

const columns: ColumnDef<User>[] = [
  {
    accessorKey: "name",
    header: ({ column }) => (
      <Button
        variant="ghost"
        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
      >
        Name
        <ArrowUpDown className="ml-2 size-4" />
      </Button>
    ),
  },
  {
    accessorKey: "email",
    header: "Email",
  },
  {
    id: "actions",
    cell: ({ row }) => (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Actions">
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => handleEdit(row.original)}>
            Edit
          </DropdownMenuItem>
          <DropdownMenuItem 
            className="text-destructive"
            onClick={() => handleDelete(row.original)}
          >
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ),
  },
]

<DataTable columns={columns} data={users} />
```

### Command Palette

```tsx
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command"

const [open, setOpen] = useState(false)

useEffect(() => {
  const down = (e: KeyboardEvent) => {
    if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      setOpen((open) => !open)
    }
  }
  document.addEventListener("keydown", down)
  return () => document.removeEventListener("keydown", down)
}, [])

<CommandDialog open={open} onOpenChange={setOpen}>
  <CommandInput placeholder="Search..." />
  <CommandList>
    <CommandEmpty>No results found.</CommandEmpty>
    <CommandGroup heading="Actions">
      <CommandItem onSelect={() => handleAction("new")}>
        <Plus className="mr-2 size-4" />
        Create New
      </CommandItem>
    </CommandGroup>
    <CommandSeparator />
    <CommandGroup heading="Navigation">
      <CommandItem onSelect={() => router.push("/dashboard")}>
        Dashboard
      </CommandItem>
    </CommandGroup>
  </CommandList>
</CommandDialog>
```

### Sheet (Slide-in Panel)

```tsx
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  SheetFooter,
  SheetClose,
} from "@/components/ui/sheet"

<Sheet>
  <SheetTrigger asChild>
    <Button variant="outline">Open Settings</Button>
  </SheetTrigger>
  <SheetContent>
    <SheetHeader>
      <SheetTitle>Settings</SheetTitle>
    </SheetHeader>
    <div className="py-4">
      {/* Settings form */}
    </div>
    <SheetFooter>
      <SheetClose asChild>
        <Button variant="outline">Cancel</Button>
      </SheetClose>
      <Button onClick={handleSave}>Save</Button>
    </SheetFooter>
  </SheetContent>
</Sheet>
```

### Tabs with URL State

```tsx
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useSearchParams, useRouter } from "next/navigation"

const searchParams = useSearchParams()
const router = useRouter()
const tab = searchParams.get("tab") ?? "general"

<Tabs 
  value={tab} 
  onValueChange={(value) => {
    const params = new URLSearchParams(searchParams)
    params.set("tab", value)
    router.push(`?${params.toString()}`)
  }}
>
  <TabsList>
    <TabsTrigger value="general">General</TabsTrigger>
    <TabsTrigger value="security">Security</TabsTrigger>
    <TabsTrigger value="notifications">Notifications</TabsTrigger>
  </TabsList>
  <TabsContent value="general">
    {/* General settings */}
  </TabsContent>
  <TabsContent value="security">
    {/* Security settings */}
  </TabsContent>
  <TabsContent value="notifications">
    {/* Notification settings */}
  </TabsContent>
</Tabs>
```

### Toast Notifications (Sonner)

```tsx
import { toast } from "sonner"

// Success
toast.success("Changes saved successfully")

// Error
toast.error("Failed to save changes")

// Promise
toast.promise(saveData(), {
  loading: "Saving...",
  success: "Saved!",
  error: "Failed to save",
})

// With action
toast("Event created", {
  action: {
    label: "Undo",
    onClick: () => handleUndo(),
  },
})

// Custom
toast.custom((t) => (
  <div className="flex items-center gap-4 rounded-lg border bg-background p-4">
    <CheckCircle className="size-5 text-green-500" />
    <span>Custom toast content</span>
  </div>
))
```

### Combobox (Searchable Select)

```tsx
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

const [open, setOpen] = useState(false)
const [value, setValue] = useState("")

<Popover open={open} onOpenChange={setOpen}>
  <PopoverTrigger asChild>
    <Button
      variant="outline"
      role="combobox"
      aria-expanded={open}
      className="w-64 justify-between"
    >
      {value
        ? options.find((opt) => opt.value === value)?.label
        : "Select option..."}
      <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
    </Button>
  </PopoverTrigger>
  <PopoverContent className="w-64 p-0">
    <Command>
      <CommandInput placeholder="Search..." />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>
        <CommandGroup>
          {options.map((option) => (
            <CommandItem
              key={option.value}
              value={option.value}
              onSelect={(currentValue) => {
                setValue(currentValue === value ? "" : currentValue)
                setOpen(false)
              }}
            >
              <Check
                className={cn(
                  "mr-2 size-4",
                  value === option.value ? "opacity-100" : "opacity-0"
                )}
              />
              {option.label}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  </PopoverContent>
</Popover>
```

### Responsive Sidebar

```tsx
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"

<SidebarProvider>
  <Sidebar>
    <SidebarContent>
      <SidebarGroup>
        <SidebarGroupLabel>Navigation</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild>
                <a href="/dashboard">
                  <Home className="size-4" />
                  <span>Dashboard</span>
                </a>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton asChild>
                <a href="/settings">
                  <Settings className="size-4" />
                  <span>Settings</span>
                </a>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </SidebarContent>
  </Sidebar>
  <main className="flex-1">
    <SidebarTrigger />
    {/* Main content */}
  </main>
</SidebarProvider>
```

## Button Variants

```tsx
// Solid variants
<Button>Default</Button>
<Button variant="destructive">Destructive</Button>
<Button variant="secondary">Secondary</Button>

// Outline variants
<Button variant="outline">Outline</Button>
<Button variant="ghost">Ghost</Button>
<Button variant="link">Link</Button>

// Sizes
<Button size="sm">Small</Button>
<Button size="default">Default</Button>
<Button size="lg">Large</Button>
<Button size="icon" aria-label="Settings"><Settings className="size-4" /></Button>
```

## Accessibility Checklist

- [ ] All interactive elements are keyboard accessible
- [ ] Focus indicators are visible
- [ ] Color contrast meets WCAG AA (4.5:1 for text, 3:1 for UI)
- [ ] Icon-only buttons have `aria-label`
- [ ] Form inputs have associated labels
- [ ] Error messages are linked to inputs with `aria-describedby`
- [ ] Loading states are announced to screen readers
- [ ] Dialogs trap focus and return focus on close
- [ ] Motion respects `prefers-reduced-motion`

## CLI Commands Reference

```bash
# Initialize project
pnpm dlx shadcn@latest init

# Add specific components
pnpm dlx shadcn@latest add button dialog card

# Add all components
pnpm dlx shadcn@latest add --all

# View component before adding
pnpm dlx shadcn@latest view button

# Search for components
pnpm dlx shadcn@latest search @shadcn -q "form"

# List available components
pnpm dlx shadcn@latest list @shadcn
```
