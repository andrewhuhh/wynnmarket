"use client"

import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react"
import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      toastOptions={{
        className: "font-minecraftia",
        closeButtonAriaLabel: "Close",
        classNames: {
          toast:
            "!grid !grid-cols-[1rem_minmax(0,1fr)] sm:!grid-cols-[1rem_minmax(0,1fr)_auto] !items-start !gap-x-3 !gap-y-3 !p-4 has-[[data-close-button]]:!pr-12 !shadow-xl !shadow-black/30",
          icon: "!m-0 !mt-1 !text-primary",
          content: "!min-w-0 !gap-1",
          title: "!text-[13px] !font-semibold !leading-5 !tracking-normal",
          description: "!text-[12px] !leading-5 !text-muted-foreground",
          actionButton:
            "!col-start-2 sm:!col-start-3 sm:!row-start-1 sm:!self-center !h-8 !w-full !justify-center sm:!w-auto !rounded-md !border !border-primary/30 !bg-primary !px-3 !text-[12px] !font-medium !text-primary-foreground !shadow-xs hover:!bg-primary/90 focus-visible:!ring-2 focus-visible:!ring-ring/50",
          closeButton:
            "!left-auto !right-2 !top-2 !size-8 !transform-none !rounded-md !border-0 !bg-transparent !text-muted-foreground hover:!bg-accent hover:!text-foreground focus-visible:!ring-[3px] focus-visible:!ring-ring/50",
        },
      }}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
        close: <XIcon className="size-4" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
          "--width": "28rem",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
