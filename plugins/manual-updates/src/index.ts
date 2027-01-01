// @description 關閉 Sunbird 和 Discord 的啟動更新提示，保留插件更新與 Updater 手動檢查。啟用或停用後請重啟。
// @version 1.0.0
// @author onichan0923

if (typeof phoenix.manualUpdates !== "function") {
   throw new Error("請先用 0.9.0-r5 或更新的系統外觀修補器覆蓋安裝，並保留插件名 manual-updates。");
}
phoenix.manualUpdates();
