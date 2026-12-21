import { AccentPicker, Button, Dialog, Icon, IconButton, ICONS, Segmented, Select, Toggle } from "@uwusuite/design";
import { SpaceSettings } from "../space/SpaceSettings";
import { useSpaceAvailable } from "../space/useSpace";
import clsx from "clsx";
import type { LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import pkg from "../../../package.json";
import { backend } from "@/backend/backend";
import { PORTAL_URL } from "@/backend/server";
import { ConfirmDiscardDialog } from "@/components/ui/ConfirmDiscardDialog";
import { LogoSymbol } from "@/components/ui/Logo";
import { HTML_LANG, i18n, LANGUAGE_NAMES, LANGUAGES, useT } from "@/i18n";
import { useIsPhone } from "@/lib/device";
import { useTrackerPolicy } from "@/lib/queries";
import { openLinkNow } from "@/state/links";
import { isDomainEntry, sortEntries } from "@/lib/trustedSenders";
import { useBrand } from "@/state/brand";
import { NYU_ANIMATIONS, useSettings, type LanguageSetting, type SwipeAction } from "@/state/settings";
import { toast } from "@/state/toasts";
import { AssistantSettings } from "../assist/settings/AssistantSettings";
import { useAssistOptions } from "../assist/useAssist";
import { LabelsSettingsPage } from "../labels/LabelSettings";
import { MaskedAddresses } from "../masked/MaskedAddresses";
import { useMaskedOptions } from "../masked/useMasked";
import { MailRules } from "../rules/MailRules";
import { ShipmentsSetting } from "../shipments/ShipmentsSetting";
import { NewsSetting } from "../news/NewsSetting";
import { PrmSettings } from "../contacts/PrmSettings";
import { usePrmSupport } from "../contacts/usePrmData";
import { useNewsAvailable } from "../news/useNews";
import { useMailRulesAccounts } from "../rules/useMailRules";
import { UwuDocsSettings } from "../uwudocs/UwuDocsSettings";
import { useUwuDocs } from "../uwudocs/useUwuDocs";
import { BlockedSenders } from "./BlockedSenders";
import { FontPicker, SenderFontsSetting } from "./FontPicker";
import { LinkSettings } from "./LinkSettings";
import { MailboxSettings } from "./MailboxSettings";
import { NotificationSettings } from "./NotificationSettings";
import { ProfilePictureSettings, useProfilePictureOptions } from "./ProfilePicture";
import { PushSettings } from "./PushSettings";
import { Row } from "./Row";
import { Templates } from "./Templates";
import { Writing } from "./Writing";
import { useUi, type SettingsSection } from "@/state/ui";

/**
 * What belongs to reading, writing and sorting mail.
 *
 * Everything about the account itself — password, two-factor, forwarding, away
 * messages, aliases, the spam filter — already has a place in the portal, so it
 * is a link from here instead of a second interface that could drift apart. Mail
 * rules are the exception: they sort mail like folders do, so they live here, as
 * a Sieve script the server runs and the app edits the same way. So are masked
 * addresses, which are made while signing up somewhere, next to the mail.
 */
const SECTIONS: { id: SettingsSection; icon: LucideIcon }[] = [
  { id: "appearance", icon: ICONS.appearance },
  { id: "mail", icon: ICONS.mail },
  { id: "compose", icon: ICONS.compose },
  { id: "templates", icon: ICONS.document },
  { id: "profile", icon: ICONS.profile },
  { id: "rules", icon: ICONS.rules },
  { id: "masked", icon: ICONS.maskedAddress },
  { id: "labels", icon: ICONS.labels },
  { id: "assistant", icon: ICONS.ai },
  { id: "news", icon: ICONS.feed },
  { id: "contacts", icon: ICONS.contacts },
  { id: "space", icon: ICONS.notebook },
  { id: "uwudocs", icon: ICONS.files },
  { id: "about", icon: ICONS.info },
];

function Appearance() {
  const { t } = useT();
  const settings = useSettings();
  // Without the mascot there is only the plain tone, so there is nothing to choose.
  const mascot = useBrand((s) => s.mascot);
  return (
    <>
      <Row label={t("settings.listDensity")} description={t("settings.listDensityDesc")}>
        <Segmented
          label={t("settings.listDensity")}
          value={settings.listDensity}
          onChange={(listDensity) => settings.update({ listDensity })}
          options={[
            { value: "relaxed", label: t("density.relaxed") },
            { value: "compact", label: t("density.compact") },
          ]}
        />
      </Row>
      <Row label={t("settings.theme")}>
        <Segmented
          label={t("settings.theme")}
          value={settings.theme}
          onChange={(theme) => settings.update({ theme })}
          options={[
            { value: "system", label: t("theme.system") },
            { value: "light", label: t("theme.light") },
            { value: "dark", label: t("theme.dark") },
          ]}
        />
      </Row>
      <Row label={t("settings.accent")}>
        <AccentPicker
          label={t("settings.accent")}
          value={settings.accent}
          onChange={(accent) => settings.update({ accent })}
        />
      </Row>
      <FontPicker />
      <Row label={t("settings.motion")} description={t("settings.motionDesc")}>
        <Segmented
          label={t("settings.motion")}
          value={settings.motion}
          onChange={(motion) => settings.update({ motion })}
          options={[
            { value: "system", label: t("motion.system") },
            { value: "on", label: t("motion.on") },
            { value: "off", label: t("motion.off") },
          ]}
        />
      </Row>
      {mascot && (
        <Row label={t("settings.nyuAnimations")} description={t("settings.nyuAnimationsDesc")}>
          <Segmented
            label={t("settings.nyuAnimations")}
            value={settings.nyuAnimations}
            onChange={(nyuAnimations) => settings.update({ nyuAnimations })}
            options={NYU_ANIMATIONS.map((value) => ({ value, label: t(`nyuAnimations.${value}`) }))}
          />
        </Row>
      )}
      {mascot && (
        <Row
          label={t("settings.tone")}
          description={t("tone.sample", { text: i18n.getFixedT(null, settings.tone)("toast.sent") })}
        >
          <Segmented
            label={t("settings.tone")}
            value={settings.tone}
            onChange={(tone) => settings.update({ tone })}
            options={[
              { value: "playful", label: t("tone.playful.name") },
              { value: "neutral", label: t("tone.neutral.name") },
            ]}
          />
        </Row>
      )}
      <Row label={t("settings.language")} description={t("settings.sharedWithPortal")}>
        <Select
          aria-label={t("settings.language")}
          value={settings.language}
          onChange={(event) => settings.update({ language: event.target.value as LanguageSetting })}
          className="max-w-[240px]"
        >
          <option value="system">{t("language.system")}</option>
          {LANGUAGES.map((language) => (
            <option key={language} value={language} lang={HTML_LANG[language]}>
              {LANGUAGE_NAMES[language]}
            </option>
          ))}
        </Select>
      </Row>
    </>
  );
}

function TrustedSenders() {
  const { t } = useT();
  const trusted = useSettings((s) => s.trustedSenders);
  const remoteImages = useSettings((s) => s.remoteImages);
  const untrustSenders = useSettings((s) => s.untrustSenders);
  const entries = sortEntries(trusted);

  return (
    <Row label={t("settings.trustedSenders")} description={t("settings.trustedSendersDesc")}>
      {remoteImages === "always" && entries.length > 0 && (
        <p className="text-meta text-warning-ink">{t("settings.trustedSendersInactive")}</p>
      )}
      {entries.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line px-4 py-3 text-meta text-muted">
          {t("settings.trustedSendersEmpty")}
        </p>
      ) : (
        <ul
          className={clsx(
            "flex max-h-56 flex-col overflow-y-auto rounded-2xl border border-hairline p-1",
            remoteImages === "always" && "opacity-60",
          )}
        >
          {entries.map((entry) => (
            <li key={entry} className="flex items-center gap-3 rounded-xl py-1 pr-1 pl-3 hover:bg-elevated">
              <Icon icon={ICONS.image} className="shrink-0 text-faint" />
              <span className="selectable min-w-0 flex-1 truncate text-body">
                {isDomainEntry(entry) ? (
                  <>
                    <span className="text-muted">@</span>
                    <span className="font-semibold">{entry.slice(1)}</span>
                  </>
                ) : (
                  entry
                )}
              </span>
              <IconButton
                icon={ICONS.close}
                size="sm"
                label={t("settings.untrustSender", { sender: entry })}
                onClick={() => untrustSenders([entry])}
              />
            </li>
          ))}
        </ul>
      )}
    </Row>
  );
}

