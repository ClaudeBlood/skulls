// The shared look of Logos apps: Basecamp's own colours and text sizes.
import QtQuick
import Logos.Theme

QtObject {
    readonly property color slate: Theme.palette.background
    readonly property color raised: Theme.isDark ? Theme.palette.surface : Theme.palette.backgroundButton
    readonly property color line: Theme.palette.border
    readonly property color ink: Theme.palette.text
    readonly property color dim: Theme.palette.textSecondary
    readonly property color brass: Theme.isDark ? Theme.palette.warning : Theme.palette.primary
    readonly property color alarm: Theme.palette.error
    readonly property color good: Theme.palette.success
    readonly property string sans: "Avenir Next"
    function px(size) { return Math.round(size * (Theme.typography.scale || 1)) }
}
