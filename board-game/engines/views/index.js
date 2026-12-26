// Engine id -> view. A view is (ctx) => TemplateResult; see shared.js for ctx's contents.
import {view as pushYourLuck} from './push-your-luck.js'
import {view as simultaneousProgram} from './simultaneous-program.js'
import {view as tileOverlay} from './tile-overlay.js'

export {PLUGIN_STYLES} from './shared.js'

export const VIEWS = {
  push_your_luck: pushYourLuck,
  simultaneous_program: simultaneousProgram,
  tile_overlay: tileOverlay,
}
