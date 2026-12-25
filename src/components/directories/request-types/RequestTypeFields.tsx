import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { showError } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { REORDER_ACTIONS_W } from "@/lib/ui";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EditSheet, EmptyRow, Field, FormActions } from "../common";
import { DirectoryTableSkeleton } from "../DirectorySkeleton";
import { SortableTableBody, SortableTableRow } from "../SortableTableRows";
import { ReorderModeButton } from "../ReorderModeButton";
import { parseFieldOptions, validateRequestField } from "../rules";
import { parseVisibleWhen } from "@/lib/request-field-visibility";
import { useRoles } from "@/components/directories/stages/data";
import {
  FIELD_TYPES,
  FILLED_BY,
  isScenarioFieldOwner,
  requestFieldOwnerForRole,
  useRequestFields,
  type FieldType,
  type RequestField,
} from "./data";
import { Checkbox } from "@/components/ui/checkbox";

type Draft = {
  label: string;
  field_type: FieldType;
  filled_by: RequestField["filled_by"];
  is_required: boolean;
  is_active: boolean;
  options: string;
  default_value: string;
  /** Пусто = всегда показывать. */
  when_field_id: string;
  when_values: string[];
  when_required: boolean;
};

const NONE = "__none";

const emptyDraft = (): Draft => ({
  label: "",
  field_type: "text",
  filled_by: "initiator",
  is_required: false,
  is_active: true,
  options: "",
  default_value: "",
  when_field_id: "",
  when_values: [],
  when_required: false,
});

function defaultToText(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return "";
}

const typeLabel = (v: string) => FIELD_TYPES.find((t) => t.v === v)?.label ?? v;

function whenSummary(field: RequestField, all: RequestField[]): string {
  const when = field.visible_when;
  if (!when) return "—";
  const ctrl = all.find((f) => f.id === when.field_id)?.label ?? "поле";
  const vals = when.values.length <= 2 ? when.values.join(", ") : `${when.values.slice(0, 2).join(", ")}…`;
  const req = when.required ? " · обяз." : "";
  return `${ctrl}: ${vals}${req}`;
}

export function RequestTypeFields({ typeId, readOnly }: { typeId: string; readOnly: boolean }) {
  const qc = useQueryClient();
  const key = ["dir-request-fields", typeId];
  const { data: fields = [], isLoading } = useRequestFields(typeId);
  const { data: roles = [] } = useRoles();
  const owners = [
    ...FILLED_BY,
    ...roles
      .filter((role) => isScenarioFieldOwner(requestFieldOwnerForRole(role.code)))
      .map((role) => ({ v: role.code, label: role.name })),
  ];
  const [editing, setEditing] = useState<RequestField | "new" | null>(null);
  const [reordering, setReordering] = useState(false);
  const colCount = readOnly || !reordering ? 7 : 8;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: ["dir-request-fields", "all"] });
  };

  const reorder = useMutation({
    mutationFn: async (ordered: RequestField[]) => {
      qc.setQueryData<RequestField[]>(key, ordered);
      const results = await Promise.all(
        ordered.map((f, i) => supabase.from("request_type_fields").update({ sort: i + 1 }).eq("id", f.id)),
      );
      const failed = results.find((r) => r.error);
      if (failed?.error) throw failed.error;
    },
    onSettled: refresh,
    onError: showError,
  });

  const applyOrder = (orderedIds: string[]) => {
    const map = new Map(fields.map((f) => [f.id, f]));
    const next = orderedIds.map((id) => map.get(id)).filter((f): f is RequestField => !!f);
    if (next.length !== fields.length) return;
    reorder.mutate(next.map((f, i) => ({ ...f, sort: i + 1 })));
  };

  return (
    <div className="w-full space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Выберите, кто заполняет поле. Для снабжения, сметчика и других ролей назначьте этой роли
          переход в нужный статус на вкладке «Сценарий».
        </p>
        {!readOnly && (
          <div className="flex shrink-0 items-center gap-2">
            <ReorderModeButton active={reordering} onChange={setReordering} />
            <Button
              type="button"
              className="h-9 gap-1.5 px-3 text-sm"
              onClick={() => setEditing("new")}
            >
              <Plus className="size-4" />
              Добавить поле
            </Button>
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-md border border-border bg-card">
        <Table className="text-sm">
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">№</TableHead>
              <TableHead>Подпись</TableHead>
              <TableHead>Тип</TableHead>
              <TableHead>Кто заполняет</TableHead>
              <TableHead className="min-w-[12rem]">Условие показа</TableHead>
              <TableHead className="w-24 text-center">Обяз.</TableHead>
              <TableHead className="w-24 text-center">Активно</TableHead>
              {!readOnly && reordering && <TableHead className={REORDER_ACTIONS_W} />}
            </TableRow>
          </TableHeader>
          <SortableTableBody
            ids={fields.map((f) => f.id)}
            disabled={readOnly || isLoading || !reordering}
            onReorder={applyOrder}
          >
            {isLoading ? (
              <DirectoryTableSkeleton cols={colCount} withActions={!readOnly && reordering} />
            ) : fields.length === 0 ? (
              <EmptyRow cols={colCount} />
            ) : (
              fields.map((f, i) => (
                <SortableTableRow
                  key={f.id}
                  id={f.id}
                  disabled={readOnly || !reordering}
                  className={`${readOnly ? "" : "cursor-pointer"} ${f.is_active ? "" : "text-muted-foreground"}`}
                  onClick={() => !readOnly && setEditing(f)}
                >
                  <TableCell className="tabular-nums text-muted-foreground">{i + 1}</TableCell>
                  <TableCell className="font-medium">{f.label}</TableCell>
                  <TableCell>{typeLabel(f.field_type)}</TableCell>
                  <TableCell>{owners.find((owner) => owner.v === f.filled_by)?.label ?? f.filled_by}</TableCell>
                  <TableCell
                    className="max-w-[16rem] truncate text-muted-foreground"
                    title={whenSummary(f, fields)}
                  >
                    {whenSummary(f, fields)}
                  </TableCell>
                  <TableCell className="text-center">
                    {f.is_required || f.visible_when?.required ? "Да" : "—"}
                  </TableCell>
                  <TableCell className="text-center">{f.is_active ? "Да" : "Нет"}</TableCell>
                </SortableTableRow>
              ))
            )}
          </SortableTableBody>
        </Table>
      </div>

      <EditSheet
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing === "new" ? "Новое поле" : "Поле заявки"}
      >
        {editing !== null && (
          <FieldForm
            key={editing === "new" ? "new" : editing.id}
            typeId={typeId}
            field={editing === "new" ? null : editing}
            siblings={fields}
            owners={owners}
            nextSort={Math.max(0, ...fields.map((f) => f.sort)) + 1}
            onClose={() => setEditing(null)}
            onSaved={refresh}
          />
        )}
      </EditSheet>
    </div>
  );
}

