import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Theme, FontFamily, KeyboardLayout, LayoutPreset, WheelBehavior } from '@/types/ui'
import { isLayoutPreset } from '@/lib/viewport/layoutPresets'
import { getThemeColor } from '@/lib/theme/colors'
import { clearSymbolCache, warmSymbolSvgCache } from '@/lib/symbolImage'
import { setManualPlanPlacement } from '@/lib/plan/manualPlanPlacementPreference'
import { parseSavedLabelStyles, type SavedLabelStyle } from '@/lib/eendraad/labelScheme'
import {
  persistLanguagePreference,
  persistThemePreference,
  DEFAULT_THEME_MODE,
  resolveInitialLanguagePreference,
  resolveInitialThemePreference,
} from '@/utils/userPreferences'

interface Settings {
  theme: Theme
  language: string
  font: FontFamily
  gridEnabled: boolean
  gridSize: number
  autoSave: boolean
  autoSaveInterval: number // in seconds
  /** Debug: visualize 1draad hit zones used for drop detection */
  eendraadHitboxDebug: boolean
  /** Debug: visualize packed circuit and secondary-bus subtree envelopes */
  eendraadTrunkLayoutDebug: boolean
  /** Debug: visualize sitplan placement centers, bounds, label positions and wall orientation helpers */
  planPlacementDebug: boolean
  /** Debug: draw estimated physical cable routes and lengths on the sitplan */
  planCableRouteDebug: boolean
  /** Debug: color-code panel relation routing and module role overlays */
  panelRelationDebug: boolean
  /** Desktop/laptop: left-drag on empty canvas pans (Shift+left-drag = marquee select). */
  leftDragPansCanvas: boolean
  /** New symbols wait off the situation plan until the user places them (Quick Placer, drag). */
  placePlanSymbolsManually: boolean
  /** Personal projects: QR share labels carry the edit PIN. Team projects follow the team preference. */
  printPinOnQrLabels: boolean
  /** Viewport layout a project opens with when it has no saved layout. */
  defaultLayoutPreset: LayoutPreset
  /** Label styles the user saved from the automatic label settings ("My styles"). */
  labelStyles: SavedLabelStyle[]
  /** Plain wheel / two-finger scroll: zoom (mouse) or pan (trackpad). Pinch and Ctrl/Cmd + wheel always zoom. */
  wheelBehavior: WheelBehavior
  /** Letters shown for physical-key shortcuts such as the library rail hotkeys. */
  keyboardLayout: KeyboardLayout
  /** Draw MCB, RCD, RCBO and SPD with their detailed artwork instead of the simple symbols. */
  detailedProtectionSymbols: boolean
}

const getDefaultLanguage = (): string => {
  if (typeof window === 'undefined') {
    return 'nl-BE'
  }

  return resolveInitialLanguagePreference(window.location.hostname)
}

const getDefaultThemeMode = (): 'light' | 'dark' => {
  if (typeof window === 'undefined') {
    return DEFAULT_THEME_MODE
  }

  return resolveInitialThemePreference(['eendra-theme'])
}

interface SettingsState extends Settings {
  setTheme: (theme: Theme) => void
  setLanguage: (language: string) => void
  setFont: (font: FontFamily) => void
  setGridEnabled: (enabled: boolean) => void
  setGridSize: (size: number) => void
  setAutoSave: (enabled: boolean) => void
  setAutoSaveInterval: (interval: number) => void
  setEendraadHitboxDebug: (enabled: boolean) => void
  setEendraadTrunkLayoutDebug: (enabled: boolean) => void
  setPlanPlacementDebug: (enabled: boolean) => void
  setPlanCableRouteDebug: (enabled: boolean) => void
  setPanelRelationDebug: (enabled: boolean) => void
  setLeftDragPansCanvas: (enabled: boolean) => void
  setPlacePlanSymbolsManually: (enabled: boolean) => void
  setPrintPinOnQrLabels: (enabled: boolean) => void
  setDefaultLayoutPreset: (preset: LayoutPreset) => void
  setLabelStyles: (styles: SavedLabelStyle[]) => void
  setWheelBehavior: (behavior: WheelBehavior) => void
  setKeyboardLayout: (layout: KeyboardLayout) => void
  setDetailedProtectionSymbols: (enabled: boolean) => void
  reset: () => void
}

