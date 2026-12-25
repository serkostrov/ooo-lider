import { describe, expect, it } from "vitest";
import { canEditRequestFieldOwner } from "@/lib/permissions";
import type { CurrentProfile } from "@/lib/profile";
import { requiredFieldIdsForTransition, type RequestField, type RequestScenarioStep } from "./data";

const supplier: CurrentProfile = {
  id: "staff",
  full_name: "Снабженец",
  role_code: "pto",
  role_codes: ["pto", "supply"],
  role_name: "ПТО",
  is_admin: false,
};

function field(id: string, filledBy: string, required = true): RequestField {
  return {
    id,
    request_type_id: "order",
    label: id,
    field_type: "checkbox",
    options: [],
    filled_by: filledBy,
    is_required: required,
    is_active: true,
    default_value: null,
    visible_when: null,
    sort: 1,
  };
}

describe("роли полей заявки", () => {
  it("открывает поля дополнительной роли на её переходе", () => {
    expect(canEditRequestFieldOwner(supplier, "supply", "accepted", "supply")).toBe(true);
    expect(canEditRequestFieldOwner(supplier, "supply", "ready", "office")).toBe(false);
    expect(canEditRequestFieldOwner(supplier, "supply", "done", null)).toBe(false);
    expect(canEditRequestFieldOwner(supplier, "office", "ready", "office")).toBe(false);
    expect(canEditRequestFieldOwner(supplier, "initiator", "rework", "foreman")).toBe(true);
  });

  it("проверяет обязательные поля снабжения перед исполнением", () => {
    const fields = [
      field("description", "initiator"),
      field("sent-by", "office"),
      field("delivered", "supply"),
      field("documented", "supply", false),
      field("estimate", "estimator"),
    ];
    const steps: RequestScenarioStep[] = [
      { id: "send", step_no: 2, role_code: "office", to_status: "sent", field_ids: ["documented"] },
      {
        id: "finish",
        step_no: 4,
        role_code: "supply",
        to_status: "done",
        field_ids: ["documented"],
      },
    ];
    expect(requiredFieldIdsForTransition(steps, fields, "ready")).toEqual(new Set(["description"]));
    expect(requiredFieldIdsForTransition(steps, fields, "sent")).toEqual(
      new Set(["description", "sent-by"]),
    );
    expect(requiredFieldIdsForTransition(steps, fields, "done")).toEqual(
      new Set(["delivered", "documented"]),
    );
  });
});