function FieldForm({
  typeId,
  field,
  siblings,
  owners,
  nextSort,
  onClose,
  onSaved,
}: {
  typeId: string;
  field: RequestField | null;
  siblings: RequestField[];
  owners: { v: string; label: string }[];
  nextSort: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => {
    if (!field) return emptyDraft();
    const when = field.visible_when;
    return {
      label: field.label,
      field_type: field.field_type,
      filled_by: field.filled_by,
      is_required: field.is_required,
      is_active: field.is_active,
      options: field.options.join("\n"),
      default_value: defaultToText(field.default_value),
      when_field_id: when?.field_id ?? "",
      when_values: when?.values ?? [],
      when_required: when?.required === true,
    };
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const controllers = siblings.filter(
    (s) => s.id !== field?.id && s.field_type === "select" && s.options.length > 0,
  );
  const controller = controllers.find((s) => s.id === draft.when_field_id);
  const controllerOptions = controller?.options ?? [];

  const save = useMutation({
    mutationFn: async () => {
      const err = validateRequestField({
        label: draft.label,
        field_type: draft.field_type,
        optionsText: draft.options,
      });
      if (err) throw new Error(err);
      if (draft.when_field_id && draft.when_values.length === 0) {
        throw new Error("Выберите хотя бы одно значение для условия показа");
      }
      const label = draft.label.trim();
      const opts = parseFieldOptions(draft.options);
      const def = draft.default_value.trim();
      const visible_when = parseVisibleWhen(
        draft.when_field_id
          ? {
              field_id: draft.when_field_id,
              values: draft.when_values,
              required: draft.when_required,
            }
          : null,
      );
      const payload = {
        label,
        field_type: draft.field_type,
        filled_by: draft.filled_by,
        is_required: draft.is_required,
        is_active: draft.is_active,
        options: draft.field_type === "select" ? opts : [],
        default_value: def === "" ? null : def,
        visible_when,
      };
      if (field) {
        const { error } = await supabase.from("request_type_fields").update(payload as never).eq("id", field.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("request_type_fields").insert({
          ...payload,
          request_type_id: typeId,
          sort: nextSort,
        } as never);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success("Сохранено");
      onSaved();
      onClose();
    },
    onError: showError,
  });

  const remove = useMutation({
    mutationFn: async () => {
      if (!field) return;
      const { error } = await supabase
        .from("request_type_fields")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", field.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Поле удалено");
      onSaved();
      onClose();
    },
    onError: showError,
  });

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label="Подпись" required>
        <Input
          value={draft.label}
          onChange={(e) => set("label", e.target.value)}
          placeholder="Например: Пикеты"
          className="h-10 text-sm"
          autoFocus
        />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Тип">
          <Select value={draft.field_type} onValueChange={(v) => set("field_type", v as FieldType)}>
            <SelectTrigger className="h-10 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FIELD_TYPES.map((t) => (
                <SelectItem key={t.v} value={t.v} className="text-sm">
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Кто заполняет">
          <Select
            value={draft.filled_by}
            onValueChange={(v) => set("filled_by", v)}
          >
            <SelectTrigger className="h-10 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {owners.map((t) => (
                <SelectItem key={t.v} value={t.v} className="text-sm">
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      {draft.field_type === "select" && (
        <Field label="Варианты — по одному в строке" required>
          <Textarea
            value={draft.options}
            onChange={(e) => set("options", e.target.value)}
            rows={4}
            className="text-sm"
          />
        </Field>
      )}

      {(draft.field_type === "text" || draft.field_type === "textarea" || draft.field_type === "number") && (
        <Field label="Значение по умолчанию">
          {draft.field_type === "textarea" ? (
            <Textarea
              value={draft.default_value}
              onChange={(e) => set("default_value", e.target.value)}
              rows={2}
              className="text-sm"
              placeholder="Подставится при заполнении поля"
            />
          ) : (
            <Input
              value={draft.default_value}
              onChange={(e) => set("default_value", e.target.value)}
              className="h-10 text-sm"
              placeholder="Подставится при заполнении поля"
            />
          )}
        </Field>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-center gap-3 rounded-lg border border-border/70 bg-background/40 px-4 py-3 text-sm">
          <Switch checked={draft.is_required} onCheckedChange={(v) => set("is_required", v)} />
          Обязательное на шаге заполнения
        </label>
        <label className="flex items-center gap-3 rounded-lg border border-border/70 bg-background/40 px-4 py-3 text-sm">
          <Switch checked={draft.is_active} onCheckedChange={(v) => set("is_active", v)} />
          Активно
        </label>
      </div>

      <div className="space-y-3 rounded-lg border border-border/70 bg-background/40 p-4">
        <p className="text-sm font-medium">Условие показа</p>
        <p className="text-xs text-muted-foreground">
          Можно привязать к другому select-полю этого вида (например «Виды работ»). Без условия поле видно всегда.
        </p>
        <Field label="Зависит от поля">
          <Select
            value={draft.when_field_id || NONE}
            onValueChange={(v) =>
              setDraft((d) => ({
                ...d,
                when_field_id: v === NONE ? "" : v,
                when_values: [],
              }))
            }
          >
            <SelectTrigger className="h-10 text-sm">
              <SelectValue placeholder="Не зависит" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE} className="text-sm">
                Не зависит — всегда показывать
              </SelectItem>
              {controllers.map((s) => (
                <SelectItem key={s.id} value={s.id} className="text-sm">
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {draft.when_field_id ? (
          <>
            <Field label="Показывать при значениях">
              <div className="max-h-40 space-y-2 overflow-y-auto rounded-md border border-border p-3">
                {controllerOptions.length === 0 ? (
                  <p className="text-xs text-muted-foreground">У выбранного поля нет вариантов</p>
                ) : (
                  controllerOptions.map((opt) => {
                    const checked = draft.when_values.includes(opt);
                    return (
                      <label key={opt} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(c) =>
                            set(
                              "when_values",
                              c === true
                                ? [...draft.when_values, opt]
                                : draft.when_values.filter((x) => x !== opt),
                            )
                          }
                        />
                        <span className="min-w-0 truncate">{opt}</span>
                      </label>
                    );
                  })
                )}
              </div>
            </Field>
            <label className="flex items-center gap-3 text-sm">
              <Switch
                checked={draft.when_required}
                onCheckedChange={(v) => set("when_required", v)}
              />
              Обязательно, когда показано
            </label>
          </>
        ) : null}
      </div>

      <FormActions
        pending={save.isPending}
        onCancel={onClose}
        danger={
          field ? (
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="shrink-0 text-destructive"
              onClick={() => setConfirmDelete(true)}
              title="Удалить"
              aria-label="Удалить"
            >
              <Trash2 className="size-4" />
            </Button>
          ) : undefined
        }
      />

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base">Удалить поле?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              «{field?.label}» исчезнет из вида заявки. В уже созданных заявках значения останутся.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-9 text-sm">Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="h-9 bg-destructive text-sm text-destructive-foreground hover:bg-destructive/90"
              disabled={remove.isPending}
              onClick={(e) => {
                e.preventDefault();
                remove.mutate();
              }}
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
