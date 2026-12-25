import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Archive, ArchiveRestore, ArrowLeft, ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useProfile } from "@/lib/profile";
import { showError } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { tabsListClass, tabTriggerClass, thLabelClass } from "@/lib/ui";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { OBJECTS_KEY, useActiveProfiles, type ProfileShort } from "@/components/objects/data";
import { ObjectCardFields, draftToPayload, validateDraft, type ObjectDraft } from "@/components/objects/ObjectCardFields";
import { MembersPicker } from "@/components/objects/MembersPicker";
import { StagesPicker, useAvailableTemplates } from "@/components/objects/StagesPicker";
import { NumbersModeButton, ReorderModeButton } from "@/components/directories/ReorderModeButton";
import { Reorderable } from "@/components/directories/stages/Reorderable";
import { StatusBadge, useObjectStages, useRefreshStages, type ObjectStage } from "@/components/stages/data";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/objects_/$id_/edit")({
  component: EditObjectPage,
  head: () => ({ meta: [{ title: "Редактирование объекта — Лидер" }] }),
});


function EditObjectPage() {
  const { id } = Route.useParams();
  const { is_admin } = useProfile();
  const { data: obj, isLoading } = useQuery({
    queryKey: ["object-raw", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("objects")
        .select(
          "id, name, address, customer_id, object_type, contract_start, contract_end, actual_work_start, responsible_id, status, notes, curator_contact_id, technadzor_contact_id, technadzor_ehz_contact_id, project_number, utn_number, utn_date",
        )
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const back = (
    <Link to="/objects/$id" params={{ id }} className="mb-4 inline-flex items-center gap-2 text-sm text-primary hover:underline">
      <ArrowLeft className="size-4" /> К объекту
    </Link>
  );

  if (isLoading) return <div className="text-base text-muted-foreground">Загрузка…</div>;
  if (!obj || !is_admin) {
    return (
      <div>
        {back}
        <p className="py-10 text-base text-muted-foreground">
          {obj ? "Редактировать объект может только администратор или руководитель" : "Объект не найден"}
        </p>
      </div>
    );
  }

  const draft: ObjectDraft = {
    name: obj.name,
    address: obj.address ?? "",
    customer_id: obj.customer_id ?? "",
    object_type: obj.object_type,
    contract_start: obj.contract_start ?? "",
    contract_end: obj.contract_end ?? "",
    actual_work_start: obj.actual_work_start ?? "",
    responsible_id: obj.responsible_id ?? "",
    curator_contact_id: obj.curator_contact_id ?? "",
    technadzor_contact_id: obj.technadzor_contact_id ?? "",
    technadzor_ehz_contact_id: obj.technadzor_ehz_contact_id ?? "",
    project_number: obj.project_number ?? "",
    utn_number: obj.utn_number ?? "",
    utn_date: obj.utn_date ?? "",
    status: obj.status as ObjectDraft["status"],
    notes: obj.notes ?? "",
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="shrink-0 space-y-4 pb-2">
        {back}
        <h1 className="text-xl font-bold">{obj.name}</h1>
      </div>
      <Tabs defaultValue="card" className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <TabsList className={cn(tabsListClass, "mb-0 shrink-0")}>
          <TabsTrigger value="card" className={tabTriggerClass}>Карточка</TabsTrigger>
          <TabsTrigger value="members" className={tabTriggerClass}>Участники</TabsTrigger>
          <TabsTrigger value="stages" className={tabTriggerClass}>Этапы</TabsTrigger>
        </TabsList>
        <TabsContent
          value="card"
          className="mt-3 min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain pb-6 outline-none data-[state=inactive]:hidden"
        >
          <CardTab id={id} name={obj.name} initial={draft} />
        </TabsContent>
        <TabsContent
          value="members"
          className="mt-3 min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain pb-6 outline-none data-[state=inactive]:hidden"
        >
          <MembersTab id={id} />
        </TabsContent>
        <TabsContent
          value="stages"
          className="mt-3 flex min-h-0 flex-1 flex-col overflow-hidden outline-none data-[state=inactive]:hidden"
        >
          <StagesTab id={id} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function useInvalidateObject(id: string) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: OBJECTS_KEY });
    qc.invalidateQueries({ queryKey: ["object-raw", id] });
    qc.invalidateQueries({ queryKey: ["object-stages", id] });
    qc.invalidateQueries({ queryKey: ["object-members", id] });
  };
}

function CardTab({ id, name, initial }: { id: string; name: string; initial: ObjectDraft }) {
  const [draft, setDraft] = useState(initial);
  const invalidate = useInvalidateObject(id);

  const save = useMutation({
    mutationFn: async (override?: Partial<ObjectDraft>) => {
      const d = { ...draft, ...override };
      const err = validateDraft(d);
      if (err) throw new Error(err);
      const payload = draftToPayload(d);
      const { error } = await supabase
        .from("objects")
        .update({
          ...payload,
          completed_at: payload.status === "completed" ? new Date().toISOString() : null,
        })
        .eq("id", id);
      if (error) throw error;
      return d;
    },
    onSuccess: (d) => {
      setDraft(d);
      toast.success(d.status === "completed" && initial.status !== "completed" ? "Объект перенесён в архив" : "Сохранено");
      invalidate();
    },
    onError: showError,
  });

  const archived = draft.status === "completed";

  return (
    <div className="space-y-5">
      <ObjectCardFields value={draft} onChange={setDraft} showStatus />
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => save.mutate(undefined)} disabled={save.isPending} className="h-9 px-5 text-sm">
          {save.isPending ? "Сохранение…" : "Сохранить"}
        </Button>
        {archived ? (
          <Button
            variant="outline"
            onClick={() => save.mutate({ status: "in_work" })}
            disabled={save.isPending}
            className="h-9 gap-1.5 px-3 text-sm"
          >
            <ArchiveRestore className="size-4" />
            Вернуть из архива
          </Button>
        ) : (
          <Button
            variant="outline"
            onClick={() => save.mutate({ status: "completed" })}
            disabled={save.isPending}
            className="h-9 gap-1.5 px-3 text-sm"
          >
            <Archive className="size-4" />
            В архив
          </Button>
        )}
        <div className="ml-auto">
          <DeleteObjectButton id={id} name={name} disabled={save.isPending} />
        </div>
      </div>
    </div>
  );
}

