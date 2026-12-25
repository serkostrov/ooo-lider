import { Field } from "@/components/directories/common";
import type { RequestField } from "@/components/directories/request-types/data";
import { isFieldVisible } from "@/lib/request-field-visibility";
import { fieldLabelClass, fieldStackClass, panelClass } from "@/lib/ui";
import { cn } from "@/lib/utils";
import { FieldInput, isEmptyValue } from "../FieldInput";
import { formatValue, type FieldValue } from "../data";

function colSpan(t: string) {
  if (t === "textarea" || t === "picket_range") return "col-span-full";
  return "";
}

export function RequestFieldsBlock({
  title,
  hint,
  fields,
  values,
  draft,
  orphanValues = [],
  readOnly,
  disabled,
  requiredFieldIds,
  onFieldChange,
}: {
  title: string;
  hint?: string;
  fields: RequestField[];
  values: FieldValue[];
  draft: Record<string, unknown>;
  orphanValues?: FieldValue[];
  readOnly: boolean;
  disabled: boolean;
  requiredFieldIds: Set<string>;
  onFieldChange: (fieldId: string, value: unknown) => void;
}) {
  const editableAll = fields.filter((field) => field.field_type !== "file");
  if (editableAll.length === 0 && orphanValues.length === 0) return null;

  // Условные поля сгруппированы, остальные идут в порядке справочника.
  const firstConditional = editableAll.findIndex((field) => field.visible_when);
  const before = firstConditional < 0 ? editableAll : editableAll.slice(0, firstConditional);
  const remaining = firstConditional < 0 ? [] : editableAll.slice(firstConditional);
  const conditional = remaining.filter((field) => field.visible_when);
  const after = remaining.filter((field) => !field.visible_when);
  const visibleConditional = conditional.filter((field) => isFieldVisible(field, draft));
  const controllerLabel = fields.find(
    (field) => field.id === conditional[0]?.visible_when?.field_id,
  )?.label;

  const labelOf = (f: RequestField) => values.find((v) => v.field_id === f.id)?.label ?? f.label;
  const isReq = (f: RequestField) => requiredFieldIds.has(f.id);

  const renderEditGrid = (list: RequestField[]) =>
    list.length === 0 ? null : (
      <div className="grid gap-x-3 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((f) => (
          <div key={f.id} className={colSpan(f.field_type)}>
            <Field label={labelOf(f)} required={isReq(f)}>
              <FieldInput
                field={f}
                value={draft[f.id]}
                disabled={disabled}
                onChange={(v) => onFieldChange(f.id, v)}
              />
            </Field>
          </div>
        ))}
      </div>
    );

  const renderReadGrid = (list: RequestField[]) =>
    list.length === 0 ? null : (
      <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((f) => {
          const v = draft[f.id];
          const empty = isEmptyValue(v);
          const req = isReq(f);
          return (
            <div key={f.id} className={cn("flex flex-col gap-1", colSpan(f.field_type))}>
              <dt className={cn(fieldLabelClass, "text-xs")}>
                {labelOf(f)}
                {req && <span className="text-destructive"> *</span>}
              </dt>
              <dd className="whitespace-pre-line text-sm">
                {empty ? (
                  <span className={req ? "text-warning" : "text-muted-foreground"}>
                    {req ? "Не заполнено" : "—"}
                  </span>
                ) : (
                  formatValue(f.field_type, v)
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    );

  const conditionalZone =
    conditional.length === 0 ? null : (
      <div
        className={cn(
          "rounded-md border border-dashed border-border/80 bg-muted/20 p-3",
          visibleConditional.length === 0 && "flex min-h-[4.5rem] items-center justify-center",
        )}
      >
        {visibleConditional.length === 0 ? (
          <p className="max-w-md text-center text-xs text-muted-foreground">
            {controllerLabel
              ? `Для появления дополнительных полей выберите «${controllerLabel}»`
              : "Дополнительные поля появятся, когда выполнится условие показа"}
          </p>
        ) : readOnly ? (
          renderReadGrid(visibleConditional)
        ) : (
          renderEditGrid(visibleConditional)
        )}
      </div>
    );

  return (
    <section className={cn(panelClass, "p-3 sm:p-4")}>
      <header className="mb-3">
        <h2 className="text-sm font-semibold tracking-tight sm:text-base">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">{hint}</p>}
      </header>

      <div className="space-y-3">
        {readOnly ? renderReadGrid(before) : renderEditGrid(before)}
        {conditionalZone}
        {readOnly ? renderReadGrid(after) : renderEditGrid(after)}
      </div>

      {orphanValues.length > 0 && (
        <dl className="mt-3 grid gap-x-4 gap-y-3 border-t border-border pt-3 sm:grid-cols-2 xl:grid-cols-3">
          {orphanValues.map((v) => (
            <div key={v.field_id} className="flex flex-col gap-1">
              <dt className={cn(fieldLabelClass, "text-xs")}>
                {v.label} (поле больше не используется)
              </dt>
              <dd className="whitespace-pre-line text-sm">{formatValue(v.field_type, v.value)}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
