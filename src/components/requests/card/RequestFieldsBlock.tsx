import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Field } from "@/components/directories/common";
import type { RequestField } from "@/components/directories/request-types/data";
import { isFieldRequiredNow, isFieldVisible } from "@/lib/request-field-visibility";
import { fieldLabelClass, fieldStackClass, panelClass } from "@/lib/ui";
import { cn } from "@/lib/utils";
import { FieldInput, isEmptyValue, isValidEmail, looksLikeEmailField } from "../FieldInput";
import { formatValue, type FieldValue } from "../data";

export type RequestFieldsHandle = {
  dirty: () => boolean;
  save: () => Promise<boolean>;
  reset: () => void;
  hasField: (fieldId: string) => boolean;
  getValue: (fieldId: string) => unknown;
};

function valuesMap(values: FieldValue[], fields: RequestField[] = []) {
  const map = Object.fromEntries(values.map((v) => [v.field_id, v.value]));
  for (const f of fields) {
    if (f.field_type === "file") continue;
    if (!isEmptyValue(map[f.id])) continue;
    if (f.default_value == null || f.default_value === "") continue;
    map[f.id] = f.default_value;
  }
  return map;
}

function colSpan(t: string) {
  if (t === "textarea" || t === "picket_range") return "col-span-full";
  return "";
}

/**
 * Поля заявки одной группы (прораб или офис-менеджер).
 * readOnly задаёт страница по статусу; сохранение через ref (общий sticky-бар).
 */
export const RequestFieldsBlock = forwardRef<
  RequestFieldsHandle,
  {
    title: string;
    hint?: string;
    requestId: string;
    fields: RequestField[];
    values: FieldValue[];
    orphanValues: FieldValue[];
    readOnly: boolean;
    /** Обязательные для текущего перехода (сценарий шага ∪ is_required). */
    requiredFieldIds?: Set<string>;
    onDirtyChange?: (dirty: boolean) => void;
    /** Любое изменение черновика — чтобы страница пересчитала обязательные поля. */
    onDraftChange?: () => void;
  }
>(function RequestFieldsBlock(
  {
    title,
    hint,
    requestId,
    fields,
    values,
    orphanValues,
    readOnly,
    requiredFieldIds,
    onDirtyChange,
    onDraftChange,
  },
  ref,
) {
  const editableAll = fields.filter((f) => f.field_type !== "file");
  const initial = valuesMap(values, fields);
  const [draft, setDraft] = useState<Record<string, unknown>>(initial);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  /** С чем сравниваем dirty: только реально сохранённые значения (без дефолтов). */
  const savedMap = valuesMap(values);
  const initialRef = useRef(savedMap);
  initialRef.current = savedMap;

  /** Поля с visible_when — в отдельной зоне; остальные до/после неё по порядку. */
  const { before, conditional, after, controllerLabel } = useMemo(() => {
    const beforeFields: RequestField[] = [];
    const condFields: RequestField[] = [];
    const afterFields: RequestField[] = [];
    let seenCond = false;
    let ctrlLabel: string | null = null;
    for (const f of editableAll) {
      if (f.visible_when) {
        seenCond = true;
        condFields.push(f);
        if (!ctrlLabel) {
          ctrlLabel = editableAll.find((x) => x.id === f.visible_when!.field_id)?.label ?? null;
        }
        continue;
      }
      if (!seenCond) beforeFields.push(f);
      else afterFields.push(f);
    }
    return {
      before: beforeFields.filter((f) => isFieldVisible(f, draft)),
      conditional: condFields,
      after: afterFields.filter((f) => isFieldVisible(f, draft)),
      controllerLabel: ctrlLabel,
    };
  }, [editableAll, draft]);

  const visibleConditional = useMemo(
    () => conditional.filter((f) => isFieldVisible(f, draft)),
    [conditional, draft],
  );

  const isDirty = () =>
    !readOnly &&
    editableAll.some(
      (f) =>
        JSON.stringify(draftRef.current[f.id] ?? null) !==
        JSON.stringify(initialRef.current[f.id] ?? null),
    );

  const dirty = isDirty();

  useEffect(() => {
    if (isDirty()) return;
    setDraft(valuesMap(values, fields));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values, fields, readOnly]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useImperativeHandle(ref, () => ({
    dirty: isDirty,
    reset: () => setDraft({ ...initialRef.current }),
    hasField: (fieldId) => editableAll.some((f) => f.id === fieldId),
    getValue: (fieldId) => draftRef.current[fieldId],
    save: async () => {
      if (readOnly || !isDirty()) return true;
      const cur = draftRef.current;
      const base = initialRef.current;
      for (const f of editableAll) {
        if (!looksLikeEmailField(f)) continue;
        const raw = cur[f.id];
        if (isEmptyValue(raw)) continue;
        if (typeof raw !== "string" || !isValidEmail(raw)) {
          const label = values.find((v) => v.field_id === f.id)?.label ?? f.label;
          throw new Error(`Некорректный email в поле «${label}»`);
        }
      }
      const p_values = editableAll
        .filter((f) => JSON.stringify(cur[f.id] ?? null) !== JSON.stringify(base[f.id] ?? null))
        .map((f) => ({ field_id: f.id, value: cur[f.id] ?? null }));
      if (p_values.length === 0) return true;
      const { error } = await supabase.rpc("request_save_values", {
        p_request_id: requestId,
        p_values: p_values as never,
      });
      if (error) throw error;
      // Сразу считаем сохранённым, не ждём refetch — иначе «Отправить» видит старый dirty/пусто.
      initialRef.current = { ...cur };
      setDraft({ ...cur });
      onDirtyChange?.(false);
      return true;
    },
  }));

  if (editableAll.length === 0 && orphanValues.length === 0) return null;

  const labelOf = (f: RequestField) => values.find((v) => v.field_id === f.id)?.label ?? f.label;
  const isReq = (f: RequestField) => isFieldRequiredNow(f, draft, requiredFieldIds);

  const onFieldChange = (fieldId: string, v: unknown) => {
    const next = { ...draftRef.current, [fieldId]: v };
    draftRef.current = next;
    setDraft(next);
    onDraftChange?.();
  };

  const renderEditGrid = (list: RequestField[]) =>
    list.length === 0 ? null : (
      <div className="grid gap-x-3 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((f) => (
          <div key={f.id} className={colSpan(f.field_type)}>
            <Field label={labelOf(f)} required={isReq(f)}>
              <FieldInput field={f} value={draft[f.id]} onChange={(v) => onFieldChange(f.id, v)} />
            </Field>
          </div>
        ))}
      </div>
    );

  const renderReadGrid = (list: RequestField[]) =>
    list.length === 0 ? null : (
      <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((f) => {
          const v = initial[f.id];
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
              : "Для появления дополнительных полей заполните условие выше"}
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
              <dt className={cn(fieldLabelClass, "text-xs")}>{v.label} (поле больше не используется)</dt>
              <dd className="whitespace-pre-line text-sm">{formatValue(v.field_type, v.value)}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
});
