import { describe, expect, it } from "vitest";
import {
  isFieldRequiredNow,
  isFieldVisible,
  parseVisibleWhen,
} from "./request-field-visibility";

const workId = "work-field";
const diam = {
  id: "diam",
  label: "Диаметр",
  is_required: false,
  visible_when: {
    field_id: workId,
    values: ["монтаж трубы в траншеи", "продувка"],
    required: true,
  },
};

describe("request field visibility", () => {
  it("parses visible_when", () => {
    expect(parseVisibleWhen(null)).toBeNull();
    expect(parseVisibleWhen({ field_id: workId, values: ["а"] })).toEqual({
      field_id: workId,
      values: ["а"],
      required: false,
    });
  });

  it("hides until controlling value matches", () => {
    expect(isFieldVisible(diam, {})).toBe(false);
    expect(isFieldVisible(diam, { [workId]: "засыпка" })).toBe(false);
    expect(isFieldVisible(diam, { [workId]: "продувка" })).toBe(true);
  });

  it("requires when rule.required and visible", () => {
    expect(isFieldRequiredNow(diam, { [workId]: "продувка" })).toBe(true);
    expect(isFieldRequiredNow(diam, { [workId]: "засыпка" })).toBe(false);
    expect(
      isFieldRequiredNow({ ...diam, visible_when: { ...diam.visible_when!, required: false } }, {
        [workId]: "продувка",
      }),
    ).toBe(false);
  });
});
