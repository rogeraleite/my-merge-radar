// What the radar pane and the mission band both use.
import type { Lang } from '../types'

// One color per open conversation, apart from the lanes' so a chat's ring does not read as a branch.
export const CHAT_COLORS = ['#e0489a', '#14a38b', '#f08c00', '#6f5bd6', '#3d8fd1', '#9c6b2f', '#c2410c', '#0f9fb3']

// The color of a chat the radar has not listed (no Git repository, or not collected yet), from its id.
export function colorOf(sessionId: string): string {
  let sum = 0
  for (let i = 0; i < sessionId.length; i++) sum += sessionId.charCodeAt(i)
  return CHAT_COLORS[sum % CHAT_COLORS.length]!
}

// The `language` option, when it names a language; `auto` (or nothing) needs the session to resolve it.
export function optionLang(option: unknown): Lang | null {
  return option === 'pt' || option === 'en' ? option : null
}
