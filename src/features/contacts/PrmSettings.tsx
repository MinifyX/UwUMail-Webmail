import { Button, Field, ICONS, PresetBar, Select, TextInput, Toggle } from "@uwusuite/design";
import { useId, useState } from "react";
import { backend } from "@/backend/backend";
import type { PrmPhotoKind, PrmPhotoSourceInput } from "@/backend/types";
import { useT } from "@/i18n";
import { toast } from "@/state/toasts";
import { useUi } from "@/state/ui";
import { Row } from "../settings/Row";
import { currentPreset, presetPatch, settingValue, type Preset, type PrmSettingKey } from "./presets";
import { useContactsUi } from "./state";
import { usePhotoSources, usePrm2Actions, usePrmMode, usePrmValues, useSavePrmValues } from "./usePrm2";

const SWITCHES: PrmSettingKey[] = [
  "prm.afterMeeting",
  "prm.cheatSheet",
  "prm.chatImport",
  "prm.payments",
  "prm.callLog",
  "prm.photos",
];
const AI: PrmSettingKey[] = ["prm.ai.notes", "prm.ai.chats", "prm.ai.mail"];
/** Global presets: one name for all of UwUMail, the area preset each stands for. */
const GLOBAL_LABELS = {
  off: "prm2.settings.global.quiet",
  balanced: "prm2.settings.global.balanced",
  on: "prm2.settings.global.all",
};

/** Settings → Kontakte: the PRM switch, the presets, every option on its own, the photo libraries. */
export function PrmSettings() {
  const { t } = useT();
  const mode = usePrmMode();
  const { data: values } = usePrmValues(mode.channels);
  const save = useSavePrmValues();
  const startId = useId();
  if (!mode.channels || !values) return null;
  const on = values["prm.enabled"] === true;
  const preset = currentPreset(values);
  const pick = (next: Preset) => void save(presetPatch(next));
  const descriptions = {
    off: t("prm2.settings.preset.off"),
    balanced: t("prm2.settings.preset.balanced"),
    on: t("prm2.settings.preset.on"),
    custom: t("prm2.settings.preset.custom"),
  };

  return (
    <>
      <Row label={t("prm2.settings.enabled")} description={t("prm2.settings.enabledHint")}>
        <Toggle
          checked={on}
          onChange={(enabled) => void save({ "prm.enabled": enabled })}
          label={on ? t("prm2.settings.isOn") : t("prm2.settings.isOff")}
        />
      </Row>
      {on && (
        <>
          <Row label={<label htmlFor={startId}>{t("prm2.settings.start")}</label>}>
            <Select
              id={startId}
              value={values["prm.start"] === "all" ? "all" : "today"}
              onChange={(event) => void save({ "prm.start": event.target.value })}
              className="max-w-60"
            >
              <option value="today">{t("prm2.nav.today")}</option>
              <option value="all">{t("contacts.all")}</option>
            </Select>
          </Row>
          <Row label={t("prm2.settings.global.title")} description={t("prm2.settings.global.hint")}>
            <PresetBar
              value={preset}
              onChange={pick}
              label={t("prm2.settings.global.title")}
              labels={{
                off: t(GLOBAL_LABELS.off),
                balanced: t(GLOBAL_LABELS.balanced),
                on: t(GLOBAL_LABELS.on),
                custom: t("prm2.settings.preset.customName"),
              }}
            />
          </Row>
          <Row label={t("prm2.settings.area")}>
            <PresetBar
              value={preset}
              onChange={pick}
              label={t("prm2.settings.areaLabel")}
              descriptions={descriptions}
            />
          </Row>
          {SWITCHES.map((key) => (
            <Row key={key} label={t(`prm2.settings.key.${key}`)} description={t(`prm2.settings.hint.${key}`)}>
              <Toggle
                checked={settingValue(values, key) === true}
                onChange={(checked) => void save({ [key]: checked })}
                label={settingValue(values, key) === true ? t("prm2.settings.isOn") : t("prm2.settings.isOff")}
              />
            </Row>
          ))}
          <Row label={t("prm2.settings.key.prm.rhythm")} description={t("prm2.settings.hint.prm.rhythm")}>
            <ChoiceSelect keyName="prm.rhythm" values={values} options={["off", "weekly"]} onSave={save} />
          </Row>
          {AI.map((key) => (
            <Row key={key} label={t(`prm2.settings.key.${key}`)} description={t(`prm2.settings.hint.${key}`)}>
              <ChoiceSelect keyName={key} values={values} options={["off", "local", "claude"]} onSave={save} />
            </Row>
          ))}
          <Row label={t("prm2.settings.bridges")} description={t("prm2.settings.bridgesHint")}>
            <Button
              variant="secondary"
              icon={ICONS.link}
              className="self-start"
              onClick={() => {
                useUi.getState().closeSettings();
                useUi.getState().setSection("contacts");
                useContactsUi.getState().setPage("channels");
              }}
            >
              {t("prm2.nav.manage")}
            </Button>
          </Row>
          <PhotoSources />
        </>
      )}
    </>
  );
}