/** Мягкое удаление объекта только после подтверждения в диалоге. */
function DeleteObjectButton({ id, name, disabled }: { id: string; name: string; disabled?: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const m = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase
        .from("objects")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", id)
        .is("deleted_at", null)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Не удалось удалить объект");
    },
    onSuccess: () => {
      toast.success("Объект удалён");
      qc.invalidateQueries({ queryKey: OBJECTS_KEY });
      qc.invalidateQueries({ queryKey: ["object-raw", id] });
      setOpen(false);
      void navigate({ to: "/objects" });
    },
    onError: showError,
  });

  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => setOpen(true)}
        disabled={disabled || m.isPending}
        className="h-9 gap-1.5 px-3 text-sm text-destructive hover:bg-destructive/10 hover:text-destructive"
      >
        <Trash2 className="size-4" />
        Удалить
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base">Удалить объект?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              «{name}» исчезнет из списка и станет недоступен. Для завершения работ лучше перенести объект в архив.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-9 text-sm">Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="h-9 bg-destructive text-sm text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                m.mutate();
              }}
              disabled={m.isPending}
            >
              {m.isPending ? "Удаление…" : "Удалить"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function MembersTab({ id }: { id: string }) {
  const invalidate = useInvalidateObject(id);
  const { data: members = [], isLoading } = useQuery({
    queryKey: ["object-members", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("object_members").select("profile_id").eq("object_id", id);
      if (error) throw error;
      return (data ?? []).map((r) => r.profile_id as string);
    },
  });
  const toggle = useMutation({
    mutationFn: async ({ profileId, on }: { profileId: string; on: boolean }) => {
      const { error } = on
        ? await supabase.from("object_members").insert({ object_id: id, profile_id: profileId })
        : await supabase.from("object_members").delete().eq("object_id", id).eq("profile_id", profileId);
      if (error) throw error;
    },
    onSuccess: invalidate,
    onError: showError,
  });
  if (isLoading) return null;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Изменения сохраняются сразу. Участник видит объект, его этапы и заявки.
      </p>
      <MembersPicker
        value={members}
        disabled={toggle.isPending}
        onToggle={(profileId, on) => toggle.mutate({ profileId, on })}
      />
    </div>
  );
}