const SWIPE_ACTIONS: SwipeAction[] = ["read", "archive", "spam", "trash", "flag", "none"];

function SwipeSelect({ value, onChange }: { value: SwipeAction; onChange: (value: SwipeAction) => void }) {
  const { t } = useT();
  return (
    <Select value={value} onChange={(event) => onChange(event.target.value as SwipeAction)} className="max-w-[240px]">
      {SWIPE_ACTIONS.map((action) => (
        <option key={action} value={action}>
          {t(`mobile.swipe.${action}`)}
        </option>
      ))}
    </Select>
  );
}

function BlockTrackersSetting() {
  const { t } = useT();
  const blockTrackers = useSettings((s) => s.blockTrackers);
  const update = useSettings((s) => s.update);
  const enforced = useTrackerPolicy("").data?.enforced ?? false;
  return (
    <Row label={t("settings.blockTrackers")} description={enforced ? t("settings.blockTrackersEnforced") : undefined}>
      <Segmented
        label={t("settings.blockTrackers")}
        value={enforced ? "on" : blockTrackers}
        onChange={(value) => update({ blockTrackers: value })}
        disabled={enforced}
        options={[
          { value: "server", label: t("settings.blockTrackersDefault") },
          { value: "on", label: t("settings.blockTrackersOn") },
          { value: "off", label: t("settings.blockTrackersOff") },
        ]}
      />
    </Row>
  );
}

