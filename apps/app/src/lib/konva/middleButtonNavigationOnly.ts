/**
 * Middle mouse only navigates. Konva dispatches press, release, `click` and `dblclick` to
 * shapes for every mouse button, and a middle-button pan moves the drawing with the pointer,
 * so releasing it over a node used to select that node. Gating the stage here covers every
 * canvas without a button check in each shape handler.
 *
 * The press is still announced on the stage itself, where `BaseCanvas` starts the pan; the pan
 * ends through its window listener, so the release reaches nothing in Konva.
 */
import Konva from 'konva'

const MIDDLE_BUTTON = 1

const stagePrototype = Konva.Stage.prototype as typeof Konva.Stage.prototype & {
  __middleButtonNavigationOnly?: boolean
}

const isMiddleButton = (evt: Event) => 'button' in evt && evt.button === MIDDLE_BUTTON

if (!stagePrototype.__middleButtonNavigationOnly) {
  stagePrototype.__middleButtonNavigationOnly = true
  const pointerDown = stagePrototype._pointerdown
  const pointerUp = stagePrototype._pointerup

  stagePrototype._pointerdown = function (this: Konva.Stage, evt) {
    if (!isMiddleButton(evt)) return pointerDown.call(this, evt)
    this.setPointersPositions(evt)
    this._fire(evt.type, { evt, target: this, currentTarget: this })
  }
  stagePrototype._pointerup = function (this: Konva.Stage, evt) {
    if (!isMiddleButton(evt)) return pointerUp.call(this, evt)
    this.setPointersPositions(evt)
  }
}