function StagesTab({ id }: { id: string }) {
  const invalidate = useInvalidateObject(id);
  const refreshStages = useRefreshStages();
  const [stageToDelete, setStageToDelete] = useState<ObjectStage | null>(null);
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [reordering, setReordering] = useState(false);
  const [editingNumbers, setEditingNumbers] = useState(false);
  const { data: stages = [], isLoading } = useObjectStages(id);
  const { templates } = useAvailableTemplates();
  const { data: memberIds = [] } = useQuery({
    queryKey: ["object-members", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("object_members").select("profile_id").eq("object_id", id);
      if (error) throw error;
      return (data ?? []).map((r) => r.profile_id as string);
    },
  });
  const { data: profiles = [] } = useActiveProfiles();
  const memberProfiles: ProfileShort[] = profiles.filter((p) => memberIds.includes(p.id));

  const tops = stages.filter((s) => !s.parent_id);
  const childrenOf = (parentId: string) => stages.filter((s) => s.parent_id === parentId);
  /** Сколько раз шаблон уже на объекте. Сначала по template_id, иначе по имени (после пересева справочника id могут разъехаться). */
  const onObjectCounts = (() => {
    const templateIds = new Set(templates.map((t) => t.id));
    const byName = new Map(templates.map((t) => [t.name.trim().toLowerCase(), t.id]));
    const acc: Record<string, number> = {};
    for (const s of stages) {
      let tid: string | null = null;
      if (s.template_id && templateIds.has(s.template_id)) tid = s.template_id;
      else {
        const key = s.name.trim().toLowerCase();
        tid = byName.get(key) ?? null;
      }
      if (!tid) continue;
      acc[tid] = (acc[tid] ?? 0) + 1;
    }
    return acc;
  })();

  const exclude = useMutation({
    mutationFn: async ({ stageId, excluded }: { stageId: string; excluded: boolean }) => {
      const { error } = await supabase.rpc("stage_set_excluded", { p_stage_id: stageId, p_excluded: excluded });
      if (error) throw error;
      return excluded;
    },
    onSuccess: (excluded) => {
      toast.success(excluded ? "Этап исключён из работы" : "Этап возвращён в работу");
      invalidate();
    },
    onError: showError,
  });

  const remove = useMutation({
    mutationFn: async (stage: ObjectStage) => {
      const { error } = await supabase.rpc("delete_object_stage", { p_stage_id: stage.id });
      if (error) throw error;
    },
    onSuccess: (_, stage) => {
      setStageToDelete(null);
      toast.success(stage.parent_id ? "Подэтап удалён" : "Этап удалён");
      refreshStages(id, stage.id);
    },
    onError: showError,
  });

  const reorder = useMutation({
    mutationFn: async (orderedIds: string[]) => {
      const { error } = await supabase.rpc("reorder_object_stages", {
        p_object_id: id,
        p_ordered_ids: orderedIds,
      });
      if (error) throw error;
    },
    onSuccess: invalidate,
    onError: showError,
  });

  const add = useMutation({
    mutationFn: async () => {
      if (picked.length === 0) throw new Error("Отметьте хотя бы один этап");
      const { data, error } = await supabase.rpc("add_object_stages", { p_object_id: id, p_template_ids: picked });
      if (error) throw error;
      return data as number;
    },
    onSuccess: (n) => {
      toast.success(`Добавлено этапов: ${n}`);
      setAdding(false);
      setPicked([]);
      invalidate();
    },
    onError: showError,
  });

  if (isLoading) return null;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          {reordering
            ? "Перетащите этапы за ручку — меняется только порядок, номера остаются как заданы."
            : editingNumbers
              ? "Введите номер — этап встанет на это место, остальные сдвинутся."
              : "Тот же этап из справочника можно добавить повторно. Исключённый не учитывается в готовности."}
        </p>
        <div className="flex shrink-0 items-center gap-2">
          {tops.length > 0 && (
            <NumbersModeButton
              active={editingNumbers}
              disabled={reorder.isPending}
              onChange={(on) => {
                setEditingNumbers(on);
                if (on) setReordering(false);
              }}
            />
          )}
          {tops.length > 1 && (
            <ReorderModeButton
              active={reordering}
              disabled={reorder.isPending}
              onChange={(on) => {
                setReordering(on);
                if (on) setEditingNumbers(false);
              }}
            />
          )}
          <Button
            onClick={() => {
              setPicked([]);
              setAdding(true);
            }}
            size="icon"
            title="Добавить этапы из справочника"
            aria-label="Добавить этапы из справочника"
          >
            <Plus className="size-4" />
          </Button>
        </div>
      </div>

      {tops.length === 0 ? (
        <p className="rounded-md border border-border bg-card p-4 text-sm text-muted-foreground">Этапов нет</p>
      ) : (
        <Reorderable
          className="h-auto min-h-0 flex-1 basis-0 overflow-y-auto overscroll-contain"
          items={tops}
          disabled={!reordering || reorder.isPending}
          onMove={(ids) => reorder.mutate(ids)}
          header={
            <>
              <span className={cn(thLabelClass, "w-14 shrink-0")}>N</span>
              <span className={cn(thLabelClass, "min-w-0 flex-1")}>Этап</span>
              <span className={cn(thLabelClass, "hidden w-40 shrink-0 sm:block")}>Исполнитель</span>
              <span className={cn(thLabelClass, "hidden w-40 shrink-0 md:block")}>Адресат</span>
              <span className={cn(thLabelClass, "w-[7.5rem] shrink-0")}>Статус</span>
              <span className="w-[7.75rem] shrink-0" aria-hidden />
            </>
          }
          render={(s) => (
            <StageEditRow
              s={s}
              substages={childrenOf(s.id)}
              excludePending={exclude.isPending}
              onExclude={(stage) => exclude.mutate({ stageId: stage.id, excluded: !stage.is_excluded })}
              onDelete={setStageToDelete}
              onReorderChildren={(ids) => reorder.mutate(ids)}
              reordering={reordering}
              reorderPending={reorder.isPending}
              editingNumbers={editingNumbers}
            />
          )}
        />
      )}

      <AlertDialog
        open={stageToDelete !== null}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setStageToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{stageToDelete?.parent_id ? "Удалить подэтап?" : "Удалить этап?"}</AlertDialogTitle>
            <AlertDialogDescription>
              «{stageToDelete?.name}» будет удалён из объекта.
              {stageToDelete && childrenOf(stageToDelete.id).length > 0 && " Его подэтапы тоже будут удалены."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={remove.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (stageToDelete) remove.mutate(stageToDelete);
              }}
            >
              {remove.isPending ? "Удаление…" : "Удалить"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
          <DialogHeader className="shrink-0 space-y-1.5 border-b border-border px-6 py-4 pr-12 text-left">
            <DialogTitle className="text-lg">Добавить этапы из справочника</DialogTitle>
            <DialogDescription>
              Можно добавить тот же этап повторно — на объекте будет ещё одна копия. Потом задайте номера
              (например 24.1 / 24.2) и при необходимости переименуйте.
            </DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-6 py-4">
            <StagesPicker
              templates={templates}
              selected={picked}
              onChange={setPicked}
              members={memberProfiles}
              onObjectCounts={onObjectCounts}
            />
          </div>
          <DialogFooter className="shrink-0 gap-2 border-t border-border bg-muted/20 px-6 py-3 sm:justify-between">
            <p className="hidden text-xs text-muted-foreground sm:block">
              {picked.length === 0
                ? "Отметьте этапы галочками"
                : `К добавлению: ${picked.length}`}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setAdding(false)} className="h-9 text-sm">
                Отмена
              </Button>
              <Button
                onClick={() => add.mutate()}
                disabled={add.isPending || picked.length === 0}
                className="h-9 px-4 text-sm"
              >
                {add.isPending ? "Добавление…" : `Добавить (${picked.length})`}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function stagePerson(s: ObjectStage, kind: "executor" | "confirmer") {
  if (kind === "executor") {
    return s.executor_name?.trim() || null;
  }
  return s.confirmer_name?.trim() || s.confirmer_role_name?.trim() || null;
}

function StagePeopleCells({ s }: { s: ObjectStage }) {
  const executor = stagePerson(s, "executor");
  const confirmer = stagePerson(s, "confirmer");
  return (
    <>
      <span
        className="hidden w-40 shrink-0 truncate text-muted-foreground sm:block"
        title={executor ?? undefined}
      >
        {executor ?? "—"}
      </span>
      <span
        className="hidden w-40 shrink-0 truncate text-muted-foreground md:block"
        title={confirmer ?? undefined}
      >
        {confirmer ?? "—"}
      </span>
    </>
  );
}

function StageCodeInline({
  stageId,
  code,
  editable,
  className,
}: {
  stageId: string;
  code: string;
  editable: boolean;
  className?: string;
}) {
  const qc = useQueryClient();
  const [value, setValue] = useState(code);
  useEffect(() => {
    setValue(code);
  }, [code]);

  const save = useMutation({
    mutationFn: async (next: string) => {
      const trimmed = next.trim().replace(",", ".");
      if (!trimmed) throw new Error("Укажите номер");
      if (trimmed === code.trim()) return;
      const { error } = await supabase.rpc("set_object_stage_code", {
        p_stage_id: stageId,
        p_code: trimmed,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Номер обновлён");
      void qc.invalidateQueries({ queryKey: ["object-stages"] });
    },
    onError: (e) => {
      setValue(code);
      showError(e);
    },
  });

  const commit = () => {
    if (!editable || save.isPending) return;
    const trimmed = value.trim().replace(",", ".");
    if (!trimmed) {
      setValue(code);
      return;
    }
    if (trimmed === code.trim()) {
      setValue(code);
      return;
    }
    setValue(trimmed);
    save.mutate(trimmed);
  };

  if (!editable) {
    return (
      <span
        className={cn(
          "inline-flex h-8 w-14 shrink-0 items-center justify-center text-sm font-semibold tabular-nums",
          className,
        )}
        title={`Номер этапа ${code}`}
      >
        {code}
      </span>
    );
  }

  return (
    <Input
      value={value}
      disabled={save.isPending}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          (e.target as HTMLInputElement).blur();
        }
        if (e.key === "Escape") {
          e.preventDefault();
          setValue(code);
          (e.target as HTMLInputElement).blur();
        }
      }}
      inputMode="decimal"
      className={cn(
        "h-8 w-14 shrink-0 px-1.5 text-center text-sm font-semibold tabular-nums",
        className,
      )}
      title="Номер этапа (можно 1.1)"
      aria-label="Номер этапа"
    />
  );
}

