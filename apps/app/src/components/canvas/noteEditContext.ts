import { createContext } from 'react'

/** True where notes drawn on the diagram may be edited in place. Previews and read-only views leave it false. */
export const NoteEditContext = createContext(false)
