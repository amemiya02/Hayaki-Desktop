// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { Component, type ReactNode } from "react";

import { LoadError } from "@/components/ui";
import { t } from "@/lib/i18n";
import { useNav } from "@/lib/nav";

/**
 * Catches a render error in one screen so the rest of the window keeps working.
 * Without it React unmounts the whole tree and the window goes blank.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: unknown }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(error);
  }

  componentDidUpdate(previous: { resetKey?: unknown }) {
    if (this.state.error && previous.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <LoadError
        className="bg-bg"
        error={error}
        onRetry={() => this.setState({ error: null })}
        onClose={() => useNav.getState().go({ name: "decks" })}
        closeLabel={t("nav.decks")}
      />
    );
  }
}
