// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

// Strings the Deck options screen adds to Anki's. Anki's own words come from `tr`.

import { makeStrings } from "@/lib/i18n";

export const td = makeStrings({
  en: {
    preset: "Preset",
    presetActions: "Preset actions",
    unsaved: "Unsaved changes",
    saved: "Options saved.",
    saving: "Saving",
    loadFailed: "The options for this Deck could not be loaded.",
    discardLead: "Your changes to these options will be lost.",
    onThisPage: "On this page",
    about: "About {setting}",
    editParams: "Edit parameters",
    optimizingAll: "Optimizing all presets. This can take a while.",
    simEmpty: "Choose your options and select Simulate to see the result here.",
    simGraph: "Simulation graph",
    simToggleRun: "Show or hide run {n}",
    simShown: "Graph",
    simFailed: "The simulation could not be run.",
  },
  zh: {
    preset: "预设",
    presetActions: "预设操作",
    unsaved: "有未保存的更改",
    saved: "选项已保存。",
    saving: "正在保存",
    loadFailed: "无法加载此牌组的选项。",
    discardLead: "你对这些选项所做的更改将会丢失。",
    onThisPage: "本页内容",
    about: "关于“{setting}”",
    editParams: "编辑参数",
    optimizingAll: "正在优化所有预设，这可能需要一些时间。",
    simEmpty: "设置选项后选择“模拟”，结果会显示在这里。",
    simGraph: "模拟图表",
    simToggleRun: "显示或隐藏第 {n} 次模拟",
    simShown: "图表",
    simFailed: "无法运行模拟。",
  },
  ja: {
    preset: "プリセット",
    presetActions: "プリセットの操作",
    unsaved: "未保存の変更があります",
    saved: "オプションを保存しました。",
    saving: "保存中",
    loadFailed: "このデッキのオプションを読み込めませんでした。",
    discardLead: "これらのオプションへの変更は失われます。",
    onThisPage: "このページの内容",
    about: "「{setting}」について",
    editParams: "パラメータを編集",
    optimizingAll: "すべてのプリセットを最適化しています。しばらくかかることがあります。",
    simEmpty: "オプションを選んで「シミュレート」を選ぶと、ここに結果が表示されます。",
    simGraph: "シミュレーションのグラフ",
    simToggleRun: "{n} 回目の表示を切り替える",
    simShown: "グラフ",
    simFailed: "シミュレーションを実行できませんでした。",
  },
});
