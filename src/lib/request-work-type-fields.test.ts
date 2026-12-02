import { describe, expect, it } from "vitest";
import {
  hasTechnadzorWorkSelect,
  isTechnadzorFieldVisible,
  technadzorRequiredLabels,
} from "./request-work-type-fields";

describe("technadzor work-type fields", () => {
  it("detects select Виды работ", () => {
    expect(
      hasTechnadzorWorkSelect([
        { label: "Виды работ", field_type: "select", options: ["продувка", "опрессовка"] },
      ]),
    ).toBe(true);
    expect(
      hasTechnadzorWorkSelect([{ label: "Виды работ", field_type: "textarea", options: [] }]),
    ).toBe(false);
  });

  it("shows pressure for засыпка only", () => {
    expect(isTechnadzorFieldVisible("Давление", "частичная засыпка песком+лента")).toBe(true);
    expect(isTechnadzorFieldVisible("Диаметр трубы + толщина стенки", "частичная засыпка песком+лента")).toBe(
      false,
    );
    expect(isTechnadzorFieldVisible("Время вызова", "частичная засыпка песком+лента")).toBe(true);
  });

  it("requires pickets for опрессовка", () => {
    expect(technadzorRequiredLabels("опрессовка")).toEqual(
      expect.arrayContaining(["Пикеты (от – до)", "Давление", "Котлованы"]),
    );
  });
});
