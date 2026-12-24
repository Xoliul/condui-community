import Konva from 'konva'
import './middleButtonNavigationOnly'

/**
 * Konva defaults `dragButtons` to `[0, 1]`, so middle-click starts node drags.
 * Every canvas reserves middle (and right) mouse for viewport pan in `BaseCanvas`; symbol drags must use the primary button only.
 */
Konva.dragButtons = [0]

/**
 * Konva's warnings are developer heuristics. The one-wire canvas deliberately exceeds the
 * five-layer hint with a hidden 1×1 preview-source layer (`BoundedCanvasPreview`), which
 * would otherwise log on every project open. Development builds keep them.
 */
Konva.showWarnings = import.meta.env.DEV
