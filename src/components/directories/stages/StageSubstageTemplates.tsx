import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { showError } from "@/lib/format";
import { emptyToNull, Field } from "../common";
import {
  SUBSTAGE_TEMPLATES_KEY,
  toIntOrNull,
  useRoles,
  useSubstageTemplates,
  type SubstageTemplate,
} from "./data";

const NONE = "__none";
const DAY_FIELDS = [
  ["duration_days", "Срок подэтапа, дней"],
  ["response_days", "Дней на ответ"],
  ["remind_days", "Напомнить за, дней"],
] as const;
const DOC_FIELDS = [
  ["outgoing_doc", "Исходящий документ"],
  ["expected_doc", "Ожидаемый документ"],
] as const;

const EMPTY_DRAFT = {
  name: "",
  description: "",
  executor_role: NONE,
  confirmer_role: NONE,
  duration_days: "",
  response_days: "",
  remind_days: "",
  outgoing_doc: "",
  expected_doc: "",
};
type Draft = typeof EMPTY_DRAFT & { id?: string };

function draftFrom(item: SubstageTemplate): Draft {
  return {
    id: item.id,
    name: item.name,
    description: item.description ?? "",
    executor_role: item.executor_role ?? NONE,
    confirmer_role: item.confirmer_role ?? NONE,
    duration_days: item.duration_days?.toString() ?? "",
    response_days: item.response_days?.toString() ?? "",
    remind_days: item.remind_days?.toString() ?? "",
    outgoing_doc: item.outgoing_doc ?? "",
    expected_doc: item.expected_doc ?? "",
  };
}

export function StageSubstageTemplates({ templateId }: { templateId: string }) {
  const qc = useQueryClient();
  const templates = useSubstageTemplates(templateId);
  const { data: roles = [] } = useRoles();
  const [draft, setDraft] = useState<Draft | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: SUBSTAGE_TEMPLATES_KEY });

  const save = useMutation({
    mutationFn: async (item: Draft) => {
      const name = item.name.trim();
      if (!name) throw new Error("Укажите название подэтапа");
      const duration = toIntOrNull(item.duration_days);
      const response = toIntOrNull(item.response_days);
      const remind = toIntOrNull(item.remind_days);
      if (duration === "bad" || response === "bad" || remind === "bad") {
        throw new Error("Укажите целое число дней от 0");
      }
      const fields = {
        name,
        description: emptyToNull(item.description),
        executor_role: item.executor_role === NONE ? null : item.executor_role,
        confirmer_role: item.confirmer_role === NONE ? null : item.confirmer_role,
        duration_days: duration,
        response_days: response,
        remind_days: remind,
        outgoing_doc: emptyToNull(item.outgoing_doc),
        expected_doc: emptyToNull(item.expected_doc),
      };
      const { error } = item.id
        ? await supabase
            .from("stage_substage_templates")
            .update(fields)
            .eq("id", item.id)
            .is("deleted_at", null)
        : await supabase
            .from("stage_substage_templates")
            .insert({ ...fields, parent_template_id: templateId });
      if (error) throw error;
    },
    onSuccess: async () => {
      await refresh();
      setDraft(null);
      toast.success("Подэтап сохранён");
    },
    onError: showError,
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("stage_substage_templates")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Шаблон подэтапа удалён");
    },
    onError: showError,
  });

  return (
    <section className="space-y-4 rounded-md border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Эти подэтапы добавляются при добавлении этапа в объект.
        </p>
        <Button size="sm" onClick={() => setDraft(EMPTY_DRAFT)}>
          <Plus className="size-4" /> Добавить подэтап
        </Button>
      </div>
      {templates.isPending ? (
        <p className="text-sm text-muted-foreground">Загрузка…</p>
      ) : templates.isError ? (
        <Button variant="outline" size="sm" onClick={() => void templates.refetch()}>
          Повторить загрузку
        </Button>
      ) : templates.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">Пока нет подэтапов</p>
      ) : (
        <ul className="divide-y divide-border">
          {templates.data.map((item) => (
            <li key={item.id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium">{item.name}</p>
                {item.description && (
                  <p className="whitespace-pre-line break-words text-xs text-muted-foreground">
                    {item.description}
                  </p>
                )}
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={`Редактировать «${item.name}»`}
                onClick={() => setDraft(draftFrom(item))}
              >
                <Pencil className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-8 hover:text-destructive"
                aria-label={`Удалить «${item.name}»`}
                disabled={remove.isPending}
                onClick={() => {
                  if (window.confirm(`Удалить шаблон подэтапа «${item.name}» из справочника?`)) {
                    remove.mutate(item.id);
                  }
                }}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={draft !== null}
        onOpenChange={(open) => {
          if (!open && !save.isPending) setDraft(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Редактировать подэтап" : "Новый подэтап"}</DialogTitle>
          </DialogHeader>
          {draft && (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (!save.isPending) save.mutate(draft);
              }}
            >
              <Field label="Название" required>
                <Input
                  aria-label="Название"
                  required
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </Field>
              <Field label="Описание">
                <Textarea
                  aria-label="Описание"
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                {(
                  [
                    ["executor_role", "Роль исполнителя", "Не назначать"],
                    ["confirmer_role", "Роль согласующего", "Как у этапа"],
                  ] as const
                ).map(([key, label, emptyLabel]) => (
                  <Field key={key} label={label}>
                    <Select
                      value={draft[key]}
                      onValueChange={(value) => setDraft({ ...draft, [key]: value })}
                    >
                      <SelectTrigger aria-label={label}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>{emptyLabel}</SelectItem>
                        {roles.map((role) => (
                          <SelectItem key={role.code} value={role.code}>
                            {role.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                ))}
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                {DAY_FIELDS.map(([key, label]) => (
                  <Field key={key} label={label}>
                    <Input
                      aria-label={label}
                      inputMode="numeric"
                      value={draft[key]}
                      onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                    />
                  </Field>
                ))}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {DOC_FIELDS.map(([key, label]) => (
                  <Field key={key} label={label}>
                    <Input
                      aria-label={label}
                      value={draft[key]}
                      onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                    />
                  </Field>
                ))}
              </div>
              <DialogFooter>
                <Button type="submit" disabled={save.isPending || !draft.name.trim()}>
                  {save.isPending ? "Сохраняем…" : "Сохранить"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
