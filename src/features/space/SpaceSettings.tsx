import { PresetBar, Select, TextInput, Toggle } from "@uwusuite/design";
import { useId } from "react";
import { useT } from "@/i18n";
import { tablePatch, tablePreset, tableValue } from "../contacts/presets";
import { Row } from "../settings/Row";
import { SPACE_PRESETS, useSaveSpaceSettings, useSpaceSettings, type SpaceSettingKey } from "./useSpace";

const SWITCHES: SpaceSettingKey[] = ["space.ai", "space.journal.mood", "space.journal.photos", "space.journal.review"];
export const REVIEW_TIME = "space.journal.reviewTime";

/** Settings → Space: the preset, the AI, the journal's extras, the evening review and the December offer. */
export function SpaceSettings() {
  const { t } = useT();
  const { data: values } = useSpaceSettings();
  const save = useSaveSpaceSettings();
  const promptsId = useId();
  const timeId = useId();
  if (!values) return null;
  const value = (key: SpaceSettingKey) => tableValue(SPACE_PRESETS, values, key);
  const switchRow = (key: SpaceSettingKey) => (
    <Row key={key} label={t(`space.settings.key.${key}`)} description={t(`space.settings.hint.${key}`)}>
      <Toggle
        checked={value(key) === true}
        onChange={(checked) => void save({ [key]: checked })}
        label={value(key) === true ? t("prm2.settings.isOn") : t("prm2.settings.isOff")}
      />
    </Row>
  );
  const reviewTime = typeof values[REVIEW_TIME] === "string" ? (values[REVIEW_TIME] as string) : "20:00";
  return (
    <>
      <Row label={t("space.settings.preset")}>
        <PresetBar
          value={tablePreset(SPACE_PRESETS, values)}
          onChange={(preset) => void save(tablePatch(SPACE_PRESETS, preset))}
          label={t("space.settings.preset")}
          descriptions={{
            off: t("space.settings.presets.off"),
            balanced: t("space.settings.presets.balanced"),
            on: t("space.settings.presets.on"),
            custom: t("space.settings.presets.custom"),
          }}
        />
      </Row>
      {SWITCHES.map(switchRow)}
      {value("space.journal.review") === true && (
        <Row label={<label htmlFor={timeId}>{t("space.settings.reviewTime")}</label>}>
          <TextInput
            id={timeId}
            type="time"
            // Saved when the field is left, not per keystroke; a new stored value starts it afresh.
            key={reviewTime}
            defaultValue={reviewTime}
            required
            onBlur={(event) => {
              const time = event.currentTarget.value;
              if (time && time !== reviewTime) void save({ [REVIEW_TIME]: time });
            }}
            className="max-w-40"
          />
        </Row>
      )}
      <Row
        label={<label htmlFor={promptsId}>{t("space.settings.key.space.journal.prompts")}</label>}
        description={t("space.settings.hint.space.journal.prompts")}
      >
        <Select
          id={promptsId}
          value={String(value("space.journal.prompts"))}
          onChange={(event) => void save({ "space.journal.prompts": event.target.value })}
          className="max-w-60"
        >
          {(["off", "list", "ai"] as const).map((option) => (
            <option key={option} value={option}>
              {t(`space.settings.prompts.${option}`)}
            </option>
          ))}
        </Select>
      </Row>
      {switchRow("space.review.december")}
    </>
  );
}
