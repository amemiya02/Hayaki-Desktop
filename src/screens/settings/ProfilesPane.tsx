// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Settings ▸ Profiles, as Anki's profile manager: Open, Rename, Delete, a
 * picture, and a new profile. Renaming, pictures, creating and deleting only
 * touch `profiles.json` and closed profiles' folders, so they run here; the
 * shell refuses to delete the open profile, and so does this pane. Opening
 * and switching close the open profile, which only the main window can do.
 */
import { Check, ImageMinus, ImagePlus, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Avatar, chooseAvatar } from "@/components/Avatar";
import { confirm } from "@/components/confirm";
import { SettingsNote, SettingsSection } from "@/components/settings";
import { Button, IconButton, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, PromptDialog } from "@/components/ui";
import { errorMessage } from "@/lib/dom";
import { t, tr, trLabel } from "@/lib/i18n";
import { createProfile, type ProfileMeta } from "@/lib/profiles";
import { useApp } from "@/lib/session-store";
import { ts } from "@/lib/strings/shell";

import { toMain } from "./to-main";

type Naming = { kind: "new" } | { kind: "rename"; profile: ProfileMeta };

/** The shell's refusals, in words. */
function profileError(error: unknown): Error {
  return new Error(String(error) === "name-exists" ? t("settings.profileExists") : errorMessage(error));
}

/** After a change here, the main window reads the profiles again (its menu and chooser show them). */
async function changed(run: () => Promise<unknown>): Promise<void> {
  await run();
  toMain({ kind: "profiles-changed" });
}

function ProfileRow({ profile, open, onRename }: { profile: ProfileMeta; open: boolean; onRename: () => void }) {
  const setAvatar = useApp((s) => s.setAvatar);
  const remove = useApp((s) => s.remove);

  const choosePicture = async () => {
    try {
      const avatar = await chooseAvatar();
      if (avatar) await changed(() => setAvatar(profile.id, avatar));
    } catch (error) {
      toast.error(t("profile.avatarFailed"), { description: errorMessage(error) });
    }
  };

  const removePicture = () => void changed(() => setAvatar(profile.id, null)).catch((error) => toast.error(errorMessage(error)));

  const deleteProfile = async () => {
    if (open) return;
    const ok = await confirm({
      title: tr("actions-delete"),
      message: tr("qt-misc-all-cards-notes-and-media-for2", { name: profile.name }),
      confirm: tr("actions-delete"),
      danger: true,
    });
    if (!ok) return;
    try {
      await changed(() => remove(profile.id));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <li className="flex min-h-[48px] items-center gap-3 px-3 py-2">
      <Avatar name={profile.name} src={profile.avatar} className="size-7 text-caption" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-control text-ink">{profile.name}</div>
        {open && <div className="text-caption text-ink-2">{t("settings.profileOpen")}</div>}
      </div>
      {open ? (
        <Check aria-hidden className="size-4 shrink-0 text-ink-2" />
      ) : (
        <Button size="sm" onClick={() => toMain({ kind: "open-profile", id: profile.id })}>
          {tr("profiles-open")}
        </Button>
      )}
      <Menu>
        <MenuTrigger asChild>
          <IconButton size="sm" label={ts("profileActions")}>
            <MoreHorizontal />
          </IconButton>
        </MenuTrigger>
        <MenuContent>
          <MenuItem onSelect={onRename}>
            <Pencil />
            {`${tr("actions-rename")}…`}
          </MenuItem>
          <MenuItem onSelect={() => void choosePicture()}>
            <ImagePlus />
            {t("profile.setAvatar")}
          </MenuItem>
          {profile.avatar && (
            <MenuItem onSelect={removePicture}>
              <ImageMinus />
              {t("profile.removeAvatar")}
            </MenuItem>
          )}
          <MenuSeparator />
          {/* The open profile cannot be deleted; switch to another first. */}
          <MenuItem danger disabled={open} onSelect={() => void deleteProfile()}>
            <Trash2 />
            {`${tr("actions-delete")}…`}
          </MenuItem>
        </MenuContent>
      </Menu>
    </li>
  );
}

export function ProfilesPane() {
  const profiles = useApp((s) => s.profiles);
  const current = useApp((s) => s.profile?.id);
  const rename = useApp((s) => s.rename);
  const refreshProfiles = useApp((s) => s.refreshProfiles);
  const [naming, setNaming] = useState<Naming | null>(null);

  // The main window may have changed them (its chooser, another profile's picture).
  useEffect(() => {
    void refreshProfiles().catch(() => undefined);
  }, [refreshProfiles]);

  const submitName = async (name: string) => {
    try {
      if (naming?.kind === "rename") {
        await changed(() => rename(naming.profile.id, name));
      } else {
        // Created, not opened: opening one closes this profile, and these windows with it.
        await changed(async () => {
          await createProfile(name);
          await refreshProfiles();
        });
      }
    } catch (error) {
      throw profileError(error);
    }
  };

  return (
    <>
      <SettingsSection title={t("settings.profiles")}>
        <SettingsNote>{t("settings.profileHint")}</SettingsNote>
        <ul aria-label={t("settings.profiles")} className="divide-y divide-line">
          {profiles.map((profile) => (
            <ProfileRow key={profile.id} profile={profile} open={profile.id === current} onRename={() => setNaming({ kind: "rename", profile })} />
          ))}
        </ul>
        <div className="flex items-center gap-2 px-3 py-2">
          <Button size="sm" variant="ghost" onClick={() => setNaming({ kind: "new" })}>
            <Plus />
            {t("profile.new")}
          </Button>
          <Button size="sm" className="ms-auto" onClick={() => toMain({ kind: "switch-profile" })}>
            {`${trLabel("qt-accel-switch-profile")}…`}
          </Button>
        </div>
      </SettingsSection>

      <PromptDialog
        open={naming !== null}
        title={naming?.kind === "rename" ? ts("renameProfile") : t("profile.new")}
        initial={naming?.kind === "rename" ? naming.profile.name : ""}
        confirm={naming?.kind === "rename" ? tr("actions-rename") : t("profile.new")}
        label={ts("profileName")}
        onClose={() => setNaming(null)}
        onSubmit={submitName}
      />
    </>
  );
}
