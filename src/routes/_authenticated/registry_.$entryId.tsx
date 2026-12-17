import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { ArrowLeft } from "lucide-react";
import { RegistryEntryForm } from "@/components/registry/RegistryEntryForm";
import { useRegistryEntry, useRegistryJournals } from "@/components/registry/data";
import { useProfile } from "@/lib/profile";
import { canAccessObjectRegistry } from "@/lib/permissions";

type EntrySearch = { journal?: string; object?: string };

export const Route = createFileRoute("/_authenticated/registry_/$entryId")({
  component: RegistryEntryPage,
  validateSearch: (search: Record<string, unknown>): EntrySearch => {
    const journal = typeof search["journal"] === "string" && search["journal"] ? search["journal"] : undefined;
    const object = typeof search["object"] === "string" && search["object"] ? search["object"] : undefined;
    return { ...(journal ? { journal } : {}), ...(object ? { object } : {}) };
  },
  head: () => ({
    meta: [{ title: "Запись реестра — Лидер" }],
  }),
});

function RegistryEntryPage() {
  const { entryId } = Route.useParams();
  const { journal: journalFromSearch, object: objectFromSearch } = Route.useSearch();
  const navigate = useNavigate();
  const me = useProfile();
  const allowed = canAccessObjectRegistry(me);
  const isNew = entryId === "new";
  const { data: entry = null, isLoading: entryLoading } = useRegistryEntry(
    isNew ? null : entryId,
  );
  const { data: journals = [] } = useRegistryJournals(false);

  const journalId = isNew ? journalFromSearch : entry?.journal_id;
  const journal = journals.find((j) => j.id === journalId) ?? null;
  const objectId = objectFromSearch ?? entry?.object_id ?? null;

  useEffect(() => {
    if (!allowed) void navigate({ to: "/objects" });
  }, [allowed, navigate]);

  const backToList = () => {
    if (objectId) {
      void navigate({
        to: "/objects/$id",
        params: { id: objectId },
        search: { tab: "registry" },
      });
      return;
    }
    void navigate({ to: "/registry" });
  };

  if (!allowed) {
    return (
      <div className="py-10 text-sm text-muted-foreground">
        Раздел доступен администратору, руководителю, офис-менеджеру и ПТО.{" "}
        <Link to="/objects" className="text-primary hover:underline">
          К объектам
        </Link>
      </div>
    );
  }

  const back = objectId ? (
    <Link
      to="/objects/$id"
      params={{ id: objectId }}
      search={{ tab: "registry" }}
      className="mb-4 inline-flex items-center gap-2 text-sm text-primary hover:underline"
    >
      <ArrowLeft className="size-4" /> К реестру объекта
    </Link>
  ) : (
    <Link
      to="/registry"
      className="mb-4 inline-flex items-center gap-2 text-sm text-primary hover:underline"
    >
      <ArrowLeft className="size-4" /> К реестру
    </Link>
  );

  if (!isNew && entryLoading) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
        {back}
        <p className="text-sm text-muted-foreground">Загрузка…</p>
      </div>
    );
  }

  if (!isNew && !entry) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
        {back}
        <p className="py-10 text-base text-muted-foreground">Запись не найдена или удалена</p>
      </div>
    );
  }

  if (isNew && !journalId) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
        {back}
        <p className="py-10 text-base text-muted-foreground">
          Не указан журнал. Вернитесь в реестр и нажмите «Добавить».
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain pb-6">
      {back}
      <h1 className="mb-1 text-xl font-semibold tracking-tight">
        {entry ? `Запись №${entry.number}` : "Новая запись реестра"}
      </h1>
      {journal ? (
        <p className="mb-5 text-sm text-muted-foreground">Журнал: {journal.name}</p>
      ) : (
        <div className="mb-5" />
      )}
      <RegistryEntryForm
        key={entry?.id ?? `new-${journalId}-${objectFromSearch ?? ""}`}
        journalId={journalId!}
        entry={entry}
        defaultObjectId={isNew ? (objectFromSearch ?? null) : null}
        onSaved={(id) => {
          if (isNew) {
            void navigate({
              to: "/registry/$entryId",
              params: { entryId: id },
              search: objectFromSearch ? { object: objectFromSearch } : {},
              replace: true,
            });
          } else {
            backToList();
          }
        }}
        onCancel={backToList}
      />
    </div>
  );
}
