import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, ClipboardPen, Pencil } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { showError } from "@/lib/format";
import { listFiles } from "@/lib/files";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/directories/common";
import {
  isScenarioFieldOwner,
  nextRequestStatus,
  requiredFieldIdsForTransition,
  scenarioRoleForTransition,
  useRequestFields,
  useRequestTypeScenario,
  type RequestField,
} from "@/components/directories/request-types/data";
import { useRoles } from "@/components/directories/stages/data";
import { useActiveProfiles } from "@/components/objects/data";
import { HistoryFeed } from "@/components/history/HistoryFeed";
import { FileList, UploadButton } from "@/components/stages/page/FileButtons";
import { isEmptyValue, isValidEmail, looksLikeEmailField } from "@/components/requests/FieldInput";
import {
  markRequestSeen,
  useRefreshRequests,
  type FieldValue,
  type RequestRow,
} from "@/components/requests/data";
import { RequestFieldsBlock } from "@/components/requests/card/RequestFieldsBlock";
import { RequestHeader } from "@/components/requests/card/RequestHeader";
import { RequestStatusActions, RequestStatusStepper } from "@/components/requests/card/RequestProgress";
import { RequestComments, commentsQuery } from "@/components/requests/card/RequestComments";
import { AdditionalRequestLetter } from "@/components/requests/card/AdditionalRequestLetter";
import { RequestDocPreviewButton } from "@/components/requests/card/RequestDocPreview";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { isFieldVisible } from "@/lib/request-field-visibility";
import { fieldLabelClass, fieldStackClass, panelClass, tabsListClass, tabTriggerClass } from "@/lib/ui";
import { hasRole, useProfile } from "@/lib/profile";
import {
  canDeleteRequest,
  canEditRequestFieldOwner,
  isRequestInitiatorRole,
  isRequestOfficeRole,
} from "@/lib/permissions";
import { DeleteRequestButton } from "@/components/requests/card/DeleteRequestButton";

/** Основная работа + вторичные вкладки. Старые tab=initiator|office|files → work. */
const TABS = ["work", "comments", "history"] as const;
type Tab = (typeof TABS)[number];
const LEGACY_WORK = new Set(["initiator", "office", "files"]);

export const Route = createFileRoute("/_authenticated/requests_/$requestId")({
  validateSearch: (search: Record<string, unknown>): { tab?: Tab; from?: "object" } => {
    const raw = search["tab"];
    if (typeof raw === "string" && LEGACY_WORK.has(raw)) {
      return { tab: "work", ...(search["from"] === "object" ? { from: "object" as const } : {}) };
    }
    const tab = TABS.find((t) => t === raw);
    return {
      ...(tab ? { tab } : {}),
      ...(search["from"] === "object" ? { from: "object" as const } : {}),
    };
  },
  component: RequestCard,
  head: () => ({ meta: [{ title: "Заявка — Лидер" }] }),
});

