import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { canAccessRegistry } from "@/lib/permissions";
import { useProfile } from "@/lib/profile";
import { mskCurrentYear } from "@/lib/dates";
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
  useRegistryEntries,
  useRegistryJournals,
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
  const { data: journals = [], isLoading } = useRegistryJournals(true);
  const [tab, setTab] = useState("");

  useEffect(() => {
    if (!tab && journals[0]) setTab(journals[0].id);
    if (tab && journals.length && !journals.some((j) => j.id === tab)) {
      setTab(journals[0]?.id ?? "");
    }
  }, [journals, tab]);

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

  if (isLoading) {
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
      <TabsList
        className={cn(
          "inline-flex h-auto w-fit max-w-full shrink-0 flex-wrap justify-start gap-0.5 rounded-md border border-border bg-muted/40 p-0.5",
        )}
      >
        {journals.map((j) => (
          <TabsTrigger key={j.id} value={j.id} className={cn(tabTriggerClass, "group")}>
            <JournalTabLabel journalId={j.id} objectId={objectId} name={j.name} />
          </TabsTrigger>
        ))}
      </TabsList>
      {journals.map((j) => (
        <TabsContent
          key={j.id}
          value={j.id}
          className="mt-0 min-h-0 flex-1 overflow-hidden outline-none data-[state=inactive]:hidden"
        >
          <ObjectJournalPanel
            journalId={j.id}
            journalName={j.name}
            journals={journals}
            objectId={objectId}
            canEdit={canEdit}
          />
        </TabsContent>
      ))}
    </Tabs>
  );
}
