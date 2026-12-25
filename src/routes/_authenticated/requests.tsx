import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { RequestsList } from "@/components/requests/RequestsList";
import { PageFrame } from "@/components/PageFrame";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { hasRole, useProfile } from "@/lib/profile";
import { canAccessRequestsList, canCreateRequest } from "@/lib/permissions";
import { useRequestTypes } from "@/components/directories/request-types/data";

export const Route = createFileRoute("/_authenticated/requests")({
  component: RequestsPage,
  head: () => ({
    meta: [
      { title: "Заявки — Лидер" },
      { name: "description", content: "Заявки по всем объектам в системе «Лидер»" },
    ],
  }),
});

function RequestsPage() {
  const me = useProfile();
  const navigate = useNavigate();
  const allowed = canAccessRequestsList(me);
  const { data: types = [], isPending: typesPending, isError: typesError } = useRequestTypes();
  const isSupply = hasRole(me, "supply");
  const supplyTypeId = isSupply
    ? types.find((type) => /^заказ\s+снабжение$/iu.test(type.name.trim()))?.id
    : undefined;
  const [createOpen, setCreateOpen] = useState(false);
  const allowCreate = canCreateRequest(me);

  useEffect(() => {
    if (!allowed) void navigate({ to: "/objects" });
  }, [allowed, navigate]);

  if (!allowed) {
    return (
      <div className="py-10 text-sm text-muted-foreground">
        Общий список заявок для ПТО скрыт — работайте с заявками на карточке объекта.{" "}
        <Link to="/objects" className="text-primary hover:underline">
          К объектам
        </Link>
      </div>
    );
  }
  const officeReadyHint = hasRole(me, "office");
  const supplyTypeError = typesError ? "Не удалось загрузить виды заявок" : "Вид «Заказ снабжение» не найден";

  return (
    <PageFrame
      header={
        <PageHeader
          title="Заявки"
          description={
            officeReadyHint
              ? "Очередь офис-менеджера: сверху новые и готовые к отправке. Поиск — по номеру и значениям полей."
              : isSupply
                ? "Заказы снабжения по вашим объектам."
                : "По всем объектам. Сверху новые, затем просроченные. Поиск — по номеру заявки и значениям полей."
          }
          className="mb-0"
          actions={
            allowCreate && (!isSupply || supplyTypeId) ? (
              <Button
                onClick={() => setCreateOpen(true)}
                className="h-10 w-full gap-2 px-3 text-sm sm:h-9 sm:w-auto"
              >
                <Plus className="size-4" />
                Создать заявку
              </Button>
            ) : undefined
          }
        />
      }
    >
      {isSupply && !supplyTypeId ? (
        <p className="py-4 text-sm text-muted-foreground">
          {typesPending ? "Загрузка…" : supplyTypeError}
        </p>
      ) : (
        <RequestsList
          typeId={supplyTypeId}
          createOpen={createOpen}
          onCreateOpenChange={setCreateOpen}
          hideCreateButton
          fillHeight
        />
      )}
    </PageFrame>
  );
}
