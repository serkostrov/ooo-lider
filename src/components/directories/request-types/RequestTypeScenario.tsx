import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { showError } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useRoles } from "@/components/directories/stages/data";
import { Field } from "../common";
import {
  isScenarioFieldOwner,
  requestFieldOwnerForRole,
  useRequestFields,
  useRequestTypeScenario,
  type RequestField,
  type RequestScenarioStep,
} from "./data";

const STATUSES = [
  { v: "ready", label: "Готова к отправке" },
  { v: "sent", label: "Отправлена" },
  { v: "accepted", label: "Принята заказчиком" },
  { v: "done", label: "Исполнена" },
] as const;

function fieldsForStepRole(fields: RequestField[], role: string, status: string): RequestField[] {
  const owner = requestFieldOwnerForRole(role);
  if (!isScenarioFieldOwner(owner) && status !== "ready" && status !== "sent") return [];
  return fields.filter((field) => field.filled_by === owner);
}

/** Редактор сценария вида заявки: роль и обязательные поля на каждый переход статуса. */
export function RequestTypeScenario({ typeId, readOnly }: { typeId: string; readOnly?: boolean }) {
  const qc = useQueryClient();
  const { data: steps = [], isLoading } = useRequestTypeScenario(typeId);
  const { data: roles = [] } = useRoles();
  const { data: fields = [] } = useRequestFields(typeId);
  const activeFields = useMemo(() => fields.filter((f) => f.is_active), [fields]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["request-type-scenario", typeId] });

  const add = useMutation({
    mutationFn: async () => {
      const nextNo = (steps.at(-1)?.step_no ?? 0) + 1;
      const used = new Set(steps.map((s) => s.to_status));
      const nextStatus = STATUSES.find((s) => !used.has(s.v))?.v ?? "done";
      const { error } = await supabase.from("request_type_scenario_steps").insert({
        request_type_id: typeId,
        step_no: nextNo,
        role_code: "office",
        to_status: nextStatus,
        sort: nextNo,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Шаг добавлен");
      refresh();
    },
    onError: showError,
  });

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Укажите роль, которая выполняет переход, и отметьте поля, обязательные перед сменой статуса.
      </p>
      {isLoading ? (
        <ol className="space-y-3">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="rounded-md border border-border bg-card p-4 space-y-3">
              <Skeleton height={16} width="40%" />
              <Skeleton height={14} width="70%" />
              <Skeleton height={36} width="100%" borderRadius={6} />
            </li>
          ))}
        </ol>
      ) : steps.length === 0 ? (
        <p className="rounded-md border border-border bg-card p-4 text-sm text-muted-foreground">
          Шагов пока нет — после миграции 13 они появятся автоматически. Можно добавить вручную.
        </p>
      ) : null}
      {!isLoading && (
        <>
          <ol className="space-y-3">
            {steps.map((s) => (
              <StepCard
                key={s.id}
                step={s}
                roles={roles}
                fields={activeFields}
                readOnly={!!readOnly}
                onSaved={refresh}
              />
            ))}
          </ol>
          {!readOnly && steps.length < STATUSES.length && (
            <Button
              type="button"
              variant="outline"
              className="h-9 gap-1.5 px-3 text-sm"
              onClick={() => add.mutate()}
              disabled={add.isPending}
            >
              <Plus className="size-4" />
              Добавить шаг
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function StepCard({
  step,
  roles,
  fields,
  readOnly,
  onSaved,
}: {
  step: RequestScenarioStep;
  roles: { code: string; name: string }[];
  fields: RequestField[];
  readOnly?: boolean;
  onSaved: () => void;
}) {
  const [role, setRole] = useState(step.role_code);
  const [status, setStatus] = useState(step.to_status);
  const [fieldIds, setFieldIds] = useState<string[]>(step.field_ids);
  const fieldsKey = step.field_ids.join(",");
  const roleFields = fieldsForStepRole(fields, role, status);

  useEffect(() => {
    setRole(step.role_code);
    setStatus(step.to_status);
    setFieldIds(step.field_ids);
  }, [step.id, step.role_code, step.to_status, fieldsKey]);

  const persist = useMutation({
    mutationFn: async (next: { role_code: string; to_status: string; field_ids: string[] }) => {
      const { error } = await supabase.rpc("request_save_scenario_step", {
        p_step_id: step.id,
        p_role: next.role_code,
        p_status: next.to_status,
        p_field_ids: next.field_ids,
      });
      if (error) throw error;
    },
    onSettled: onSaved,
    onError: (error) => {
      setRole(step.role_code);
      setStatus(step.to_status);
      setFieldIds(step.field_ids);
      showError(error);
    },
  });

  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("request_type_scenario_steps")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", step.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Шаг удалён");
      onSaved();
    },
    onError: showError,
  });

  const save = (next: { role_code: string; to_status: string; field_ids: string[] }) => {
    const allowed = new Set(
      fieldsForStepRole(fields, next.role_code, next.to_status).map((field) => field.id),
    );
    const cleaned = next.field_ids.filter((id) => allowed.has(id));
    setRole(next.role_code);
    setStatus(next.to_status);
    setFieldIds(cleaned);
    persist.mutate({ ...next, field_ids: cleaned });
  };

  return (
    <li className="rounded-md border border-border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">Шаг {step.step_no}</span>
        {!readOnly && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ml-auto text-danger"
            onClick={() => remove.mutate()}
            disabled={remove.isPending}
            title="Удалить шаг"
            aria-label="Удалить шаг"
          >
            <Trash2 className="size-3.5" />
          </Button>
        )}
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Роль">
          <Select
            value={role}
            onValueChange={(v) => save({ role_code: v, to_status: status, field_ids: fieldIds })}
            disabled={readOnly || persist.isPending}
          >
            <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              {roles.map((r) => (
                <SelectItem key={r.code} value={r.code} className="text-sm">{r.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Переход в статус">
          <Select
            value={status}
            onValueChange={(v) => save({ role_code: role, to_status: v, field_ids: fieldIds })}
            disabled={readOnly || persist.isPending}
          >
            <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              {STATUSES.map((s) => (
                <SelectItem key={s.v} value={s.v} className="text-sm">{s.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      {roleFields.length > 0 && (
        <div className="mt-5 space-y-2.5">
          <div className="text-sm font-medium text-muted-foreground">
            Обязательные поля перед переходом
          </div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {roleFields.map((field) => {
              const id = `scenario-field-${step.id}-${field.id}`;
              return (
                <li key={field.id}>
                  <label
                    htmlFor={id}
                    className="flex h-full cursor-pointer items-center justify-between gap-3 rounded-md border border-border px-3 py-2.5 text-sm hover:bg-muted/40"
                  >
                    <span className="min-w-0 flex-1 leading-snug">{field.label}</span>
                    <Switch
                      id={id}
                      checked={field.is_required || fieldIds.includes(field.id)}
                      disabled={readOnly || persist.isPending || field.is_required}
                      onCheckedChange={(checked) =>
                        save({
                          role_code: role,
                          to_status: status,
                          field_ids: checked
                            ? [...fieldIds, field.id]
                            : fieldIds.filter((fieldId) => fieldId !== field.id),
                        })
                      }
                    />
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </li>
  );
}
