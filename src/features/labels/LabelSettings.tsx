import {
  Button,
  Field,
  Icon,
  IconButton,
  ICONS,
  Segmented,
  Select,
  TextArea,
  TextInput,
  Toggle,
} from "@uwusuite/design";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AssistError, backend } from "@/backend/backend";
import {
  attachmentValue,
  isNotForAI,
  LABEL_BASES,
  LABEL_DETECTORS,
  LABEL_RULE_FIELDS,
  type AssistLabel,
  type AssistLabelInput,
  type AssistOptions,
  type LabelBase,
  type LabelDetector,
  type LabelOverlap,
  type LabelRuleCondition,
  type LabelRuleField,
  type LabelRules,
} from "@/backend/types";
import { useT } from "@/i18n";
import { formatLongDate } from "@/lib/format";
import { queryKeys } from "@/lib/queries";
import { toast } from "@/state/toasts";
import { useUi } from "@/state/ui";
import { chipStyle, LABEL_COLORS, LABEL_LIMITS, labelPatch, labelProblems } from "../assist/labels";
import { Note, Section } from "../assist/settings/common";
import {
  assistErrorText,
  providerLabel,
  useAssistLabels,
  useAssistOptions,
  useAssistSettings,
} from "../assist/useAssist";
import { LabelDot } from "./LabelMenus";
import {
  CLASSIFIER_MIN_EXAMPLES,
  cleanRules,
  labelReasonText,
  MAX_CONDITION_LENGTH,
  MAX_LABEL_CONDITIONS,
  missingBases,
  overlapLines,
  ruleProblems,
} from "./logic";
import { useLabelOverlap } from "./useLabels";

/** How many of the newest inbox mails "label now" looks at: what `AssistLabel/apply` takes at once. */
const APPLY_COUNT = 20;

/** Whether labels are set by themselves without AI; on unless the person switched it off. */
export function useLabelSettings() {
  const { data: options } = useAssistOptions();
  return useQuery({
    queryKey: queryKeys.labelSettings,
    queryFn: () => backend().labelSettings(),
    enabled: Boolean(options),
    retry: false,
  });
}

/**
 * Settings → Labels: the labels themselves and everything that puts them on mail without AI. Only
 * the AI part (the model labelling new mail) lives with the assistant.
 */
export function LabelsSettingsPage() {
  const { t } = useT();
  const { data: options } = useAssistOptions();
  if (!options) return null;
  return (
    <div className="flex flex-col gap-5 py-4">
      <div className="flex gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-pink-tint text-pink">
          <Icon icon={ICONS.labels} size="lg" />
        </span>
        <div>
          <p className="text-body font-semibold">{t("labels.settings.title")}</p>
          <p className="text-meta text-muted">{t("labels.settings.description")}</p>
        </div>
      </div>
      <AutomaticSettings options={options} />
      <LabelSettings options={options} />
      <LabelLog />
    </div>
  );
}

/** Non-AI labelling on or off, and where the AI part is. */
function AutomaticSettings({ options }: { options: AssistOptions }) {
  const { t } = useT();
  const { data: settings } = useLabelSettings();
  const { data: assist } = useAssistSettings(options.features.autoLabels);
  const openSettings = useUi((s) => s.openSettings);
  return (
    <Section title={t("labels.settings.autoTitle")} description={t("labels.settings.autoDescription")}>
      {settings && (
        <Toggle
          checked={settings.nonAiLabels}
          onChange={(nonAiLabels) =>
            void backend()
              .updateLabelSettings({ nonAiLabels })
              .catch((error: unknown) => toast(assistErrorText(error), "error"))
          }
          label={t("labels.settings.auto")}
          description={t("labels.settings.autoDesc")}
        />
      )}
      {options.features.autoLabels && assist && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-canvas px-3.5 py-2.5">
          <Icon icon={ICONS.ai} className="shrink-0 text-pink" />
          <p className="min-w-[min(100%,14rem)] flex-1 text-meta text-muted">
            {assist.autoLabels ? t("labels.settings.aiOn") : t("labels.settings.aiOff")}
          </p>
          <Button size="sm" variant="ghost" icon={ICONS.next} onClick={() => openSettings("assistant")}>
            {t("labels.settings.toAi")}
          </Button>
        </div>
      )}
    </Section>
  );
}

