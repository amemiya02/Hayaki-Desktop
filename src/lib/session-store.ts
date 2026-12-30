// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** App start-up and the open profile. */
import { create } from "zustand";

import { errorMessage } from "./dom";
import { setupI18n, t, tr } from "./i18n";
import { beforeProfileClose } from "./lifecycle";
import {
  appInfo,
  closeProfile,
  createProfile,
  deleteProfile,
  renameProfile,
  setProfileAvatar,
  listProfiles,
  openProfile,
  type AppInfo,
  type OpenProfile,
  type ProfileMeta,
} from "./profiles";
import { useNav } from "./nav";
import { closeDrafts, reopenDrafts } from "./note-draft";
import { queryClient } from "./queries";
import { replaceCollection } from "./replace-collection";
import { tl } from "./strings/lifecycle";
import { ts } from "./strings/shell";
import { useSync } from "./sync";

type Status = "starting" | "choose-profile" | "ready" | "error";

interface AppState {
  status: Status;
  info: AppInfo | null;
  profile: OpenProfile | null;
  profiles: ProfileMeta[];
  /** No profile exists yet: the chooser shows its welcome. */
  firstRun: boolean;
  error: string | null;
  /** Starts the app. A call while one is still running joins it (React's StrictMode runs the boot effect twice). */
  boot(): Promise<void>;
  open(id: string): Promise<void>;
  /** In the Settings and Add windows: takes the profile the main window has open, without opening anything. */
  attach(): Promise<void>;
  refreshProfiles(): Promise<void>;
  /** Closes the open profile and shows the profile chooser (Anki's Switch Profile). */
  switchProfile(): Promise<void>;
  /** Shows the profile chooser after a profile that did not open: nothing is open, so nothing closes or syncs. */
  chooseProfile(): void;
  /** Creates a profile and opens it. Throws `name-exists` for a taken name. */
  createAndOpen(name: string): Promise<void>;
  rename(id: string, name: string): Promise<void>;
  /** Sets a profile's picture; null goes back to its initial. */
  setAvatar(id: string, avatar: string | null): Promise<void>;
  remove(id: string): Promise<void>;
}

/** Why no profile is open, in Hayaki's words where it has some. */
function errorText(error: unknown): string {
  const text = errorMessage(error);
  if (text === "collection-in-use") return tl("inUse");
  // Only a list that is there but cannot be read names its file (`read_file` in `profiles.rs`), not a data folder that is missing.
  return text.includes("profiles.json: ") ? ts("profilesUnreadable", { reason: text }) : text;
}

export const useApp = create<AppState>((set, get) => {
  let booting: Promise<void> | null = null;

  async function boot() {
    try {
      const [info] = await Promise.all([appInfo(), setupI18n()]);
      const state = await listProfiles();
      set({ info, profiles: state.profiles });
      const target = state.profiles.find((p) => p.id === state.lastOpened) ?? (state.profiles.length === 1 ? state.profiles[0] : null);
      if (state.profiles.length === 0) {
        // First run: the chooser welcomes the person and creates the profile.
        set({ status: "choose-profile", firstRun: true });
      } else if (target) {
        await get().open(target.id);
      } else {
        set({ status: "choose-profile" });
      }
    } catch (error) {
      set({ status: "error", error: errorText(error) });
    }
  }

  return {
    status: "starting",
    info: null,
    profile: null,
    profiles: [],
    firstRun: false,
    error: null,

    boot() {
      booting ??= boot().finally(() => {
        booting = null;
      });
      return booting;
    },

    async open(id) {
      if (get().profile?.id !== id) {
        // Another profile closes first, with its sync on close. The person may keep
        // an Add window with text open instead, and the profile stays.
        if (get().profile && !(await beforeProfileClose())) return;
        // Its sync account is forgotten before the switch starts, so nothing of
        // it is written into the profile that opens.
        useSync.getState().unload();
      }
      const switching = get().profile?.id !== id;
      try {
        const profile = await replaceCollection(tl("opening"), () => openProfile(id));
        // Another profile starts at its Decks, not at a screen of the one before (its Deck ids mean nothing here).
        if (switching) resetNav();
        set({ profile, status: "ready", error: null, firstRun: false });
      } catch (error) {
        // No profile is loaded now (the shell may have closed the old one), so
        // opening any profile, the same one included, starts afresh.
        set({ profile: null, status: "error", error: errorText(error) });
      }
    },

    async attach() {
      try {
        const [info] = await Promise.all([appInfo(), setupI18n()]);
        const state = await listProfiles();
        if (!state.current) throw new Error(t("settings.noProfileOpen"));
        set({ info, profiles: state.profiles, profile: state.current, status: "ready", error: null, firstRun: false });
      } catch (error) {
        set({ status: "error", error: error instanceof Error ? error.message : String(error) });
      }
    },

    async refreshProfiles() {
      const state = await listProfiles();
      set({ profiles: state.profiles, profile: state.current ?? get().profile });
    },

    async switchProfile() {
      if (!(await beforeProfileClose())) return;
      useSync.getState().unload();
      await closeDrafts(tr("qt-misc-closing"));
      try {
        await closeProfile();
      } catch {
        // A profile that is already closed needs no closing.
      } finally {
        reopenDrafts();
      }
      // Nothing is open to read from until a profile is chosen.
      queryClient.clear();
      resetNav();
      try {
        const { profiles } = await listProfiles();
        set({ status: "choose-profile", profile: null, profiles, firstRun: profiles.length === 0 });
      } catch (error) {
        set({ status: "error", profile: null, error: errorText(error) });
      }
    },

    chooseProfile() {
      set({ status: "choose-profile", error: null, firstRun: get().profiles.length === 0 });
    },

    async createAndOpen(name) {
      const meta = await createProfile(name);
      await get().refreshProfiles();
      await get().open(meta.id);
    },

    async rename(id, name) {
      const state = await renameProfile(id, name);
      set({ profiles: state.profiles, profile: state.current ?? get().profile });
    },

    async setAvatar(id, avatar) {
      const state = await setProfileAvatar(id, avatar);
      set({ profiles: state.profiles });
    },

    async remove(id) {
      const state = await deleteProfile(id);
      set({ profiles: state.profiles, firstRun: state.profiles.length === 0 });
    },
  };
});

// This module holds app-wide state that boot fills once; an in-place hot update
// would recreate it empty (stuck on the boot screen, raw string keys). Reload instead.
function resetNav(): void {
  useNav.setState({ route: { name: "decks" }, history: [] });
}

import.meta.hot?.accept(() => location.reload());
