import { createContext } from 'react'

/**
 * Wires after a domotica module are often control or low-voltage cables (LiYY, JYSTY, many thin
 * cores), so their pickers offer every cable type, core count and section on top of the usual ones.
 */
export const ExtendedCableChoicesContext = createContext(false)
