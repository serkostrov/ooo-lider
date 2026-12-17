import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { canAccessRegistry, canConfigureObjectRegistry } from "@/lib/permissions";
import { useProfile } from "@/lib/profile";
import { mskCurrentYear } from "@/lib/dates";
import { showError } from "@/lib/format";
import { cn } from "@/lib/utils";
import { RegistryTable } from "./RegistryTable";
import {
  EMPTY_REGISTRY_FILTERS,
  filterRegistryCurrentYear,
  filterRegistryEntries,
  RegistryToolbar,
  type RegistryFilterState,
} from "./RegistryToolbar";
import {
  useObjectRegistryHiddenJournals,
  useRegistryEntries,
  useRegistryJournals,
  useSetObjectRegistryHiddenJournals,
  type RegistryJournal,
} from "./data";

const tabTriggerClass =
  "h-8 shrink-0 gap-1.5 rounded-md px-2.5 text-xs data-[state=active]:bg-card data-[state=active]:shadow-sm sm:px-3 sm:text-sm";

function CountPill({ count }: { count: number }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
        "bg-muted text-muted-foreground",
        "group-data-[state=active]:bg-primary/15 group-data-[state=active]:text-primary",
      )}
    >
      {count}
    </span>
  );
}

function JournalTabLabel({
  journalId,
  objectId,
  name,
}: {
  journalId: string;
  objectId: string;
  name: string;
}) {
  const { data: rows = [] } = useRegistryEntries(journalId, objectId);
  const count = useMemo(() => filterRegistryCurrentYear(rows).length, [rows]);
  return (
    <span className="inline-flex items-center gap-1.5">
      {name}
      <CountPill count={count} />
    </span>
  );
}

