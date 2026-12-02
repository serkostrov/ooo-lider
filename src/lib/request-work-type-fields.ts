/**
 * Подвиды «Виды работ» для Технадзора и поля из «данные для заявок.xlsx».
 * Глобально в БД поля не обязательные — обязательность мягкая в UI по выбранному подвиду.
 */

export const TECHNADZOR_WORK_TYPES = [
  "монтаж трубы в траншеи",
  "частичная засыпка песком+лента",
  "поршнение",
  "продувка",
  "опрессовка",
] as const;

export type TechnadzorWorkType = (typeof TECHNADZOR_WORK_TYPES)[number];

const DIAMETER = "Диаметр трубы + толщина стенки";
const PRESSURE = "Давление";
const PICKETS = "Пикеты (от – до)";
const PITS = "Котлованы";
const P_LIMIT = "Р ≤ 0,005 МПа (Г1)";

/** Поля, которые показываем только для выбранного подвида. */
export const TECHNADZOR_CONDITIONAL_LABELS = new Set([
  DIAMETER,
  PRESSURE,
  PICKETS,
  PITS,
  P_LIMIT,
]);

const BY_WORK: Record<TechnadzorWorkType, string[]> = {
  "монтаж трубы в траншеи": [DIAMETER, PRESSURE],
  "частичная засыпка песком+лента": [PRESSURE],
  поршнение: [DIAMETER, PRESSURE, PICKETS, P_LIMIT],
  продувка: [DIAMETER, PRESSURE, PICKETS],
  опрессовка: [PICKETS, PRESSURE, PITS],
};

export function isTechnadzorWorkType(v: unknown): v is TechnadzorWorkType {
  return typeof v === "string" && (TECHNADZOR_WORK_TYPES as readonly string[]).includes(v);
}

/** Видимость поля карточки при выбранном (или пустом) подвиде технадзора. */
export function isTechnadzorFieldVisible(label: string, workType: unknown): boolean {
  if (!TECHNADZOR_CONDITIONAL_LABELS.has(label)) return true;
  if (!isTechnadzorWorkType(workType)) return false;
  return BY_WORK[workType].includes(label);
}

/** Мягко обязательные подписи полей для подвида (кроме уже is_required в справочнике). */
export function technadzorRequiredLabels(workType: unknown): string[] {
  if (!isTechnadzorWorkType(workType)) return [];
  return [...BY_WORK[workType]];
}

/** Есть ли у набора полей select «Виды работ» с подвидами технадзора. */
export function hasTechnadzorWorkSelect(
  fields: { label: string; field_type: string; options?: string[] }[],
): boolean {
  const f = fields.find((x) => x.label === "Виды работ" && x.field_type === "select");
  if (!f) return false;
  const opts = f.options ?? [];
  return TECHNADZOR_WORK_TYPES.some((w) => opts.includes(w));
}
