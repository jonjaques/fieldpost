export { cn } from "cn"

/**
 * Grows a small button's hit area to 44px on touch screens without changing
 * its size, for controls that sit where there is no room to draw them larger.
 */
export const TOUCH_TARGET = "relative pointer-coarse:after:absolute pointer-coarse:after:-inset-2"
