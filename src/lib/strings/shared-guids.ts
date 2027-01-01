// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * What Check Database says about Notes that share a GUID. Anki calls it the
 * unique identifier, as in `tr("exporting-include-guid")`.
 */
import { makeStrings } from "../i18n";

export const tsg = makeStrings({
  en: {
    shared: "{count} Notes share an ID with another Note",
    why: "An import tells Notes apart by this ID, so a correction in a Deck package can be written into the wrong Note.",
    cost: "The repair gives all of them new IDs, so packages exported earlier no longer match. Importing an old package here, or your next one where an old one was imported, then adds these Notes a second time.",
    give: "Give Them Their Own IDs",
    /** The name of the step, as in "Undo Give Notes Their Own IDs". */
    step: "Give Notes Their Own IDs",
    given: "{count} Notes got a new ID. No Notes share one any more.",
    failed: "The Notes were not changed.",
  },
  zh: {
    shared: "{count} 条笔记与其他笔记共用标识符",
    why: "导入时靠标识符区分笔记，所以牌组包里的更正可能会写进另一条笔记。",
    cost: "修复会为这些笔记都分配新的标识符，以前导出的牌组包将不再与它们对应。之后在这里导入旧的牌组包，或在导入过旧牌组包的集合里导入新的牌组包，都会把这些笔记再添加一次。",
    give: "分配各自的标识符",
    step: "分配笔记标识符",
    given: "已为 {count} 条笔记分配新的标识符。现在没有笔记共用标识符了。",
    failed: "笔记没有更改。",
  },
  ja: {
    shared: "ノート {count} 件が、ほかのノートと同じ識別子を使っています",
    why: "読み込みではこの識別子でノートを見分けるため、デッキパッケージ内の修正が別のノートに書き込まれることがあります。",
    cost: "修復すると、これらのノートすべてに新しい識別子が付き、以前に書き出したパッケージとは対応しなくなります。その後、古いパッケージをここに読み込むか、古いパッケージを読み込んだコレクションに次のパッケージを読み込むと、これらのノートがもう一度追加されます。",
    give: "個別の識別子を割り当てる",
    step: "ノートの識別子の割り当て",
    given: "ノート {count} 件に新しい識別子を割り当てました。識別子が重なっているノートはもうありません。",
    failed: "ノートは変更されていません。",
  },
});