function StageEditRow({
  s,
  substages,
  excludePending,
  onExclude,
  onDelete,
  onReorderChildren,
  reordering,
  reorderPending,
  editingNumbers,
}: {
  s: ObjectStage;
  substages: ObjectStage[];
  excludePending: boolean;
  onExclude: (stage: ObjectStage) => void;
  onDelete: (stage: ObjectStage) => void;
  onReorderChildren: (ids: string[]) => void;
  reordering: boolean;
  reorderPending: boolean;
  editingNumbers: boolean;
}) {
  const codeEditable = editingNumbers && !reordering && !excludePending;
  const [collapsed, setCollapsed] = useState(false);
  const actionsDisabled = excludePending || reordering || editingNumbers;
  const renderActions = (stage: ObjectStage) => (
    <div className="flex shrink-0 items-center gap-1">
      <Button
        variant="outline"
        className="h-8 w-[5.5rem] text-sm"
        disabled={actionsDisabled}
        onClick={(event) => {
          event.stopPropagation();
          onExclude(stage);
        }}
      >
        {stage.is_excluded ? "Вернуть" : "Исключить"}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="size-8 text-destructive hover:text-destructive"
        disabled={actionsDisabled}
        title="Удалить из объекта"
        aria-label={`Удалить «${stage.name}» из объекта`}
        onClick={(event) => {
          event.stopPropagation();
          onDelete(stage);
        }}
      >
        <Trash2 className="size-4" />
      </Button>
    </div>
  );
  return (
    <div className="min-w-0 flex-1 space-y-2 py-1">
      <div className={`flex min-w-0 items-center gap-3 text-sm ${s.is_excluded ? "opacity-70" : ""}`}>
        {substages.length > 0 ? (
          <button
            type="button"
            className="inline-flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
            title={collapsed ? "Развернуть подэтапы" : "Свернуть подэтапы"}
            aria-expanded={!collapsed}
            onClick={(e) => {
              e.stopPropagation();
              setCollapsed((v) => !v);
            }}
          >
            {collapsed ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
          </button>
        ) : (
          <span className="inline-block size-7 shrink-0" aria-hidden />
        )}
        <StageCodeInline stageId={s.id} code={s.code || String(s.number)} editable={codeEditable} />
        <span className={`min-w-0 flex-1 truncate ${s.is_excluded ? "text-muted-foreground line-through" : ""}`} title={s.name}>
          {s.name}
          {substages.length > 0 && collapsed ? (
            <span className="ml-1.5 font-normal tabular-nums text-muted-foreground">+{substages.length}</span>
          ) : null}
        </span>
        <StagePeopleCells s={s} />
        <span className="flex w-[7.5rem] shrink-0 items-center">
          {!s.is_excluded ? <StatusBadge name={s.status_name} color={s.status_color} /> : null}
        </span>
        {renderActions(s)}
      </div>
      {substages.length > 0 && !collapsed && (
        <div className="ml-6 border-l border-border/70 pl-3">
          <Reorderable
            items={substages}
            disabled={!reordering || reorderPending}
            onMove={onReorderChildren}
            render={(child) => (
              <div
                className={`flex min-w-0 flex-1 items-center gap-3 py-1 text-sm ${child.is_excluded ? "opacity-70" : ""}`}
              >
                <StageCodeInline
                  stageId={child.id}
                  code={child.code || String(child.number)}
                  editable={codeEditable}
                  className="text-muted-foreground"
                />
                <span
                  className={`min-w-0 flex-1 truncate ${child.is_excluded ? "text-muted-foreground line-through" : ""}`}
                  title={child.name}
                >
                  {child.name}
                </span>
                <StagePeopleCells s={child} />
                <span className="flex w-[7.5rem] shrink-0 items-center">
                  {!child.is_excluded ? (
                    <StatusBadge name={child.status_name} color={child.status_color} />
                  ) : null}
                </span>
                {renderActions(child)}
              </div>
            )}
          />
        </div>
      )}
    </div>
  );
}