function ChoiceSelect({
  keyName,
  values,
  options,
  onSave,
}: {
  keyName: PrmSettingKey;
  values: Record<string, unknown>;
  options: string[];
  onSave: (patch: Record<string, unknown>) => Promise<boolean>;
}) {
  const { t } = useT();
  const value = String(settingValue(values, keyName));
  return (
    <Select
      aria-label={t(`prm2.settings.key.${keyName}`)}
      value={value}
      onChange={(event) => void onSave({ [keyName]: event.target.value })}
      className="max-w-60"
    >
      {options.map((option) => (
        <option key={option} value={option}>
          {t(`prm2.settings.choice.${option}`)}
        </option>
      ))}
    </Select>
  );
}

const PHOTO_KINDS: PrmPhotoKind[] = ["immich", "photoprism", "synology"];
const MAX_PHOTO_SOURCES = 3;

/** Photo libraries: only "photos with X on day D" counts as contact; nothing else is kept. */
function PhotoSources() {
  const { t } = useT();
  const { data: sources = [] } = usePhotoSources();
  const { run } = usePrm2Actions();
  const [adding, setAdding] = useState(false);
  return (
    <Row label={t("prm2.photos.title")} description={t("prm2.photos.hint")}>
      <ul className="flex flex-col gap-2">
        {sources.map((source) => (
          <li
            key={source.id}
            className="flex flex-wrap items-center gap-2 rounded-2xl border border-hairline px-3 py-2"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-body font-semibold">{t(`prm2.photos.kind.${source.kind}`)}</span>
              <span className="block truncate text-meta text-muted">{source.baseUrl}</span>
            </span>
            <Button
              size="sm"
              variant="secondary"
              icon={ICONS.testConnection}
              onClick={async () => {
                try {
                  const result = await backend().testPrmPhotoSource(source.id);
                  toast(
                    result.ok ? t("prm2.photos.ok") : t("prm2.photos.failed", { reason: result.detail ?? "" }),
                    result.ok ? "success" : "error",
                  );
                } catch (error) {
                  toast(t("prm2.photos.failed", { reason: error instanceof Error ? error.message : "" }), "error");
                }
              }}
            >
              {t("prm2.photos.test")}
            </Button>
            <Button
              size="sm"
              variant="danger"
              icon={ICONS.delete}
              onClick={() => void run(() => backend().deletePrmPhotoSource(source.id), "prm2.photos.removed")}
            >
              {t("prm2.photos.remove")}
            </Button>
          </li>
        ))}
      </ul>
      {adding ? (
        <PhotoSourceForm onDone={() => setAdding(false)} />
      ) : (
        sources.length < MAX_PHOTO_SOURCES && (
          <Button variant="secondary" icon={ICONS.add} className="self-start" onClick={() => setAdding(true)}>
            {t("prm2.photos.add")}
          </Button>
        )
      )}
    </Row>
  );
}

function PhotoSourceForm({ onDone }: { onDone: () => void }) {
  const { t } = useT();
  const { run } = usePrm2Actions();
  const [input, setInput] = useState<PrmPhotoSourceInput>({
    kind: "immich",
    name: "",
    baseUrl: "",
    username: null,
    secret: "",
  });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const urlBad = !/^https?:\/\/\S+$/i.test(input.baseUrl.trim());
  const secretBad = !input.secret;
  const userBad = input.kind === "synology" && !input.username?.trim();
  return (
    <form
      className="flex flex-col gap-3 rounded-2xl border border-hairline p-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setTried(true);
        if (urlBad || secretBad || userBad) return;
        setBusy(true);
        const ok = await run(
          () =>
            backend().createPrmPhotoSource({
              ...input,
              // The library's kind names it; one of each is the usual case.
              name: t(`prm2.photos.kind.${input.kind}`),
              baseUrl: input.baseUrl.trim(),
              username: input.username?.trim() || null,
            }),
          "prm2.photos.added",
        );
        setBusy(false);
        if (ok) onDone();
      }}
    >
      <Field label={t("prm2.photos.kindLabel")}>
        {(id) => (
          <Select
            id={id}
            value={input.kind}
            onChange={(e) => setInput({ ...input, kind: e.target.value as PrmPhotoKind })}
          >
            {PHOTO_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {t(`prm2.photos.kind.${kind}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t("prm2.photos.url")} error={tried && urlBad ? t("prm2.photos.urlProblem") : undefined}>
        {(id, describedBy) => (
          <TextInput
            id={id}
            aria-describedby={describedBy}
            type="url"
            value={input.baseUrl}
            placeholder="https://photos.example.com"
            onChange={(e) => setInput({ ...input, baseUrl: e.target.value })}
          />
        )}
      </Field>
      {input.kind === "synology" && (
        <Field label={t("prm2.photos.user")} error={tried && userBad ? t("prm2.photos.userProblem") : undefined}>
          {(id, describedBy) => (
            <TextInput
              id={id}
              aria-describedby={describedBy}
              autoComplete="off"
              value={input.username ?? ""}
              onChange={(e) => setInput({ ...input, username: e.target.value })}
            />
          )}
        </Field>
      )}
      <Field
        label={t(`prm2.photos.secret.${input.kind}`)}
        hint={t("prm2.photos.secretHint")}
        error={tried && secretBad ? t("prm2.photos.secretProblem") : undefined}
      >
        {(id, describedBy) => (
          <TextInput
            id={id}
            aria-describedby={describedBy}
            type="password"
            autoComplete="new-password"
            value={input.secret}
            onChange={(e) => setInput({ ...input, secret: e.target.value })}
          />
        )}
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" busy={busy}>
          {t("prm2.photos.save")}
        </Button>
      </div>
    </form>
  );
}
