export const HELP_PANEL_WIDTH = 372
const PANEL_TOP = 84
/** Keeps the default spot clear of the properties panel on a wide screen. */
const RIGHT_CLEARANCE = 320

export function defaultHelpPanelPosition(viewportWidth: number): { x: number; y: number } {
  return { x: Math.max(8, viewportWidth - HELP_PANEL_WIDTH - RIGHT_CLEARANCE), y: PANEL_TOP }
}
