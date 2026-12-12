"use client"

import { useSyncExternalStore } from "react"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

const CLEAR_BOTTOM_BAR = { bottom: "calc(96px + env(safe-area-inset-bottom))" }
const DESKTOP = "(min-width: 768px)"
const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(DESKTOP)
  mq.addEventListener("change", cb)
  return () => mq.removeEventListener("change", cb)
}
const isDesktop = () => window.matchMedia(DESKTOP).matches

const Toaster = ({ ...props }: ToasterProps) => {
  const desktop = useSyncExternalStore(subscribe, isDesktop, () => true)
  return (
    <Sonner
      position={desktop ? "bottom-left" : "bottom-center"}
      // Sonner's own mobile layout only applies up to 600px, but the bottom bar shows below 768px.
      offset={desktop ? undefined : CLEAR_BOTTOM_BAR}
      mobileOffset={CLEAR_BOTTOM_BAR}
      theme="light"
      className="toaster group"
      icons={{
        success: (
          <CircleCheckIcon className="size-4" />
        ),
        info: (
          <InfoIcon className="size-4" />
        ),
        warning: (
          <TriangleAlertIcon className="size-4" />
        ),
        error: (
          <OctagonXIcon className="size-4" />
        ),
        loading: (
          <Loader2Icon className="size-4 animate-spin" />
        ),
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
