import type { ReactNode } from "react";
import { ObjectRequestTypeButtons } from "@/components/requests/ObjectQuickCall";
import { StagesTable } from "@/components/stages/StagesTable";
import { StagesExport } from "@/components/stages/StagesExport";
import { AddAdhocStageDialog } from "@/components/stages/AddAdhocStageDialog";
import { canCreateAdhocStage } from "@/lib/permissions";
import { useProfile } from "@/lib/profile";

/**
 * Рабочий стол прораба/ПТО: слева виды заявок (создать вызов), справа этапы объекта.
 * Шапка объекта рендерится снаружи (ObjectHeader).
 */
export function ForemanDesktop({
  objectId,
  objectName,
  chromeHost,
  onChromeHost,
}: {
  objectId: string;
  objectName: string;
  chromeHost: HTMLElement | null;
  onChromeHost: (el: HTMLDivElement | null) => void;
}) {
  const me = useProfile();
  const allowAdhoc = canCreateAdhocStage(me);

  return (
    <div className="grid min-h-0 flex-1 gap-2 overflow-hidden lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-3">
      <aside className="min-w-0 shrink-0 lg:overflow-y-auto">
        <ObjectRequestTypeButtons objectId={objectId} intent="launch" />
        <p className="mt-2 hidden px-0.5 text-[11px] leading-snug text-muted-foreground lg:block">
          Нажмите вид слева — создастся заявка. Данные по полям допишете в карточке.
        </p>
      </aside>
      <div className="flex min-h-0 min-w-0 flex-col gap-2 overflow-hidden">
        <div className="flex min-h-8 w-full shrink-0 flex-wrap items-center gap-1.5">
          {allowAdhoc ? <AddAdhocStageDialog objectId={objectId} compact /> : null}
          <div
            ref={onChromeHost}
            className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 empty:hidden"
          />
        </div>
        <StagesTable
          key={objectId}
          objectId={objectId}
          chromeHost={chromeHost}
          toolbar={(visible) => <StagesExport objectName={objectName} stages={visible} />}
        />
      </div>
    </div>
  );
}

export function ForemanDesktopHint({ children }: { children?: ReactNode }) {
  return children ?? null;
}