/** Settings → AI assistant: whether the model labels new mail, and labelling recent mail now. */
export function AiLabelSettings({ options }: { options: AssistOptions }) {
  const { t } = useT();
  const { data: labels = [] } = useAssistLabels();
  const { data: settings } = useAssistSettings();
  const [applying, setApplying] = useState(false);
  const openSettings = useUi((s) => s.openSettings);
  if (!options.features.autoLabels) return null;

  const applyNow = async () => {
    setApplying(true);
    try {
      const ids = await backend().recentInboxIds(APPLY_COUNT);
      const labeled = await backend().applyAssistLabels(ids);
      const count = Object.values(labeled).filter((list) => list.length > 0).length;
      toast(count > 0 ? t("assist.labels.applied", { count }) : t("assist.labels.appliedNone"), "success");
    } catch (error) {
      toast(assistErrorText(error), "error");
    } finally {
      setApplying(false);
    }
  };

  return (
    <Section
      title={t("assist.labels.title")}
      description={t("assist.labels.description")}
      action={
        <Button size="sm" variant="ghost" icon={ICONS.next} onClick={() => openSettings("labels")}>
          {t("labels.settings.manage")}
        </Button>
      }
    >
      {settings && (
        <Toggle
          checked={settings.autoLabels}
          onChange={(autoLabels) =>
            void backend()
              .updateAssistSettings({ autoLabels })
              .catch((error: unknown) => toast(assistErrorText(error), "error"))
          }
          label={t("assist.labels.auto")}
          description={labels.length === 0 ? t("assist.labels.autoNoLabels") : t("assist.labels.autoDesc")}
        />
      )}
      {settings && !settings.effective.autoLabels && <Note tone="warning">{t("assist.labels.noProvider")}</Note>}
      {labels.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-canvas px-3.5 py-2.5">
          <p className="min-w-[min(100%,14rem)] flex-1 text-meta text-muted">
            {t("assist.labels.applyDesc", { count: APPLY_COUNT })}
          </p>
          <Button size="sm" icon={ICONS.ai} busy={applying} onClick={() => void applyNow()}>
            {t("assist.labels.apply")}
          </Button>
        </div>
      )}
    </Section>
  );
}