const defaultSettings: Settings = {
  theme: {
    mode: getDefaultThemeMode(),
    wallColors: {
      light: {
        fill: getThemeColor('light', 'wallColor'),
        stroke: getThemeColor('light', 'gray200'),
      },
      dark: {
        fill: getThemeColor('dark', 'wallColor'),
        stroke: getThemeColor('dark', 'grid'),
      },
    },
  },
  language: getDefaultLanguage(),
  font: 'Figtree',
  gridEnabled: true,
  gridSize: 20,
  autoSave: true,
  autoSaveInterval: 30,
  eendraadHitboxDebug: false,
  eendraadTrunkLayoutDebug: false,
  planPlacementDebug: false,
  planCableRouteDebug: false,
  panelRelationDebug: false,
  leftDragPansCanvas: true,
  placePlanSymbolsManually: false,
  printPinOnQrLabels: true,
  defaultLayoutPreset: 'sideBySide',
  labelStyles: [],
  wheelBehavior: 'zoom',
  keyboardLayout: 'azerty',
  detailedProtectionSymbols: false,
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      ...defaultSettings,

      setTheme: (theme) => {
        clearSymbolCache()
        void warmSymbolSvgCache({
          isDark: theme.mode === 'dark',
          detailedProtectionSymbols: get().detailedProtectionSymbols,
        })
        persistThemePreference(theme.mode, ['eendra-theme'])
        set({ theme })
      },
      setLanguage: (language) => {
        persistLanguagePreference(language, ['eendra-language'])
        set({ language })
      },
      setFont: (_font) => set({ font: 'Figtree' }),
      setGridEnabled: (enabled) => set({ gridEnabled: enabled }),
      setGridSize: (size) => set({ gridSize: size }),
      setAutoSave: (enabled) => set({ autoSave: enabled }),
      setAutoSaveInterval: (interval) => set({ autoSaveInterval: interval }),
      setEendraadHitboxDebug: (enabled) => set({ eendraadHitboxDebug: enabled }),
      setEendraadTrunkLayoutDebug: (enabled) => set({ eendraadTrunkLayoutDebug: enabled }),
      setPlanPlacementDebug: (enabled) => set({ planPlacementDebug: enabled }),
      setPlanCableRouteDebug: (enabled) => set({ planCableRouteDebug: enabled }),
      setPanelRelationDebug: (enabled) => set({ panelRelationDebug: enabled }),
      setLeftDragPansCanvas: (enabled) => set({ leftDragPansCanvas: enabled }),
      setPlacePlanSymbolsManually: (enabled) => set({ placePlanSymbolsManually: enabled }),
      setPrintPinOnQrLabels: (enabled) => set({ printPinOnQrLabels: enabled }),
      setDefaultLayoutPreset: (preset) => set({ defaultLayoutPreset: preset }),
      setLabelStyles: (styles) => {
        // Keep the given array when it is already valid so preference sync sees no change.
        const parsed = parseSavedLabelStyles(styles)
        set({ labelStyles: JSON.stringify(parsed) === JSON.stringify(styles) ? styles : parsed })
      },
      setWheelBehavior: (behavior) => set({ wheelBehavior: behavior }),
      setKeyboardLayout: (layout) => set({ keyboardLayout: layout }),
      setDetailedProtectionSymbols: (enabled) => {
        set({ detailedProtectionSymbols: enabled })
        void warmSymbolSvgCache({
          isDark: get().theme.mode === 'dark',
          detailedProtectionSymbols: enabled,
        })
      },
      reset: () => set(defaultSettings),
    }),
    {
      name: 'eendra-settings',
      // Hard-lock to Figtree even if a previous OpenSans selection is stored.
      merge: (persistedState, currentState) => {
        const persisted =
          persistedState && typeof persistedState === 'object'
            ? (persistedState as Partial<SettingsState>)
            : {}
        const persistedWithoutLegacyHint = { ...persisted }
        Reflect.deleteProperty(persistedWithoutLegacyHint, 'wheelBehaviorHintDone')
        return {
          ...currentState,
          ...persistedWithoutLegacyHint,
          font: 'Figtree',
          defaultLayoutPreset: isLayoutPreset(persisted.defaultLayoutPreset)
            ? persisted.defaultLayoutPreset
            : currentState.defaultLayoutPreset,
          labelStyles: parseSavedLabelStyles(persisted.labelStyles),
          keyboardLayout: persisted.keyboardLayout === 'qwerty' ? 'qwerty' : 'azerty',
          detailedProtectionSymbols: persisted.detailedProtectionSymbols === true,
          printPinOnQrLabels: persisted.printPinOnQrLabels !== false,
        }
      },
    }
  )
)

setManualPlanPlacement(useSettingsStore.getState().placePlanSymbolsManually)
useSettingsStore.subscribe((state) => setManualPlanPlacement(state.placePlanSymbolsManually))