function RequestCard() {
  const { requestId } = Route.useParams();
  const { tab = "work", from } = Route.useSearch();
  const navigate = useNavigate({ from: "/requests/$requestId" });
  const me = useProfile();
  const { data: comments = [] } = useQuery(commentsQuery(requestId));
  const qc = useQueryClient();
  const refreshAll = useRefreshRequests();
  const { data: r, isLoading } = useQuery({
    queryKey: ["request", requestId],
    queryFn: async () => {
      const { data, error } = await supabase.from("v_requests").select("*").eq("id", requestId).maybeSingle();
      if (error) throw error;
      return data ? ({ ...(data as unknown as RequestRow), is_new: !!data.is_new, is_overdue: !!data.is_overdue }) : null;
    },
  });
  const { data: values = [] } = useQuery({
    queryKey: ["request", requestId, "values"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("request_field_values")
        .select("request_id, field_id, label, field_type, value")
        .eq("request_id", requestId);
      if (error) throw error;
      return (data ?? []) as FieldValue[];
    },
  });
  const filesKey = ["request", requestId, "files"];
  const { data: requestFiles } = useQuery({
    queryKey: filesKey,
    queryFn: async () => {
      const [a, b] = await Promise.all([listFiles("request_field", [requestId]), listFiles("request", [requestId])]);
      return {
        hasFieldAttachment: a.length > 0,
        files: [...a, ...b].sort((x, y) => y.created_at.localeCompare(x.created_at)),
      };
    },
  });
  const { data: fields = [] } = useRequestFields(r?.request_type_id);
  const { data: scenario = [] } = useRequestTypeScenario(r?.request_type_id);
  const { data: profiles = [] } = useActiveProfiles();

  const { data: roles = [] } = useRoles(fields.some((field) => isScenarioFieldOwner(field.filled_by)));

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [resultText, setResultText] = useState("");
  const autoEditApplied = useRef<string | null>(null);

  useEffect(() => {
    setDraft({});
    autoEditApplied.current = null;
  }, [requestId]);

  useEffect(() => {
    setResultText(r?.result_text ?? "");
  }, [r?.id, r?.result_text]);

  // Новая заявка у прораба/ПТО — сразу поля на ввод, без «Заполнить».
  useEffect(() => {
    if (!r || autoEditApplied.current === r.id) return;
    const canInit =
      isRequestInitiatorRole(me) && (r.status === "new" || r.status === "rework");
    autoEditApplied.current = r.id;
    setEditing(r.status === "new" && canInit);
  }, [r, me]);

  const refresh = () => {
    refreshAll(requestId);
    qc.invalidateQueries({ queryKey: ["request", requestId] });
    qc.invalidateQueries({ queryKey: ["request", requestId, "values"] });
    qc.invalidateQueries({ queryKey: ["request-comments", requestId] });
  };

  const seenMarked = useRef<string | null>(null);
  useEffect(() => {
    if (!r?.is_new || seenMarked.current === requestId) return;
    seenMarked.current = requestId;
    let cancelled = false;
    void (async () => {
      try {
        await markRequestSeen(requestId);
        if (cancelled) return;
        qc.setQueryData<RequestRow | null>(["request", requestId], (prev) =>
          prev ? { ...prev, is_new: false } : prev,
        );
        refreshAll(requestId);
      } catch {
        seenMarked.current = null;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [r?.is_new, requestId, qc, refreshAll]);

  if (isLoading) return <div className="text-base text-muted-foreground">Загрузка…</div>;
  if (!r) {
    return (
      <div>
        <BackLink />
        <p className="py-10 text-base text-muted-foreground">Заявка не найдена или у вас нет к ней доступа</p>
      </div>
    );
  }

  const backObjectId = from === "object" ? r.object_id : undefined;
  const files = requestFiles?.files ?? [];

  const active = fields.filter((f) => f.is_active && f.request_type_id === r.request_type_id);
  const activeIds = new Set(active.map((f) => f.id));
  const toStatus = nextRequestStatus(r.status);
  const stepRole = toStatus ? scenarioRoleForTransition(scenario, toStatus) : null;
  const requiredIds = toStatus
    ? requiredFieldIdsForTransition(scenario, active, toStatus)
    : new Set<string>();

  const statusAllowsInitiator = r.status === "new" || r.status === "rework";
  const statusAllowsOffice = r.status === "ready";
  const canEditOwner = (owner: string) => canEditRequestFieldOwner(me, owner, r.status, stepRole);
  const canEditInitiator = canEditOwner("initiator");
  const canEditOffice = canEditOwner("office");
  const showOfficeSections = isRequestOfficeRole(me);

  const fieldsByOwner = new Map<string, RequestField[]>();
  for (const field of active) {
    const group = fieldsByOwner.get(field.filled_by) ?? [];
    group.push(field);
    fieldsByOwner.set(field.filled_by, group);
  }

  const editable = active.filter((field) => canEditOwner(field.filled_by));
  const editableFields = editable.filter((field) => field.field_type !== "file");
  const canEditFiles = canEditInitiator || canEditOffice || editable.some((field) => field.field_type === "file");
  const canEditAnything = canEditFiles || editableFields.length > 0;
  const filesReadOnly = !editing || !canEditFiles;
  const saved = Object.fromEntries(values.map((value) => [value.field_id, value.value]));
  const valuesById = Object.fromEntries(active.map((field) => {
    if (Object.hasOwn(draft, field.id)) return [field.id, draft[field.id]];
    const value = saved[field.id];
    const fallback = canEditOwner(field.filled_by) ? field.default_value : null;
    return [field.id, isEmptyValue(value) ? fallback ?? value : value];
  }));
  const requiredNow = active.filter(
    (field) => requiredIds.has(field.id) && isFieldVisible(field, valuesById),
  );
  const missingRequired = requiredNow.filter((field) => {
    if (field.field_type === "file") return !requestFiles?.hasFieldAttachment;
    const value = valuesById[field.id];
    return isEmptyValue(value) ||
      (looksLikeEmailField(field) && (typeof value !== "string" || !isValidEmail(value)));
  }).map((field) => field.label);
  const orphan = values.filter((v) => !activeIds.has(v.field_id) && v.field_type !== "file");
  const doneByName = r.done_by ? profiles.find((p) => p.id === r.done_by)?.full_name ?? null : null;

  const changes = editableFields.filter((field) =>
    (Object.hasOwn(draft, field.id) || isFieldVisible(field, valuesById)) &&
    JSON.stringify(valuesById[field.id] ?? null) !== JSON.stringify(saved[field.id] ?? null),
  );
  const dirty = changes.length > 0;
  const onFieldChange = (id: string, value: unknown) => {
    setDraft((previous) => ({ ...previous, [id]: value }));
  };

  const exitEditing = () => {
    setDraft({});
    setEditing(false);
  };

  const saveAll = async (keepEditing = false) => {
    setSaving(true);
    try {
      for (const field of changes) {
        const value = valuesById[field.id];
        if (looksLikeEmailField(field) && !isEmptyValue(value) &&
          (typeof value !== "string" || !isValidEmail(value))) {
          throw new Error(`Некорректный email в поле «${field.label}»`);
        }
      }
      if (changes.length > 0) {
        const pValues = changes.map((field) => ({ field_id: field.id, value: valuesById[field.id] ?? null }));
        const { error } = await supabase.rpc("request_save_values", {
          p_request_id: r.id,
          p_values: pValues as never,
        });
        if (error) throw error;
        await qc.invalidateQueries({ queryKey: ["request", requestId, "values"] });
        refreshAll(requestId);
      }
      setDraft({});
      if (!keepEditing) {
        toast.success("Сохранено");
        setEditing(false);
      }
    } finally {
      setSaving(false);
    }
  };

  const hasFilledData =
    editableFields.some((f) => !isEmptyValue(saved[f.id])) ||
    (canEditFiles && files.length > 0);
  const editButtonLabel = hasFilledData ? "Редактировать" : "Заполнить";
  const EditIcon = hasFilledData ? Pencil : ClipboardPen;
  const initiatorHint = !statusAllowsInitiator
    ? "Зафиксированы после «Готова к отправке». Правка текста бланка — в «Просмотреть бланк»."
    : !canEditInitiator
      ? "Заполняет прораб или ПТО."
      : r.status === "rework"
        ? "Исправьте замечания и снова отправьте заявку."
        : "Заполните и переведите заявку дальше.";
  const officeHint = r.status === "rework"
    ? "На доработке меняются данные прораба."
    : r.status === "new"
      ? "Заполняет офис-менеджер после «Готова к отправке»."
      : !statusAllowsOffice
        ? "Зафиксированы после отправки заявки."
        : !canEditOffice
          ? "Заполняет офис-менеджер перед отправкой."
          : "Свои поля здесь; текст исходящего бланка — в «Просмотреть бланк».";
  /** Результат всегда в форме (как блок офиса); править — только на «Принята» перед «Исполнена». */
  const resultEditable = r.status === "accepted";
  const count = (n: number) =>
    n > 0 ? (
      <span
        aria-hidden
        className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded bg-primary/15 px-1 text-[10px] font-semibold leading-none tabular-nums text-primary"
      >
        {n > 99 ? "99+" : n}
      </span>
    ) : null;
  const showBar = tab === "work";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain pb-6">
        <BackLink objectId={backObjectId} />

        <div className="mt-4">
          <RequestHeader
            r={r}
            onChanged={refresh}
            docPreview={
              <RequestDocPreviewButton
                r={r}
                values={values}
                className="h-full shrink-0 gap-1.5 self-stretch px-3.5 text-xs"
              />
            }
          />
        </div>

        <Tabs
          value={tab}
          onValueChange={(v) =>
            navigate({
              search: { tab: v as Tab, ...(from === "object" ? { from: "object" as const } : {}) },
              replace: true,
            })
          }
          className="mt-5"
        >
          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
            <TabsList
              className={cn(
                tabsListClass,
                "mb-0 grid h-9 w-full grid-cols-3 p-0.5 lg:w-[22rem] lg:shrink-0",
              )}
            >
              <TabsTrigger value="work" className={cn(tabTriggerClass, "justify-center px-2")}>
                Заполнение
              </TabsTrigger>
              <TabsTrigger value="comments" className={cn(tabTriggerClass, "justify-center px-2")}>
                Сообщения{count(comments.length)}
              </TabsTrigger>
              <TabsTrigger value="history" className={cn(tabTriggerClass, "justify-center px-2")}>
                История
              </TabsTrigger>
            </TabsList>
            <RequestStatusStepper
              r={r}
              doneByName={doneByName}
              className="w-full lg:max-w-2xl lg:flex-1"
            />
          </div>

          <TabsContent value="work" className="mt-5 space-y-4">
            {fieldsByOwner.size === 0 && orphan.length === 0 && (
              <p className="text-sm text-muted-foreground">У этого вида заявки нет полей</p>
            )}
            {(fieldsByOwner.has("initiator") || orphan.length > 0) && (
              <RequestFieldsBlock
                title="Данные прораба"
                hint={initiatorHint}
                fields={fieldsByOwner.get("initiator") ?? []}
                values={values}
                draft={valuesById}
                orphanValues={orphan}
                readOnly={!editing || !canEditInitiator}
                disabled={saving}
                requiredFieldIds={requiredIds}
                onFieldChange={onFieldChange}
              />
            )}

            {showOfficeSections && fieldsByOwner.has("office") && (
              <RequestFieldsBlock
                title="Данные офис-менеджера"
                hint={officeHint}
                fields={fieldsByOwner.get("office") ?? []}
                values={values}
                draft={valuesById}
                readOnly={!editing || !canEditOffice}
                disabled={saving}
                requiredFieldIds={requiredIds}
                onFieldChange={onFieldChange}
              />
            )}

            {[...fieldsByOwner].filter(([owner]) => isScenarioFieldOwner(owner)).map(([owner, group]) => (
              <RequestFieldsBlock
                key={owner}
                title={roles.find((role) => role.code === owner)?.name ?? owner}
                fields={group}
                values={values}
                draft={valuesById}
                readOnly={!editing || !canEditOwner(owner)}
                disabled={saving}
                requiredFieldIds={requiredIds}
                onFieldChange={onFieldChange}
              />
            ))}

            {showOfficeSections ? (
              <section className={cn(panelClass, "p-3 sm:p-4")}>
                <header className="mb-3">
                  <h2 className="text-sm font-semibold tracking-tight sm:text-base">Результат</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">
                    {resultEditable
                      ? "Укажите результат или номер протокола перед нажатием «Исполнено»."
                      : r.status === "done"
                        ? "Зафиксирован при исполнении заявки."
                        : "Заполняется офисом на шаге «Принята заказчиком» перед «Исполнена»."}
                  </p>
                </header>
                {resultEditable ? (
                  <Field label="Результат / номер протокола">
                    <Input
                      value={resultText}
                      onChange={(e) => setResultText(e.target.value)}
                      placeholder="Например, № протокола"
                      className="h-8 max-w-md text-sm"
                    />
                  </Field>
                ) : (
                  <div className={fieldStackClass}>
                    <dt className={cn(fieldLabelClass, "text-xs")}>Результат / номер протокола</dt>
                    <dd className="text-sm">
                      {r.result_text?.trim() ? (
                        r.result_text
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </dd>
                  </div>
                )}
              </section>
            ) : null}

            <section className="space-y-3 border-t border-border pt-4">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-base font-semibold tracking-tight">
                  Файлы
                  {requiredNow.some((f) => f.field_type === "file") && (
                    <span className="text-destructive"> *</span>
                  )}
                  {files.length > 0 && (
                    <span className="ml-1.5 font-normal tabular-nums text-muted-foreground">{files.length}</span>
                  )}
                </h2>
                {!filesReadOnly && (
                  <UploadButton
                    objectId={r.object_id}
                    entityType="request_field"
                    entityId={r.id}
                    kind="photo"
                    label="Добавить файлы"
                    onUploaded={() => {
                      qc.invalidateQueries({ queryKey: filesKey });
                      qc.invalidateQueries({ queryKey: ["history"] });
                    }}
                  />
                )}
                {files.length === 0 && (
                  <span className="text-sm text-muted-foreground">Файлов нет</span>
                )}
              </div>
              {files.length > 0 && <FileList files={files} />}
            </section>
          </TabsContent>

          <TabsContent value="comments" className="mt-5">
            <RequestComments requestId={r.id} />
          </TabsContent>
          <TabsContent value="history" className="mt-5">
            <HistoryFeed filter={{ entityType: "request", entityId: r.id }} />
          </TabsContent>
        </Tabs>
      </div>

      {showBar && (
        <div className="shrink-0 border-t border-border bg-background px-0 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div
            className={cn(
              "flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3",
              canDeleteRequest(me) ? "sm:justify-between" : "sm:justify-end",
            )}
          >
            {canDeleteRequest(me) ? (
              <DeleteRequestButton
                r={r}
                className="h-10 w-full sm:h-9 sm:w-auto sm:shrink-0"
                {...(backObjectId ? { backObjectId } : {})}
              />
            ) : null}
            <div className="flex min-w-0 flex-col gap-2 sm:ml-auto sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-3">
              {canEditAnything && !editing && (
                <Button
                  className="h-10 w-full gap-1.5 px-4 text-sm sm:h-9 sm:w-auto sm:shrink-0"
                  onClick={() => setEditing(true)}
                >
                  <EditIcon className="size-3.5" />
                  {editButtonLabel}
                </Button>
              )}
              {canEditAnything && editing && (
                <div className="flex w-full gap-2 sm:w-auto">
                  <Button
                    variant="outline"
                    className="h-10 flex-1 text-sm sm:h-9 sm:flex-none sm:shrink-0"
                    disabled={saving}
                    onClick={exitEditing}
                  >
                    Отмена
                  </Button>
                  <Button
                    onClick={() => void saveAll().catch(showError)}
                    disabled={!dirty || saving}
                    className="h-10 flex-1 px-4 text-sm sm:h-9 sm:flex-none sm:shrink-0"
                  >
                    {saving ? "Сохранение…" : "Сохранить"}
                  </Button>
                </div>
              )}
              {hasRole(me, "office") && ["sent", "accepted", "done"].includes(r.status) && (
                <AdditionalRequestLetter key={r.id} r={r} values={values} />
              )}
              <RequestStatusActions
                r={r}
                missingRequired={missingRequired}
                resultText={resultText}
                fieldValues={values}
                beforeChange={(forward) =>
                  dirty && (editing || forward) ? saveAll(true) : Promise.resolve()
                }
                onChanged={() => {
                  exitEditing();
                  refresh();
                }}
                className="min-w-0 sm:shrink-0"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function BackLink({ objectId }: { objectId?: string | undefined } = {}) {
  if (objectId) {
    return (
      <Link
        to="/objects/$id"
        params={{ id: objectId }}
        search={{ tab: "requests" }}
        className="inline-flex items-center gap-2 text-sm text-primary hover:underline"
      >
        <ArrowLeft className="size-4" /> К объекту
      </Link>
    );
  }
  return (
    <Link to="/requests" className="inline-flex items-center gap-2 text-sm text-primary hover:underline">
      <ArrowLeft className="size-4" /> К заявкам
    </Link>
  );
}
