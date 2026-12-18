import { getScopedControlLinkNote } from '@/lib/controlLink/controlLinkNoteContext'

/**
 * Distance between the DC outputs of a multi-output converter in a circuit when a lead shows
 * core colours (layout scope, like the other conductor spacing). Zero means the default pitch.
 */
export const converterOutputPitchKey = (deviceId: string) => `conductor-colour-output-pitch:${deviceId}`

export function getScopedConverterOutputPitch(deviceId: string): number {
  const value = Number(getScopedControlLinkNote(converterOutputPitchKey(deviceId)))
  return Number.isFinite(value) && value > 0 ? value : 0
}
