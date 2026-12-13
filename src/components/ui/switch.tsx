"use client"

import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { cn } from "cn"

/**
 * An on/off switch: a real button with role="switch", so Space and Enter
 * toggle it and assistive tech reads its state. The visible label and track
 * belong to the same button, so the space between them toggles it too.
 */
function Switch({ className, children, ...props }: Omit<SwitchPrimitive.Root.Props, "nativeButton" | "render">) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      nativeButton
      render={<button type="button" />}
      className={cn(
        "group/switch inline-flex cursor-pointer items-center justify-between rounded-md focus-ring",
        className
      )}
      {...props}
    >
      {children}
      <span
        aria-hidden
        className="pointer-events-none inline-flex h-4.5 w-8 shrink-0 items-center rounded-full bg-border p-0.5 transition-[background-color] group-data-checked/switch:bg-primary"
      >
        <SwitchPrimitive.Thumb
          data-slot="switch-thumb"
          className="block size-3.5 rounded-full transition-transform motion-reduce:transition-none data-checked:translate-x-3.5 data-checked:bg-primary-foreground data-unchecked:bg-foreground"
        />
      </span>
    </SwitchPrimitive.Root>
  )
}

export { Switch }
