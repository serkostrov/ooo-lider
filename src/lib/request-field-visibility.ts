/** Правила условной видимости полей заявки (из request_type_fields.visible_when). */

export type FieldVisibleWhen = {
  /** ID поля-условия (обычно select). */
  field_id: string;
  /** Показывать, если значение ∈ values. */
  values: string[];
  /** Мягко обязательно, пока поле видно по правилу. */
  required?: boolean;
};

export type FieldWithVisibility = {
  id: string;
  label: string;
  is_required?: boolean;
  visible_when?: FieldVisibleWhen | null;
};

export function parseVisibleWhen(raw: unknown): FieldVisibleWhen | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const fieldIdRaw = o["field_id"];
  const valuesRaw = o["values"];
  const field_id = typeof fieldIdRaw === "string" ? fieldIdRaw.trim() : "";
  const values = Array.isArray(valuesRaw)
    ? valuesRaw.map(String).map((s) => s.trim()).filter(Boolean)
    : [];
  if (!field_id || values.length === 0) return null;
  return {
    field_id,
    values,
    required: o["required"] === true,
  };
}

function valueAsString(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return "";
}

/** Поле без правила — всегда видно. С правилом — только при совпадении значения. */
export function isFieldVisible(
  field: FieldWithVisibility,
  valuesByFieldId: Record<string, unknown>,
): boolean {
  const rule = field.visible_when ?? null;
  if (!rule) return true;
  const current = valueAsString(valuesByFieldId[rule.field_id]);
  if (!current) return false;
  return rule.values.includes(current);
}

/** Обязательность с учётом видимости и required в правиле. */
export function isFieldRequiredNow(
  field: FieldWithVisibility,
  valuesByFieldId: Record<string, unknown>,
  baseRequiredIds?: Set<string>,
): boolean {
  if (!isFieldVisible(field, valuesByFieldId)) return false;
  if (baseRequiredIds?.has(field.id)) return true;
  if (field.is_required) return true;
  return field.visible_when?.required === true;
}