function Reading() {
  const { t } = useT();
  const settings = useSettings();
  const phone = useIsPhone();
  return (
    <>
      <div className="border-b border-hairline py-4">
        <Toggle
          checked={settings.conversations}
          onChange={(conversations) => settings.update({ conversations })}
          label={t("settings.conversations")}
          description={t("settings.conversationsDesc")}
        />
      </div>
      <MailboxSettings />
      <PushSettings />
      <NotificationSettings />
      <Row label={t("settings.remoteImages")} description={t("settings.remoteImagesDesc")}>
        <Segmented
          label={t("settings.remoteImages")}
          value={settings.remoteImages}
          onChange={(remoteImages) => settings.update({ remoteImages })}
          options={[
            { value: "ask", label: t("settings.remoteAsk") },
            { value: "always", label: t("settings.remoteAlways") },
          ]}
        />
      </Row>
      <BlockTrackersSetting />
      <TrustedSenders />
      <BlockedSenders />
      <LinkSettings />
      <SenderFontsSetting />
      <Row label={t("settings.mailAppearance")} description={t("settings.mailAppearanceDesc")}>
        <Segmented
          label={t("settings.mailAppearance")}
          value={settings.mailAppearance}
          onChange={(mailAppearance) => settings.update({ mailAppearance })}
          options={[
            { value: "auto", label: t("settings.mailAppearanceAuto") },
            { value: "light", label: t("settings.mailAppearanceLight") },
            { value: "dark", label: t("settings.mailAppearanceDark") },
          ]}
        />
        {Object.keys(settings.senderAppearance).length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            className="self-start"
            onClick={() => {
              settings.forgetAppearances();
              toast(t("settings.appearancesForgotten"), "success");
            }}
          >
            {t("settings.forgetAppearances", { count: Object.keys(settings.senderAppearance).length })}
          </Button>
        )}
      </Row>
      <div className="border-b border-hairline py-4 last:border-0">
        <Toggle
          checked={settings.darkImages}
          onChange={(darkImages) => settings.update({ darkImages })}
          label={t("settings.darkImages")}
          description={t("settings.darkImagesDesc")}
        />
      </div>
      <div className="border-b border-hairline py-4 last:border-0">
        <Toggle
          checked={settings.senderPictures}
          onChange={(senderPictures) => settings.update({ senderPictures })}
          label={t("settings.senderPictures")}
          description={t("settings.senderPicturesDesc")}
        />
      </div>
      <div className="border-b border-hairline py-4 last:border-0">
        <Toggle
          checked={settings.detectEvents}
          onChange={(detectEvents) => settings.update({ detectEvents })}
          label={t("settings.detectEvents")}
          description={t("settings.detectEventsDesc")}
        />
      </div>
      <ShipmentsSetting />
      {phone && (
        <Row label={t("settings.swipeRight")} description={t("settings.swipeDesc")}>
          <SwipeSelect value={settings.swipeRight} onChange={(swipeRight) => settings.update({ swipeRight })} />
          <p className="pt-1 text-body font-semibold">{t("settings.swipeLeft")}</p>
          <SwipeSelect value={settings.swipeLeft} onChange={(swipeLeft) => settings.update({ swipeLeft })} />
        </Row>
      )}
    </>
  );
}

