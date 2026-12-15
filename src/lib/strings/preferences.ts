// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

// Settings and collection preference strings Hayaki adds. Option labels use
// Anki's own words (`tr("preferences-…")`, `tr("qt-accel-…")`).
import { makeStrings } from "@/lib/i18n";

export const tp = makeStrings({
  en: {
    loadError: "The collection's preferences could not be loaded.",
    saveError: "The change could not be saved.",
    retry: "Try again",
    advanced: "Advanced",
    zoomHint: "Scales the main window, Card Content included.",
    syncNow: "Sync Now",
    syncNowHint: "Syncs from the main window, whose toolbar shows the progress.",
    mainWindowHint: "Each of these opens in the main window.",
  },
  zh: {
    loadError: "无法载入集合的偏好设置。",
    saveError: "无法保存这项更改。",
    retry: "重试",
    advanced: "高级",
    zoomHint: "缩放主窗口，包括卡片内容。",
    syncNow: "立即同步",
    syncNowHint: "在主窗口中同步，进度显示在主窗口的工具栏中。",
    mainWindowHint: "以下各项都会在主窗口中打开。",
  },
  ja: {
    loadError: "コレクションの設定を読み込めませんでした。",
    saveError: "変更を保存できませんでした。",
    retry: "再試行",
    advanced: "詳細",
    zoomHint: "カードの内容を含め、メインウィンドウを拡大縮小します。",
    syncNow: "今すぐ同期",
    syncNowHint: "メインウィンドウで同期します。進行状況はそのツールバーに表示されます。",
    mainWindowHint: "以下はいずれもメインウィンドウで開きます。",
  },
});
