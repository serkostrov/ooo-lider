import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { showError } from "@/lib/format";
import { useProfile } from "@/lib/profile";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useSubstageTemplates } from "@/components/directories/stages/data";
import { Field } from "@/components/directories/common";
import { ReorderModeButton } from "@/components/directories/ReorderModeButton";
import { Reorderable } from "@/components/directories/stages/Reorderable";
import { cn } from "@/lib/utils";
import { StatusBadge, useObjectStages, useRefreshStages, type ObjectStage } from "../data";

const MANUAL = "manual";

type SubstageDraft = { id?: string; templateId: string; name: string; description: string };

/** Блок подэтапов на карточке родительского этапа. */
export function StageSubstages({
  objectId,
  parent,
}: {
  objectId: string;
  parent: ObjectStage;
}) {
  const { is_admin } = useProfile();
  const refresh = useRefreshStages();
  const qc = useQueryClient();
  const sourcesKey = ["object-substage-sources", parent.id] as const;
  const parentTemplateId = is_admin && !parent.parent_id ? parent.template_id : null;
  const templates = useSubstageTemplates(parentTemplateId);
  const sources = useQuery({
    queryKey: sourcesKey,
    enabled: parentTemplateId !== null,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("object_stages")
        .select("substage_template_id, deleted_at")
        .eq("parent_id", parent.id)
        .not("substage_template_id", "is", null);
      if (error) throw error;
      return data;
    },
  });
  const availableTemplates = sources.data
    ? (templates.data ?? []).filter((template) => !sources.data.some(
        (stage) => stage.substage_template_id === template.id && !stage.deleted_at,
      ))
    : [];
  const refreshSubstages = async (stageId = parent.id) => {
    refresh(objectId, stageId);
    await qc.invalidateQueries({ queryKey: sourcesKey });
  };
  const { data: stages = [] } = useObjectStages(objectId);
  const children = stages.filter((s) => s.parent_id === parent.id);
  const openChildren = children.filter((s) => !s.is_closed);
  const closedChildren = children.filter((s) => s.is_closed);
  const [draft, setDraft] = useState<SubstageDraft | null>(null);
  const [reordering, setReordering] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const save = useMutation({
    mutationFn: async (item: SubstageDraft) => {
      if (!item.id && item.templateId !== MANUAL) {
        const { error } = await supabase.rpc("add_object_substage_from_template", {
          p_parent_id: parent.id,
          p_template_id: item.templateId,
        });
        if (error) throw error;
        return;
      }

      const name = item.name.trim();
      if (!name) throw new Error("Укажите название");
      const description = item.description.trim();
      const { error } = item.id
        ? await supabase.from("object_stages").update({ name, description: description || null })
            .eq("id", item.id).eq("parent_id", parent.id).is("deleted_at", null)
        : await supabase.rpc("add_object_substage", {
            p_parent_id: parent.id,
            p_name: name,
            ...(description ? { p_description: description } : {}),
          });
      if (error) throw error;
    },
    onSuccess: async (_, item) => {
      setDraft(null);
      toast.success(item.id ? "Подэтап сохранён" : "Подэтап добавлен");
      await refreshSubstages(item.id);
    },
    onError: showError,
  });

  const reorder = useMutation({
    mutationFn: async (orderedIds: string[]) => {
      const { error } = await supabase.rpc("reorder_object_stages", {
        p_object_id: objectId,
        p_ordered_ids: orderedIds,
      });
      if (error) throw error;
    },
    onSuccess: () => refresh(objectId, parent.id),
    onError: showError,
  });

  const remove = useMutation({
    mutationFn: async (stageId: string) => {
      const { error } = await supabase.rpc("delete_object_stage", { p_stage_id: stageId });
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success("Подэтап удалён");
      await refreshSubstages();
    },
    onError: showError,
  });

  if (parent.parent_id) return null;

  const restoring = sources.data?.some(
    (source) => source.substage_template_id === draft?.templateId && source.deleted_at,
  );

  const renderRow = (s: ObjectStage) => (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3 text-sm">
      <Link
        to="/objects/$id/stages/$stageId"
        params={{ id: objectId, stageId: s.id }}
        className="w-12 shrink-0 font-semibold tabular-nums text-muted-foreground hover:text-primary"
      >
        {s.code}
      </Link>
      <Link
        to="/objects/$id/stages/$stageId"
        params={{ id: objectId, stageId: s.id }}
        className="min-w-0 flex-1 truncate font-medium hover:underline"
      >
        {s.name}
      </Link>
      <StatusBadge name={s.status_name} color={s.status_color} />
      {is_admin && !reordering && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8 text-muted-foreground"
          aria-label={`Редактировать «${s.name}»`}
          onClick={() => setDraft({
            id: s.id,
            templateId: MANUAL,
            name: s.name,
            description: s.description ?? "",
          })}
        >
          <Pencil className="size-3.5" />
        </Button>
      )}
      {is_admin && !reordering && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8 text-muted-foreground hover:text-destructive"
          disabled={remove.isPending}
          title="Удалить подэтап"
          onClick={(e) => {
            e.stopPropagation();
            if (
              !window.confirm(
                s.conditions_total > 0 || s.status_code !== "not_started"
                  ? `Удалить подэтап ${s.code} «${s.name}»? Если есть заявки — удаление будет запрещено.`
                  : `Удалить подэтап ${s.code} «${s.name}»?`,
              )
            ) {
              return;
            }
            remove.mutate(s.id);
          }}
        >
          <Trash2 className="size-3.5" />
        </Button>
      )}
    </div>
  );

  return (
    <section className="space-y-3 rounded-md border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={cn(
            "inline-flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm font-semibold",
            children.length > 0 ? "hover:text-primary" : "cursor-default",
          )}
          disabled={children.length === 0}
          aria-expanded={children.length > 0 ? !collapsed : undefined}
          onClick={() => children.length > 0 && setCollapsed((v) => !v)}
        >
          {children.length > 0 ? (
            collapsed ? <ChevronRight className="size-4 shrink-0" /> : <ChevronDown className="size-4 shrink-0" />
          ) : null}
          <span>Подэтапы</span>
          {children.length > 0 ? (
            <span className="font-normal tabular-nums text-muted-foreground">
              {collapsed ? `(${children.length})` : children.length}
            </span>
          ) : null}
        </button>
        {is_admin && (
          <div className="flex shrink-0 items-center gap-2">
            {children.length > 1 && !collapsed && (
              <ReorderModeButton
                active={reordering}
                onChange={setReordering}
                disabled={reorder.isPending}
              />
            )}
            <Button type="button" size="icon" className="size-8" onClick={() => setDraft({ templateId: MANUAL, name: "", description: "" })}
              aria-label="Добавить подэтап" title="Добавить подэтап">
              <Plus className="size-4" />
            </Button>
          </div>
        )}
      </div>
      {!collapsed ? (
        <p className="text-xs text-muted-foreground">
          {reordering
            ? "Перетащите подэтапы за ручку — меняется только порядок. Номера не трогаем."
            : `Новый подэтап получает свободный номер вида ${parent.code}.N. Ручной номер сдвигает остальные; порядок — перетаскиванием.`}
        </p>
      ) : null}

      {children.length === 0 ? (
        <p className="text-sm text-muted-foreground">Пока нет подэтапов</p>
      ) : collapsed ? null : is_admin && reordering ? (
        <Reorderable
          items={children}
          disabled={reorder.isPending}
          onMove={(ids) => reorder.mutate(ids)}
          render={renderRow}
        />
      ) : (
        <>
          {openChildren.length > 0 && (
            <Reorderable
              items={openChildren}
              disabled
              onMove={reorder.mutate}
              render={renderRow}
            />
          )}
          {closedChildren.length > 0 && (
            <Collapsible key={parent.id} className="rounded-md border border-border">
              <CollapsibleTrigger className="group flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-muted-foreground hover:bg-muted/40 hover:text-foreground">
                <ChevronRight className="size-4 shrink-0 group-data-[state=open]:rotate-90" />
                Закрытые
                <span className="tabular-nums">{closedChildren.length}</span>
              </CollapsibleTrigger>
              <CollapsibleContent className="border-t border-border">
                <Reorderable
                  items={closedChildren}
                  disabled
                  onMove={reorder.mutate}
                  render={renderRow}
                  className="rounded-none border-0"
                />
              </CollapsibleContent>
            </Collapsible>
          )}
        </>
      )}

      <Dialog open={draft !== null} onOpenChange={(open) => {
        if (!open && !save.isPending) setDraft(null);
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Редактировать подэтап" : "Добавить подэтап"}</DialogTitle>
          </DialogHeader>
          {draft && (
            <form className="space-y-4" onSubmit={(event) => {
              event.preventDefault();
              if (!save.isPending) save.mutate(draft);
            }}>
              {!draft.id && availableTemplates.length > 0 && (
                <Field label="Шаблон">
                  <Select
                    value={draft.templateId}
                    onValueChange={(templateId) => setDraft({ ...draft, templateId })}
                    disabled={save.isPending}
                  >
                    <SelectTrigger aria-label="Шаблон подэтапа">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={MANUAL}>Создать вручную</SelectItem>
                      {availableTemplates.map((template) => {
                        const removed = sources.data?.some((source) => source.substage_template_id === template.id);
                        return (
                          <SelectItem key={template.id} value={template.id}>
                            {removed ? "Восстановить: " : ""}{template.name}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </Field>
              )}
              {!draft.id && (templates.isError || sources.isError) && (
                <Button type="button" variant="outline" size="sm" onClick={() => {
                  void templates.refetch();
                  void sources.refetch();
                }}>
                  Повторить загрузку шаблонов
                </Button>
              )}
              {draft.templateId === MANUAL && (
                <>
                  <Field label="Название" required>
                    <Input aria-label="Название" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                  </Field>
                  <Field label="Описание">
                    <Textarea aria-label="Описание" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
                  </Field>
                </>
              )}
              <DialogFooter>
                <Button type="submit" disabled={save.isPending || (draft.templateId === MANUAL && !draft.name.trim())}>
                  {save.isPending ? "Сохраняем…" : draft.id ? "Сохранить" : restoring ? "Восстановить" : "Добавить"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
