// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

// Strings the reviewer adds to Anki's. Anki's own words come from `tr`.

import { makeStrings } from "@/lib/i18n";

export const tstudy = makeStrings({
  en: {
    timer: "Time on this Card",
    autoAdvanceOn: "Auto Advance is on. Select to turn it off.",
    // The Undo chip: what the last Rating or action did.
    answered: "Answered {rating}",
    answeredNext: "Answered {rating}, next in {interval}",
    flagged: "Flagged {flag}",
    flagCleared: "Flag removed",
    marked: "Note marked",
    unmarked: "Mark removed",
    // Finished.
    doneToday: "{deck} is done for today",
    caughtUp: "You're caught up",
    nextCardIn: "Next Card in {time}",
    newCardsTomorrow: "New Cards arrive tomorrow. The day starts at {time}.",
    newDayAt: "New day starts at {time}.",
    studiedOne: "Studied 1 Card in {time}",
    studiedMany: "Studied {count} Cards in {time}",
    continueWith: "Continue with {deck}",
    // Spans of time: "2 h 10 min".
    hoursMinutes: "{h} h {m} min",
    hours: "{h} h",
    minutes: "{m} min",
    seconds: "{s} s",
  },
  zh: {
    timer: "本卡片用时",
    autoAdvanceOn: "自动前进已开启。点按可关闭。",
    answered: "已选择「{rating}」",
    answeredNext: "已选择「{rating}」，{interval}后再次出现",
    flagged: "已标记{flag}旗帜",
    flagCleared: "已移除旗帜",
    marked: "已标记笔记",
    unmarked: "已取消标记",
    doneToday: "「{deck}」今天已完成",
    caughtUp: "所有卡片都学完了",
    nextCardIn: "下一张卡片 {time}后到期",
    newCardsTomorrow: "新卡片明天到来。新的一天从 {time} 开始。",
    newDayAt: "新的一天从 {time} 开始。",
    studiedOne: "本次学习了 1 张卡片，用时 {time}",
    studiedMany: "本次学习了 {count} 张卡片，用时 {time}",
    continueWith: "继续学习「{deck}」",
    hoursMinutes: "{h} 小时 {m} 分钟",
    hours: "{h} 小时",
    minutes: "{m} 分钟",
    seconds: "{s} 秒",
  },
  ja: {
    timer: "このカードの所要時間",
    autoAdvanceOn: "自動進行がオンです。選択するとオフになります。",
    answered: "「{rating}」で回答しました",
    answeredNext: "「{rating}」で回答しました。次は {interval}後",
    flagged: "{flag}フラグを設定",
    flagCleared: "フラグを解除",
    marked: "ノートをマーク",
    unmarked: "マークを解除",
    doneToday: "「{deck}」は今日の分が完了しました",
    caughtUp: "すべて完了しました",
    nextCardIn: "次のカードは {time}後",
    newCardsTomorrow: "新しいカードは明日届きます。新しい日は {time} に始まります。",
    newDayAt: "新しい日は {time} に始まります。",
    studiedOne: "1 枚のカードを {time}で学習しました",
    studiedMany: "{count} 枚のカードを {time}で学習しました",
    continueWith: "「{deck}」へ進む",
    hoursMinutes: "{h} 時間 {m} 分",
    hours: "{h} 時間",
    minutes: "{m} 分",
    seconds: "{s} 秒",
  },
});
