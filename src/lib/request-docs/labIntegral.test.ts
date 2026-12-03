import { describe, expect, it } from "vitest";
import { buildLabIntegralFillInput, labIntegralPreviewRows } from "./labIntegral";

describe("buildLabIntegralFillInput", () => {
  it("собирает табличный бланк", () => {
    const input = buildLabIntegralFillInput({
      requestNumber: 48,
      callDate: "2026-07-01",
      values: [
        { label: "Пикеты (от – до)", value: "ПК 0+00 – ПК 2+00" },
        { label: "Время вызова", value: "10:00" },
        { label: "Метод контроля", value: "Радиографический" },
        {
          label: "Условия / виды работ",
          value: "Просим произвести просвет стыков с получением результатов на месте",
        },
        { label: "Ответственный за производство работ", value: "Даур 8-926-677-01-80" },
      ],
      fields: [],
      objectCtx: { name: "Объект А", address: "Сиреневый бульвар" },
    });
    expect(input.callTime).toBe("10-00");
    expect(input.recipient).toContain("Интеграл");
    expect(input.projectReg).toBe("");
    expect(labIntegralPreviewRows(input).some((r) => r.label.startsWith("7."))).toBe(true);
    expect(labIntegralPreviewRows(input).some((r) => r.label.startsWith("10."))).toBe(true);
  });

  it("собирает типоразмер из полей по подвиду", () => {
    const input = buildLabIntegralFillInput({
      requestNumber: 49,
      callDate: "2026-07-01",
      values: [
        { label: "Время вызова", value: "10:00" },
        { label: "Метод контроля", value: "Радиографический" },
        { label: "Условия / виды работ", value: "просвет стыков" },
        { label: "Диаметр трубы + толщина стенки", value: "110×10" },
        { label: "Количество стыков", value: 4 },
        { label: "Давление", value: "0.25" },
        { label: "Ответственный за производство работ", value: "Даур 8-926-677-01-80" },
      ],
      fields: [],
      objectCtx: { name: "Объект А", address: "Сиреневый бульвар" },
    });
    expect(input.specimens).toContain("Диаметр: 110×10");
    expect(input.specimens).toContain("Стыков: 4");
    expect(input.specimens).toContain("Давление: 0.25");
    expect(input.conditions).toBe("просвет стыков");
  });
});
