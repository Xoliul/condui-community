import { create } from 'zustand'
import type { HelpTopicId } from '@/lib/help/helpTopics'

export type HelpView = 'closed' | 'home' | 'picking' | 'topic'

export interface HelpSubject {
  label?: string
  symbolId?: string
  ruleId?: string
  fromProperties?: boolean
}

export interface HelpState {
  view: HelpView
  /** The first-visit welcome: the start page under a greeting. */
  welcome: boolean
  topicId: HelpTopicId | null
  /** What exactly was picked, when the topic alone would be vague. */
  subject: HelpSubject | null
  /** Where the panel sits; `null` uses the default spot. Dragging sets it. */
  position: { x: number; y: number } | null
  openedAt: number | null
  openedResource: boolean
}

export const closedHelpState: HelpState = {
  view: 'closed',
  welcome: false,
  topicId: null,
  subject: null,
  position: null,
  openedAt: null,
  openedResource: false,
}

export const useHelpStore = create<HelpState>()(() => closedHelpState)