function ObjectJournalVisibilitySettings({
  objectId,
  journals,
  hiddenIds,
}: {
  objectId: string;
  journals: RegistryJournal[];
  hiddenIds: string[];
}) {
  const save = useSetObjectRegistryHiddenJournals(objectId);
  const hidden = useMemo(() => new Set(hiddenIds), [hiddenIds]);

  const toggle = (journalId: string, visible: boolean) => {
    const next = new Set(hidden);
    if (visible) next.delete(journalId);
    else next.add(journalId);
    if (next.size >= journals.length) {
      toast.error("Оставьте хотя бы один журнал видимым");
      return;
    }
    save.mutate([...next], {
      onSuccess: () => toast.success("Сохранено"),
      onError: showError,
    });
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-8 shrink-0"
          title="Журналы на этом объекте"
          aria-label="Журналы на этом объекте"
        >
          <Settings2 className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-3">
        <p className="mb-2 text-sm font-medium">Журналы на объекте</p>
        <p className="mb-3 text-xs text-muted-foreground">
          Скрытые вкладки не показываются здесь. Общий реестр и записи не меняются.
        </p>
        <ul className="space-y-2">
          {journals.map((j) => {
            const checked = !hidden.has(j.id);
            return (
              <li key={j.id}>
                <label className="flex cursor-pointer items-center gap-2.5 text-sm">
                  <Checkbox
                    checked={checked}
                    disabled={save.isPending}
                    onCheckedChange={(v) => toggle(j.id, v === true)}
                  />
                  <span className="min-w-0 flex-1 leading-snug">{j.name}</span>
                </label>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function ObjectJournalPanel({
  journalId,
  journalName,
  journals,
  objectId,
  canEdit,
}: {
  journalId: string;
  journalName: string;
  journals: RegistryJournal[];
  objectId: string;
  canEdit: boolean;
}) {
  const navigate = useNavigate();
  const { data: rows = [], isLoading, error } = useRegistryEntries(journalId, objectId);
  const [filters, setFilters] = useState<RegistryFilterState>(EMPTY_REGISTRY_FILTERS);

  const currentYearCount = useMemo(
    () => filterRegistryCurrentYear(rows).length,
    [rows],
  );

  const filtered = useMemo(
    () => filterRegistryEntries(rows, filters),
    [rows, filters],
  );

  const archivedCount = rows.length - currentYearCount;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="shrink-0">
        <RegistryToolbar
          journalId={journalId}
          journalName={journalName}
          journals={journals}
          rows={rows}
          exportRows={filtered}
          filters={filters}
          onChange={setFilters}
          objectId={objectId}
          hideObjectFilter
          onAdd={
            canEdit
              ? () => {
                  void navigate({
                    to: "/registry/$entryId",
                    params: { entryId: "new" },
                    search: { journal: journalId, object: objectId },
                  });
                }
              : undefined
          }
        />
      </div>
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Загрузка…</p>
      ) : error ? (
        <p className="text-sm text-danger">{(error as Error).message}</p>
      ) : filtered.length === 0 && rows.length > 0 ? (
        <p className="rounded-md border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
          {!filters.showAllYears && archivedCount > 0 && currentYearCount === 0
            ? `За ${mskCurrentYear()} г. записей нет. В архиве: ${archivedCount}. Включите «Все годы».`
            : "Ничего не найдено. Сбросьте поиск или фильтры."}
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
          По этому объекту в журнале пока нет записей. Они появятся при отправке заявок или добавьте
          вручную.
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <RegistryTable
            journalId={journalId}
            rows={filtered}
            groupByYear={filters.showAllYears}
            showObjectColumn={false}
          />
        </div>
      )}
    </div>
  );
}

/** Реестр исходящих/входящих, только записи этого объекта. */
export function ObjectRegistryTab({ objectId }: { objectId: string }) {
  const me = useProfile();
  const allowed = canAccessRegistry(me);
  const canEdit = allowed;
  const canConfigure = canConfigureObjectRegistry(me);
  const { data: journals = [], isLoading } = useRegistryJournals(true);
  const { data: hiddenIds = [], isLoading: hiddenLoading } =
    useObjectRegistryHiddenJournals(objectId);
  const [tab, setTab] = useState("");

  const visibleJournals = useMemo(() => {
    const hidden = new Set(hiddenIds);
    const filtered = journals.filter((j) => !hidden.has(j.id));
    return filtered.length > 0 ? filtered : journals;
  }, [journals, hiddenIds]);

  useEffect(() => {
    if (!tab && visibleJournals[0]) setTab(visibleJournals[0].id);
    if (tab && visibleJournals.length && !visibleJournals.some((j) => j.id === tab)) {
      setTab(visibleJournals[0]?.id ?? "");
    }
  }, [visibleJournals, tab]);

  if (!allowed) {
    return (
      <p className="py-6 text-sm text-muted-foreground">
        Реестр объекта доступен администратору, руководителю, офис-менеджеру и ПТО.{" "}
        <Link to="/registry" className="text-primary hover:underline">
          Общий реестр
        </Link>
      </p>
    );
  }

  if (isLoading || hiddenLoading) {
    return <p className="text-sm text-muted-foreground">Загрузка журналов…</p>;
  }

  if (journals.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
        Нет активных журналов. Создайте в справочнике «Журналы реестра».
      </p>
    );
  }

  return (
    <Tabs
      value={tab}
      onValueChange={setTab}
      className="flex h-full min-h-0 flex-col gap-3 overflow-hidden"
    >
      <div className="flex shrink-0 flex-wrap items-start gap-2">
        <TabsList
          className={cn(
            "inline-flex h-auto w-fit max-w-full flex-wrap justify-start gap-0.5 rounded-md border border-border bg-muted/40 p-0.5",
          )}
        >
          {visibleJournals.map((j) => (
            <TabsTrigger key={j.id} value={j.id} className={cn(tabTriggerClass, "group")}>
              <JournalTabLabel journalId={j.id} objectId={objectId} name={j.name} />
            </TabsTrigger>
          ))}
        </TabsList>
        {canConfigure ? (
          <ObjectJournalVisibilitySettings
            objectId={objectId}
            journals={journals}
            hiddenIds={hiddenIds}
          />
        ) : null}
      </div>
      {visibleJournals.map((j) => (
        <TabsContent
          key={j.id}
          value={j.id}
          className="mt-0 min-h-0 flex-1 overflow-hidden outline-none data-[state=inactive]:hidden"
        >
          <ObjectJournalPanel
            journalId={j.id}
            journalName={j.name}
            journals={visibleJournals}
            objectId={objectId}
            canEdit={canEdit}
          />
        </TabsContent>
      ))}
    </Tabs>
  );
}
