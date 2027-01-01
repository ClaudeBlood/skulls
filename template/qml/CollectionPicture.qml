// One picture of the collection, whole and in proportion. Small pixel art stays crisp.
// A generative one is its parts, one over the other.
import QtQuick

Item {
    id: picture
    property var look
    property var item: null
    property int most: 0        // decode at most this many pixels a side; 0: all of it
    readonly property bool small: item !== null && item.width <= 128 && item.height <= 128
    readonly property var parts: item === null ? [] : item.pictures ? item.pictures : [item.picture]
    property bool broken: false
    onPartsChanged: broken = false
    Repeater {
        model: picture.parts
        Image {
            anchors.fill: parent
            source: Qt.resolvedUrl(modelData)
            fillMode: Image.PreserveAspectFit
            asynchronous: true
            smooth: !picture.small
            mipmap: !picture.small
            sourceSize: picture.small || picture.most === 0 ? undefined : Qt.size(picture.most, picture.most)
            onStatusChanged: if (status === Image.Error) picture.broken = true
        }
    }
    Text {
        visible: picture.broken
        anchors.fill: parent
        horizontalAlignment: Text.AlignHCenter; verticalAlignment: Text.AlignVCenter
        wrapMode: Text.Wrap
        textFormat: Text.PlainText
        text: "This picture can’t be shown"
        color: picture.look.dim; font.family: picture.look.sans; font.pixelSize: picture.look.px(14)
    }
}
