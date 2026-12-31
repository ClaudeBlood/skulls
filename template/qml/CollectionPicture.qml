// One picture of the collection, whole and in proportion. Small pixel art stays crisp.
import QtQuick

Item {
    id: picture
    property var look
    property var item: null
    property int most: 0        // decode at most this many pixels a side; 0: all of it
    readonly property bool small: item !== null && item.width <= 128 && item.height <= 128
    Image {
        id: image
        anchors.fill: parent
        source: picture.item ? Qt.resolvedUrl(picture.item.picture) : ""
        fillMode: Image.PreserveAspectFit
        asynchronous: true
        smooth: !picture.small
        mipmap: !picture.small
        sourceSize: picture.small || picture.most === 0 ? undefined : Qt.size(picture.most, picture.most)
    }
    Text {
        visible: image.status === Image.Error
        anchors.fill: parent
        horizontalAlignment: Text.AlignHCenter; verticalAlignment: Text.AlignVCenter
        wrapMode: Text.Wrap
        textFormat: Text.PlainText
        text: "This picture can’t be shown"
        color: picture.look.dim; font.family: picture.look.sans; font.pixelSize: picture.look.px(14)
    }
}
