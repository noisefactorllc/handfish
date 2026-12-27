/**
 * Handfish Design System
 *
 * A collection of UI components and styles for Noisemaker-based applications.
 *
 * @module handfish
 */

// Utilities
export * from './utils/colorConversions.js'
export { initializeTooltips } from './utils/tooltips.js'
export { registerEscapeable, unregisterEscapeable, closeTopmost, hasOpenEscapeables, initEscapeHandler } from './utils/escapeHandler.js'
export { formatShortcut, isMacPlatform } from './utils/shortcuts.js'
export { createMosaicLoader } from './utils/mosaicLoader.js'

// Existing components
export { ToggleSwitch } from './components/toggle-switch/ToggleSwitch.js'
export { SliderValue } from './components/slider-value/SliderValue.js'
export { SelectDropdown } from './components/select-dropdown/SelectDropdown.js'
export { ColorWheel } from './components/color-wheel/ColorWheel.js'
export { ColorPicker } from './components/color-picker/ColorPicker.js'
export { JustifyButtonGroup } from './components/justify-button-group/JustifyButtonGroup.js'

// New components
export { showToast, showSuccess, showError, showWarning, showInfo } from './components/toast/Toast.js'
export { DropdownMenu, DropdownItem } from './components/dropdown-menu/DropdownMenu.js'
export { ColorSwatch } from './components/color-swatch/ColorSwatch.js'
export { GradientStops } from './components/gradient-stops/GradientStops.js'
export { ImageMagnifier } from './components/image-magnifier/ImageMagnifier.js'
export { Vector3dPicker } from './components/vector3d-picker/Vector3dPicker.js'
export { Vector2dPicker } from './components/vector2d-picker/Vector2dPicker.js'
export { CodeEditor } from './components/code-editor/CodeEditor.js'
export { EDITOR_THEMES, THEME_KEYS, applyEditorTheme, applyEditorThemeGlobal } from './components/code-editor/codeEditorThemes.js'
export { dslTokenizer } from './components/code-editor/tokenizers/dsl.js'
export { AboutDialog } from './components/about-dialog/AboutDialog.js'
export { SessionStatus } from './components/session-status/SessionStatus.js'
export { JoinSessionDialog } from './components/join-session-dialog/JoinSessionDialog.js'
export { SeanceDialog, SEANCE_LOGO_SVG } from './components/seance-dialog/SeanceDialog.js'
export { AgentConnectDialog, agentConnectPrompt, AGENT_TOOL_URL } from './components/agent-connect-dialog/AgentConnectDialog.js'
export { LedMatrix } from './components/led-matrix/LedMatrix.js'
export { KnobDial } from './components/knob-dial/KnobDial.js'
export { TempoBar } from './components/tempo-bar/TempoBar.js'
export { BeatScheduler, DIVIDER_OPTIONS, computeBarSeconds } from './components/tempo-bar/beatScheduler.js'
export { MenuBar } from './components/menu-bar/MenuBar.js'
export { InlineSpinner, SPINNER_VARIANTS, SPINNER_LABELS, SPINNER_DIRECTIONS, SPINNER_TIMINGS } from './components/inline-spinner/InlineSpinner.js'
