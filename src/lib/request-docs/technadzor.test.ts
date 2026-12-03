import { describe, expect, it } from "vitest";
import {
  buildTechnadzorFillInput,
  composeWorkParamsLine,
  fieldValueByLabel,
  formatCallDateTime,
  normalizeCallTime,
  technadzorPreviewRows,
} from "./technadzor";

describe("normalizeCallTime", () => {
  it("нормализует двоеточие и дефис", () => {
    expect(normalizeCallTime("12:00")).toBe("12-00");
    expect(normalizeCallTime("9-30")).toBe("09-30");
    expect(normalizeCallTime(" 13:05 ")).toBe("13-05");
  });
});

describe("formatCallDateTime", () => {
  it("собирает дату и время как в бланке", () => {
    expect(formatCallDateTime("2026-05-25", "12:00")).toBe("25.05.2026 12-00");
  });
});

describe("fieldValueByLabel", () => {
  it("ищет поле без учёта регистра", () => {
    expect(
      fieldValueByLabel(
        [
          { label: "Виды работ", value: "Монтаж" },
          { label: "Примечание", value: null },
        ],
        "виды работ",
      ),
    ).toBe("Монтаж");
  });
});

describe("buildTechnadzorFillInput / preview", () => {
  const objectCtx = {
    address: "Рязанский пр-т",
    projectNumber: "П-1",
    utnNumber: "12",
    utnDate: "2026-01-10" as string | null,
    customer: "Заказчик",
    inspector: "Иванов",
  };

  it("собирает бланк и строки превью", () => {
    const input = buildTechnadzorFillInput({
      callDate: "2026-11-28",
      values: [
        { label: "Время вызова", value: "10:50" },
        { label: "Виды работ", value: "Кровельные работы" },
        { label: "Ответственный за производство работ", value: "Балаев" },
      ],
      fields: [],
      objectCtx,
    });
    expect(input.callTime).toBe("10:50");
    const rows = technadzorPreviewRows(input);
    expect(rows[0]?.value).toBe("28.11.2026 10-50");
    expect(rows.find((r) => r.label === "Виды работ")?.value).toBe("Кровельные работы");
  });

  it("требует обязательные поля бланка", () => {
    expect(() =>
      buildTechnadzorFillInput({
        callDate: "2026-11-28",
        values: [],
        fields: [],
        objectCtx,
      }),
    ).toThrow(/Время вызова/);
  });

  it("пишет параметры подвида в примечание, виды работ не портит", () => {
    const input = buildTechnadzorFillInput({
      callDate: "2026-11-28",
      values: [
        { label: "Время вызова", value: "10:50" },
        { label: "Виды работ", value: "продувка" },
        { label: "Ответственный за производство работ", value: "Балаев" },
        { label: "Диаметр трубы + толщина стенки", value: "110×10" },
        { label: "Давление", value: "0.3" },
        { label: "Пикеты (от – до)", value: "ПК0–ПК2" },
        { label: "Р ≤ 0,005 МПа (Г1)", value: true },
      ],
      fields: [],
      objectCtx,
    });
    expect(input.workTypes).toBe("продувка");
    expect(input.note).toContain("Диаметр: 110×10");
    expect(input.note).toContain("Давление: 0.3");
    expect(input.note).toContain("Пикеты: ПК0–ПК2");
    expect(input.note).toContain("Р ≤ 0,005 МПа");
    expect(input.note).not.toMatch(/\btrue\b/i);
  });
});

describe("composeWorkParamsLine", () => {
  it("собирает только заполненные параметры", () => {
    expect(
      composeWorkParamsLine([
        { label: "Диаметр трубы + толщина стенки", value: "160×8" },
        { label: "Давление", value: "" },
        { label: "Количество стыков", value: 3 },
      ]),
    ).toBe("Диаметр: 160×8; Стыков: 3");
  });

  it("чекбокс пишет меткой без true", () => {
    expect(
      composeWorkParamsLine([{ label: "Р ≤ 0,005 МПа (Г1)", value: true }]),
    ).toBe("Р ≤ 0,005 МПа");
  });
});
