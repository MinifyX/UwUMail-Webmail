import { Toggle } from "@uwusuite/design";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { useState } from "react";
import { backend, BackendError } from "@/backend/backend";
import type { PictureVisibility } from "@/backend/types";
import { useT } from "@/i18n";
import { initials } from "@/lib/format";
import { PROFILE_PICTURE, renderPictureBlob, type Crop, type Picture } from "@/lib/pictures";
import { errorText } from "@/lib/errorText";
import { queryKeys, refreshSenderPictures, useAccounts } from "@/lib/queries";
import { toast } from "@/state/toasts";
import { CROP_VIEW } from "../pictures/PictureCropDialog";
import { PictureField } from "../pictures/PictureField";
import { Row } from "./Row";

/** Whether the account may have a profile picture here; null hides the page. */
export function useProfilePictureOptions() {
  return useQuery({
    queryKey: ["profilePictureOptions"],
    queryFn: () => backend().profilePictureOptions(),
    staleTime: 5 * 60_000,
  });
}

export function useProfilePicture(enabled = true) {
  return useQuery({ queryKey: queryKeys.profilePicture, queryFn: () => backend().profilePicture(), enabled });
}

const VISIBILITIES: PictureVisibility[] = ["off", "server", "public"];

/**
 * Settings → Profile picture: the own picture, who sees it, and whether mails carry it. Only
 * where the server keeps profile pictures (UwUMail's profile extension).
 */
export function ProfilePictureSettings() {
  const { t } = useT();
  const client = useQueryClient();
  const { data: options } = useProfilePictureOptions();
  const { data: profile, isError } = useProfilePicture(Boolean(options));
  const { data: accounts = [] } = useAccounts();
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const me = accounts[0];

  const refresh = () =>
    Promise.all([client.invalidateQueries({ queryKey: queryKeys.profilePicture }), refreshSenderPictures(client)]);

  const store = async (picture: Blob | null) => {
    setBusy(true);
    try {
      await backend().setProfilePicture(picture);
      toast(t(picture ? "profile.saved" : "profile.removed"), "success");
    } catch (error) {
      toast(t("profile.failed", { reason: errorText(error) }), "error");
    } finally {
      setBusy(false);
      await refresh();
    }
  };

  const cropped = async (picture: Picture, crop: Crop) => {
    let blob: Blob;
    try {
      blob = await renderPictureBlob(picture, crop, CROP_VIEW, PROFILE_PICTURE);
    } finally {
      picture.close();
    }
    await store(blob);
  };

  const update = async (patch: { visibility?: PictureVisibility; sendFace?: boolean }) => {
    setSaving(true);
    try {
      await backend().updateProfilePicture(patch);
    } catch (error) {
      const forbidden = error instanceof BackendError && error.code === "forbidden";
      toast(forbidden ? t("profile.publicForbidden") : t("profile.failed", { reason: errorText(error) }), "error");
    } finally {
      setSaving(false);
      await refresh();
    }
  };

  if (!options) return null;
  if (!profile) {
    return (
      <p role="status" className="py-8 text-center text-meta text-muted">
        {isError ? t("profile.loadFailed") : t("profile.loading")}
      </p>
    );
  }

  const isPublic = profile.visibility === "public";

  return (
    <>
      <Row label={t("profile.picture")} description={t("profile.pictureDesc")}>
        <PictureField
          large
          src={profile.url}
          hasPicture={profile.url !== null}
          busy={busy}
          placeholder={
            me ? (
              <span className="text-large font-bold" aria-hidden>
                {initials({ name: me.displayName, email: me.email })}
              </span>
            ) : undefined
          }
          onCropped={cropped}
          onRemove={() => void store(null)}
        />
      </Row>
      <Row label={t("profile.visibility")}>
        <div role="radiogroup" aria-label={t("profile.visibility")} className="flex flex-col gap-1.5">
          {VISIBILITIES.map((visibility) => {
            const forbidden = visibility === "public" && !options.mayBePublic && profile.visibility !== "public";
            const chosen = profile.visibility === visibility;
            return (
              <button
                key={visibility}
                type="button"
                role="radio"
                aria-checked={chosen}
                disabled={forbidden || saving}
                onClick={() => !chosen && void update({ visibility })}
                className={clsx(
                  "flex items-start gap-3 rounded-2xl border px-4 py-3 text-left transition-colors disabled:opacity-55",
                  chosen ? "border-accent bg-accent-tint/50" : "border-line hover:bg-elevated",
                )}
              >
                <span
                  aria-hidden
                  className={clsx(
                    "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border-2",
                    chosen ? "border-accent" : "border-faint",
                  )}
                >
                  {chosen && <span className="size-2 rounded-full bg-accent" />}
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className="text-body font-semibold">{t(`profile.${visibility}.title`)}</span>
                  <span className="text-meta text-muted">{t(`profile.${visibility}.body`)}</span>
                </span>
              </button>
            );
          })}
        </div>
        {!options.mayBePublic && <p className="text-meta text-muted">{t("profile.publicForbidden")}</p>}
      </Row>
      <div className="border-b border-hairline py-4 last:border-0">
        <Toggle
          checked={profile.sendFace && isPublic}
          disabled={!isPublic || saving}
          onChange={(sendFace) => void update({ sendFace })}
          label={t("profile.face")}
          description={t("profile.faceDesc")}
        />
      </div>
    </>
  );
}
