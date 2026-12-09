"use client"

import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { cn } from "cn"

/**
 * An on/off switch: a real button with role="switch", so Space and Enter
 * toggle it and assistive tech reads its state. Checked fills with coral,
 * the active state. Keyboard focus on a checked switch adds an ink inset, as
 * the pressed backdrop toggle does, so the coral ring stays apart from the fill.
 */
function Switch({ className, ...props }: Omit<SwitchPrimitive.Root.Props, "nativeButton" | "render">) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      nativeButton
      render={<button type="button" />}
      className={cn(
        "inline-flex h-4.5 w-8 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-[background-color] focus-ring data-checked:bg-primary data-checked:focus-visible:shadow-[inset_0_0_0_2px_var(--background),0_0_0_5px_var(--background)] data-unchecked:bg-border",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-3.5 rounded-full transition-transform motion-reduce:transition-none data-checked:translate-x-3.5 data-checked:bg-primary-foreground data-unchecked:bg-foreground"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
