import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseVisibleWhen, type FieldVisibleWhen } from "@/lib/request-field-visibility";
import { looksLikeEmailField } from "@/lib/validation";
import { FIELD_TYPES as FIELD_TYPES_SRC, FILLED_BY as FILLED_BY_SRC } from "../rules";

export type { FieldVisibleWhen };

export const REQUEST_TYPES_KEY = ["dir-request-types"] as const;

export type RequestType = {
  id: string;
  name: string;
  sort: number;
  is_active: boolean;
  uses_representatives: boolean;
  send_to_email: string | null;
  /** Отправлять заявки на send_to_email. По умолчанию true. */
  send_by_email: boolean;
  /** Тема письма (плейсхолдеры {{number}} {{type}} {{object}} {{call_date}}). */
  email_title: string | null;
  /** Текст сопроводительного письма (те же плейсхолдеры). */
  email_subtitle: string | null;
  doc_template: string | null;
  /** Шаблон из справочника «Шаблоны бланков». */
  blank_template_id: string | null;
  additional_blank_template_ids: string[];
};

export type FieldType = (typeof FIELD_TYPES_SRC)[number]["v"];

export type RequestField = {
  id: string;
  request_type_id: string;
  label: string;
  field_type: FieldType;
  options: string[];
  is_required: boolean;
  filled_by: string;
  sort: number;
  is_active: boolean;
  default_value: unknown;
  /** Показывать только если другое поле ∈ values. */
  visible_when: FieldVisibleWhen | null;
};

export const FIELD_TYPES: { v: FieldType; label: string }[] = [...FIELD_TYPES_SRC];
export const FILLED_BY: { v: RequestField["filled_by"]; label: string }[] = [...FILLED_BY_SRC];

export function useRequestTypes() {
  return useQuery({
    queryKey: REQUEST_TYPES_KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("request_types")
        .select("*")
        .is("deleted_at", null)
        .order("sort");
      if (error) throw error;
      return ((data ?? []) as unknown as RequestType[]).map((t) => ({
        ...t,
        send_by_email: t.send_by_email !== false,
        email_title: t.email_title ?? null,
        email_subtitle: t.email_subtitle ?? null,
      }));
    },
  });
}

/** Поля всех видов (без удалённых) — для счётчиков и карточки. */
export function useRequestFields(typeId?: string) {
  return useQuery({
    queryKey: ["dir-request-fields", typeId ?? "all"],
    queryFn: async () => {
      let q = supabase
        .from("request_type_fields")
        .select(
          "id, request_type_id, label, field_type, options, is_required, filled_by, sort, is_active, default_value, visible_when",
        )
        .is("deleted_at", null)
        .order("sort");
      if (typeId) q = q.eq("request_type_id", typeId);
      const [{ data, error }, typeRes] = await Promise.all([
        q,
        typeId
          ? supabase.from("request_types").select("send_to_email").eq("id", typeId).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      if (error) throw error;
      if (typeRes.error) throw typeRes.error;
      const typeEmail = (typeRes.data?.send_to_email ?? "").trim() || null;
      return (data ?? []).map((f) => {
        const field = {
          ...f,
          options: Array.isArray(f.options) ? (f.options as unknown[]).map(String) : [],
          default_value: f.default_value ?? null,
          visible_when: parseVisibleWhen(f.visible_when),
        } as RequestField;
        // Email вида → дефолт поля «Адрес отправки» в заявке, если у поля нет своего default.
        if (
          typeEmail &&
          looksLikeEmailField(field) &&
          (field.default_value == null || field.default_value === "")
        ) {
          field.default_value = typeEmail;
        }
        return field;
      });
    },
  });
}

export type RequestScenarioStep = {
  id: string;
  step_no: number;
  role_code: string;
  to_status: string;
  field_ids: string[];
};

const STATUS_FLOW = ["new", "ready", "sent", "accepted", "done"] as const;

/** Следующий статус по фиксированному порядку хода заявки. Из rework — снова ready. */
export function nextRequestStatus(status: string): string | null {
  if (status === "rework") return "ready";
  const i = STATUS_FLOW.indexOf(status as (typeof STATUS_FLOW)[number]);
  if (i < 0 || i >= STATUS_FLOW.length - 1) return null;
  return STATUS_FLOW[i + 1]!;
}

/** Сценарий вида: роль и обязательные поля на каждый переход. */
export function useRequestTypeScenario(typeId?: string) {
  return useQuery({
    queryKey: ["request-type-scenario", typeId ?? ""],
    enabled: !!typeId,
    queryFn: async () => {
      const { data: steps, error } = await supabase
        .from("request_type_scenario_steps")
        .select("id, step_no, role_code, to_status")
        .eq("request_type_id", typeId!)
        .is("deleted_at", null)
        .order("step_no");
      if (error) throw error;
      const list = steps ?? [];
      if (list.length === 0) return [] as RequestScenarioStep[];
      const { data: fields, error: fe } = await supabase
        .from("request_type_scenario_step_fields")
        .select("step_id, field_id")
        .in(
          "step_id",
          list.map((s) => s.id),
        );
      if (fe) throw fe;
      const byStep = fields ?? [];
      return list.map((s) => ({
        id: s.id,
        step_no: s.step_no,
        role_code: s.role_code,
        to_status: s.to_status,
        field_ids: byStep.filter((f) => f.step_id === s.id).map((f) => f.field_id),
      })) as RequestScenarioStep[];
    },
  });
}

export function isScenarioFieldOwner(owner: string): boolean {
  return owner !== "initiator" && owner !== "office";
}

export function requestFieldOwnerForRole(role: string): string {
  return role === "foreman" || role === "pto" ? "initiator" : role;
}

function scenarioStepForTransition(steps: RequestScenarioStep[], toStatus: string) {
  return steps
    .filter((step) => step.to_status === toStatus)
    .sort((a, b) => a.step_no - b.step_no)[0];
}

/** Учитывает обязательность на шаге владельца поля и явные настройки сценария. */
export function requiredFieldIdsForTransition(
  steps: RequestScenarioStep[],
  fields: RequestField[],
  toStatus: string,
): Set<string> {
  const step = scenarioStepForTransition(steps, toStatus);
  return new Set(
    fields.filter((field) => {
      if (!field.is_active) return false;
      const byStep = step?.field_ids.includes(field.id) ?? false;
      const required = field.is_required || field.visible_when?.required;
      if (isScenarioFieldOwner(field.filled_by)) {
        return field.filled_by === step?.role_code && (byStep || required);
      }
      if (byStep) return true;
      return required && (
        toStatus === "sent" || (toStatus === "ready" && field.filled_by === "initiator")
      );
    }).map((field) => field.id),
  );
}

/** Роль сценария для перехода на toStatus; null если шага нет. */
export function scenarioRoleForTransition(
  steps: RequestScenarioStep[],
  toStatus: string,
): string | null {
  return scenarioStepForTransition(steps, toStatus)?.role_code ?? null;
}