/** The labels: the base labels first, then the person's own ones and new ones. */
export function LabelSettings({ options }: { options: AssistOptions }) {
  const { t } = useT();
  const { data: labels = [], isPending } = useAssistLabels();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  // What a new label starts with: an adopted base label's earlier description, or nothing.
  const [seed, setSeed] = useState("");
  const newEditor = useRef<HTMLDivElement>(null);
  const startNew = (description: string) => {
    setSeed(description);
    setEditing("new");
  };
  useEffect(() => {
    if (editing === "new" && seed) newEditor.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [editing, seed]);
  const setSettingsFormDirty = useUi((s) => s.setSettingsFormDirty);
  useEffect(() => {
    setSettingsFormDirty(editing !== null);
    return () => setSettingsFormDirty(false);
  }, [editing, setSettingsFormDirty]);

  const bases = labels.filter((label) => label.base);
  const own = labels.filter((label) => !label.base);
  // Base labels don't count toward the limit.
  const room = own.length < options.maxLabels;
  const missing = missingBases(labels, LABEL_BASES, options.baseLabels);

  const rows = (list: AssistLabel[]) => (
    <ul className="flex flex-col gap-1.5">
      {list.map((label) =>
        editing === label.id ? (
          <li key={label.id}>
            <LabelEditor label={label} labels={labels} onDone={() => setEditing(null)} />
          </li>
        ) : (
          <LabelRow
            key={label.id}
            label={label}
            onEdit={() => setEditing(label.id)}
            onUsePrevious={
              room && label.previousDescription ? () => startNew(label.previousDescription ?? "") : undefined
            }
          />
        ),
      )}
    </ul>
  );

  return (
    <>
      {(bases.length > 0 || missing.length > 0) && (
        <Section title={t("labels.base.title")} description={t("labels.base.description")}>
          {bases.length > 0 && rows(bases)}
          {missing.length > 0 && <MissingBases missing={missing} />}
        </Section>
      )}
      <Section
        title={t("labels.settings.listTitle")}
        description={t("labels.settings.listDescription")}
        action={
          room &&
          editing !== "new" && (
            <Button size="sm" icon={ICONS.add} onClick={() => startNew("")}>
              {t("assist.labels.new")}
            </Button>
          )
        }
      >
        {editing === "new" && (
          <div ref={newEditor}>
            <LabelEditor
              key={seed}
              label={null}
              labels={labels}
              description={seed}
              onDone={() => {
                setEditing(null);
                setSeed("");
              }}
            />
          </div>
        )}
        {!isPending && own.length === 0 && editing !== "new" && (
          <p className="text-meta text-muted">{t("assist.labels.empty")}</p>
        )}
        {own.length > 0 && rows(own)}
        {!room && <p className="text-meta text-muted">{t("assist.labels.full", { count: options.maxLabels })}</p>}
      </Section>
    </>
  );
}

/** Base labels the person deleted, each to be made again with its definition. */
function MissingBases({ missing }: { missing: LabelBase[] }) {
  const { t } = useT();
  const [busy, setBusy] = useState<LabelBase | null>(null);
  const restore = (base: LabelBase) => {
    setBusy(base);
    backend()
      .restoreBaseLabel(base)
      .then((label) => toast(t("labels.base.restored", { name: label.name }), "success"))
      .catch((error: unknown) => toast(assistErrorText(error), "error"))
      .finally(() => setBusy(null));
  };
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-canvas px-3.5 py-3">
      <div>
        <p className="text-meta font-semibold">{t("labels.base.missingTitle")}</p>
        <p className="text-meta text-muted">{t("labels.base.missingDescription")}</p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {missing.map((base) => (
          <Button
            key={base}
            size="sm"
            variant="ghost"
            icon={ICONS.reset}
            busy={busy === base}
            disabled={busy !== null && busy !== base}
            onClick={() => restore(base)}
          >
            {t("labels.base.restore", { name: t(`labels.base.names.${base}`) })}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** What puts a label on by itself, in a few words: "Detector: invoices · 2 conditions · learns". */
function automationSummary(label: AssistLabel, t: (key: string, options?: Record<string, unknown>) => string) {
  // A base label shows its own switch; an own one says it here.
  if (!label.auto && !label.base) return t("labels.base.autoOff");
  const parts: string[] = [];
  if (label.detector) parts.push(t(`labels.detector.${label.detector}`));
  if (label.rules) parts.push(t("labels.settings.conditionCount", { count: label.rules.conditions.length }));
  if (label.learnSenders) parts.push(t("labels.settings.learnsSenders"));
  if (label.classifier) parts.push(t("labels.settings.learnsFrom", { count: label.examples }));
  return parts.join(" · ");
}

function LabelRow({
  label,
  onEdit,
  onUsePrevious,
}: {
  label: AssistLabel;
  onEdit: () => void;
  /** Starts a new own label with the description the base label replaced; missing when there is no room. */
  onUsePrevious?: () => void;
}) {
  const { t } = useT();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [definition, setDefinition] = useState(false);
  const [auto, setAuto] = useState<boolean | null>(null);
  const [forgetting, setForgetting] = useState(false);
  // The model gets the earlier description as a hint until it is forgotten (WF-1).
  const forgetPrevious = () => {
    setForgetting(true);
    backend()
      .updateAssistLabel(label.id, { previousDescription: null })
      .then(() => toast(t("labels.base.previousForgotten"), "success"))
      .catch((error: unknown) => toast(assistErrorText(error), "error"))
      .finally(() => setForgetting(false));
  };
  const switchAuto = (on: boolean) => {
    setAuto(on);
    backend()
      .updateAssistLabel(label.id, { auto: on })
      .catch((error: unknown) => toast(assistErrorText(error), "error"))
      .finally(() => setAuto(null));
  };
  // Shown as switched right away; the list catches up once the server has it.
  const isAuto = auto ?? label.auto;
  const remove = () => {
    setBusy(true);
    backend()
      .deleteAssistLabel(label.id)
      .then(() => toast(t("assist.labels.deleted", { name: label.name }), "success"))
      .catch((error: unknown) => toast(assistErrorText(error), "error"))
      .finally(() => {
        setBusy(false);
        setConfirm(false);
      });
  };
  const automation = automationSummary(label, t);
  // "Not for AI" is fixed: no name of one's own, never on by itself, never deleted.
  const fixed = isNotForAI(label);
  return (
    <li className="flex flex-col gap-2 rounded-2xl border border-hairline bg-surface px-3.5 py-2.5">
      {/* Name and actions on one line; what the label means below, across the full width on phones. */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1">
        <LabelDot color={label.color} className="mt-1 size-3" />
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="text-body font-bold break-words">{label.name}</span>
          <code className="font-mono text-badge text-faint" title={t("assist.labels.keyword")}>
            {label.keyword}
          </code>
          <span className="text-caption text-muted tabular-nums">
            {t("labels.settings.mailCount", { count: label.totalEmails })}
          </span>
        </p>
        <div className="flex shrink-0 items-center gap-2">
          {label.base && !fixed && (
            <div className="flex shrink-0 items-center gap-2">
              <span className="hidden text-caption text-muted sm:inline">
                {isAuto ? t("labels.base.autoOn") : t("labels.base.autoOff")}
              </span>
              <AutoSwitch
                checked={isAuto}
                label={t("labels.base.auto", { name: label.name })}
                disabled={auto !== null}
                onChange={switchAuto}
              />
            </div>
          )}
          {!fixed && (
            <>
              <IconButton
                icon={ICONS.edit}
                size="sm"
                label={t("assist.labels.edit", { name: label.name })}
                onClick={onEdit}
              />
              <IconButton
                icon={ICONS.delete}
                size="sm"
                label={t("assist.labels.delete", { name: label.name })}
                onClick={() => setConfirm(true)}
              />
            </>
          )}
        </div>
        <div className="col-span-2 col-start-2 flex min-w-0 flex-col items-start gap-1 sm:col-span-1">
          {fixed ? (
            <p className="text-meta break-words text-muted">{t("labels.notForAI.description")}</p>
          ) : label.base ? (
            <>
              <button
                type="button"
                aria-expanded={definition}
                onClick={() => setDefinition((open) => !open)}
                className="inline-flex items-center gap-1 rounded text-caption font-semibold text-muted hover:text-ink focus-visible:shadow-focus focus-visible:outline-none"
              >
                <Icon
                  icon={ICONS.expand}
                  className={clsx("size-3.5 transition-transform", definition && "rotate-180")}
                />
                {definition ? t("labels.base.hideDefinition") : t("labels.base.showDefinition")}
              </button>
              {definition && <p className="text-meta break-words text-muted">{label.description}</p>}
              {label.previousDescription && (
                <div className="mt-1.5 flex flex-col items-start gap-1 rounded-xl bg-canvas px-3 py-2 text-meta">
                  <p className="break-words">
                    <span className="font-semibold">{t("labels.base.previousDescription")}</span>{" "}
                    <span className="selectable italic">{label.previousDescription}</span>
                  </p>
                  <p className="text-caption text-muted">{t("labels.base.previousHint")}</p>
                  <div className="flex flex-wrap gap-1">
                    {onUsePrevious && (
                      <Button size="sm" variant="ghost" icon={ICONS.add} onClick={onUsePrevious}>
                        {t("labels.base.usePrevious")}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" icon={ICONS.close} busy={forgetting} onClick={forgetPrevious}>
                      {t("labels.base.forgetPrevious")}
                    </Button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-meta break-words text-muted">
              {label.description || <span className="italic">{t("assist.labels.noDescription")}</span>}
            </p>
          )}
          {automation && <p className="text-caption text-faint">{automation}</p>}
        </div>
      </div>
      {confirm && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-danger-tint px-3 py-2 text-meta text-danger">
          <span className="min-w-0 flex-1">{t("assist.labels.confirmDelete", { name: label.name })}</span>
          <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
            {t("common.cancel")}
          </Button>
          <Button size="sm" variant="danger" icon={ICONS.delete} busy={busy} onClick={remove}>
            {t("assist.labels.deleteShort")}
          </Button>
        </div>
      )}
    </li>
  );
}

/** The per-label switch "put on by itself", small enough for a row. */
function AutoSwitch({
  checked,
  label,
  disabled,
  onChange,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={clsx(
        "relative h-5 w-9 shrink-0 rounded-full transition-colors duration-200 focus-visible:shadow-focus focus-visible:outline-none disabled:opacity-70",
        checked ? "bg-pink" : "bg-line",
      )}
    >
      <span
        className={clsx(
          "absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform duration-200",
          checked && "translate-x-4",
        )}
      />
    </button>
  );
}

type LabelForm = Required<AssistLabelInput>;

function formOf(label: AssistLabel | null, count: number, description = ""): LabelForm {
  return label
    ? {
        name: label.name,
        description: label.description,
        color: label.color,
        rules: label.rules && structuredClone(label.rules),
        detector: label.detector,
        learnSenders: label.learnSenders,
        classifier: label.classifier,
        auto: label.auto,
      }
    : {
        name: "",
        description,
        color: LABEL_COLORS[count % LABEL_COLORS.length]!,
        rules: null,
        detector: null,
        learnSenders: true,
        classifier: true,
        auto: true,
      };
}

export function LabelEditor({
  label,
  labels,
  description,
  onDone,
}: {
  label: AssistLabel | null;
  labels: AssistLabel[];
  /** What a new label's description starts with. */
  description?: string;
  onDone: () => void;
}) {
  const { t } = useT();
  const [form, setForm] = useState<LabelForm>(() => formOf(label, labels.length, description));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const problems = labelProblems(form, labels, label?.id);
  const base = label?.base ?? null;
  // Only own labels are checked: a base label's definition is fixed.
  const overlaps = useLabelOverlap(form.name, form.description, label?.id, !base && !problems.name);
  const badConditions = ruleProblems(form.rules);
  const problemText = (field: "name" | "description") => {
    const problem = touched ? problems[field] : undefined;
    return problem ? t(`assist.labels.problem.${problem}`, { max: LABEL_LIMITS[field] }) : undefined;
  };
  const change = (patch: Partial<LabelForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setFailure(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (Object.keys(problems).length > 0 || badConditions.length > 0) return;
    setBusy(true);
    const input: LabelForm = { ...form, rules: cleanRules(form.rules) };
    const work = label
      ? backend().updateAssistLabel(label.id, labelPatch(label, input))
      : backend().createAssistLabel(input);
    Promise.resolve(work)
      .then(() => {
        toast(label ? t("assist.labels.saved") : t("assist.labels.created", { name: form.name.trim() }), "success");
        onDone();
      })
      .catch((error: unknown) =>
        setFailure(
          error instanceof AssistError && error.type === "invalidProperties" && error.description
            ? error.description
            : assistErrorText(error),
        ),
      )
      .finally(() => setBusy(false));
  };

  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex flex-col gap-3 rounded-2xl border border-pink/30 bg-pink-tint/20 px-4 py-3.5"
    >
      <p className="flex items-center gap-1.5 text-body font-bold">
        <Icon icon={ICONS.labels} className="text-pink" />
        {label ? t("assist.labels.editTitle", { name: label.name }) : t("assist.labels.newTitle")}
      </p>
      <Field label={t("assist.labels.name")} error={problemText("name")}>
        {(id) => (
          <TextInput
            id={id}
            value={form.name}
            placeholder={t("assist.labels.namePlaceholder")}
            onChange={(event) => change({ name: event.target.value })}
          />
        )}
      </Field>
      {base ? (
        <div className="flex flex-col gap-1">
          <p className="text-meta font-semibold text-muted">{t("assist.labels.descriptionField")}</p>
          <p className="rounded-control border border-hairline bg-canvas px-3.5 py-2.5 text-meta break-words">
            {form.description}
          </p>
          <p className="text-meta text-muted">{t("labels.base.fixedDefinition")}</p>
        </div>
      ) : (
        <Field
          label={t("assist.labels.descriptionField")}
          hint={t("assist.labels.descriptionHint")}
          error={problemText("description")}
        >
          {(id) => (
            <TextArea
              id={id}
              rows={2}
              value={form.description}
              placeholder={t("assist.labels.descriptionPlaceholder")}
              onChange={(event) => change({ description: event.target.value })}
            />
          )}
        </Field>
      )}
      <OverlapWarning overlaps={overlaps} />
      <div className="flex flex-col gap-1.5">
        <p className="text-meta font-semibold text-muted">{t("assist.labels.color")}</p>
        <div role="radiogroup" aria-label={t("assist.labels.color")} className="flex flex-wrap gap-1.5">
          {[null, ...LABEL_COLORS].map((color) => (
            <button
              key={color ?? "none"}
              type="button"
              role="radio"
              aria-checked={form.color === color}
              aria-label={color ?? t("assist.labels.noColor")}
              title={color ?? t("assist.labels.noColor")}
              onClick={() => change({ color })}
              className={clsx(
                "grid size-7 place-items-center rounded-full border-2 transition-transform focus-visible:shadow-focus focus-visible:outline-none",
                form.color === color ? "scale-110 border-ink" : "border-transparent",
                !color && "bg-canvas",
              )}
              style={color ? { backgroundColor: color } : undefined}
            >
              {form.color === color && (
                <Icon icon={ICONS.done} className={clsx("size-3.5", color ? "text-white" : "text-muted")} />
              )}
            </button>
          ))}
        </div>
      </div>

      <fieldset className="flex flex-col gap-3 rounded-2xl bg-surface px-3.5 py-3">
        <legend className="sr-only">{t("labels.settings.automaticTitle")}</legend>
        <div>
          <p className="text-meta font-bold">{t("labels.settings.automaticTitle")}</p>
          <p className="text-meta text-muted">{t("labels.settings.automaticHint")}</p>
        </div>
        <Toggle
          checked={form.auto}
          onChange={(auto) => change({ auto })}
          label={t("labels.settings.autoLabel")}
          description={t("labels.settings.autoLabelDesc")}
        />
        {base ? (
          <p className="text-meta text-muted">{t("labels.base.detectorBuiltIn")}</p>
        ) : (
          <Field label={t("labels.settings.detector")} hint={t("labels.settings.detectorHint")}>
            {(id) => (
              <Select
                id={id}
                value={form.detector ?? ""}
                onChange={(event) => change({ detector: (event.target.value || null) as LabelDetector | null })}
              >
                <option value="">{t("labels.detector.none")}</option>
                {LABEL_DETECTORS.map((detector) => (
                  <option key={detector} value={detector}>
                    {t(`labels.detector.${detector}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <ConditionsEditor
          rules={form.rules}
          problems={touched ? badConditions : []}
          onChange={(rules) => change({ rules })}
        />
        <Toggle
          checked={form.learnSenders}
          onChange={(learnSenders) => change({ learnSenders })}
          label={t("labels.settings.learnSenders")}
          description={t("labels.settings.learnSendersDesc")}
        />
        <Toggle
          checked={form.classifier}
          onChange={(classifier) => change({ classifier })}
          label={t("labels.settings.classifier")}
          description={
            <>
              {t("labels.settings.classifierDesc", { min: CLASSIFIER_MIN_EXAMPLES })}{" "}
              <span className="font-semibold">
                {(label?.examples ?? 0) >= CLASSIFIER_MIN_EXAMPLES
                  ? t("labels.settings.examplesReady", { count: label?.examples ?? 0 })
                  : t("labels.settings.examples", { count: label?.examples ?? 0, min: CLASSIFIER_MIN_EXAMPLES })}
              </span>
            </>
          }
        />
      </fieldset>

      {failure && (
        <p role="alert" className="rounded-xl bg-danger-tint px-3 py-2 text-meta text-danger">
          {failure}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" busy={busy}>
          {label ? t("common.save") : t("assist.labels.create")}
        </Button>
      </div>
    </form>
  );
}

/** Labels a new or changed one overlaps with: a warning only, saving stays possible. */
export function OverlapWarning({ overlaps }: { overlaps: LabelOverlap[] }) {
  const { t } = useT();
  const lines = overlapLines(overlaps, t);
  if (lines.length === 0) return null;
  return (
    <div role="status" className="flex gap-2 rounded-xl bg-warning-tint px-3 py-2 text-meta text-warning">
      <Icon icon={ICONS.warning} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{t("labels.overlap.title")}</p>
        <ul className="list-disc pl-4">
          {lines.map((line) => (
            <li key={line} className="break-words">
              {line}
            </li>
          ))}
        </ul>
        <p className="text-muted">{t("labels.overlap.hint")}</p>
      </div>
    </div>
  );
}

/** A condition moved to another field: "has attachment" starts at "yes", the others empty. */
function withField(condition: LabelRuleCondition, field: LabelRuleField): LabelRuleCondition {
  if (field === condition.field) return condition;
  if (field === "hasAttachment") return { field, value: "true" };
  return { field, value: condition.field === "hasAttachment" ? "" : condition.value };
}

function ConditionsEditor({
  rules,
  problems,
  onChange,
}: {
  rules: LabelRules | null;
  problems: number[];
  onChange: (rules: LabelRules | null) => void;
}) {
  const { t } = useT();
  const conditions = rules?.conditions ?? [];
  const match = rules?.match ?? "all";
  const set = (next: LabelRules["conditions"], nextMatch = match) =>
    onChange(next.length > 0 ? { match: nextMatch, conditions: next } : null);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-meta font-semibold text-muted">{t("labels.settings.conditions")}</p>
      {conditions.length === 0 && <p className="text-meta text-muted">{t("labels.settings.noConditions")}</p>}
      {conditions.length > 1 && (
        <Segmented
          label={t("labels.settings.conditions")}
          value={match}
          onChange={(value) => set(conditions, value)}
          options={[
            { value: "all", label: t("labels.settings.matchAll") },
            { value: "any", label: t("labels.settings.matchAny") },
          ]}
        />
      )}
      {conditions.map((condition, index) => {
        const bad = problems.includes(index);
        return (
          <div key={index} className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
              <Select
                aria-label={t("labels.settings.conditionField")}
                value={condition.field}
                onChange={(event) =>
                  set(
                    conditions.map((entry, i) =>
                      i === index ? withField(entry, event.target.value as LabelRuleField) : entry,
                    ),
                  )
                }
                className="w-full sm:w-48 sm:shrink-0"
              >
                {LABEL_RULE_FIELDS.map((field) => (
                  <option key={field} value={field}>
                    {t(`labels.condition.${field}`)}
                  </option>
                ))}
              </Select>
              {condition.field === "hasAttachment" ? (
                <Select
                  aria-label={t("labels.settings.conditionValue")}
                  value={attachmentValue(condition.value)}
                  onChange={(event) =>
                    set(conditions.map((entry, i) => (i === index ? { ...entry, value: event.target.value } : entry)))
                  }
                  className="min-w-0 flex-1"
                >
                  <option value="true">{t("labels.condition.attachmentYes")}</option>
                  <option value="false">{t("labels.condition.attachmentNo")}</option>
                </Select>
              ) : (
                <TextInput
                  aria-label={t("labels.settings.conditionValue")}
                  aria-invalid={bad}
                  maxLength={MAX_CONDITION_LENGTH + 20}
                  placeholder={t(`labels.condition.${condition.field}Placeholder`)}
                  value={condition.value}
                  onChange={(event) =>
                    set(conditions.map((entry, i) => (i === index ? { ...entry, value: event.target.value } : entry)))
                  }
                  className="min-w-0 flex-1"
                />
              )}
              <IconButton
                icon={ICONS.close}
                size="sm"
                label={t("labels.settings.removeCondition")}
                onClick={() => set(conditions.filter((_, i) => i !== index))}
              />
            </div>
            {bad && (
              <p role="alert" className="text-meta text-danger">
                {t("labels.settings.conditionProblem", { max: MAX_CONDITION_LENGTH })}
              </p>
            )}
          </div>
        );
      })}
      {conditions.length < MAX_LABEL_CONDITIONS && (
        <Button
          size="sm"
          variant="ghost"
          icon={ICONS.add}
          className="self-start"
          onClick={() => set([...conditions, { field: conditions.length === 0 ? "from" : "subject", value: "" }])}
        >
          {t("labels.settings.addCondition")}
        </Button>
      )}
    </div>
  );
}

/** Labels set by themselves lately, and who or what set them. */
function LabelLog() {
  const { t, i18n } = useT();
  const { data: labels = [] } = useAssistLabels();
  const { data: log = [], isPending } = useQuery({
    queryKey: [...queryKeys.assistLabelLog, "recent"],
    queryFn: () => backend().assistLabelLog(null, 30),
    staleTime: 60_000,
  });
  if (labels.length === 0) return null;
  return (
    <Section title={t("labels.log.title")} description={t("labels.log.description")}>
      {!isPending && log.length === 0 && <p className="text-meta text-muted">{t("labels.log.empty")}</p>}
      {log.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {log.map((entry) => {
            const label = labels.find((item) => item.id === entry.labelId);
            return (
              <li
                key={entry.id}
                className={clsx(
                  "flex flex-col gap-0.5 rounded-2xl border border-hairline px-3.5 py-2",
                  entry.undone && "opacity-60",
                )}
              >
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span
                    style={chipStyle(label?.color ?? null)}
                    className={clsx(
                      "inline-flex h-[18px] items-center rounded-full border px-1.5 text-badge font-semibold",
                      !label?.color && "border-line bg-canvas text-muted",
                    )}
                  >
                    {label?.name ?? entry.name}
                  </span>
                  <span className="text-caption font-semibold text-muted">{t(`labels.source.${entry.source}`)}</span>
                  {entry.undone && <span className="text-caption text-muted">{t("labels.log.undone")}</span>}
                  <span className="ml-auto text-caption text-faint">
                    {formatLongDate(entry.createdAt, i18n.language)}
                  </span>
                </p>
                {entry.reason && <p className="text-meta break-words">{labelReasonText(entry, t, i18n.language)}</p>}
                {entry.source === "ai" && entry.providerName && (
                  <p className="text-badge text-faint">
                    {providerLabel({ providerName: entry.providerName, model: entry.model })}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
