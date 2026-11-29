// @description Use the Android system font for default text and preserve the original name styles.
// @version 0.4.1
// @author onichan0923
"use strict";
(() => {
  // plugins/system-font/src/index.ts
  if (phoenix.ui.useDefaultSystemFont) {
    phoenix.ui.useDefaultSystemFont();
  } else {
    phoenix.ui.toast("\u4FDD\u7559\u81EA\u8A02\u5B57\u9AD4\u9700\u8981\u65B0\u7248\u4FEE\u88DC\u5668\u3002\u8ACB\u91CD\u65B0\u4FEE\u88DC\u4E26\u8986\u84CB\u5B89\u88DD APK\u3002");
  }
})();