function About() {
  const { t } = useT();
  const setShortcutsOpen = useUi((s) => s.setShortcutsOpen);
  const brand = useBrand((s) => s.name);
  // The server's logo when it has one; the software below keeps its own name.
  return (
    <div className="flex flex-col items-center gap-4 py-8 text-center">
      <LogoSymbol className="h-20 w-auto max-w-[240px]" title={brand} />
      <div>
        <p className="text-title font-extrabold">
          <span className="text-brand-pink-solid">UwU</span>Mail
        </p>
        <p className="text-meta text-muted">{t("settings.version", { version: pkg.version })}</p>
      </div>
      <p className="max-w-[360px] text-meta text-muted">{t("settings.license")}</p>
      {backend().kind === "demo" && (
        <p className="rounded-full bg-accent-tint px-3 py-1 text-meta font-semibold text-accent-ink">
          {t("status.demo")}
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        <Button icon={ICONS.adjust} onClick={() => window.location.assign(PORTAL_URL)}>
          {t("nav.portal")}
        </Button>
        <Button
          icon={ICONS.openExternal}
          onClick={() => void openLinkNow("https://github.com/MinifyX/UwUMail-Webmail")}
        >
          {t("settings.source")}
        </Button>
        <Button icon={ICONS.keyboard} onClick={() => setShortcutsOpen(true)}>
          {t("settings.shortcuts")}
        </Button>
      </div>
    </div>
  );
}

export function SettingsDialog() {
  const { t } = useT();
  const section = useUi((s) => s.settingsOpen);
  const openSettings = useUi((s) => s.openSettings);
  const closeSettings = useUi((s) => s.closeSettings);
  const formDirty = useUi((s) => s.settingsFormDirty);
  // What the question is standing in front of: closing the window, or the section to switch to.
  const [pending, setPending] = useState<"close" | SettingsSection | null>(null);
  const navRef = useRef<HTMLElement>(null);
  // On a phone the tabs are one sideways row: keep the picked one in sight.
  useEffect(() => {
    navRef.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [section]);
  // Rules only where the server runs them.
  const { data: rulesAccounts = [] } = useMailRulesAccounts();
  // Masked addresses only where the server makes them for the account.
  const { data: maskedOptions } = useMaskedOptions();
  // The profile picture only where the server keeps one for the account.
  const { data: profileOptions } = useProfilePictureOptions();
  // The AI assistant only where the server has one for the account.
  const { data: assistOptions } = useAssistOptions();
  // Contacts only where the server has the PRM switch (PRM 2).
  const prmChannels = usePrmSupport().data?.channels === true;
  // News only while the admin has it on.
  const { data: newsAvailable = false } = useNewsAvailable();
  // Space only where the server has it for the account.
  const { data: spaceAvailable = false } = useSpaceAvailable();
  // UwUDocs only where the server can file there.
  const { data: uwudocs } = useUwuDocs();
  const sections = SECTIONS.filter(
    ({ id }) =>
      (id !== "rules" || rulesAccounts.length > 0) &&
      (id !== "masked" || Boolean(maskedOptions)) &&
      (id !== "profile" || Boolean(profileOptions)) &&
      // Labels live in the assistant's extension, but work without any AI.
      (id !== "labels" || Boolean(assistOptions)) &&
      (id !== "assistant" || Boolean(assistOptions)) &&
      (id !== "news" || newsAvailable) &&
      (id !== "contacts" || prmChannels) &&
      (id !== "space" || spaceAvailable) &&
      (id !== "uwudocs" || Boolean(uwudocs)),
  );

  const requestClose = () => {
    if (formDirty) setPending("close");
    else closeSettings();
  };
  // Switching section unmounts whatever is being edited, so it asks like closing does.
  const requestSection = (id: SettingsSection) => {
    if (formDirty && id !== section) setPending(id);
    else openSettings(id);
  };
  const discard = () => {
    const target = pending;
    setPending(null);
    if (target === "close") closeSettings();
    else if (target) openSettings(target);
  };

  return (
    <>
      <Dialog open={section !== null} onClose={requestClose} title={t("settings.title")} width="lg">
        {/* One fixed height on larger screens: the dialog keeps its place, only the section scrolls. */}
        <div className="flex min-h-[460px] flex-col gap-2 px-4 pb-5 sm:h-[min(620px,calc(100svh-140px))] sm:min-h-0 sm:flex-row sm:gap-6 sm:px-6">
          <nav
            ref={navRef}
            className="uwu-scroller shrink-0 gap-1 sm:w-48 sm:flex-col sm:overflow-y-auto sm:[mask:none]"
            aria-label={t("settings.title")}
          >
            {sections.map(({ id, icon: Glyph }) => (
              <button
                key={id}
                type="button"
                onClick={() => requestSection(id)}
                aria-current={section === id ? "page" : undefined}
                className={clsx(
                  "flex h-10 shrink-0 items-center gap-3 rounded-xl px-3 text-left text-body font-semibold transition-colors",
                  section === id
                    ? "bg-accent-tint text-accent-ink"
                    : "text-muted hover:bg-accent-tint/50 hover:text-ink",
                )}
              >
                <Icon icon={Glyph} size="md" />
                {id === "templates" ? t("templates.title") : t(`settings.${id}`)}
              </button>
            ))}
          </nav>
          <div className="min-w-0 flex-1 sm:-mx-1 sm:overflow-y-auto sm:px-1">
            {section === "appearance" && <Appearance />}
            {section === "mail" && <Reading />}
            {section === "compose" && <Writing />}
            {section === "templates" && <Templates />}
            {section === "profile" && <ProfilePictureSettings />}
            {section === "rules" && <MailRules />}
            {section === "masked" && <MaskedAddresses />}
            {section === "labels" && <LabelsSettingsPage />}
            {section === "assistant" && <AssistantSettings />}
            {section === "news" && <NewsSetting />}
            {section === "contacts" && <PrmSettings />}
            {section === "space" && <SpaceSettings />}
            {section === "uwudocs" && <UwuDocsSettings />}
            {section === "about" && <About />}
          </div>
        </div>
      </Dialog>
      <ConfirmDiscardDialog open={pending !== null} onKeepEditing={() => setPending(null)} onDiscard={discard} />
    </>
  );
}
