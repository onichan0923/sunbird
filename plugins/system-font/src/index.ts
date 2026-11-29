// @description Use the Android system font for default text and keep custom typefaces.
// @version 0.4.0
// @author onichan0923
// @enabled false

if (phoenix.ui.useDefaultSystemFont) {
   phoenix.ui.useDefaultSystemFont();
} else {
   phoenix.ui.toast("保留自訂字體需要新版修補器。請重新修補並覆蓋安裝 APK。");
}
